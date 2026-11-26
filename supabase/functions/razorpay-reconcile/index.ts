// Deno Edge Function: razorpay-reconcile. Thin entry point (R-L4): wiring in ../_shared/razorpay_entry.ts
// (makeReconcileHandler), logic in ../_shared/razorpay.ts (reconcileBatch, reconcileRazorpayOrder, scanPaidOrder).
//
// The webhook-free safety net, scheduled every 10 min by supabase/sql/phase-10/003_reconcile_schedule.sql:
//   - unsettled online orders (pending/failed, last 7 days, cancelled included): captured -> paid; all failed -> failed;
//   - paid online orders (paid in the last 48 h, or cancelled/returned within 60 days): a second captured payment is
//     flagged for a refund (M3), and refunds made in the Razorpay Dashboard are synced (R-M2, phase-10/006).
// Also answers the owner's read-only key-check probe (OD-2, docs/deployment/RAZORPAY_TEST_KEY_CHECK.md):
//   header x-probe-auth: <CRON_SECRET> (no Authorization header) + body {"probe":"config"|"api"} -> mode only, never a
//   key; nothing is created or changed, the database is not touched.
//
// Deploy: supabase functions deploy razorpay-reconcile --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: the cron job authenticates with CRON_SECRET, not a Supabase JWT. Every request
//   without the right bearer secret is rejected with 401.)
// Requires supabase/sql/phase-10/004 and 006.
// Secrets: CRON_SECRET, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE.

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makeReconcileHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makeReconcileHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
