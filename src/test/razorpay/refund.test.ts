// @vitest-environment node
/**
 * Audit fixes M1 and M3 in supabase/functions/_shared/razorpay.ts:
 *   handleRefund                    - admin-only refunds through the Razorpay Refunds API, recorded only after
 *                                     Razorpay accepted them; the amount always comes from Razorpay.
 *   scanPaidOrderForExtraPayments   - finds a second captured payment on an already-paid order (double charge).
 *   reconcileBatch (paid scan)      - runs that scan for recently paid orders and survives one failure.
 */
import { describe, it, expect, vi } from "vitest";
import {
  createRazorpayApi,
  handleRefund,
  reconcileBatch,
  scanPaidOrderForExtraPayments,
  type RazorpayPayment,
  type RazorpayRefund,
  type SyncRefundsResult,
  type RefundableOrder,
  type RefundDeps,
} from "../../../supabase/functions/_shared/razorpay";

const ADMIN = "11111111-1111-4111-8111-1111111111aa";
const ORDER_ID = "22222222-2222-4222-8222-2222222222aa";
const RZP = "order_Ref1";

function order(over: Partial<RefundableOrder> = {}): RefundableOrder {
  return {
    id: ORDER_ID,
    user_id: "33333333-3333-4333-8333-3333333333aa",
    order_number: "PB-REF-1",
    total_amount: 1500,
    payment_method: "razorpay",
    payment_status: "paid",
    order_status: "cancelled",
    razorpay_order_id: RZP,
    razorpay_payment_id: "pay_Own1",
    payment_mode: "test",
    customer_name: "Asha",
    customer_email: "asha@example.com",
    customer_phone: "9000000001",
    ...over,
  };
}

function deps(o: RefundableOrder | null = order(), payment: Partial<RazorpayPayment> = {}) {
  const p: RazorpayPayment = { id: "pay_Own1", order_id: RZP, amount: 150000, currency: "INR", status: "captured", amount_refunded: 0, ...payment };
  const d = {
    isAdmin: vi.fn(async () => true),
    loadOrder: vi.fn(async () => o),
    api: {
      fetchPayment: vi.fn(async (id: string) => ({ ...p, id })),
      refundPayment: vi.fn(async (_id: string, amount: number) => ({ id: "rfnd_New1", amount, status: "processed" })),
      fetchPaymentRefunds: vi.fn(async (_id: string): Promise<RazorpayRefund[]> => []),
    },
    syncRefunds: vi.fn(async (): Promise<SyncRefundsResult> => ({ result: "synced", payment_status: "paid", recorded: 1 })),
    recordRefund: vi.fn(async () => ({ result: "refunded" as const, payment_status: "refunded" })),
    log: vi.fn(),
  };
  return d satisfies RefundDeps;
}

describe("handleRefund (razorpay-refund)", () => {
  it("refunds the order's own payment in full, with Razorpay's amount, then records it", async () => {
    const d = deps();
    const res = await handleRefund({ order_id: ORDER_ID, reason: "customer cancelled" }, ADMIN, d);
    expect(res).toEqual({ status: 200, body: { status: "refunded", refund_id: "rfnd_New1", amount: 150000, refund_status: "processed" } });
    expect(d.api.refundPayment).toHaveBeenCalledWith("pay_Own1", 150000, { order_id: ORDER_ID, order_number: "PB-REF-1" });
    expect(d.recordRefund).toHaveBeenCalledWith({
      orderId: ORDER_ID, paymentId: "pay_Own1", refundId: "rfnd_New1", amountPaise: 150000, status: "processed", actor: ADMIN, reason: "customer cancelled",
    });
  });

  it("refunds only what is still refundable after a partial refund made in the Dashboard", async () => {
    const d = deps(order(), { amount_refunded: 50000 });
    await handleRefund({ order_id: ORDER_ID }, ADMIN, d);
    expect(d.api.refundPayment).toHaveBeenCalledWith("pay_Own1", 100000, expect.anything());
  });

  it("refunds an extra (duplicate) payment of the same Razorpay order even while the order is active", async () => {
    const d = deps(order({ order_status: "confirmed" }));
    d.recordRefund.mockResolvedValueOnce({ result: "recorded" as never, payment_status: "paid" });
    const res = await handleRefund({ order_id: ORDER_ID, payment_id: "pay_Extra9" }, ADMIN, d);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("recorded");
    expect(d.api.refundPayment).toHaveBeenCalledWith("pay_Extra9", 150000, expect.anything());
  });

  it.each([
    ["signed out", null, {}, order(), {}, 401, "not_signed_in"],
    ["a non-admin", "not-admin", {}, order(), {}, 403, "not_authorized"],
    ["a malformed order id", ADMIN, { order_id: "x" }, order(), {}, 400, "invalid_request"],
    ["a malformed payment id", ADMIN, { payment_id: "pay-1; drop" }, order(), {}, 400, "invalid_request"],
    ["a missing order", ADMIN, {}, null, {}, 404, "order_not_found"],
    ["a COD order", ADMIN, {}, order({ payment_method: "cod" }), {}, 400, "not_an_online_order"],
    ["an order that is still active", ADMIN, {}, order({ order_status: "confirmed" }), {}, 409, "cancel_before_refund"],
    ["an already refunded order", ADMIN, {}, order({ payment_status: "refunded" }), {}, 409, "already_refunded"],
    ["an unpaid order", ADMIN, {}, order({ payment_status: "pending", razorpay_payment_id: null }), {}, 409, "no_payment"],
    ["a payment of another Razorpay order", ADMIN, {}, order(), { order_id: "order_Other" }, 400, "payment_order_mismatch"],
    ["a payment that was never captured", ADMIN, {}, order(), { status: "authorized" }, 409, "payment_not_refundable"],
  ] as const)("refuses %s and never calls the Refunds API", async (_l, user, extra, o, payment, status, error) => {
    const d = deps(o as RefundableOrder | null, payment as Partial<RazorpayPayment>);
    if (user === "not-admin") d.isAdmin.mockResolvedValueOnce(false);
    const res = await handleRefund({ order_id: ORDER_ID, ...extra }, user === "not-admin" ? "44444444-4444-4444-8444-444444444444" : user, d);
    expect(res).toEqual({ status, body: { error } });
    expect(d.api.refundPayment).not.toHaveBeenCalled();
    expect(d.recordRefund).not.toHaveBeenCalled();
  });

  it("does not record a refund Razorpay reports as failed", async () => {
    const d = deps();
    d.api.refundPayment.mockResolvedValueOnce({ id: "rfnd_F1", amount: 150000, status: "failed" });
    expect(await handleRefund({ order_id: ORDER_ID }, ADMIN, d)).toEqual({ status: 502, body: { error: "refund_failed" } });
    expect(d.recordRefund).not.toHaveBeenCalled();
  });

  it("surfaces the refund id when Razorpay refunded but our record failed", async () => {
    const d = deps();
    d.recordRefund.mockRejectedValueOnce(new Error("db down"));
    expect(await handleRefund({ order_id: ORDER_ID }, ADMIN, d)).toEqual({ status: 502, body: { error: "refund_issued_not_recorded", refund_id: "rfnd_New1" } });
    expect(d.log).toHaveBeenCalled();
  });
});

describe("createRazorpayApi.refundPayment", () => {
  it("POSTs /payments/:id/refund with the amount in paise", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "rfnd_X", amount: 500, status: "processed" }), { status: 200 }));
    const api = createRazorpayApi("rzp_test_abcdefgh", "secret_secret_secret", fetchImpl as unknown as typeof fetch);
    expect(await api.refundPayment("pay_Q1", 500, { order_id: "o" })).toMatchObject({ id: "rfnd_X" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payments/pay_Q1/refund");
    expect(JSON.parse(String(init.body))).toEqual({ amount: 500, speed: "normal", notes: { order_id: "o" } });
  });
});

describe("scanPaidOrderForExtraPayments (audit M3)", () => {
  const pay = (id: string, status: RazorpayPayment["status"], order_id = RZP): RazorpayPayment => ({ id, order_id, amount: 150000, currency: "INR", status });

  it("reports every captured payment other than the recorded one, and nothing else", async () => {
    const markPaid = vi.fn(async () => ({ result: "duplicate_payment" as const }));
    const api = {
      fetchOrderPayments: vi.fn(async () => [
        pay("pay_Own1", "captured"),
        pay("pay_Extra1", "captured"),
        pay("pay_Fail1", "failed"),
        pay("pay_Refunded1", "refunded"),
        pay("pay_Elsewhere", "captured", "order_Other"),
      ]),
    };
    expect(await scanPaidOrderForExtraPayments({ id: ORDER_ID, razorpay_order_id: RZP, razorpay_payment_id: "pay_Own1" }, { api, markPaid })).toBe(1);
    expect(markPaid).toHaveBeenCalledTimes(1);
    expect(markPaid).toHaveBeenCalledWith(RZP, "pay_Extra1", 150000, "verify");
  });

  it("reconcileBatch scans recently paid orders after the unsettled ones and survives one failure", async () => {
    const scanPaid = vi.fn(async (o: { id: string }) => {
      if (o.id === "b") throw new Error("razorpay_timeout");
      return o.id === "a" ? 1 : 0;
    });
    const log = vi.fn();
    const summary = await reconcileBatch(10, {
      listUnsettled: async () => [],
      reconcile: vi.fn(),
      listRecentlyPaid: async () => [
        { id: "a", razorpay_order_id: "order_A", razorpay_payment_id: "pay_A" },
        { id: "b", razorpay_order_id: "order_B", razorpay_payment_id: "pay_B" },
        { id: "c", razorpay_order_id: "order_C", razorpay_payment_id: "pay_C" },
      ],
      scanPaid,
      log,
    });
    expect(summary).toMatchObject({ checked: 0, errors: 1, paid_scanned: 3, extra_payments: 1 });
    expect(scanPaid).toHaveBeenCalledTimes(3);
  });
});
