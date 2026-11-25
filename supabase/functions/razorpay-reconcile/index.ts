// Deno Edge Function: razorpay-reconcile. Logic lives in ../_shared/razorpay.ts (reconcileBatch,
// reconcileRazorpayOrder), which is what src/test/razorpay/reconcile.test.ts tests.
//
// The webhook-free safety net for delayed and abandoned payments. On a schedule
// (supabase/sql/phase-10/003_reconcile_schedule.sql, NOT applied), it asks Razorpay - server-side, with the
// API key - about every online order whose payment is still pending/failed and that has a Razorpay order
// (created in the last 7 days, cancelled ones included so a late payment is still caught and flagged for a
// refund). Captured -> paid; every attempt failed -> failed; nothing else changes. It also re-scans online orders
// paid in the last 48 h for a SECOND captured payment (a double charge) and flags it for a refund (phase-10/004).
//
// Deploy: supabase functions deploy razorpay-reconcile --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: the cron job authenticates with CRON_SECRET, not a Supabase JWT. Every
//   request without the right bearer secret is rejected with 401.)
// Secrets: CRON_SECRET (already set for send-notifications), RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET,
//   optional RAZORPAY_MODE.
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import {
  createRazorpayApi,
  makeReconciler,
  reconcileBatch,
  resolveRazorpayConfig,
  rpcMarkPaid,
  scanPaidOrderForExtraPayments,
  toResponse,
  type PaidOrder,
  type RpcCall,
  type UnsettledOrder,
} from "../_shared/razorpay.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

const BATCH_SIZE = 50;
const PACE_MS = 300;
const LOOKBACK_DAYS = 7;
/** Paid orders are re-scanned for a second captured payment for this long (M3; needs phase-10/004). */
const PAID_SCAN_HOURS = 48;

/** Constant-time string comparison for the bearer secret. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || !safeEqual(req.headers.get("Authorization") ?? "", `Bearer ${cronSecret}`)) {
    return toResponse({ status: 401, body: { error: "unauthorized" } }, false);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return toResponse({ status: 500, body: { error: "missing_configuration" } }, false);
  const config = resolveRazorpayConfig((key) => Deno.env.get(key));
  if (!config.ok) {
    console.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
    return toResponse({ status: 500, body: { error: "payments_not_configured" } }, false);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const rpc: RpcCall = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };

  const api = createRazorpayApi(config.keyId, config.keySecret);
  try {
    const summary = await reconcileBatch(BATCH_SIZE, {
      listUnsettled: async (limit) => {
        const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600 * 1000).toISOString();
        const { data, error } = await supabase
          .from("orders")
          .select("id, razorpay_order_id, total_amount")
          .eq("payment_method", "razorpay")
          .in("payment_status", ["pending", "failed"])
          .not("razorpay_order_id", "is", null)
          .gte("created_at", since)
          .order("created_at", { ascending: false }) // newest first: a fresh delayed payment is never starved
          .limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []) as UnsettledOrder[];
      },
      reconcile: makeReconciler(api, rpc),
      listRecentlyPaid: async (limit) => {
        const since = new Date(Date.now() - PAID_SCAN_HOURS * 3600 * 1000).toISOString();
        const { data, error } = await supabase
          .from("orders")
          .select("id, razorpay_order_id, razorpay_payment_id")
          .eq("payment_method", "razorpay")
          .eq("payment_status", "paid")
          .not("razorpay_order_id", "is", null)
          .gte("paid_at", since)
          .order("paid_at", { ascending: false })
          .limit(limit);
        if (error) throw new Error(error.message);
        return (data ?? []) as PaidOrder[];
      },
      scanPaid: (order) => scanPaidOrderForExtraPayments(order, { api, markPaid: rpcMarkPaid(rpc) }),
      paceMs: PACE_MS,
      log: (msg, extra) => console.error(msg, JSON.stringify(extra ?? {})),
    });
    console.log(JSON.stringify({ evt: "razorpay_reconcile", ...summary }));
    return toResponse({ status: 200, body: summary }, false);
  } catch (e) {
    console.error("razorpay-reconcile failed", (e as Error).message);
    return toResponse({ status: 500, body: { error: "reconcile_failed" } }, false);
  }
});
