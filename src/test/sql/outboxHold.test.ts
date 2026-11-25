// @vitest-environment node
/**
 * supabase/sql/email-delivery/003_outbox_hold.sql on the full Phase 2-9 stack in PGlite.
 * Headline guarantee: rows stuck in 'sending' with an expired lease when 003 is applied are never claimed (and
 * never modified) by claim_notifications, while new rows are claimed normally.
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
  ["supabase/sql/email-delivery/001_delivery_status.sql"],
];
const FILE = "supabase/sql/email-delivery/003_outbox_hold.sql";

type Row = { id: string; status: string; attempts: number; next_attempt_at: string; dedupe_key: string };

describe("email-delivery/003_outbox_hold.sql", () => {
  let sb: SupabaseDb;
  let before: Row[];
  const rows = async (where = "") =>
    (await sb.db.query<Row>(`SELECT id, status, attempts, next_attempt_at::text, dedupe_key FROM notification_outbox ${where} ORDER BY dedupe_key`)).rows;
  const claim = async (limit = 20) => (await sb.db.query<Row>(`SELECT id, dedupe_key FROM claim_notifications($1)`, [limit])).rows;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
    // Historical rows: stuck 'sending', expired lease (as on live). Plus one genuinely in-flight row.
    await sb.admin(`
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, attempts, next_attempt_at, created_at)
      VALUES ('order_placed', 'h1@example.com', 'customer', '{}', 'hist-1', 'sending', 1, now() - interval '1 day', now() - interval '5 days'),
             ('order_status', 'h2@example.com', 'customer', '{}', 'hist-2', 'sending', 1, now() - interval '1 day', now() - interval '5 days'),
             ('order_placed', 'f@example.com',  'customer', '{}', 'inflight', 'sending', 1, now() + interval '5 minutes', now());
    `);
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent
    before = await rows("WHERE dedupe_key LIKE 'hist-%'");
  }, 180_000);

  it("holds exactly the expired 'sending' rows present at apply time", async () => {
    const held = (await sb.db.query<{ dedupe_key: string }>(
      `SELECT o.dedupe_key FROM notification_outbox_hold h JOIN notification_outbox o ON o.id = h.outbox_id ORDER BY 1`)).rows;
    expect(held.map((r) => r.dedupe_key)).toEqual(["hist-1", "hist-2"]);
  });

  it("never claims held rows and leaves them byte-for-byte unchanged, while new rows are claimed", async () => {
    await sb.admin(`
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, next_attempt_at)
      VALUES ('order_placed', 'new@example.com', 'customer', '{}', 'new-1', 'pending', now() - interval '1 second');
    `);
    const claimed = await claim();
    expect(claimed.map((r) => r.dedupe_key)).toEqual(["new-1"]);
    expect(await rows("WHERE dedupe_key LIKE 'hist-%'")).toEqual(before);
    expect(await claim()).toEqual([]); // still nothing on a second run
  });

  it("the max-attempts safety net skips held rows too", async () => {
    await sb.admin(`UPDATE notification_outbox SET attempts = 5 WHERE dedupe_key = 'hist-1'`);
    await claim();
    expect((await rows("WHERE dedupe_key = 'hist-1'"))[0].status).toBe("sending");
    await sb.admin(`UPDATE notification_outbox SET attempts = 1 WHERE dedupe_key = 'hist-1'`);
  });

  it("releasing a hold makes the row claimable again", async () => {
    await sb.admin(`DELETE FROM notification_outbox_hold WHERE outbox_id = (SELECT id FROM notification_outbox WHERE dedupe_key = 'hist-2')`);
    expect((await claim()).map((r) => r.dedupe_key)).toEqual(["hist-2"]);
  });

  it("no client role can read the hold list or call claim_notifications", async () => {
    for (const role of ["anon", "authenticated"]) {
      const r = (await sb.db.query<{ t: boolean; f: boolean }>(
        `SELECT has_table_privilege($1, 'notification_outbox_hold', 'SELECT') AS t,
                has_function_privilege($1, 'claim_notifications(int)', 'EXECUTE') AS f`, [role])).rows[0];
      expect(r).toEqual({ t: false, f: false });
    }
  });
});
