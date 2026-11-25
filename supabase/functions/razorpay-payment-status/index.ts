// Deno Edge Function: razorpay-payment-status. Logic lives in ../_shared/razorpay.ts (handlePaymentStatus,
// reconcileRazorpayOrder), which is what src/test/razorpay/reconcile.test.ts tests.
//
// Called by the signed-in customer's browser (src/lib/razorpay.ts) when the payment window reported success
// but the immediate verification could not confirm it yet (a delayed payment), and from My Orders. It asks
// Razorpay directly, server-side with the API key, what happened to the order's payments, and records the
// result: captured -> paid (amount re-checked in the database), every attempt failed -> failed. It works
// WITHOUT the webhook. The browser only sends the order id; it can never make an order paid itself.
//
// Deploy: supabase functions deploy razorpay-payment-status   (JWT verification stays ON: the order must be
//   the caller's own.)
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import {
  CORS_HEADERS,
  createRazorpayApi,
  handlePaymentStatus,
  makeReconciler,
  resolveRazorpayConfig,
  toResponse,
  type PayableOrder,
  type RpcCall,
} from "../_shared/razorpay.ts";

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

  const rpc: RpcCall = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };

  try {
    const result = await handlePaymentStatus(await req.json().catch(() => null), userId, {
      loadOrder: async (orderId) => {
        const { data, error } = await supabase
          .from("orders")
          .select("id, user_id, order_number, total_amount, payment_method, payment_status, order_status, razorpay_order_id, payment_mode, customer_name, customer_email, customer_phone")
          .eq("id", orderId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as PayableOrder | null) ?? null;
      },
      reconcile: makeReconciler(createRazorpayApi(config.keyId, config.keySecret), rpc),
    });
    return toResponse(result);
  } catch (e) {
    console.error("razorpay-payment-status failed", (e as Error).message);
    // Could not reach Razorpay or the database: say "pending", never "failed" - the customer may have paid.
    return toResponse({ status: 200, body: { status: "pending" } });
  }
});
