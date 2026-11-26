/**
 * In-process Postgres (PGlite) with the minimum of Supabase needed to run this repo's SQL files as written:
 * the `anon` / `authenticated` roles with Supabase's default grants, `auth.uid()` / `auth.jwt()` / `auth.users`,
 * and `storage.buckets` / `storage.objects`. Tables are owned by the superuser, so RLS is enforced whenever a
 * test switches to `anon` or `authenticated`, the same way PostgREST does.
 *
 * Test-only: never imported by app code.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
/** File text with CRLF normalised to LF, so a Windows (core.autocrlf=true) checkout behaves like an LF one. Postgres
 * accepts either; the drift md5s already ignore CR. */
export const readSql = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

const SUPABASE_STUB = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (
  instance_id uuid,
  id uuid PRIMARY KEY,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz,
  confirmation_token text,
  recovery_token text,
  email_change_token_new text,
  email_change text,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  is_super_admin boolean
);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT auth.jwt() ->> 'role'
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;

CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz DEFAULT now()
);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
`;

export interface Who {
  role: "anon" | "authenticated";
  sub?: string;
  email?: string;
  /** PostgREST request headers (request.headers GUC), e.g. { "cf-connecting-ip": "203.0.113.7" }. */
  headers?: Record<string, string>;
}

export interface SupabaseDb {
  db: PGlite;
  /** Runs SQL as the superuser (like the Supabase SQL editor). */
  admin: (sql: string) => Promise<void>;
  /** Runs one statement as anon or a signed-in user, inside its own transaction, the way PostgREST does. */
  as: <T = Record<string, unknown>>(who: Who, sql: string, params?: unknown[]) => Promise<T[]>;
  /** Runs a whole script as the superuser and returns every NOTICE message it raised. */
  script: (sql: string) => Promise<string[]>;
}

/** Creates a database with the Supabase stub, the reference base schema, and the given migration files applied. */
export async function createSupabaseDb(migrations: string[] = []): Promise<SupabaseDb> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(readSql("supabase_schema.sql"));
  for (const file of migrations) {
    try {
      await db.exec(readSql(file));
    } catch (e) {
      throw new Error(`${file} failed to apply: ${(e as Error).message}`);
    }
  }

  const as = async <T,>(who: Who, sql: string, params: unknown[] = []): Promise<T[]> => {
    const claims = JSON.stringify(
      who.role === "anon" ? { role: "anon" } : { role: "authenticated", sub: who.sub, email: who.email }
    );
    return db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${who.role}`);
      await tx.query("SELECT set_config('request.jwt.claims', $1, true)", [claims]);
      if (who.headers) await tx.query("SELECT set_config('request.headers', $1, true)", [JSON.stringify(who.headers)]);
      const r = await tx.query<T>(sql, params);
      return r.rows;
    });
  };

  const script = async (sql: string) => {
    const notices: string[] = [];
    try {
      await db.exec(sql, { onNotice: (n) => notices.push(n.message ?? "") });
    } catch (e) {
      // A failed script leaves its BEGIN open; close it so later statements still run.
      await db.exec("ROLLBACK").catch(() => {});
      throw new Error(`${(e as Error).message}\nLast notices:\n${notices.slice(-3).join("\n")}`);
    }
    return notices;
  };

  return { db, admin: (sql) => db.exec(sql).then(() => undefined), as, script };
}

export const PHASE_02 = [
  "supabase/sql/phase-02/001_roles.sql",
  "supabase/sql/phase-02/002_orders_rpc.sql",
  "supabase/sql/phase-02/003_service_requests_rpc.sql",
  "supabase/sql/phase-02/004_storage.sql",
  "supabase/sql/phase-02/005_rls_lockdown.sql",
];

// Appended for Phase 7 (src/test/sql/phase07.test.ts): Phase 3's own three files, in the
// apply order its README requires (001 -> 002 -> 003). Phase 7's files CREATE OR REPLACE two
// of these three functions and depend on objects (order_status_history, the Phase 3 `orders`
// columns) that only this set creates.
export const PHASE_03 = [
  "supabase/sql/phase-03/001_order_status.sql",
  "supabase/sql/phase-03/002_order_rpcs.sql",
  "supabase/sql/phase-03/003_create_order_v2.sql",
];

/**
 * The SQL chain that is LIVE on the production project (sprint README §2, 2026-11-26), in apply order, as far as
 * PGlite can run it. pg_cron/pg_net schedule files (phase-05/003, phase-09/003, email-delivery/005, phase-10/003)
 * are left out, and email-delivery/006 is cut before its section "e" (the cron.schedule call). Used by phase-11 and
 * the drift-check expectations, which must be proven on top of exactly what is live.
 */
export const LIVE_CHAIN: Array<{ file: string; cutAt?: string }> = [
  ...PHASE_03,
  "supabase/sql/phase-04/001_stock_movements.sql",
  "supabase/sql/phase-04/002_stock_triggers.sql",
  "supabase/sql/phase-04/003_admin_adjust_stock.sql",
  "supabase/sql/phase-06/001_service_status.sql",
  "supabase/sql/phase-06/002_service_rpcs.sql",
  "supabase/sql/phase-07/001_delivery_columns.sql",
  "supabase/sql/phase-07/002_dispatch_and_status.sql",
  "supabase/sql/phase-07/003_create_order_v3.sql",
  "supabase/sql/phase-05/001_outbox.sql",
  "supabase/sql/phase-05/002_notification_rpcs.sql",
  "supabase/sql/phase-05/004_notification_events_v2.sql",
  "supabase/sql/phase-08/001_event_registrations.sql",
  "supabase/sql/phase-08/002_accounting_export.sql",
  "supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql",
  "supabase/sql/phase-09/001_helpers_and_settings.sql",
  "supabase/sql/phase-09/002_notification_relay.sql",
  "supabase/sql/phase-09/004_orders.sql",
  "supabase/sql/phase-09/005_service_requests.sql",
  "supabase/sql/phase-09/006_reviews_and_rls.sql",
  "supabase/sql/phase-09/007_trigger_grants.sql",
  "supabase/sql/phase-09/008_notification_claim.sql",
  "supabase/sql/email-delivery/001_delivery_status.sql",
  "supabase/sql/email-delivery/002_welcome_email.sql",
  "supabase/sql/email-delivery/003_outbox_hold.sql",
  "supabase/sql/email-delivery/004_audit_remediation.sql",
  { file: "supabase/sql/email-delivery/006_scheduler_lock.sql", cutAt: "-- ---------- e." },
  "supabase/sql/phase-10/001_razorpay_payments.sql",
  "supabase/sql/phase-10/002_payment_safeguards.sql",
  "supabase/sql/phase-10/004_payment_hardening.sql",
].map((f) => (typeof f === "string" ? { file: f } : f));

/** Phase 10/005-007 (sprint 2026-11-26, S1): proposed, NOT live. The owner applies them BEFORE phase 11
 * (orch-review-1 s6: 000 -> phase-10/005 -> 006 -> 007 -> phase-11/001 -> 002 -> 000). Pure SQL, no pg_cron. */
export const PHASE_10_SPRINT = [
  "supabase/sql/phase-10/005_late_payment_guard.sql",
  "supabase/sql/phase-10/006_refund_sync.sql",
  "supabase/sql/phase-10/007_status_rate_limit.sql",
];

/** Phase 11 (sprint 2026-11-26, S2): proposed, NOT live. Apply order. */
export const PHASE_11 = [
  "supabase/sql/phase-11/001_guest_email_hardening.sql",
  "supabase/sql/phase-11/002_release_review_payments.sql",
];

/** The SQL of one LIVE_CHAIN entry, cut before its cron section when it has one. */
export function liveChainSql(entry: { file: string; cutAt?: string }): string {
  const sql = readSql(entry.file);
  if (!entry.cutAt) return sql;
  const at = sql.indexOf(entry.cutAt);
  if (at < 0) throw new Error(`${entry.file}: cut marker not found`);
  return sql.slice(0, at);
}

/** A database with Phase 2 and then the whole live chain applied, file by file. */
export async function createLiveDb(): Promise<SupabaseDb> {
  const sb = await createSupabaseDb(PHASE_02);
  for (const entry of LIVE_CHAIN) {
    try {
      await sb.script(liveChainSql(entry));
    } catch (e) {
      throw new Error(`${entry.file} failed to apply: ${(e as Error).message}`);
    }
  }
  return sb;
}
