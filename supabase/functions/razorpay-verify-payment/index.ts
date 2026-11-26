// Deno Edge Function: razorpay-verify-payment. Thin entry point (R-L4): wiring in ../_shared/razorpay_entry.ts
// (makeVerifyPaymentHandler), logic in ../_shared/razorpay.ts (handleVerifyPayment).
//
// Called by the browser from checkout.js's success handler with {razorpay_order_id, razorpay_payment_id,
// razorpay_signature}. Verifies the signature with the key secret, re-fetches the payment from Razorpay for the real
// amount/status, and only then calls razorpay_mark_paid() (which re-checks the amount against the order total).
//
// Deploy: supabase functions deploy razorpay-verify-payment   (JWT verification stays ON)
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makeVerifyPaymentHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makeVerifyPaymentHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
