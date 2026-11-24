// @vitest-environment node
/**
 * supabase/sql/email-delivery/001_delivery_status.sql, applied on top of the Phase 5 outbox in PGlite.
 * Checks: idempotent re-apply, status updates matched by provider_id, forward-only state, duplicate webhook
 * replay, input validation, and that NO client role can execute or read anything it adds.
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
const FILE = "supabase/sql/email-delivery/001_delivery_status.sql";

describe("email-delivery/001_delivery_status.sql", () => {
  let sb: SupabaseDb;
  const row = async (providerId: string) =>
    (await sb.db.query<{ delivery_status: string | null; delivery_detail: string | null }>(
      `SELECT delivery_status, delivery_detail FROM notification_outbox WHERE provider_id = $1`, [providerId])).rows[0];
  const record = async (svix: string | null, provider: string | null, status: string, detail: string | null = null) =>
    (await sb.db.query<{ r: string }>(`SELECT record_email_event($1, $2, $3, $4) AS r`, [svix, provider, status, detail])).rows[0].r;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent: a second apply must not error
    await sb.admin(`
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, provider_id)
      VALUES ('order_placed', 'a@example.com', 'customer', '{}', 'k1', 'sent', 'prov-1'),
             ('order_placed', 'b@example.com', 'customer', '{}', 'k2', 'sent', 'prov-2');
    `);
  }, 180_000);

  it("records delivery against the matching outbox row only", async () => {
    expect(await record("svix-1", "prov-1", "sent")).toBe("updated");
    expect(await record("svix-2", "prov-1", "delivered")).toBe("updated");
    expect((await row("prov-1")).delivery_status).toBe("delivered");
    expect((await row("prov-2")).delivery_status).toBeNull();
  });

  it("never moves a delivery state backwards (a late 'sent' cannot overwrite 'delivered')", async () => {
    expect(await record("svix-3", "prov-1", "sent")).toBe("no_change");
    expect((await row("prov-1")).delivery_status).toBe("delivered");
  });

  it("applies a replayed webhook (same svix id) at most once", async () => {
    expect(await record("svix-2", "prov-1", "bounced")).toBe("duplicate");
    expect((await row("prov-1")).delivery_status).toBe("delivered");
  });

  it("stores bounded failure detail", async () => {
    expect(await record("svix-4", "prov-2", "bounced", "Permanent / General " + "x".repeat(500))).toBe("updated");
    const r = await row("prov-2");
    expect(r.delivery_status).toBe("bounced");
    expect(r.delivery_detail!.length).toBeLessThanOrEqual(300);
  });

  it("acknowledges an unknown provider id without error", async () => {
    expect(await record("svix-5", "prov-unknown", "delivered")).toBe("no_change");
  });

  it("rejects missing ids and unknown statuses", async () => {
    await expect(record(null, "prov-1", "delivered")).rejects.toThrow(/invalid_event/);
    await expect(record("svix-6", "", "delivered")).rejects.toThrow(/invalid_event/);
    await expect(record("svix-7", "prov-1", "opened")).rejects.toThrow(/invalid_status/);
  });

  it("is not callable by anon or authenticated, and the new table is unreadable to them", async () => {
    const who = [
      { role: "anon" as const },
      { role: "authenticated" as const, sub: "11111111-1111-1111-1111-111111111111", email: "x@example.com" },
    ];
    for (const w of who) {
      await expect(sb.as(w, `SELECT record_email_event('s', 'prov-1', 'delivered', NULL)`)).rejects.toThrow(/permission denied/i);
      await expect(sb.as(w, `SELECT * FROM email_webhook_events`)).rejects.toThrow(/permission denied/i);
    }
  });

  it("grants record_email_event to service_role only", async () => {
    const { rows } = await sb.db.query<{ grantee: string }>(
      `SELECT DISTINCT grantee FROM information_schema.routine_privileges
       WHERE routine_name = 'record_email_event' AND privilege_type = 'EXECUTE' AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')`);
    expect(rows.map((r) => r.grantee).sort()).toEqual(["service_role"]);
  });

  it("applies an event that arrived BEFORE the outbox knew its provider id (webhook/complete race)", async () => {
    await sb.admin(`INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status)
                    VALUES ('order_placed', 'c@example.com', 'customer', '{}', 'k3', 'sending')`);
    expect(await record("svix-early-1", "prov-early", "sent")).toBe("no_change");
    expect(await record("svix-early-2", "prov-early", "delivered")).toBe("no_change");
    expect(await record("svix-early-3", "prov-early", "sent")).toBe("no_change");
    await sb.admin(`UPDATE notification_outbox SET status = 'sent', provider_id = 'prov-early' WHERE dedupe_key = 'k3'`);
    expect((await row("prov-early")).delivery_status).toBe("delivered");
  });

  it("purge_email_webhook_events enforces a minimum retention and is service_role only", async () => {
    await expect(sb.db.query(`SELECT purge_email_webhook_events(1)`)).rejects.toThrow(/invalid_retention/);
    await sb.admin(`UPDATE email_webhook_events SET received_at = now() - interval '40 days' WHERE svix_id = 'svix-1'`);
    const r = await sb.db.query<{ n: number }>(`SELECT purge_email_webhook_events(30) AS n`);
    expect(r.rows[0].n).toBe(1);
    await expect(sb.as({ role: "anon" }, `SELECT purge_email_webhook_events(30)`)).rejects.toThrow(/permission denied/i);
    await expect(
      sb.as({ role: "authenticated", sub: "11111111-1111-1111-1111-111111111111" }, `SELECT purge_email_webhook_events(30)`)
    ).rejects.toThrow(/permission denied/i);
  });
});
