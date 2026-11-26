// @vitest-environment node
/**
 * Webhook-free payment confirmation (supabase/functions/_shared/razorpay.ts):
 *   reconcileRazorpayOrder - asks Razorpay what happened to a Razorpay order and records it;
 *   handlePaymentStatus    - razorpay-payment-status (the customer's own order only);
 *   reconcileBatch         - razorpay-reconcile (scheduled safety net);
 *   handleCreateOrder      - never reopens checkout for an order Razorpay already captured;
 *   handleWebhook          - with no webhook secret, nothing is ever processed.
 */
import { describe, it, expect, vi } from "vitest";
import {
  createRazorpayApi,
  handleCreateOrder,
  handlePaymentStatus,
  handleWebhook,
  reconcileBatch,
  reconcileRazorpayOrder,
  type PayableOrder,
  type RazorpayPayment,
  type ReconcileDeps,
} from "../../../supabase/functions/_shared/razorpay";

const USER = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const RZP_ORDER = "order_Rec1";
const PAISE = 299950;

const pay = (over: Partial<RazorpayPayment>): RazorpayPayment => ({
  id: "pay_P1",
  order_id: RZP_ORDER,
  amount: PAISE,
  currency: "INR",
  status: "captured",
  ...over,
});

function deps(payments: RazorpayPayment[], over: Partial<ReconcileDeps> = {}) {
  const d = {
    api: {
      fetchOrderPayments: vi.fn(async () => payments),
      capturePayment: vi.fn(async (id: string) => ({ ...payments.find((p) => p.id === id)!, status: "captured" as const })),
    },
    markPaid: vi.fn(async () => ({ result: "paid" as const })),
    markFailed: vi.fn(async () => ({ result: "failed" })),
    ...over,
  };
  return d;
}

describe("reconcileRazorpayOrder", () => {
  it("records a captured payment as paid, with Razorpay's amount and source 'verify'", async () => {
    const d = deps([pay({ status: "failed", id: "pay_Fail0" }), pay({ id: "pay_Ok1" })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("paid");
    expect(d.markPaid).toHaveBeenCalledWith(RZP_ORDER, "pay_Ok1", PAISE, "verify");
    expect(d.markFailed).not.toHaveBeenCalled();
  });

  it("captures an authorized payment of exactly the order total, then records it", async () => {
    const d = deps([pay({ status: "authorized" })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("paid");
    expect(d.api.capturePayment).toHaveBeenCalledWith("pay_P1", PAISE);
  });

  it("never captures an authorized payment for a different amount", async () => {
    const d = deps([pay({ status: "authorized", amount: 100 })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("pending");
    expect(d.api.capturePayment).not.toHaveBeenCalled();
    expect(d.markPaid).not.toHaveBeenCalled();
  });

  it("delayed payment: a 'created' attempt leaves the order untouched (pending)", async () => {
    const d = deps([pay({ status: "created" })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("pending");
    expect(d.markPaid).not.toHaveBeenCalled();
    expect(d.markFailed).not.toHaveBeenCalled();
  });

  it("abandoned checkout: no attempt at all changes nothing (no_payment)", async () => {
    const d = deps([]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("no_payment");
    expect(d.markPaid).not.toHaveBeenCalled();
    expect(d.markFailed).not.toHaveBeenCalled();
  });

  it("failed payment: only when EVERY attempt failed is the order marked failed (customer can retry)", async () => {
    const d = deps([pay({ id: "pay_F1", status: "failed" }), pay({ id: "pay_F2", status: "failed", error_description: "card declined" })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("failed");
    expect(d.markFailed).toHaveBeenCalledWith(RZP_ORDER, "pay_F2", "card declined");
  });

  it("ignores payments that belong to another Razorpay order or carry a malformed id", async () => {
    const d = deps([pay({ order_id: "order_Other" }), pay({ id: "../../x" })]);
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, d)).toBe("no_payment");
    expect(d.markPaid).not.toHaveBeenCalled();
  });

  it("reports amount_mismatch from the database instead of throwing, and rethrows anything else", async () => {
    const mismatch = deps([pay({})], { markPaid: vi.fn(async () => { throw new Error("amount_mismatch:299950:1"); }) });
    expect(await reconcileRazorpayOrder(RZP_ORDER, PAISE, mismatch)).toBe("amount_mismatch");
    const broken = deps([pay({})], { markPaid: vi.fn(async () => { throw new Error("connection reset"); }) });
    await expect(reconcileRazorpayOrder(RZP_ORDER, PAISE, broken)).rejects.toThrow("connection reset");
  });

  it("refuses malformed input without calling Razorpay", async () => {
    const d = deps([pay({})]);
    expect(await reconcileRazorpayOrder("not-an-order", PAISE, d)).toBe("not_found");
    expect(await reconcileRazorpayOrder(RZP_ORDER, 0, d)).toBe("not_found");
    expect(d.api.fetchOrderPayments).not.toHaveBeenCalled();
  });
});

function order(over: Partial<PayableOrder> = {}): PayableOrder {
  return {
    id: ORDER_ID,
    user_id: USER,
    order_number: "PB-1",
    total_amount: 2999.5,
    payment_method: "razorpay",
    payment_status: "pending",
    order_status: "placed",
    razorpay_order_id: RZP_ORDER,
    customer_name: "Asha",
    customer_email: "asha@example.com",
    customer_phone: "9000000001",
    ...over,
  };
}

describe("handlePaymentStatus (razorpay-payment-status)", () => {
  const run = (o: PayableOrder | null, outcome = "pending", userId: string | null = USER, input: unknown = { order_id: ORDER_ID }) => {
    const reconcile = vi.fn(async () => outcome as never);
    return handlePaymentStatus(input, userId, { loadOrder: async () => o, reconcile }).then((res) => ({ res, reconcile }));
  };

  it("asks Razorpay for an unsettled order and reports paid, using OUR order total", async () => {
    const { res, reconcile } = await run(order(), "paid");
    expect(res).toEqual({ status: 200, body: { status: "paid", order_number: "PB-1" } });
    expect(reconcile).toHaveBeenCalledWith(RZP_ORDER, PAISE);
  });

  it("maps every outcome for the customer", async () => {
    expect((await run(order(), "failed")).res.body.status).toBe("failed");
    expect((await run(order(), "pending")).res.body.status).toBe("pending");
    expect((await run(order(), "no_payment")).res.body.status).toBe("not_started");
    expect((await run(order({ payment_status: "failed" }), "no_payment")).res.body.status).toBe("failed");
    expect((await run(order(), "amount_mismatch")).res.body.status).toBe("pending");
  });

  it("does not call Razorpay for a settled order or one that never started checkout", async () => {
    for (const [o, status] of [
      [order({ payment_status: "paid" }), "paid"],
      [order({ payment_status: "refunded" }), "refunded"],
      [order({ razorpay_order_id: null }), "not_started"],
    ] as const) {
      const { res, reconcile } = await run(o);
      expect(res.body.status).toBe(status);
      expect(reconcile).not.toHaveBeenCalled();
    }
  });

  it("only answers the order's owner, for online orders, with a valid id", async () => {
    expect((await run(order(), "paid", null)).res.status).toBe(401);
    expect((await run(order({ user_id: "33333333-3333-4333-8333-333333333333" }), "paid")).res.status).toBe(404);
    expect((await run(null)).res.status).toBe(404);
    expect((await run(order({ payment_method: "cod" }))).res.status).toBe(400);
    expect((await run(order(), "paid", USER, { order_id: "x" })).res.status).toBe(400);
  });
});

describe("reconcileBatch (razorpay-reconcile)", () => {
  it("reconciles each order with its own total, counts outcomes, and survives one failure", async () => {
    const log = vi.fn();
    const reconcile = vi
      .fn()
      .mockResolvedValueOnce("paid")
      .mockRejectedValueOnce(new Error("razorpay_timeout"))
      .mockResolvedValueOnce("duplicate_payment");
    const sleep = vi.fn(async () => {});
    const summary = await reconcileBatch(10, {
      listUnsettled: async () => [
        { id: "a", razorpay_order_id: "order_A", total_amount: 100 },
        { id: "b", razorpay_order_id: "order_B", total_amount: 2999.5 },
        { id: "c", razorpay_order_id: "order_C", total_amount: 50 },
      ],
      reconcile,
      sleep,
      paceMs: 300,
      log,
    });
    expect(summary).toEqual({ checked: 3, outcomes: { paid: 1, duplicate_payment: 1 }, errors: 1 });
    expect(reconcile).toHaveBeenNthCalledWith(2, "order_B", PAISE);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("duplicate_payment"), expect.objectContaining({ order_id: "c" }));
  });
});

describe("handleCreateOrder with reconcile", () => {
  const base = {
    keyId: "rzp_" + "test_FAKEKEY01",
    mode: "test" as const,
    isAllowed: async () => true,
    api: { createOrder: vi.fn(), fetchPayment: vi.fn(), capturePayment: vi.fn() },
    attach: vi.fn(async (_o: string, r: string) => r),
    beginCheckout: vi.fn(async () => ({ ok: true as const, checkout_timeout_seconds: 900 })),
  };

  it("never reopens checkout when Razorpay already captured an earlier attempt", async () => {
    const reconcile = vi.fn(async () => "paid" as const);
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, { ...base, loadOrder: async () => order(), reconcile });
    expect(res).toEqual({ status: 409, body: { error: "already_paid" } });
    expect(reconcile).toHaveBeenCalledWith(RZP_ORDER, PAISE);
    expect(base.api.createOrder).not.toHaveBeenCalled();
  });

  it("reuses the existing Razorpay order when nothing was captured", async () => {
    const reconcile = vi.fn(async () => "no_payment" as const);
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, { ...base, loadOrder: async () => order(), reconcile });
    expect(res.status).toBe(200);
    expect(res.body.razorpay_order_id).toBe(RZP_ORDER);
  });

  it("does not call Razorpay for a brand-new order", async () => {
    const reconcile = vi.fn();
    const api = { ...base.api, createOrder: vi.fn(async () => ({ id: "order_New1", amount: PAISE, currency: "INR" })) };
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, {
      ...base,
      api,
      loadOrder: async () => order({ razorpay_order_id: null }),
      reconcile,
    });
    expect(res.status).toBe(200);
    expect(reconcile).not.toHaveBeenCalled();
  });
});

describe("createRazorpayApi.fetchOrderPayments", () => {
  it("GETs /orders/:id/payments and returns the items", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ entity: "collection", count: 1, items: [pay({})] }), { status: 200 })
    );
    const api = createRazorpayApi("rzp_" + "test_FAKEKEY01", "fake-secret-0123456789", fetchImpl as unknown as typeof fetch, "https://api.example.test/v1");
    expect(await api.fetchOrderPayments(RZP_ORDER)).toEqual([pay({})]);
    expect(fetchImpl.mock.calls[0][0]).toBe(`https://api.example.test/v1/orders/${RZP_ORDER}/payments`);
  });
});

describe("handleWebhook without a webhook secret", () => {
  it("never processes anything (signature cannot be verified), even a well-formed captured event", async () => {
    const markPaid = vi.fn();
    const markFailed = vi.fn();
    const recordEvent = vi.fn();
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: pay({}) } } });
    for (const secret of ["", "   ".trim()]) {
      const res = await handleWebhook(body, "anything", "evt_1", { webhookSecret: secret, markPaid, markFailed, recordEvent, syncRefunds: vi.fn() });
      expect(res).toEqual({ status: 400, body: { error: "invalid_signature" } });
    }
    expect(markPaid).not.toHaveBeenCalled();
    expect(markFailed).not.toHaveBeenCalled();
    expect(recordEvent).not.toHaveBeenCalled();
  });
});
