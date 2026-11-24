// @vitest-environment node
/**
 * supabase/sql/email-delivery/002_welcome_email.sql on top of the Phase 5 outbox in PGlite: one welcome row on
 * first confirmation, never twice, never for unconfirmed users, never blocking auth, no client access.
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
];
const FILE = "supabase/sql/email-delivery/002_welcome_email.sql";
const U1 = "aaaaaaaa-0000-0000-0000-000000000001";
const U2 = "aaaaaaaa-0000-0000-0000-000000000002";
const U3 = "aaaaaaaa-0000-0000-0000-000000000003";

describe("email-delivery/002_welcome_email.sql", () => {
  let sb: SupabaseDb;
  const welcomes = async () =>
    (
      await sb.db.query<{ recipient: string; audience: string; status: string; dedupe_key: string; payload: Record<string, string> }>(
        `SELECT recipient, audience, status, dedupe_key, payload FROM notification_outbox WHERE event = 'welcome' ORDER BY dedupe_key`
      )
    ).rows;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent
  }, 180_000);

  it("does nothing while the account is unconfirmed", async () => {
    await sb.admin(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${U1}', 'asha@example.com', '{"full_name":"Asha Rao"}')`);
    await sb.admin(`UPDATE auth.users SET encrypted_password = 'x', updated_at = now() WHERE id = '${U1}'`);
    expect(await welcomes()).toHaveLength(0);
  });

  it("queues exactly one customer welcome when the email is first confirmed", async () => {
    await sb.admin(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${U1}'`);
    const rows = await welcomes();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipient: "asha@example.com", audience: "customer", status: "pending", dedupe_key: `welcome:${U1}` });
    expect(rows[0].payload.customer_name).toBe("Asha Rao");
  });

  it("never sends a second welcome: later updates, re-confirmation and cleared/re-set timestamps are all ignored", async () => {
    await sb.admin(`UPDATE auth.users SET updated_at = now(), raw_user_meta_data = '{"full_name":"Asha R"}' WHERE id = '${U1}'`);
    await sb.admin(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${U1}'`);
    await sb.admin(`UPDATE auth.users SET email_confirmed_at = NULL WHERE id = '${U1}'`);
    await sb.admin(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${U1}'`); // the unique dedupe_key blocks this one
    expect(await welcomes()).toHaveLength(1);
  });

  it("queues one welcome for a user created already confirmed (OAuth / confirmations off)", async () => {
    await sb.admin(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${U2}', 'ravi@example.com', now())`);
    const rows = (await welcomes()).filter((r) => r.dedupe_key === `welcome:${U2}`);
    expect(rows).toHaveLength(1);
    expect(rows[0].payload.customer_name).toBe("");
  });

  it("does not block confirmation when the notification path fails", async () => {
    await sb.admin(`INSERT INTO auth.users (id, email) VALUES ('${U3}', 'broken@example.com')`);
    await sb.admin(`ALTER TABLE notification_outbox RENAME TO notification_outbox_tmp`);
    try {
      await sb.admin(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = '${U3}'`);
      const r = await sb.db.query<{ email_confirmed_at: string | null }>(`SELECT email_confirmed_at FROM auth.users WHERE id = '${U3}'`);
      expect(r.rows[0].email_confirmed_at).not.toBeNull();
    } finally {
      await sb.admin(`ALTER TABLE notification_outbox_tmp RENAME TO notification_outbox`);
    }
  });

  it("is not executable by client roles", async () => {
    const { rows } = await sb.db.query<{ grantee: string }>(
      `SELECT DISTINCT grantee FROM information_schema.routine_privileges
       WHERE routine_name = 'notify_welcome_fn' AND privilege_type = 'EXECUTE' AND grantee IN ('anon', 'authenticated', 'PUBLIC')`
    );
    expect(rows).toEqual([]);
  });
});
