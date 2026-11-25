// @vitest-environment node
/**
 * Phase 10/002 payment emails in supabase/functions/send-notifications/templates.ts: payment_received,
 * payment_refunded, payment_refund_required, and the online-order wording of order_placed.
 */
import { describe, it, expect } from "vitest";
import { renderEmail, KNOWN_EVENTS, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";

const BASE: Omit<NotificationRow, "event" | "payload" | "audience"> = {
  id: "11111111-1111-1111-1111-111111111111",
  recipient: "customer@example.com",
  subject_ref: "22222222-2222-2222-2222-222222222222",
  dedupe_key: "test:payment",
  status: "sending",
  attempts: 1,
  next_attempt_at: "2026-11-25T00:00:00Z",
  last_error: null,
  provider_id: null,
  created_at: "2026-11-25T00:00:00Z",
  sent_at: null,
};
const row = (event: string, audience: "customer" | "store", payload: Record<string, unknown>): NotificationRow => ({
  ...BASE,
  event,
  audience,
  payload,
});

const ONLINE = {
  store_name: "Pro Bikers",
  order_number: "PB-261125-00001",
  customer_name: "Asha Rao",
  items: [{ name: "Road Helmet", quantity: 1, line_total: 2999 }],
  total_amount: 2999,
  payment_method: "razorpay",
  delivery_preference: "delivery",
  placed_at: "2026-11-25T10:15:00Z",
  has_account: true,
  razorpay_payment_id: "pay_TestAbc123",
  paid_at: "2026-11-25T10:16:00Z",
  order_cancelled: false,
};
const SITE = { siteUrl: "https://shop.example.com" };

describe("payment emails", () => {
  it("are all known events", () => {
    for (const e of ["payment_received", "payment_refunded", "payment_refund_required"]) expect(KNOWN_EVENTS).toContain(e);
  });

  it("payment_received (customer) confirms the amount and payment reference and links to the dashboard", () => {
    const email = renderEmail(row("payment_received", "customer", ONLINE), SITE);
    expect(email.subject).toBe("Payment received for order PB-261125-00001");
    expect(email.html).toContain("pay_TestAbc123");
    expect(email.html).toContain("2,999");
    expect(email.html).toContain("https://shop.example.com/dashboard");
    expect(email.text).toContain("we've received your payment");
  });

  it("payment_received for an order that was already cancelled promises a refund instead", () => {
    const email = renderEmail(row("payment_received", "customer", { ...ONLINE, order_cancelled: true }), SITE);
    expect(email.subject).toBe("Payment received for cancelled order PB-261125-00001");
    expect(email.text).toMatch(/refund the full amount/);
    const store = renderEmail(row("payment_received", "store", { ...ONLINE, order_cancelled: true }));
    expect(store.text).toMatch(/Refund it with Refund via Razorpay/);
  });

  it("payment_received (store) says the order can now be confirmed", () => {
    const email = renderEmail(row("payment_received", "store", { ...ONLINE, customer_phone: "9876500000", payment_status: "paid" }));
    expect(email.subject).toContain("Payment received for order PB-261125-00001");
    expect(email.text).toMatch(/ready to be confirmed/);
    expect(email.text).toContain("Online payment (Razorpay)");
  });

  it("payment_refunded tells the customer the refund is on its way", () => {
    const email = renderEmail(row("payment_refunded", "customer", ONLINE), SITE);
    expect(email.subject).toBe("Refund issued for order PB-261125-00001");
    expect(email.text).toMatch(/refunded your online payment/);
  });

  it("payment_refund_required tells the store which payment to refund and why", () => {
    const email = renderEmail(
      row("payment_refund_required", "store", { ...ONLINE, refund_reason: "duplicate_payment", razorpay_payment_id: "pay_Second2" })
    );
    expect(email.subject).toBe("Refund needed: order PB-261125-00001");
    expect(email.text).toContain("pay_Second2");
    expect(email.text).toContain("Second payment captured");
    expect(email.text).toContain("Refund via Razorpay");
  });

  // Phase 10/004: a test-mode payment must never read as real money, and a recorded amount mismatch is explained.
  it("tags test-mode payment emails and explains an amount mismatch", () => {
    const received = renderEmail(row("payment_received", "store", { ...ONLINE, payment_mode: "test" }));
    expect(received.subject).toMatch(/^\[TEST - no real money\] Payment received for order PB-261125-00001/);
    const live = renderEmail(row("payment_received", "store", { ...ONLINE, payment_mode: "live" }));
    expect(live.subject).not.toContain("TEST");
    const mismatch = renderEmail(
      row("payment_refund_required", "store", { ...ONLINE, payment_mode: "test", refund_reason: "amount_mismatch", razorpay_payment_id: "pay_Mis1" })
    );
    expect(mismatch.subject).toBe("[TEST - no real money] Refund needed: order PB-261125-00001");
    expect(mismatch.text).toContain("did not match the order total");
  });

  it("order_placed for an online order does not claim the order is paid; COD wording is unchanged", () => {
    const online = renderEmail(row("order_placed", "customer", ONLINE), SITE);
    expect(online.text).toMatch(/online payment is confirmed/);
    expect(online.text).toContain("Online payment (Razorpay)");
    const cod = renderEmail(row("order_placed", "customer", { ...ONLINE, payment_method: "cod" }), SITE);
    expect(cod.text).toMatch(/let you know as soon as it's confirmed/);
    expect(cod.text).not.toMatch(/online payment/);
  });
});
