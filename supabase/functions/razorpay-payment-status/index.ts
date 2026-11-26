// Deno Edge Function: razorpay-payment-status. Thin entry point (R-L4): wiring in ../_shared/razorpay_entry.ts
// (makePaymentStatusHandler), logic in ../_shared/razorpay.ts (handlePaymentStatus, reconcileRazorpayOrder).
//
// Called by the signed-in customer's browser after a delayed payment and from My Orders. Asks Razorpay directly,
// server-side with the API key, what happened to the order's payments and records the result. The browser only sends
// the order id. R-L6: at most 20 Razorpay lookups per user per 5 min (razorpay_rate_limit_hit, phase-10/007); over the
// limit the answer comes from our database only. The limiter fails open if 007 is not applied.
//
// Deploy: supabase functions deploy razorpay-payment-status   (JWT verification stays ON)
// Requires supabase/sql/phase-10/004 (and 007 for the rate limit).
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makePaymentStatusHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makePaymentStatusHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
