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
export const readSql = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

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
