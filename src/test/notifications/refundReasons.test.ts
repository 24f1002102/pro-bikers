// @vitest-environment node
/**
 * ORCH review 1, D-4 (S1 request): payment_refund_required with refund_reason 'refund_failed' (phase-10, a Razorpay
 * refund that failed) must tell the store plainly that the customer has NOT been refunded. Payload keys unchanged.
 */
import { describe, it, expect } from "vitest";
import { renderEmail, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";

const row = (payload: Record<string, unknown>): NotificationRow => ({
  id: "11111111-1111-1111-1111-111111111111",
  event: "payment_refund_required",
  audience: "store",
  recipient: "store@example.com",
  subject_ref: "22222222-2222-2222-2222-222222222222",
  payload,
  dedupe_key: "test:refund_failed",
  status: "sending",
  attempts: 1,
  next_attempt_at: "2026-11-26T00:00:00Z",
  last_error: null,
  provider_id: null,
  created_at: "2026-11-26T00:00:00Z",
  sent_at: null,
});

const PAYLOAD = {
  store_name: "Pro Bikers",
  order_number: "PB-261126-00007",
  customer_name: "Asha Rao",
  total_amount: 2999,
  payment_method: "razorpay",
  razorpay_payment_id: "pay_RefundFail1",
  payment_mode: "test",
};

describe("payment_refund_required: refund_failed reason (D-4)", () => {
  it("explains that the refund failed and the customer was not refunded", () => {
    const email = renderEmail(row({ ...PAYLOAD, refund_reason: "refund_failed" }));
    expect(email.subject).toBe("[TEST - no real money] Refund needed: order PB-261126-00007");
    for (const body of [email.text, email.html]) {
      expect(body).toContain("A refund failed - the customer has NOT been refunded; refund again");
      expect(body).toContain("pay_RefundFail1");
      expect(body).not.toContain(">refund_failed<");
    }
    expect(email.text).not.toMatch(/Reason:?\s*refund_failed/);
  });

  it("the existing reasons are unchanged and an unknown reason still falls back to the raw code", () => {
    expect(renderEmail(row({ ...PAYLOAD, refund_reason: "amount_mismatch" })).text).toContain("did not match the order total");
    expect(renderEmail(row({ ...PAYLOAD, refund_reason: "paid_after_cancellation" })).text).toContain("Payment arrived after the order had been cancelled");
    expect(renderEmail(row({ ...PAYLOAD, refund_reason: "something_new" })).text).toContain("something_new");
  });
});
