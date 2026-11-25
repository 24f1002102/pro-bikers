// @vitest-environment node
/**
 * supabase/sql/email-delivery/006_scheduler_lock.sql on the full stack (Phase 2-9 + email-delivery 001-004) in PGlite.
 * PGlite has no pg_cron / pg_net, so section "e" (the cron.schedule call) is cut before applying; it is a single
 * reviewed statement. Proves: lock mutual exclusion, expiry takeover, holder-checked release, interrupted-run attempt
 * protection, no duplicate claim, and that held historical rows are never touched.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb } from "./supabaseDb";

const STACK = [
  ["supabase/sql/phase-03/001_order_status.sql", "supabase/sql/phase-03/002_order_rpcs.sql", "supabase/sql/phase-03/003_create_order_v2.sql"],
  ["supabase/sql/phase-04/001_stock_movements.sql", "supabase/sql/phase-04/002_stock_triggers.sql", "supabase/sql/phase-04/003_admin_adjust_stock.sql"],
  ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"],
  ["supabase/sql/phase-07/001_delivery_columns.sql", "supabase/sql/phase-07/002_dispatch_and_status.sql", "supabase/sql/phase-07/003_create_order_v3.sql"],
  ["supabase/sql/phase-05/001_outbox.sql", "supabase/sql/phase-05/002_notification_rpcs.sql", "supabase/sql/phase-05/004_notification_events_v2.sql"],
  ["supabase/sql/phase-08/001_event_registrations.sql", "supabase/sql/phase-08/002_accounting_export.sql"],
  [
    "supabase/sql/phase-09/001_helpers_and_settings.sql",
    "supabase/sql/phase-09/002_notification_relay.sql",
    "supabase/sql/phase-09/004_orders.sql",
    "supabase/sql/phase-09/005_service_requests.sql",
    "supabase/sql/phase-09/006_reviews_and_rls.sql",
    "supabase/sql/phase-09/007_trigger_grants.sql",
    "supabase/sql/phase-09/008_notification_claim.sql",
  ],
  ["supabase/sql/email-delivery/001_delivery_status.sql", "supabase/sql/email-delivery/002_welcome_email.sql"],
];
const HOLD = "supabase/sql/email-delivery/003_outbox_hold.sql";
const AUDIT = "supabase/sql/email-delivery/004_audit_remediation.sql";
const FILE = "supabase/sql/email-delivery/006_scheduler_lock.sql";
const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "bbbbbbbb-0000-4000-8000-00000000000b";

type Row = { id: string; status: string; attempts: number; interrupted_count: number; dedupe_key: string };

describe("email-delivery/006_scheduler_lock.sql", () => {
  let sb: SupabaseDb;
  const errorOf = async (p: Promise<unknown>) => p.then(() => "no error", (e: Error) => e.message);
  const acquire = async (h: string, ttl = 120) => (await sb.db.query<{ r: boolean }>(`SELECT acquire_scheduler_lock($1, $2) AS r`, [h, ttl])).rows[0].r;
  const release = async (h: string) => (await sb.db.query<{ r: boolean }>(`SELECT release_scheduler_lock($1) AS r`, [h])).rows[0].r;
  const get = async (key: string) =>
    (await sb.db.query<Row>(`SELECT id, status, attempts, interrupted_count, dedupe_key FROM notification_outbox WHERE dedupe_key = $1`, [key])).rows[0];
  const claim = async () => (await sb.db.query<{ dedupe_key: string }>(`SELECT dedupe_key FROM claim_notifications(50)`)).rows.map((r) => r.dedupe_key);
  const expireLease = (key: string) =>
    sb.admin(`UPDATE notification_outbox SET next_attempt_at = now() - interval '1 second' WHERE dedupe_key = '${key}'`);
  const HIST = `SELECT id, status, attempts, next_attempt_at::text, recipient, dedupe_key FROM notification_outbox WHERE dedupe_key LIKE 'hist-%' ORDER BY dedupe_key`;
  let heldBefore: unknown[];

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
    await sb.admin(`
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, attempts, next_attempt_at, created_at)
      VALUES ('order_placed', 'h1@example.com', 'customer', '{}', 'hist-1', 'sending', 1, now() - interval '1 day', now() - interval '5 days'),
             ('order_status', 'h2@example.com', 'customer', '{}', 'hist-2', 'sending', 1, now() - interval '1 day', now() - interval '5 days');
    `);
    await sb.admin(readSql(HOLD));
    await sb.admin(readSql(AUDIT));
    heldBefore = (await sb.db.query(HIST)).rows;
    const sql = readSql(FILE);
    expect(sql).toContain("timeout_milliseconds := 60000");
    const withoutCron = sql.slice(0, sql.indexOf("-- ---------- e."));
    await sb.admin(withoutCron);
    await sb.admin(withoutCron); // idempotent
  }, 240_000);

  it("only one of many simultaneous acquire calls wins", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, n) => acquire(n % 2 ? A : B)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await acquire(A)).toBe(false);
    expect(await acquire(B)).toBe(false);
  });

  it("only the holder can release; afterwards the lock is free", async () => {
    const holder = (await sb.db.query<{ holder: string }>(`SELECT holder FROM notification_scheduler_lock`)).rows[0].holder;
    const other = holder === A ? B : A;
    expect(await release(other)).toBe(false);
    expect(await acquire(other)).toBe(false);
    expect(await release(holder)).toBe(true);
    expect(await acquire(other)).toBe(true);
    expect(await release(other)).toBe(true);
  });

  it("an abandoned lock (crashed run, never released) expires and can be taken over; the old holder cannot free the new lock", async () => {
    expect(await acquire(A, 120)).toBe(true);
    expect(await acquire(B)).toBe(false);
    await sb.admin(`UPDATE notification_scheduler_lock SET expires_at = now() - interval '1 second'`); // lease ran out
    expect(await acquire(B)).toBe(true);
    expect(await release(A)).toBe(false);
    expect(await acquire(A)).toBe(false);
    expect(await release(B)).toBe(true);
  });

  it("the lock table and both functions are service_role-only", async () => {
    for (const role of ["anon", "authenticated"]) {
      const r = (await sb.db.query<{ t: boolean; a: boolean; l: boolean }>(
        `SELECT has_table_privilege($1, 'notification_scheduler_lock', 'SELECT') AS t,
                has_function_privilege($1, 'acquire_scheduler_lock(uuid,int)', 'EXECUTE') AS a,
                has_function_privilege($1, 'release_scheduler_lock(uuid)', 'EXECUTE') AS l`, [role])).rows[0];
      expect(r).toEqual({ t: false, a: false, l: false });
    }
    expect(await errorOf(acquire("not-a-uuid"))).toMatch(/uuid/);
  });

  it("claim never hands the same row to two callers (duplicate-send protection)", async () => {
    await sb.admin(`INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, next_attempt_at)
                    VALUES ('order_placed', 'n@example.com', 'customer', '{}', 'dup-1', 'pending', now() - interval '1 second')`);
    const [one, two] = await Promise.all([claim(), claim()]);
    expect([...one, ...two].filter((k) => k === "dup-1")).toHaveLength(1);
    expect(await get("dup-1")).toMatchObject({ status: "sending", attempts: 1, interrupted_count: 0 });
  });

  it("an interrupted run does not burn attempts: the first two reclaims of an abandoned 'sending' row are free", async () => {
    await expireLease("dup-1");
    expect(await claim()).toEqual(["dup-1"]);
    expect(await get("dup-1")).toMatchObject({ status: "sending", attempts: 1, interrupted_count: 1 });
    await expireLease("dup-1");
    expect(await claim()).toEqual(["dup-1"]);
    expect(await get("dup-1")).toMatchObject({ attempts: 1, interrupted_count: 2 });
  });

  it("a row that keeps killing the worker is charged from the third reclaim, so it still ends in 'failed'", async () => {
    for (const expected of [2, 3, 4, 5]) {
      await expireLease("dup-1");
      expect(await claim()).toEqual(["dup-1"]);
      expect((await get("dup-1")).attempts).toBe(expected);
    }
    await expireLease("dup-1");
    expect(await claim()).toEqual([]);
    expect((await get("dup-1")).status).toBe("failed");
  });

  it("normal flow is unchanged: a pending row costs one attempt; a deferred row is refunded", async () => {
    await sb.admin(`INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, next_attempt_at)
                    VALUES ('order_placed', 'n@example.com', 'customer', '{}', 'norm-1', 'pending', now() - interval '1 second')`);
    expect(await claim()).toEqual(["norm-1"]);
    expect(await get("norm-1")).toMatchObject({ attempts: 1, interrupted_count: 0 });
    const id = (await get("norm-1")).id;
    await sb.db.query(`SELECT defer_notifications($1::uuid[], 5, 'time_budget_exhausted')`, [[id]]);
    expect(await get("norm-1")).toMatchObject({ status: "pending", attempts: 0, interrupted_count: 0 });
  });

  it("held historical rows are untouched by 006 and never claimed, even with an expired lease", async () => {
    expect((await sb.db.query(HIST)).rows).toEqual(heldBefore);
    expect((await claim()).filter((k) => k.startsWith("hist-"))).toEqual([]);
    expect((await sb.db.query(HIST)).rows).toEqual(heldBefore);
    const n = (await sb.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notification_outbox WHERE dedupe_key LIKE 'hist-%' AND status = 'sending' AND interrupted_count = 0`)).rows[0].n;
    expect(n).toBe(2);
  });
});
