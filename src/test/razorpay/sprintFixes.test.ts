// @vitest-environment node
/**
 * Sprint 2026-11-26 (S1) fixes in supabase/functions/_shared/razorpay.ts. Razorpay is never called: every API is a
 * mock (no fetch leaves the process).
 *   R-M1  handleCreateOrder refuses checkout for an order about to expire (razorpay_begin_checkout) and hands the
 *         browser the checkout timeout.
 *   R-M2  refunds made outside the app (Razorpay Dashboard) are synced: handleRefund, scanPaidOrder / reconcileBatch,
 *         refund.processed / refund.failed webhooks.
 *   R-WH  webhook hardening: body-size cap, event-id fallback, refund events need a signed body.
 *   R-L6  razorpay-payment-status per-user rate limit (no Razorpay lookup when limited; limiter fails open).
 *   OD-2  owner key-check probe: reports the mode only, never a key.
 */
import { createHmac } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import {
  CHECKOUT_TIMEOUT_SECONDS,
  MAX_WEBHOOK_BODY_CHARS,
  PAYMENT_STATUS_RATE_LIMIT,
  RazorpayApiError,
  createRazorpayApi,
  handleCreateOrder,
  handleKeyCheckProbe,
  handlePaymentStatus,
  handleRefund,
  handleWebhook,
  hasRefunds,
  reconcileBatch,
  refundsOfPayment,
  resolveRazorpayConfig,
  rpcAllowStatusLookup,
  rpcBeginCheckout,
  rpcSyncRefunds,
  scanPaidOrder,
  type BeginCheckoutResult,
  type PayableOrder,
  type RazorpayPayment,
  type RazorpayRefund,
  type RefundableOrder,
  type SyncRefundsResult,
} from "../../../supabase/functions/_shared/razorpay";

const USER = "11111111-1111-4111-8111-1111111111f1";
const ORDER_ID = "22222222-2222-4222-8222-2222222222f1";
const RZP = "order_Sprint1";
const WEBHOOK_SECRET = "sprint_webhook_secret";
const hmac = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");

function payable(over: Partial<PayableOrder> = {}): PayableOrder {
  return {
    id: ORDER_ID,
    user_id: USER,
    order_number: "PB-SPRINT-1",
    total_amount: 1500,
    payment_method: "razorpay",
    payment_status: "pending",
    order_status: "placed",
    razorpay_order_id: null,
    payment_mode: "test",
    customer_name: "Asha",
    customer_email: "asha@example.com",
    customer_phone: "9000000001",
    ...over,
  };
}

// ------------------------------------------------------------------ R-M1
describe("R-M1 handleCreateOrder: no checkout for an order about to expire", () => {
  const deps = (o: PayableOrder, begin: BeginCheckoutResult = { ok: true, checkout_timeout_seconds: 900, pay_by: "2026-11-27T09:30:00Z" }) => ({
    keyId: "rzp_" + "test_SPRINTKEY1",
    mode: "test" as const,
    isAllowed: vi.fn(async () => true),
    api: {
      createOrder: vi.fn(async (i: { amount: number }) => ({ id: "order_NewS1", amount: i.amount, currency: "INR" })),
      fetchPayment: vi.fn(),
      capturePayment: vi.fn(),
    },
    loadOrder: vi.fn(async () => o),
    attach: vi.fn(async (_o: string, r: string) => r),
    reconcile: vi.fn(async () => "no_payment" as const),
    beginCheckout: vi.fn(async () => begin),
  });

  it("refuses with 409 order_expiring and never creates a Razorpay order", async () => {
    const d = deps(payable(), { ok: false, error: "order_expiring", pay_by: "2026-11-26T09:30:00Z" });
    expect(await handleCreateOrder({ order_id: ORDER_ID }, USER, d)).toEqual({ status: 409, body: { error: "order_expiring" } });
    expect(d.beginCheckout).toHaveBeenCalledWith(ORDER_ID);
    expect(d.api.createOrder).not.toHaveBeenCalled();
    expect(d.attach).not.toHaveBeenCalled();
  });

  it("refuses a RETRY (existing Razorpay order) too, after first checking it was not already paid", async () => {
    const d = deps(payable({ razorpay_order_id: RZP }), { ok: false, error: "order_expiring" });
    expect((await handleCreateOrder({ order_id: ORDER_ID }, USER, d)).body).toEqual({ error: "order_expiring" });
    expect(d.reconcile).toHaveBeenCalledBefore(d.beginCheckout);
    // A delayed payment that already landed is reported as paid, not as expiring.
    const paid = deps(payable({ razorpay_order_id: RZP }), { ok: false, error: "order_expiring" });
    paid.reconcile.mockResolvedValueOnce("paid" as never);
    expect((await handleCreateOrder({ order_id: ORDER_ID }, USER, paid)).body).toEqual({ error: "already_paid" });
    expect(paid.beginCheckout).not.toHaveBeenCalled();
  });

  it.each([
    ["order_not_payable", 409],
    ["already_paid", 409],
    ["not_an_online_order", 400],
    ["order_not_found", 404],
    ["something_new", 409],
  ])("maps a database refusal %s to a safe status (unknown -> order_not_payable)", async (error, status) => {
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, deps(payable(), { ok: false, error }));
    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error === "something_new" ? "order_not_payable" : error);
  });

  it("returns the checkout timeout (900 s) and pay-by time; clamps a bad timeout to the default", async () => {
    const ok = await handleCreateOrder({ order_id: ORDER_ID }, USER, deps(payable()));
    expect(ok.body).toMatchObject({ checkout_timeout_seconds: 900, pay_by: "2026-11-27T09:30:00Z", razorpay_order_id: "order_NewS1" });
    for (const t of [5, 99999, 1.5, undefined]) {
      const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, deps(payable(), { ok: true, checkout_timeout_seconds: t }));
      expect(res.body.checkout_timeout_seconds).toBe(CHECKOUT_TIMEOUT_SECONDS);
    }
  });

  it("rpcBeginCheckout calls razorpay_begin_checkout with p_order_id", async () => {
    const rpc = vi.fn(async () => ({ ok: true }));
    await rpcBeginCheckout(rpc)(ORDER_ID);
    expect(rpc).toHaveBeenCalledWith("razorpay_begin_checkout", { p_order_id: ORDER_ID });
  });
});

// ------------------------------------------------------------------ R-M2 refund handler
function refundable(over: Partial<RefundableOrder> = {}): RefundableOrder {
  return { ...payable({ payment_status: "paid", order_status: "cancelled", razorpay_order_id: RZP }), razorpay_payment_id: "pay_OwnS1", ...over };
}

function refundDeps(o: RefundableOrder, payment: Partial<RazorpayPayment>, refunds: RazorpayRefund[] = []) {
  const p: RazorpayPayment = { id: "pay_OwnS1", order_id: RZP, amount: 150000, currency: "INR", status: "captured", amount_refunded: 0, ...payment };
  return {
    isAdmin: vi.fn(async () => true),
    loadOrder: vi.fn(async () => o),
    api: {
      fetchPayment: vi.fn(async (id: string) => ({ ...p, id })),
      refundPayment: vi.fn(async (_id: string, amount: number) => ({ id: "rfnd_AppS1", amount, status: "processed" })),
      fetchPaymentRefunds: vi.fn(async () => refunds),
    },
    syncRefunds: vi.fn(async (): Promise<SyncRefundsResult> => ({ result: "synced", payment_status: "refunded", recorded: refunds.length })),
    recordRefund: vi.fn(async () => ({ result: "refunded" as const, payment_status: "refunded" })),
    log: vi.fn(),
  };
}

describe("R-M2 handleRefund: refunds made in the Razorpay Dashboard", () => {
  const dash: RazorpayRefund = { id: "rfnd_DashS1", payment_id: "pay_OwnS1", amount: 150000, status: "processed" };

  it("a payment fully refunded in the Dashboard is SYNCED (order -> refunded), and nothing new is refunded", async () => {
    const d = refundDeps(refundable(), { status: "refunded", amount_refunded: 150000 }, [dash]);
    const res = await handleRefund({ order_id: ORDER_ID }, USER, d);
    expect(res).toEqual({ status: 200, body: { status: "synced", payment_status: "refunded", refunded_paise: 150000 } });
    expect(d.api.fetchPaymentRefunds).toHaveBeenCalledWith("pay_OwnS1");
    expect(d.syncRefunds).toHaveBeenCalledWith(RZP, [{ id: "rfnd_DashS1", payment_id: "pay_OwnS1", amount: 150000, status: "processed" }]);
    expect(d.api.refundPayment).not.toHaveBeenCalled();
    expect(d.recordRefund).not.toHaveBeenCalled();
  });

  it("also syncs a Dashboard refund of a still-active order (no 'cancel first' dead end)", async () => {
    const d = refundDeps(refundable({ order_status: "delivered" }), { status: "refunded", amount_refunded: 150000 }, [dash]);
    expect((await handleRefund({ order_id: ORDER_ID }, USER, d)).body.status).toBe("synced");
  });

  it("partial Dashboard refund: syncs it first, then refunds ONLY the remainder (the DB sums both)", async () => {
    const part: RazorpayRefund = { ...dash, amount: 50000 };
    const d = refundDeps(refundable(), { amount_refunded: 50000 }, [part]);
    d.syncRefunds.mockResolvedValueOnce({ result: "synced", payment_status: "paid", recorded: 1 });
    const res = await handleRefund({ order_id: ORDER_ID }, USER, d);
    expect(res.status).toBe(200);
    expect(d.syncRefunds).toHaveBeenCalledBefore(d.api.refundPayment);
    expect(d.api.refundPayment).toHaveBeenCalledWith("pay_OwnS1", 100000, expect.anything());
    expect(d.recordRefund).toHaveBeenCalledWith(expect.objectContaining({ refundId: "rfnd_AppS1", amountPaise: 100000 }));
  });

  it("a partially refunded ACTIVE order is synced but still needs cancelling before the remainder is refunded", async () => {
    const d = refundDeps(refundable({ order_status: "confirmed" }), { amount_refunded: 50000 }, [{ ...dash, amount: 50000 }]);
    expect(await handleRefund({ order_id: ORDER_ID }, USER, d)).toEqual({ status: 409, body: { error: "cancel_before_refund", synced: true } });
    expect(d.syncRefunds).toHaveBeenCalled();
    expect(d.api.refundPayment).not.toHaveBeenCalled();
  });

  it("a never-refunded payment does not call the refunds list (one Razorpay call less)", async () => {
    const d = refundDeps(refundable(), {});
    await handleRefund({ order_id: ORDER_ID }, USER, d);
    expect(d.api.fetchPaymentRefunds).not.toHaveBeenCalled();
    expect(d.syncRefunds).not.toHaveBeenCalled();
  });

  it("still refuses non-admins before any Razorpay call", async () => {
    const d = refundDeps(refundable(), { status: "refunded" }, [dash]);
    d.isAdmin.mockResolvedValueOnce(false);
    expect((await handleRefund({ order_id: ORDER_ID }, USER, d)).status).toBe(403);
    expect(d.api.fetchPayment).not.toHaveBeenCalled();
  });
});

describe("R-M2 refund helpers", () => {
  it("refundsOfPayment keeps only well-formed refunds of THAT payment", () => {
    expect(
      refundsOfPayment(
        [
          { id: "rfnd_A1", payment_id: "pay_P1", amount: 100, status: "processed" },
          { id: "rfnd_B1", amount: 200, status: "pending" }, // payment_id omitted (as in some list responses)
          { id: "rfnd_C1", payment_id: "pay_OTHER", amount: 100, status: "processed" },
          { id: "bad", payment_id: "pay_P1", amount: 100, status: "processed" },
          { id: "rfnd_D1", payment_id: "pay_P1", amount: 0, status: "processed" },
          { id: "rfnd_E1", payment_id: "pay_P1", amount: 10.5, status: "processed" },
        ],
        "pay_P1"
      )
    ).toEqual([
      { id: "rfnd_A1", payment_id: "pay_P1", amount: 100, status: "processed" },
      { id: "rfnd_B1", payment_id: "pay_P1", amount: 200, status: "pending" },
    ]);
    expect(refundsOfPayment(null as never, "pay_P1")).toEqual([]);
  });

  it("hasRefunds: full ('refunded') and partial (captured + amount_refunded) refunds", () => {
    expect(hasRefunds({ status: "refunded", amount_refunded: 0 })).toBe(true);
    expect(hasRefunds({ status: "captured", amount_refunded: 1 })).toBe(true);
    expect(hasRefunds({ status: "captured", amount_refunded: 0 })).toBe(false);
    expect(hasRefunds({ status: "captured" })).toBe(false);
  });

  it("rpcSyncRefunds calls razorpay_sync_refunds with the Razorpay order id and the refunds", async () => {
    const rpc = vi.fn(async () => ({ result: "synced" }));
    const refunds = [{ id: "rfnd_A1", payment_id: "pay_P1", amount: 100, status: "processed" }];
    await rpcSyncRefunds(rpc)(RZP, refunds);
    expect(rpc).toHaveBeenCalledWith("razorpay_sync_refunds", { p_razorpay_order_id: RZP, p_refunds: refunds });
  });
});

describe("R-M2 reconcile: scanPaidOrder syncs refunds made outside the app", () => {
  const pay = (id: string, over: Partial<RazorpayPayment> = {}): RazorpayPayment => ({ id, order_id: RZP, amount: 150000, currency: "INR", status: "captured", ...over });

  it("syncs every (partially) refunded payment and still reports extra captured payments", async () => {
    const api = {
      fetchOrderPayments: vi.fn(async () => [
        pay("pay_OwnS1", { amount_refunded: 50000 }),
        pay("pay_DupS1", { status: "refunded", amount_refunded: 150000 }),
        pay("pay_ExtraS1"),
        pay("pay_FailS1", { status: "failed" }),
      ]),
      fetchPaymentRefunds: vi.fn(async (id: string) => [{ id: `rfnd_${id.slice(4)}`, payment_id: id, amount: 50000, status: "processed" }]),
    };
    const markPaid = vi.fn(async () => ({ result: "duplicate_payment" as const }));
    const syncRefunds = vi.fn(async () => ({ result: "synced" as const }));
    const res = await scanPaidOrder({ id: ORDER_ID, razorpay_order_id: RZP, razorpay_payment_id: "pay_OwnS1" }, { api, markPaid, syncRefunds });
    expect(res).toEqual({ extra: 1, refundSyncs: 2 });
    expect(api.fetchPaymentRefunds.mock.calls.map((c) => c[0]).sort()).toEqual(["pay_DupS1", "pay_OwnS1"]);
    expect(syncRefunds).toHaveBeenCalledWith(RZP, [{ id: "rfnd_OwnS1", payment_id: "pay_OwnS1", amount: 50000, status: "processed" }]);
    expect(markPaid).toHaveBeenCalledWith(RZP, "pay_ExtraS1", 150000, "verify");
  });

  it("without syncRefunds (old wiring) it only does the M3 scan", async () => {
    const api = { fetchOrderPayments: vi.fn(async () => [pay("pay_OwnS1", { status: "refunded" })]), fetchPaymentRefunds: vi.fn() };
    expect(await scanPaidOrder({ id: ORDER_ID, razorpay_order_id: RZP, razorpay_payment_id: "pay_OwnS1" }, { api, markPaid: vi.fn() })).toEqual({
      extra: 0,
      refundSyncs: 0,
    });
    expect(api.fetchPaymentRefunds).not.toHaveBeenCalled();
  });

  it("reconcileBatch counts refund syncs in its summary", async () => {
    const summary = await reconcileBatch(10, {
      listUnsettled: async () => [],
      reconcile: vi.fn(),
      listRecentlyPaid: async () => [
        { id: "a", razorpay_order_id: "order_A", razorpay_payment_id: "pay_A" },
        { id: "b", razorpay_order_id: "order_B", razorpay_payment_id: "pay_B" },
      ],
      scanPaid: async (o) => (o.id === "a" ? { extra: 0, refundSyncs: 1 } : 2),
    });
    expect(summary).toMatchObject({ paid_scanned: 2, extra_payments: 2, refund_syncs: 1, errors: 0 });
  });
});

// ------------------------------------------------------------------ R-M2 / R-WH webhook
describe("webhook: refund.processed / refund.failed and hardening", () => {
  const refundEvent = (type: string, refund: Partial<RazorpayRefund> | null, payment: Partial<RazorpayPayment> | null = { id: "pay_W9", order_id: "order_W9" }) =>
    JSON.stringify({
      event: type,
      payload: { ...(refund ? { refund: { entity: refund } } : {}), ...(payment ? { payment: { entity: payment } } : {}) },
    });
  const deps = () => ({
    webhookSecret: WEBHOOK_SECRET,
    markPaid: vi.fn(),
    markFailed: vi.fn(),
    syncRefunds: vi.fn(async (): Promise<SyncRefundsResult> => ({ result: "synced", payment_status: "refunded" })),
    recordEvent: vi.fn(async () => true),
    log: vi.fn(),
  });
  const sign = (raw: string) => hmac(WEBHOOK_SECRET, raw);

  it("refund.processed syncs the refund (status 'processed') and records the event", async () => {
    const d = deps();
    const raw = refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" });
    expect(await handleWebhook(raw, sign(raw), "evt_R1", d)).toEqual({ status: 200, body: { received: true, result: "synced", payment_status: "refunded" } });
    expect(d.syncRefunds).toHaveBeenCalledWith("order_W9", [{ id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" }]);
    expect(d.recordEvent).toHaveBeenCalledWith("evt_R1", "refund.processed", JSON.parse(raw));
    expect(d.markPaid).not.toHaveBeenCalled();
  });

  it("refund.failed syncs the refund as 'failed' (the database moves the order back to paid) and logs it", async () => {
    const d = deps();
    const raw = refundEvent("refund.failed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "pending" });
    await handleWebhook(raw, sign(raw), "evt_R2", d);
    expect(d.syncRefunds).toHaveBeenCalledWith("order_W9", [expect.objectContaining({ id: "rfnd_W9", status: "failed" })]);
    expect(d.log).toHaveBeenCalled();
  });

  it("a redelivered refund event is processed again harmlessly (the RPC is idempotent); the event id falls back to the refund id", async () => {
    const d = deps();
    const raw = refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" });
    await handleWebhook(raw, sign(raw), null, d);
    await handleWebhook(raw, sign(raw), null, d);
    expect(d.syncRefunds).toHaveBeenCalledTimes(2);
    expect(d.recordEvent).toHaveBeenNthCalledWith(1, "refund.processed:rfnd_W9", "refund.processed", expect.anything());
  });

  it("acknowledges (2xx) and ignores a refund of a payment without a Razorpay order, or a malformed refund", async () => {
    const d = deps();
    for (const raw of [
      refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 100, status: "processed" }, { id: "pay_W9", order_id: null }),
      refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 100 }, null),
      refundEvent("refund.processed", { id: "not-a-refund", payment_id: "pay_W9", amount: 100 }),
      refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: -1 }),
    ]) {
      expect((await handleWebhook(raw, sign(raw), null, d)).status).toBe(200);
    }
    expect(d.syncRefunds).not.toHaveBeenCalled();
  });

  it("a refund event with a bad signature is rejected and syncs nothing", async () => {
    const d = deps();
    const raw = refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" });
    expect((await handleWebhook(raw, hmac("attacker", raw), "evt_X", d)).status).toBe(400);
    expect(d.syncRefunds).not.toHaveBeenCalled();
  });

  it("a database error while syncing bubbles up (5xx -> Razorpay retries) and the event is not recorded", async () => {
    const d = deps();
    d.syncRefunds.mockRejectedValueOnce(new Error("connection reset"));
    const raw = refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" });
    await expect(handleWebhook(raw, sign(raw), "evt_R3", d)).rejects.toThrow("connection reset");
    expect(d.recordEvent).not.toHaveBeenCalled();
  });

  it("refuses an oversized body with 413 before computing the HMAC", async () => {
    const d = deps();
    const raw = "x".repeat(MAX_WEBHOOK_BODY_CHARS + 1);
    expect(await handleWebhook(raw, sign(raw), "evt_big", d)).toEqual({ status: 413, body: { error: "payload_too_large" } });
  });

  it("an over-long event id header is not trusted (falls back to the entity id, max 100 chars)", async () => {
    const d = deps();
    const raw = refundEvent("refund.processed", { id: "rfnd_W9", payment_id: "pay_W9", amount: 150000, status: "processed" });
    await handleWebhook(raw, sign(raw), "e".repeat(101), d);
    expect(d.recordEvent).toHaveBeenCalledWith("refund.processed:rfnd_W9", "refund.processed", expect.anything());
  });

  it("valid JSON that is not an object (null, a number) is acknowledged without crashing", async () => {
    const d = deps();
    for (const raw of ["null", "42"]) expect((await handleWebhook(raw, sign(raw), null, d)).status).toBe(200);
  });
});

// ------------------------------------------------------------------ R-L6
describe("R-L6 razorpay-payment-status rate limit", () => {
  const order = payable({ razorpay_order_id: RZP });

  it("over the limit: answers from the database without asking Razorpay", async () => {
    const reconcile = vi.fn();
    const res = await handlePaymentStatus({ order_id: ORDER_ID }, USER, { loadOrder: async () => order, reconcile, allowLookup: async () => false });
    expect(res).toEqual({ status: 200, body: { status: "pending", order_number: "PB-SPRINT-1", limited: true } });
    expect(reconcile).not.toHaveBeenCalled();
    const failed = await handlePaymentStatus({ order_id: ORDER_ID }, USER, {
      loadOrder: async () => ({ ...order, payment_status: "failed" }),
      reconcile,
      allowLookup: async () => false,
    });
    expect(failed.body.status).toBe("failed");
  });

  it("settled orders are answered without even counting a hit", async () => {
    const allowLookup = vi.fn(async () => false);
    const res = await handlePaymentStatus({ order_id: ORDER_ID }, USER, { loadOrder: async () => ({ ...order, payment_status: "paid" }), reconcile: vi.fn(), allowLookup });
    expect(res.body.status).toBe("paid");
    expect(allowLookup).not.toHaveBeenCalled();
  });

  it("under the limit: asks Razorpay as before, counting per user", async () => {
    const allowLookup = vi.fn(async () => true);
    const reconcile = vi.fn(async () => "paid" as const);
    expect((await handlePaymentStatus({ order_id: ORDER_ID }, USER, { loadOrder: async () => order, reconcile, allowLookup })).body.status).toBe("paid");
    expect(allowLookup).toHaveBeenCalledWith(USER);
  });

  it("rpcAllowStatusLookup: calls razorpay_rate_limit_hit with the configured window; fails OPEN on a limiter error", async () => {
    const rpc = vi.fn(async () => false);
    expect(await rpcAllowStatusLookup(rpc)(USER)).toBe(false);
    expect(rpc).toHaveBeenCalledWith("razorpay_rate_limit_hit", { p_user: USER, p_bucket: "payment_status", p_max: 20, p_window_seconds: 300 });
    expect(PAYMENT_STATUS_RATE_LIMIT).toEqual({ bucket: "payment_status", max: 20, windowSeconds: 300 });
    const log = vi.fn();
    expect(await rpcAllowStatusLookup(async () => { throw new Error("function razorpay_rate_limit_hit does not exist"); }, log)(USER)).toBe(true);
    expect(log).toHaveBeenCalled();
  });
});

// ------------------------------------------------------------------ OD-2
describe("OD-2 owner key-check probe (razorpay-reconcile, CRON_SECRET-protected)", () => {
  const SECRET_VALUE = "probe-secret-value-0123456789";
  const testConfig = resolveRazorpayConfig((k) => ({ RAZORPAY_KEY_ID: "rzp_" + "test_PROBEKEY01", RAZORPAY_KEY_SECRET: SECRET_VALUE })[k]);

  it("is not a probe for a normal reconcile body", async () => {
    for (const body of [null, {}, { probe: "something" }]) expect(await handleKeyCheckProbe(body, testConfig, () => ({ ping: vi.fn() }))).toBeNull();
  });

  it("'config' reports the mode only - no Razorpay call, no key or secret in the reply", async () => {
    const ping = vi.fn();
    const res = await handleKeyCheckProbe({ probe: "config" }, testConfig, () => ({ ping }));
    expect(res).toEqual({ status: 200, body: { probe: "config", ok: true, mode: "test", key_mode: "test" } });
    expect(ping).not.toHaveBeenCalled();
    const text = JSON.stringify(res);
    expect(text).not.toContain("PROBEKEY01");
    expect(text).not.toContain(SECRET_VALUE);
  });

  it("'config' reports a refused live key as an error code (the server-side live-key refusal stays)", async () => {
    const live = resolveRazorpayConfig((k) => ({ RAZORPAY_KEY_ID: "rzp_" + "live_PROBEKEY01", RAZORPAY_KEY_SECRET: SECRET_VALUE })[k]);
    expect(await handleKeyCheckProbe({ probe: "config" }, live, () => ({ ping: vi.fn() }))).toEqual({
      status: 200,
      body: { probe: "config", ok: false, error: "live_key_in_test_mode" },
    });
  });

  it("'api' does one read-only call and reports ok / auth_failed / error only", async () => {
    expect((await handleKeyCheckProbe({ probe: "api" }, testConfig, () => ({ ping: async () => {} })))!.body).toMatchObject({ ok: true, api: "ok", mode: "test" });
    const bad = await handleKeyCheckProbe({ probe: "api" }, testConfig, () => ({ ping: async () => { throw new RazorpayApiError(401, "Authentication failed"); } }));
    expect(bad!.body).toEqual({ probe: "api", ok: false, mode: "test", key_mode: "test", api: "auth_failed", http_status: 401 });
    const down = await handleKeyCheckProbe({ probe: "api" }, testConfig, () => ({ ping: async () => { throw new Error("boom"); } }));
    expect(down!.body).toMatchObject({ ok: false, api: "error", http_status: 0 });
  });
});

describe("createRazorpayApi: new read-only calls", () => {
  it("fetchPaymentRefunds GETs /payments/:id/refunds; ping GETs /payments?count=1", async () => {
    const fetchImpl = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ items: [{ id: "rfnd_Q1", amount: 5, status: "processed" }] }), { status: 200 }));
    const api = createRazorpayApi("rzp_test_abcdefgh", "secret_secret_secret", fetchImpl as unknown as typeof fetch, "https://api.example.test/v1");
    expect(await api.fetchPaymentRefunds("pay_Q1")).toEqual([{ id: "rfnd_Q1", amount: 5, status: "processed" }]);
    await api.ping();
    expect(fetchImpl.mock.calls.map((c) => [c[0], c[1]?.method])).toEqual([
      ["https://api.example.test/v1/payments/pay_Q1/refunds?count=100", "GET"],
      ["https://api.example.test/v1/payments?count=1", "GET"],
    ]);
  });
});
