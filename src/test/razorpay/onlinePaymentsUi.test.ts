/**
 * Phase 10/004 browser helpers:
 *   getOnlinePaymentsStatus    - "Pay Online" is offered only when the server says so; fails CLOSED.
 *   refundOnlinePayment        - admin refund through razorpay-refund; maps server error codes to messages.
 *   allowedAdminPaymentTransitions / canRefundOnline - no manual payment buttons for online orders (audit H2).
 */
import { describe, it, expect, vi } from "vitest";
import { getOnlinePaymentsStatus, ONLINE_STATUS_TIMEOUT_MS, refundOnlinePayment } from "@/lib/razorpay";
import { allowedAdminPaymentTransitions, canRefundOnline } from "@/lib/orderStatus";

vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));

const ORDER_ID = "22222222-2222-4222-8222-2222222222bb";
const errorResponse = (body: unknown) => ({ message: "Edge Function returned a non-2xx status code", context: { json: async () => body } });

describe("getOnlinePaymentsStatus", () => {
  it("offers online payment only when the server says it is available", async () => {
    expect(await getOnlinePaymentsStatus(async () => ({ data: { available: true, mode: "test" }, error: null }))).toEqual({ available: true, mode: "test" });
    expect(await getOnlinePaymentsStatus(async () => ({ data: { available: true, mode: "live" }, error: null }))).toEqual({ available: true, mode: "live" });
    expect(await getOnlinePaymentsStatus(async () => ({ data: '{"available":true,"mode":"live"}', error: null }))).toEqual({ available: true, mode: "live" });
  });

  it("fails closed on 'off', an error, a missing function (004 not applied) or a thrown call", async () => {
    const off = { available: false, mode: "off" };
    const unavailable = { ...off, unavailable: true };
    // A deliberate 'off' is silent (no 'unavailable' flag) ...
    expect(await getOnlinePaymentsStatus(async () => ({ data: { available: false, mode: "off" }, error: null }))).toEqual(off);
    // ... every failure is fail-closed AND flagged, so the checkout can say "temporarily unavailable" (U1).
    expect(await getOnlinePaymentsStatus(async () => ({ data: null, error: { message: "function online_payments_status() does not exist" } }))).toEqual(unavailable);
    expect(
      await getOnlinePaymentsStatus(async () => {
        throw new Error("network");
      })
    ).toEqual(unavailable);
    expect(await getOnlinePaymentsStatus(async () => ({ data: "not-json-object", error: null }))).toEqual(unavailable);
    expect(await getOnlinePaymentsStatus(async () => ({ data: { mode: "test" }, error: null }))).toEqual(unavailable);
  });

  it("U1: a status call that never answers is treated as unavailable after the timeout (8 s by default)", async () => {
    vi.useFakeTimers();
    try {
      const pending = getOnlinePaymentsStatus(() => new Promise(() => {}));
      await vi.advanceTimersByTimeAsync(7999);
      let settled = false;
      void pending.then(() => (settled = true));
      await Promise.resolve();
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual({ available: false, mode: "off", unavailable: true });
    } finally {
      vi.useRealTimers();
    }
    expect(ONLINE_STATUS_TIMEOUT_MS).toBe(8000);
  });
});

describe("refundOnlinePayment", () => {
  it("sends only the order id (plus an explicit extra payment id and reason) and reports the refund", async () => {
    const invoke = vi.fn(async () => ({ data: { status: "refunded", refund_id: "rfnd_1", amount: 150000 }, error: null }));
    expect(await refundOnlinePayment({ orderId: ORDER_ID, paymentId: null, reason: " " }, { invoke })).toEqual({
      ok: true,
      status: "refunded",
      refundId: "rfnd_1",
      amountPaise: 150000,
    });
    expect(invoke).toHaveBeenCalledWith("razorpay-refund", { order_id: ORDER_ID, reason: " " });
    await refundOnlinePayment({ orderId: ORDER_ID, paymentId: "pay_Extra1" }, { invoke });
    expect(invoke).toHaveBeenLastCalledWith("razorpay-refund", { order_id: ORDER_ID, payment_id: "pay_Extra1" });
    expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/amount/);
  });

  it("maps server error codes to admin-friendly messages", async () => {
    const invoke = vi.fn(async () => ({ data: null, error: errorResponse({ error: "cancel_before_refund" }) }));
    expect(await refundOnlinePayment({ orderId: ORDER_ID }, { invoke })).toEqual({ ok: false, message: expect.stringMatching(/Cancel the order/) });
  });

  it("surfaces the refund id when Razorpay refunded but the record failed", async () => {
    const invoke = vi.fn(async () => ({ data: null, error: errorResponse({ error: "refund_issued_not_recorded", refund_id: "rfnd_Lost" }) }));
    const res = await refundOnlinePayment({ orderId: ORDER_ID }, { invoke });
    expect(res).toMatchObject({ ok: false, refundId: "rfnd_Lost" });
  });
});

describe("admin payment controls (audit H2)", () => {
  it("never offers manual payment transitions for an online order", () => {
    for (const s of ["pending", "failed", "paid", "refunded"]) {
      expect(allowedAdminPaymentTransitions({ payment_method: "razorpay", payment_status: s })).toEqual([]);
    }
    expect(allowedAdminPaymentTransitions({ payment_method: "cod", payment_status: "pending" })).toEqual(["paid", "failed"]);
  });

  it("offers Refund via Razorpay only for online orders with a Razorpay order that are not refunded", () => {
    expect(canRefundOnline({ payment_method: "razorpay", payment_status: "paid", razorpay_order_id: "order_1" })).toBe(true);
    expect(canRefundOnline({ payment_method: "razorpay", payment_status: "pending", razorpay_order_id: "order_1" })).toBe(true);
    expect(canRefundOnline({ payment_method: "razorpay", payment_status: "refunded", razorpay_order_id: "order_1" })).toBe(false);
    expect(canRefundOnline({ payment_method: "razorpay", payment_status: "pending", razorpay_order_id: null })).toBe(false);
    expect(canRefundOnline({ payment_method: "cod", payment_status: "paid", razorpay_order_id: "order_1" })).toBe(false);
  });
});
