// Deno Edge Function: razorpay-create-order. Thin entry point (sprint 2026-11-26, R-L4): the wiring is in
// ../_shared/razorpay_entry.ts (makeCreateOrderHandler, tested in src/test/razorpay/entry.test.ts) and the logic in
// ../_shared/razorpay.ts (handleCreateOrder, tested in src/test/razorpay/edge.test.ts and sprintFixes.test.ts).
//
// Called by the signed-in customer's browser (src/lib/razorpay.ts) right after create_order() returned an order with
// payment_method = 'razorpay'. Creates (once) the Razorpay order for OUR order's server-computed total and returns what
// checkout.js needs, including checkout_timeout_seconds. Refuses 'order_expiring' in the last 30 min before the order
// auto-expires (R-M1). The key SECRET never leaves this function; only the key id does.
//
// Deploy: supabase functions deploy razorpay-create-order   (JWT verification stays ON)
// Requires supabase/sql/phase-10/004 and 005 (razorpay_begin_checkout).
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makeCreateOrderHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makeCreateOrderHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
