// Deno Edge Function: razorpay-webhook. Thin entry point (R-L4): wiring in ../_shared/razorpay_entry.ts
// (makeWebhookHandler), logic in ../_shared/razorpay.ts (handleWebhook).
//
// Razorpay calls this for payment.captured, order.paid, payment.failed, refund.processed and refund.failed, even when
// the customer closed the tab. Setup: docs/deployment/RAZORPAY_WEBHOOK_SETUP.md.
//
// Deploy: supabase functions deploy razorpay-webhook --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: Razorpay authenticates with the x-razorpay-signature HMAC, not a Supabase JWT.
//   Without it the gateway answers 401, Razorpay retries for ~24h and then DISABLES the webhook.)
// Requires supabase/sql/phase-10/001 and 006 (refund events).
// Secrets: RAZORPAY_WEBHOOK_SECRET (the secret typed into the Razorpay Dashboard webhook form - NOT the API key
// secret). Until it is set the function answers 503 webhook_disabled without reading the body.

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makeWebhookHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makeWebhookHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
