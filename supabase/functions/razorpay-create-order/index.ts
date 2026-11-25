// Deno Edge Function: razorpay-create-order. Logic lives in ../_shared/razorpay.ts (handleCreateOrder),
// which is what src/test/razorpay/edge.test.ts tests.
//
// Called by the signed-in customer's browser (src/lib/razorpay.ts) right after create_order() returned an
// order with payment_method = 'razorpay'. Creates (once) the Razorpay order for OUR order's server-computed
// total and returns what checkout.js needs. The key SECRET never leaves this function; only the key id does.
//
// Deploy: supabase functions deploy razorpay-create-order
//   (JWT verification stays ON: the caller must be a signed-in customer, and the order must be theirs.)
// Requires supabase/sql/phase-10/004_payment_hardening.sql (payment_mode, online_payments_allowed_for).
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test) (see ../razorpay-webhook/.env.example). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { CORS_HEADERS, createRazorpayApi, makeReconciler, resolveRazorpayConfig, handleCreateOrder, toResponse, type PayableOrder, type RpcCall } from "../_shared/razorpay.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return toResponse({ status: 405, body: { error: "method_not_allowed" } });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return toResponse({ status: 500, body: { error: "payments_not_configured" } });
  }
  // Keys come ONLY from the Function secrets. A live key is refused unless RAZORPAY_MODE=live (see
  // resolveRazorpayConfig). The log line carries an error code, never a key.
  const config = resolveRazorpayConfig((key) => Deno.env.get(key));
  if (!config.ok) {
    console.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
    return toResponse({ status: 500, body: { error: "payments_not_configured" } });
  }
  const { keyId, keySecret, mode } = config;

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData } = await supabase.auth.getUser(token);
  const userId = userData?.user?.id ?? null;

  const rpc: RpcCall = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
  const api = createRazorpayApi(keyId, keySecret);

  try {
    const result = await handleCreateOrder(await req.json().catch(() => null), userId, {
      keyId,
      mode,
      api,
      // Phase 10/004: online payments switched on for this user (test mode: admins / payment_testers only)?
      isAllowed: async (uid) => (await rpc("online_payments_allowed_for", { p_user: uid })) === true,
      // Before reopening checkout for an order that already has a Razorpay order, ask Razorpay whether it was
      // paid in the meantime (a delayed payment): a retry must never charge the customer twice.
      reconcile: makeReconciler(api, rpc),
      loadOrder: async (orderId) => {
        const { data, error } = await supabase
          .from("orders")
          .select("id, user_id, order_number, total_amount, payment_method, payment_status, order_status, razorpay_order_id, payment_mode, customer_name, customer_email, customer_phone")
          .eq("id", orderId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as PayableOrder | null) ?? null;
      },
      attach: async (orderId, razorpayOrderId) => {
        const { data, error } = await supabase.rpc("razorpay_attach_order", { p_order_id: orderId, p_razorpay_order_id: razorpayOrderId });
        if (error) throw new Error(error.message);
        return (data as { razorpay_order_id: string }).razorpay_order_id;
      },
    });
    return toResponse(result);
  } catch (e) {
    console.error("razorpay-create-order failed", (e as Error).message);
    return toResponse({ status: 502, body: { error: "payment_setup_failed" } });
  }
});
