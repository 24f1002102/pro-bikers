// @vitest-environment node
/**
 * Tests the pure Razorpay logic shared by the three Edge Functions (supabase/functions/_shared/razorpay.ts).
 * Signatures are computed independently with node:crypto, so a bug in the Web Crypto HMAC would show up here.
 */
import { createHmac } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import {
  createRazorpayApi,
  handleCreateOrder,
  handleVerifyPayment,
  handleWebhook,
  HANDLED_WEBHOOK_EVENTS,
  toPaise,
  verifyPaymentSignature,
  verifyWebhookSignature,
  type BeginCheckoutResult,
  type PayableOrder,
  type RazorpayApi,
  type RazorpayPayment,
} from "../../../supabase/functions/_shared/razorpay";

const KEY_SECRET = "test_key_secret";
const WEBHOOK_SECRET = "test_webhook_secret";
const USER = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";

const hmac = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");

function order(over: Partial<PayableOrder> = {}): PayableOrder {
  return {
    id: ORDER_ID,
    user_id: USER,
    order_number: "PB-20261121-0001",
    total_amount: 2999.5,
    payment_method: "razorpay",
    payment_status: "pending",
    order_status: "placed",
    razorpay_order_id: null,
    customer_name: "Asha",
    customer_email: "asha@example.com",
    customer_phone: "9000000001",
    ...over,
  };
}

function fakeApi(payment: Partial<RazorpayPayment> = {}): RazorpayApi & { createOrder: ReturnType<typeof vi.fn> } {
  const p: RazorpayPayment = { id: "pay_A1", order_id: "order_R1", amount: 299950, currency: "INR", status: "captured", ...payment };
  return {
    createOrder: vi.fn(async (input: { amount: number }) => ({ id: "order_R1", amount: input.amount, currency: "INR" })),
    fetchPayment: vi.fn(async () => p),
    capturePayment: vi.fn(async () => ({ ...p, status: "captured" as const })),
  };
}

describe("toPaise", () => {
  it("converts rupees to integer paise without float drift", () => {
    expect(toPaise(2999.5)).toBe(299950);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise(1499.99)).toBe(149999);
  });
});

describe("signatures", () => {
  it("payment signature = HMAC(key_secret, order_id|payment_id)", async () => {
    const sig = hmac(KEY_SECRET, "order_R1|pay_A1");
    expect(await verifyPaymentSignature(KEY_SECRET, "order_R1", "pay_A1", sig)).toBe(true);
    expect(await verifyPaymentSignature(KEY_SECRET, "order_R1", "pay_OTHER", sig)).toBe(false);
    expect(await verifyPaymentSignature("wrong_secret", "order_R1", "pay_A1", sig)).toBe(false);
    expect(await verifyPaymentSignature(KEY_SECRET, "order_R1", "pay_A1", "")).toBe(false);
    expect(await verifyPaymentSignature("", "order_R1", "pay_A1", sig)).toBe(false);
  });

  it("webhook signature is over the raw body - re-serialised JSON does not verify", async () => {
    const raw = '{"event":"payment.captured",  "payload":{}}';
    expect(await verifyWebhookSignature(WEBHOOK_SECRET, raw, hmac(WEBHOOK_SECRET, raw))).toBe(true);
    expect(await verifyWebhookSignature(WEBHOOK_SECRET, JSON.stringify(JSON.parse(raw)), hmac(WEBHOOK_SECRET, raw))).toBe(false);
  });
});

describe("handleCreateOrder", () => {
  const deps = (o: PayableOrder | null, api = fakeApi()) => ({
    keyId: "rzp_test_abc",
    mode: "test" as const,
    isAllowed: vi.fn(async () => true),
    api,
    loadOrder: vi.fn(async () => o),
    attach: vi.fn(async (_id: string, rzp: string) => rzp),
    beginCheckout: vi.fn(async (): Promise<BeginCheckoutResult> => ({ ok: true, checkout_timeout_seconds: 900, pay_by: "2026-11-27T09:30:00Z" })),
  });

  it("creates a Razorpay order for the server-side total in paise and returns checkout options", async () => {
    const d = deps(order());
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, d);
    expect(res.status).toBe(200);
    expect(d.api.createOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: 299950, currency: "INR", receipt: "PB-20261121-0001" }));
    expect(d.attach).toHaveBeenCalledWith(ORDER_ID, "order_R1");
    expect(res.body).toMatchObject({ key_id: "rzp_test_abc", razorpay_order_id: "order_R1", amount: 299950, currency: "INR" });
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });

  it("reuses an existing Razorpay order instead of creating a second one (retry)", async () => {
    const d = deps(order({ razorpay_order_id: "order_Existing" }));
    const res = await handleCreateOrder({ order_id: ORDER_ID }, USER, d);
    expect(res.body.razorpay_order_id).toBe("order_Existing");
    expect(d.api.createOrder).not.toHaveBeenCalled();
  });

  it("returns the stored id when a concurrent call attached first", async () => {
    const d = deps(order());
    d.attach.mockResolvedValueOnce("order_Winner");
    expect((await handleCreateOrder({ order_id: ORDER_ID }, USER, d)).body.razorpay_order_id).toBe("order_Winner");
  });

  it.each([
    ["signed out", order(), null, 401, "not_signed_in"],
    ["someone else's order", order({ user_id: "33333333-3333-4333-8333-333333333333" }), USER, 404, "order_not_found"],
    ["missing order", null, USER, 404, "order_not_found"],
    ["a COD order", order({ payment_method: "cod" }), USER, 400, "not_an_online_order"],
    ["an already-paid order", order({ payment_status: "paid" }), USER, 409, "already_paid"],
    ["a cancelled order", order({ order_status: "cancelled" }), USER, 409, "order_not_payable"],
  ] as const)("refuses %s", async (_label, o, user, status, error) => {
    const d = deps(o);
    const res = await handleCreateOrder({ order_id: ORDER_ID }, user, d);
    expect(res).toEqual({ status, body: { error } });
    expect(d.api.createOrder).not.toHaveBeenCalled();
  });

  it("rejects a malformed order id without touching the database", async () => {
    const d = deps(order());
    expect((await handleCreateOrder({ order_id: "1; drop table" }, USER, d)).status).toBe(400);
    expect(d.loadOrder).not.toHaveBeenCalled();
  });

  // Audit H1 (phase-10/004): online payments switched off / not allowed for this user, or the order's mode differs
  // from the keys' mode -> never open checkout.
  it("refuses when online payments are not available to this user", async () => {
    const d = deps(order());
    d.isAllowed.mockResolvedValueOnce(false);
    expect(await handleCreateOrder({ order_id: ORDER_ID }, USER, d)).toEqual({ status: 403, body: { error: "online_payments_unavailable" } });
    expect(d.isAllowed).toHaveBeenCalledWith(USER);
    expect(d.api.createOrder).not.toHaveBeenCalled();
  });

  it("refuses to take a test-mode order with live keys (and a live order with test keys)", async () => {
    const live = { ...deps(order({ payment_mode: "test" })), mode: "live" as const };
    expect(await handleCreateOrder({ order_id: ORDER_ID }, USER, live)).toEqual({ status: 409, body: { error: "payment_mode_mismatch" } });
    const test = deps(order({ payment_mode: "live" }));
    expect(await handleCreateOrder({ order_id: ORDER_ID }, USER, test)).toEqual({ status: 409, body: { error: "payment_mode_mismatch" } });
    expect(test.api.createOrder).not.toHaveBeenCalled();
    // An order from before 004 (payment_mode NULL) counts as test.
    expect((await handleCreateOrder({ order_id: ORDER_ID }, USER, deps(order({ payment_mode: null })))).status).toBe(200);
  });
});

describe("handleVerifyPayment", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    razorpay_order_id: "order_R1",
    razorpay_payment_id: "pay_A1",
    razorpay_signature: hmac(KEY_SECRET, "order_R1|pay_A1"),
    ...over,
  });

  it("verifies, re-fetches the payment and marks paid with Razorpay's amount", async () => {
    const markPaid = vi.fn(async () => ({ result: "paid" as const, order_number: "PB-1" }));
    const res = await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api: fakeApi(), markPaid });
    expect(res).toEqual({ status: 200, body: { status: "paid", order_number: "PB-1", duplicate: false } });
    expect(markPaid).toHaveBeenCalledWith("order_R1", "pay_A1", 299950, "verify");
  });

  it("rejects a forged signature and never marks paid", async () => {
    const markPaid = vi.fn();
    const res = await handleVerifyPayment(body({ razorpay_signature: hmac("attacker", "order_R1|pay_A1") }), { keySecret: KEY_SECRET, api: fakeApi(), markPaid });
    expect(res).toEqual({ status: 400, body: { error: "invalid_signature" } });
    expect(markPaid).not.toHaveBeenCalled();
  });

  it("rejects a payment that belongs to a different Razorpay order", async () => {
    const markPaid = vi.fn();
    const res = await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api: fakeApi({ order_id: "order_Other" }), markPaid });
    expect(res.body).toEqual({ error: "payment_order_mismatch" });
    expect(markPaid).not.toHaveBeenCalled();
  });

  it("captures an authorized payment before marking paid", async () => {
    const api = fakeApi({ status: "authorized" });
    const markPaid = vi.fn(async () => ({ result: "paid" as const }));
    await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api, markPaid });
    expect(api.capturePayment).toHaveBeenCalledWith("pay_A1", 299950);
    expect(markPaid).toHaveBeenCalled();
  });

  // Audit M2: never capture an authorization that does not match our order total.
  it("does not capture an authorized payment for a different amount than the order total", async () => {
    const api = fakeApi({ status: "authorized", amount: 100 });
    const markPaid = vi.fn();
    const res = await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api, markPaid, expectedPaise: async () => 299950 });
    expect(res).toEqual({ status: 409, body: { error: "amount_mismatch" } });
    expect(api.capturePayment).not.toHaveBeenCalled();
    expect(markPaid).not.toHaveBeenCalled();
  });

  it("maps a recorded amount_mismatch result (razorpay_mark_paid v2) to 409", async () => {
    const markPaid = vi.fn(async () => ({ result: "amount_mismatch" as const }));
    const res = await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api: fakeApi(), markPaid });
    expect(res).toEqual({ status: 409, body: { error: "amount_mismatch" } });
  });

  it("answers 'pending' (not failed) while the payment has not been captured yet", async () => {
    const markPaid = vi.fn();
    const res = await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api: fakeApi({ status: "created" }), markPaid });
    expect(res).toEqual({ status: 202, body: { status: "pending" } });
    expect(markPaid).not.toHaveBeenCalled();
  });

  it("maps the database's amount_mismatch to 409", async () => {
    const markPaid = vi.fn(async () => {
      throw new Error("amount_mismatch:299950:100");
    });
    expect((await handleVerifyPayment(body(), { keySecret: KEY_SECRET, api: fakeApi(), markPaid })).status).toBe(409);
  });

  it("rejects malformed ids", async () => {
    const res = await handleVerifyPayment(body({ razorpay_payment_id: "../../x" }), { keySecret: KEY_SECRET, api: fakeApi(), markPaid: vi.fn() });
    expect(res.status).toBe(400);
  });
});

describe("handleWebhook", () => {
  const event = (type: string, payment: Partial<RazorpayPayment> | null = { id: "pay_W1", order_id: "order_W1", amount: 10000, status: "captured" }) =>
    JSON.stringify({ event: type, payload: payment ? { payment: { entity: payment } } : {} });

  const deps = () => ({
    webhookSecret: WEBHOOK_SECRET,
    markPaid: vi.fn(async () => ({ result: "paid" as const })),
    markFailed: vi.fn(async () => ({ result: "failed" })),
    syncRefunds: vi.fn(async () => ({ result: "synced" as const, payment_status: "refunded" })),
    recordEvent: vi.fn(async () => true),
    log: vi.fn(),
  });

  it("handles exactly the events the Dashboard registration must tick", () => {
    expect([...HANDLED_WEBHOOK_EVENTS].sort()).toEqual(["order.paid", "payment.captured", "payment.failed", "refund.failed", "refund.processed"]);
  });

  it("rejects a bad signature with 400 and touches nothing", async () => {
    const d = deps();
    const raw = event("payment.captured");
    expect((await handleWebhook(raw, hmac("wrong", raw), "evt_1", d)).status).toBe(400);
    expect(d.markPaid).not.toHaveBeenCalled();
    expect(d.recordEvent).not.toHaveBeenCalled();
  });

  it.each(["payment.captured", "order.paid"])("%s marks the order paid with the webhook amount, then records the event", async (type) => {
    const d = deps();
    const raw = event(type);
    const res = await handleWebhook(raw, hmac(WEBHOOK_SECRET, raw), "evt_2", d);
    expect(res).toEqual({ status: 200, body: { received: true, result: "paid" } });
    expect(d.markPaid).toHaveBeenCalledWith("order_W1", "pay_W1", 10000, "webhook");
    expect(d.recordEvent).toHaveBeenCalledWith("evt_2", type, JSON.parse(raw));
  });

  it("payment.failed marks failed with Razorpay's reason", async () => {
    const d = deps();
    const raw = event("payment.failed", { id: "pay_F1", order_id: "order_F1", amount: 10000, status: "failed", error_description: "Card declined" });
    await handleWebhook(raw, hmac(WEBHOOK_SECRET, raw), "evt_3", d);
    expect(d.markFailed).toHaveBeenCalledWith("order_F1", "pay_F1", "Card declined");
  });

  it("acknowledges (2xx) unhandled events and payments without an order, so Razorpay never disables the webhook", async () => {
    const d = deps();
    for (const raw of [event("refund.processed"), event("payment.captured", { id: "pay_X", order_id: null, amount: 1, status: "captured" })]) {
      expect((await handleWebhook(raw, hmac(WEBHOOK_SECRET, raw), null, d)).status).toBe(200);
    }
    expect(d.markPaid).not.toHaveBeenCalled();
  });

  it("acknowledges an amount mismatch (retrying cannot fix it) and logs it loudly", async () => {
    const d = deps();
    d.markPaid.mockRejectedValueOnce(new Error("amount_mismatch:1:2"));
    const raw = event("payment.captured");
    const res = await handleWebhook(raw, hmac(WEBHOOK_SECRET, raw), "evt_4", d);
    expect(res.body).toMatchObject({ result: "amount_mismatch" });
    expect(d.log).toHaveBeenCalled();
  });

  it("lets a transient database error bubble up (so the function answers 5xx and Razorpay retries) without recording the event", async () => {
    const d = deps();
    d.markPaid.mockRejectedValueOnce(new Error("connection reset"));
    const raw = event("payment.captured");
    await expect(handleWebhook(raw, hmac(WEBHOOK_SECRET, raw), "evt_5", d)).rejects.toThrow("connection reset");
    expect(d.recordEvent).not.toHaveBeenCalled();
  });
});

describe("createRazorpayApi", () => {
  it("uses Basic auth with key id/secret and posts integer paise", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "order_N1", amount: 500, currency: "INR" }), { status: 200 }));
    const api = createRazorpayApi("rzp_test_id", "sekret", fetchImpl as unknown as typeof fetch);
    await api.createOrder({ amount: 500, currency: "INR", receipt: "r1", notes: {} });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/orders");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa("rzp_test_id:sekret")}`);
    expect(JSON.parse(init.body as string)).toMatchObject({ amount: 500, currency: "INR" });
  });

  it("surfaces Razorpay's error description", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { description: "Authentication failed" } }), { status: 401 }));
    const api = createRazorpayApi("a", "b", fetchImpl as unknown as typeof fetch);
    await expect(api.fetchPayment("pay_1")).rejects.toThrow("Authentication failed");
  });
});
