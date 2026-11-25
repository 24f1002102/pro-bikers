// Deno Edge Function: razorpay-verify-payment. Logic lives in ../_shared/razorpay.ts (handleVerifyPayment).
//
// Called by the browser from checkout.js's success handler with {razorpay_order_id, razorpay_payment_id,
// razorpay_signature}. Verifies the signature with the key secret, re-fetches the payment from Razorpay for
// the real amount/status, and only then calls razorpay_mark_paid() (which re-checks the amount against the
// order total). This is the fast path; razorpay-webhook is the source of truth if the browser never calls.
//
// Deploy: supabase functions deploy razorpay-verify-payment   (JWT verification stays ON)
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { CORS_HEADERS, createRazorpayApi, resolveRazorpayConfig, handleVerifyPayment, toPaise, toResponse, type MarkPaidResult } from "../_shared/razorpay.ts";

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
  const { keyId, keySecret } = config;
  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  try {
    const result = await handleVerifyPayment(await req.json().catch(() => null), {
      keySecret,
      api: createRazorpayApi(keyId, keySecret),
      // Never capture an authorization for a different amount than our order total.
      expectedPaise: async (razorpayOrderId) => {
        const { data, error } = await supabase.from("orders").select("total_amount").eq("razorpay_order_id", razorpayOrderId).maybeSingle();
        if (error) throw new Error(error.message);
        return data ? toPaise((data as { total_amount: number }).total_amount) : null;
      },
      markPaid: async (razorpayOrderId, paymentId, amountPaise, source) => {
        const { data, error } = await supabase.rpc("razorpay_mark_paid", {
          p_razorpay_order_id: razorpayOrderId,
          p_razorpay_payment_id: paymentId,
          p_amount_paise: amountPaise,
          p_source: source,
        });
        if (error) throw new Error(error.message);
        return data as MarkPaidResult;
      },
    });
    return toResponse(result);
  } catch (e) {
    console.error("razorpay-verify-payment failed", (e as Error).message);
    // The customer may well have paid; the webhook will reconcile. Tell the browser "pending", not "failed".
    return toResponse({ status: 202, body: { status: "pending" } });
  }
});
