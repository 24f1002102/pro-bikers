// Deno Edge Function: razorpay-webhook. Logic lives in ../_shared/razorpay.ts (handleWebhook).
//
// The source of truth for online payments: Razorpay calls this for payment.captured, order.paid and
// payment.failed, even when the customer closed the tab before the browser could call verify.
//
// Deploy: supabase functions deploy razorpay-webhook --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: Razorpay authenticates with the x-razorpay-signature HMAC, not a Supabase
//   JWT. Without it the gateway answers 401, Razorpay retries for ~24h and then DISABLES the webhook.)
// Secrets: RAZORPAY_WEBHOOK_SECRET (the secret typed into the Razorpay Dashboard webhook form - NOT the API
// key secret).
//
// Register the webhook in the Razorpay Dashboard only AFTER this function is deployed and the secret is set.
// Tick exactly: payment.captured, order.paid, payment.failed (HANDLED_WEBHOOK_EVENTS).
//
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { handleWebhook, toResponse, type MarkPaidResult } from "../_shared/razorpay.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return toResponse({ status: 405, body: { error: "method_not_allowed" } }, false);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET")?.trim();
  // DISABLED until the owner sets its OWN secret (never the API key secret). Without it no request can be
  // verified, so none is processed: answered before the body is even read. Signature verification is never
  // skipped or weakened. Checkout still works without the webhook: razorpay-verify-payment,
  // razorpay-payment-status and razorpay-reconcile confirm payments server-side with the API key.
  if (!webhookSecret) {
    console.warn(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "RAZORPAY_WEBHOOK_SECRET not set" }));
    return toResponse({ status: 503, body: { error: "webhook_disabled" } }, false);
  }
  if (webhookSecret === Deno.env.get("RAZORPAY_KEY_SECRET")?.trim()) {
    // The webhook secret must be a separate value typed into the Razorpay Dashboard, never the API key secret.
    console.error(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "webhook secret equals the API key secret" }));
    return toResponse({ status: 503, body: { error: "webhook_disabled" } }, false);
  }
  if (!supabaseUrl || !serviceRoleKey) {
    return toResponse({ status: 500, body: { error: "webhook_not_configured" } }, false);
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  // RAW body: the signature is over these exact bytes. Parse only after verifying.
  const rawBody = await req.text();
  try {
    const result = await handleWebhook(rawBody, req.headers.get("x-razorpay-signature") ?? "", req.headers.get("x-razorpay-event-id"), {
      webhookSecret,
      log: (msg, extra) => console.error(msg, JSON.stringify(extra ?? {})),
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
      markFailed: async (razorpayOrderId, paymentId, reason) => {
        const { data, error } = await supabase.rpc("razorpay_mark_failed", {
          p_razorpay_order_id: razorpayOrderId,
          p_razorpay_payment_id: paymentId,
          p_reason: reason,
        });
        if (error) throw new Error(error.message);
        return data as { result: string };
      },
      recordEvent: async (eventId, eventType, payload) => {
        const { data, error } = await supabase.rpc("razorpay_record_webhook_event", {
          p_event_id: eventId,
          p_event_type: eventType,
          p_payload: payload,
        });
        if (error) throw new Error(error.message);
        return data === true;
      },
    });
    return toResponse(result, false);
  } catch (e) {
    // A database error we expect to recover from: non-2xx so Razorpay retries (the RPCs are idempotent).
    console.error("razorpay-webhook failed", (e as Error).message);
    return toResponse({ status: 500, body: { error: "temporary_failure" } }, false);
  }
});
