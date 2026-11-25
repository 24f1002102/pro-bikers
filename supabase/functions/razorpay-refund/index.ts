// Deno Edge Function: razorpay-refund. Logic lives in ../_shared/razorpay.ts (handleRefund), which is what
// src/test/razorpay/refund.test.ts tests.
//
// Called by an ADMIN from the admin Orders panel with {order_id, payment_id?, reason?}. Refunds one captured
// payment through the Razorpay Refunds API (server-side, with the API key) and, only after Razorpay accepted it,
// records it with razorpay_record_refund() (phase-10/004). That is the ONLY way an online order becomes
// 'refunded'; admin_set_payment_status refuses online orders. The caller's admin role is checked here against
// user_roles with service_role - the browser's word is never trusted, and the amount always comes from Razorpay.
//
// Deploy: supabase functions deploy razorpay-refund   (JWT verification stays ON)
// Requires supabase/sql/phase-10/004_payment_hardening.sql.
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { CORS_HEADERS, createRazorpayApi, handleRefund, resolveRazorpayConfig, toResponse, type RecordRefundResult, type RefundableOrder } from "../_shared/razorpay.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return toResponse({ status: 405, body: { error: "method_not_allowed" } });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return toResponse({ status: 500, body: { error: "payments_not_configured" } });
  const config = resolveRazorpayConfig((key) => Deno.env.get(key));
  if (!config.ok) {
    console.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
    return toResponse({ status: 500, body: { error: "payments_not_configured" } });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData } = await supabase.auth.getUser(token);
  const userId = userData?.user?.id ?? null;

  try {
    const result = await handleRefund(await req.json().catch(() => null), userId, {
      isAdmin: async (uid) => {
        const { data, error } = await supabase.from("user_roles").select("user_id").eq("user_id", uid).eq("role", "admin").maybeSingle();
        if (error) throw new Error(error.message);
        return !!data;
      },
      loadOrder: async (orderId) => {
        const { data, error } = await supabase
          .from("orders")
          .select("id, user_id, order_number, total_amount, payment_method, payment_status, order_status, razorpay_order_id, razorpay_payment_id, payment_mode, customer_name, customer_email, customer_phone")
          .eq("id", orderId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as RefundableOrder | null) ?? null;
      },
      api: createRazorpayApi(config.keyId, config.keySecret),
      recordRefund: async (r) => {
        const { data, error } = await supabase.rpc("razorpay_record_refund", {
          p_order_id: r.orderId,
          p_payment_id: r.paymentId,
          p_refund_id: r.refundId,
          p_amount_paise: r.amountPaise,
          p_status: r.status,
          p_actor: r.actor,
          p_reason: r.reason,
        });
        if (error) throw new Error(error.message);
        return data as RecordRefundResult;
      },
      log: (msg, extra) => console.error(msg, JSON.stringify(extra ?? {})),
    });
    return toResponse(result);
  } catch (e) {
    // Razorpay refused (e.g. already fully refunded) or a lookup failed before any refund was requested.
    const message = (e as Error).message ?? "";
    console.error("razorpay-refund failed", message);
    return toResponse({ status: 502, body: { error: "refund_failed", detail: message.slice(0, 200) } });
  }
});
