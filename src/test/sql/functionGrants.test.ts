// @vitest-environment node
/**
 * Security regression guard (2026-11-18 incident: _release_order_stock was callable by anon).
 * After the full stack is applied, the exact set of public functions that anon and authenticated can EXECUTE
 * must equal this allowlist. A new function is closed by default. To open one, add it here on purpose.
 * Trigger functions are excluded, because Postgres refuses to call them outside a trigger.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb } from "./supabaseDb";

const STACK = [
  ["phase-03/001_order_status.sql", "phase-03/002_order_rpcs.sql", "phase-03/003_create_order_v2.sql"],
  ["phase-04/001_stock_movements.sql", "phase-04/002_stock_triggers.sql", "phase-04/003_admin_adjust_stock.sql"],
  ["phase-06/001_service_status.sql", "phase-06/002_service_rpcs.sql"],
  ["phase-07/001_delivery_columns.sql", "phase-07/002_dispatch_and_status.sql", "phase-07/003_create_order_v3.sql"],
  ["phase-05/001_outbox.sql", "phase-05/002_notification_rpcs.sql", "phase-05/004_notification_events_v2.sql"],
  ["phase-08/001_event_registrations.sql", "phase-08/002_accounting_export.sql"],
];
// Phase 5 v2 (004) adds purge_notification_outbox (service_role only) and several internal _notify*/
// _notification_* helpers; none of them is client-callable, so CLIENT_CALLABLE below is unchanged.

/** Client entry points. Each one authorises its caller in its own body (is_admin() / auth.uid()). */
const CLIENT_CALLABLE = [
  "admin_accounting_export", "admin_adjust_stock", "admin_create_estimate", "admin_event_registrations",
  "admin_retry_notification", "admin_set_dispatch", "admin_set_order_status", "admin_set_payment_status",
  "admin_set_service_status", "admin_set_setting", "cancel_event_registration", "claim_guest_orders",
  "create_order", "create_service_request", "customer_cancel_order", "customer_cancel_service",
  "customer_decide_estimate", "customer_reschedule_service", "get_slot_availability", "is_admin",
  "register_for_event",
].sort();

describe("function EXECUTE grants for client roles", () => {
  let sb: SupabaseDb;
  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map((f) => readSql(`supabase/sql/${f}`)).join("\n;\n"));
  }, 180_000);

  for (const role of ["anon", "authenticated"]) {
    it(`${role} can execute exactly the allowlisted functions`, async () => {
      const { rows } = await sb.db.query<{ proname: string }>(
        `SELECT DISTINCT p.proname FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_type t ON t.oid = p.prorettype
          WHERE n.nspname = 'public' AND t.typname <> 'trigger'
            AND has_function_privilege($1, p.oid, 'EXECUTE')
          ORDER BY 1`, [role]);
      expect(rows.map((r) => r.proname).sort()).toEqual(CLIENT_CALLABLE);
    });
  }

  it("the live hotfix applies cleanly (and repeatedly) on top of the phase files", async () => {
    await sb.admin(readSql("supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql"));
    await sb.admin(readSql("supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql"));
  });

  it("anon calling _release_order_stock is refused (the original exploit)", async () => {
    await expect(sb.as({ role: "anon" }, `SELECT _release_order_stock(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
  });
});
