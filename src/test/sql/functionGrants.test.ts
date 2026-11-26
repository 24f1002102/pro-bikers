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
  // Phase 9 (Slice S). phase-09/003_schedule.sql is owner-applied only (no pg_cron in PGlite) and is
  // excluded here, same as phase-05/003_schedule.sql.
  [
    "phase-09/001_helpers_and_settings.sql",
    "phase-09/002_notification_relay.sql",
    "phase-09/004_orders.sql",
    "phase-09/005_service_requests.sql",
    "phase-09/006_reviews_and_rls.sql",
    "phase-09/007_trigger_grants.sql",
    "phase-09/008_notification_claim.sql",
  ],
  // Email delivery (live since 2026-11-24) plus 004 (audit remediation). 005 is a pg_cron schedule (not in PGlite).
  [
    "email-delivery/001_delivery_status.sql",
    "email-delivery/002_welcome_email.sql",
    "email-delivery/003_outbox_hold.sql",
    "email-delivery/004_audit_remediation.sql",
  ],
  // Phase 10 (Razorpay), applied AFTER the live email-delivery stack. Its four razorpay_* functions are
  // service_role only, so CLIENT_CALLABLE is unchanged by 001.
  ["phase-10/001_razorpay_payments.sql"],
  // Phase 10/002 adds only trigger functions. 004 (audit hardening) adds exactly one client entry point,
  // online_payments_status() (it only reports whether the CALLER may pay online); everything else it adds is
  // service_role only or internal.
  ["phase-10/002_payment_safeguards.sql", "phase-10/004_payment_hardening.sql"],
  // Phase 10/005-007 (sprint 2026-11-26, S1, proposed; ORCH review 1 D-3), applied before phase 11 in the owner's
  // order. razorpay_begin_checkout, razorpay_sync_refunds and razorpay_rate_limit_hit are service_role only, so
  // CLIENT_CALLABLE is unchanged.
  ["phase-10/005_late_payment_guard.sql", "phase-10/006_refund_sync.sql", "phase-10/007_status_rate_limit.sql"],
  // Phase 11 (sprint 2026-11-26, proposed): eight internal _notification_* helpers, none client-callable;
  // admin_retry_notification keeps its existing grant. CLIENT_CALLABLE is unchanged.
  ["phase-11/001_guest_email_hardening.sql", "phase-11/002_release_review_payments.sql"],
];
// Phase 5 v2 (004) adds purge_notification_outbox (service_role only) and several internal _notify*/
// _notification_* helpers; none of them is client-callable, so CLIENT_CALLABLE below is unchanged.
// Phase 9 adds no new client-callable function to CLIENT_CALLABLE either: its only new function
// granted to a client role is auth_confirmed_email(), and it is granted to `authenticated` ONLY (not
// `anon`), per the contract - so it cannot be folded into one allowlist both roles are checked
// against. See the two tests below ("...plus auth_confirmed_email" and the explicit grant check).

/** Client entry points. Each one authorises its caller in its own body (is_admin() / auth.uid()). */
const CLIENT_CALLABLE = [
  "admin_accounting_export", "admin_adjust_stock", "admin_create_estimate", "admin_event_registrations",
  "admin_retry_notification", "admin_set_dispatch", "admin_set_order_status", "admin_set_payment_status",
  "admin_set_service_status", "admin_set_setting", "cancel_event_registration", "claim_guest_orders",
  "create_order", "create_service_request", "customer_cancel_order", "customer_cancel_service",
  "customer_decide_estimate", "customer_reschedule_service", "get_slot_availability", "is_admin",
  "online_payments_status", "register_for_event",
].sort();

/** Granted to `authenticated` only (never anon); each checks is_admin() in its body (email-delivery/004). */
const AUTHENTICATED_ONLY = ["admin_hold_notification", "admin_list_held_notifications", "admin_test_mode_customer_sends", "auth_confirmed_email"];

describe("function EXECUTE grants for client roles", () => {
  let sb: SupabaseDb;
  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map((f) => readSql(`supabase/sql/${f}`)).join("\n;\n"));
  }, 180_000);

  for (const role of ["anon", "authenticated"]) {
    // Phase 9: auth_confirmed_email() is granted to authenticated only, so authenticated's allowlist
    // is CLIENT_CALLABLE plus that one name; anon's is unchanged.
    const expected = role === "authenticated" ? [...CLIENT_CALLABLE, ...AUTHENTICATED_ONLY].sort() : CLIENT_CALLABLE;
    it(`${role} can execute exactly the allowlisted functions${role === "authenticated" ? " (plus the authenticated-only admin functions)" : ""}`, async () => {
      const { rows } = await sb.db.query<{ proname: string }>(
        `SELECT DISTINCT p.proname FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_type t ON t.oid = p.prorettype
          WHERE n.nspname = 'public' AND t.typname <> 'trigger'
            AND has_function_privilege($1, p.oid, 'EXECUTE')
          ORDER BY 1`, [role]);
      expect(rows.map((r) => r.proname).sort()).toEqual(expected);
    });
  }

  it("auth_confirmed_email is authenticated-only: anon has no EXECUTE, authenticated does", async () => {
    const { rows: anonRows } = await sb.db.query<{ ok: boolean }>(
      `SELECT has_function_privilege('anon', 'auth_confirmed_email()', 'EXECUTE') AS ok`
    );
    expect(anonRows[0].ok).toBe(false);
    const { rows: authRows } = await sb.db.query<{ ok: boolean }>(
      `SELECT has_function_privilege('authenticated', 'auth_confirmed_email()', 'EXECUTE') AS ok`
    );
    expect(authRows[0].ok).toBe(true);
  });

  it("the live hotfix applies cleanly (and repeatedly) on top of the phase files", async () => {
    await sb.admin(readSql("supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql"));
    await sb.admin(readSql("supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql"));
  });

  it("anon calling _release_order_stock is refused (the original exploit)", async () => {
    await expect(sb.as({ role: "anon" }, `SELECT _release_order_stock(gen_random_uuid())`)).rejects.toThrow(/permission denied/);
  });
});
