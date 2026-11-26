// Deno Edge Function: razorpay-refund. Thin entry point (R-L4): wiring in ../_shared/razorpay_entry.ts
// (makeRefundHandler), logic in ../_shared/razorpay.ts (handleRefund).
//
// Called by an ADMIN from the admin Orders panel with {order_id, payment_id?, reason?}. The admin role is checked here
// against user_roles with service_role. Refunds made elsewhere (Razorpay Dashboard) are synced first
// (razorpay_sync_refunds, phase-10/006); then only the remaining amount of one captured payment is refunded through the
// Razorpay Refunds API and recorded with razorpay_record_refund. The amount always comes from Razorpay.
//
// Deploy: supabase functions deploy razorpay-refund   (JWT verification stays ON)
// Requires supabase/sql/phase-10/004 and 006.
// Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, optional RAZORPAY_MODE (test|live, default test).

// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { makeRefundHandler, type CreateClientFn } from "../_shared/razorpay_entry.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

Deno.serve(makeRefundHandler({ env: (key) => Deno.env.get(key), createClient: createClient as unknown as CreateClientFn }));
