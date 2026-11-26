/**
 * Pure, Deno-free TypeScript shared by the Razorpay Edge Functions (razorpay-create-order,
 * razorpay-verify-payment, razorpay-payment-status, razorpay-reconcile, razorpay-refund, razorpay-webhook). No Supabase client and no Deno API: the database RPCs and the
 * Razorpay REST calls are injected, which is what lets src/test/razorpay/*.test.ts run this file in plain
 * Node. HMAC uses Web Crypto (globalThis.crypto.subtle), available in both Deno and Node 18+.
 *
 * Money: every amount sent to or received from Razorpay is integer paise (Rs 1 = 100 paise). Our orders
 * table stores rupees (numeric), so the conversion happens in exactly one place: toPaise().
 *
 * Trust model:
 *   - The amount always comes from OUR orders row (server-computed by create_order), never from the browser.
 *   - An order is marked paid only after (a) the checkout signature verifies with the key secret, or (b) the
 *     webhook signature verifies with the webhook secret. razorpay_mark_paid() then re-checks the amount
 *     against the order total in the database.
 *   - The webhook is the source of truth; the browser verify call is a fast path that may never happen.
 *   - Refunds (sprint 2026-11-26, R-M2): whatever Razorpay reports (GET /payments/:id/refunds, refund.* webhooks,
 *     reconcile) is synced into the razorpay_refunds ledger by razorpay_sync_refunds (phase-10/006), which decides
 *     "fully refunded" from the SUM of the order's non-failed refunds.
 *   - Late payments (R-M1): razorpay_begin_checkout (phase-10/005) refuses a checkout session in the last 30 min
 *     before the order expires, and the browser closes checkout after checkout_timeout_seconds (900 s).
 */

// ------------------------------------------------------------------
// Crypto
// ------------------------------------------------------------------

const encoder = new TextEncoder();

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison (for equal lengths; a length difference is not secret). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checkout handler signature: HMAC-SHA256(key_secret, "<order_id>|<payment_id>"). NOT the webhook secret. */
export async function verifyPaymentSignature(keySecret: string, razorpayOrderId: string, razorpayPaymentId: string, signature: string): Promise<boolean> {
  if (!keySecret || !signature) return false;
  const expected = await hmacSha256Hex(keySecret, `${razorpayOrderId}|${razorpayPaymentId}`);
  return timingSafeEqual(expected, signature.toLowerCase());
}

/** Webhook signature: HMAC-SHA256(webhook_secret, raw request body). Must be the untouched body text. */
export async function verifyWebhookSignature(webhookSecret: string, rawBody: string, signature: string): Promise<boolean> {
  if (!webhookSecret || !signature) return false;
  const expected = await hmacSha256Hex(webhookSecret, rawBody);
  return timingSafeEqual(expected, signature.toLowerCase());
}

export function toPaise(rupees: number): number {
  return Math.round(Number(rupees) * 100);
}

// ------------------------------------------------------------------
// HTTP helpers
// ------------------------------------------------------------------

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export function toResponse(result: HandlerResult, cors = true): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json", ...(cors ? CORS_HEADERS : {}) },
  });
}

const RZP_ORDER_ID = /^order_[A-Za-z0-9]+$/;
const RZP_PAYMENT_ID = /^pay_[A-Za-z0-9]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ------------------------------------------------------------------
// Configuration (secrets are read ONLY from the Edge Function environment)
// ------------------------------------------------------------------

/**
 * RAZORPAY_MODE (secret, optional): "test" (the DEFAULT, also when unset) or "live".
 *   - test: only a rzp_test_ key is accepted. A rzp_live_ key left in the secrets by mistake is REFUSED, so
 *     real money can never move while the site is still being tested.
 *   - live: only a rzp_live_ key is accepted (a test key would silently take no real payments).
 * Any other value is a configuration error (fail closed). Error codes never contain a secret value.
 */
export type RazorpayMode = "test" | "live";

export type RazorpayConfigResult =
  | { ok: true; keyId: string; keySecret: string; mode: RazorpayMode }
  | { ok: false; error: string };

const RZP_KEY_ID = /^rzp_(test|live)_[A-Za-z0-9]{8,}$/;

export function resolveRazorpayConfig(get: (key: string) => string | undefined): RazorpayConfigResult {
  const keyId = get("RAZORPAY_KEY_ID")?.trim() ?? "";
  const keySecret = get("RAZORPAY_KEY_SECRET")?.trim() ?? "";
  const rawMode = (get("RAZORPAY_MODE")?.trim() || "test").toLowerCase();
  if (rawMode !== "test" && rawMode !== "live") return { ok: false, error: "invalid_razorpay_mode" };
  const mode: RazorpayMode = rawMode;
  if (!keyId || !keySecret) return { ok: false, error: "missing_razorpay_keys" };
  const match = RZP_KEY_ID.exec(keyId);
  if (!match) return { ok: false, error: "invalid_razorpay_key_id" };
  if (keySecret === keyId || keySecret.length < 16) return { ok: false, error: "invalid_razorpay_key_secret" };
  if (match[1] === "live" && mode !== "live") return { ok: false, error: "live_key_in_test_mode" };
  if (match[1] === "test" && mode === "live") return { ok: false, error: "test_key_in_live_mode" };
  return { ok: true, keyId, keySecret, mode };
}

// ------------------------------------------------------------------
// Razorpay REST client (fetch-based; no SDK dependency)
// ------------------------------------------------------------------

/** Upper bound for one Razorpay API call, so a hung connection cannot stall the function. */
export const RAZORPAY_TIMEOUT_MS = 15_000;

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  error_description?: string | null;
  /** Paise already refunded (partial refunds leave status 'captured'). */
  amount_refunded?: number | null;
  /** 'partial' | 'full' | null, as reported by Razorpay. */
  refund_status?: string | null;
}

export interface RazorpayRefund {
  id: string;
  payment_id?: string;
  amount: number;
  status: "pending" | "processed" | "failed" | string;
}

export interface RazorpayApi {
  createOrder(input: { amount: number; currency: "INR"; receipt: string; notes: Record<string, string> }): Promise<RazorpayOrder>;
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
  capturePayment(paymentId: string, amount: number): Promise<RazorpayPayment>;
}

/** POST /v1/payments/:id/refund - a full or partial refund of one captured payment. */
export interface RazorpayRefundApi {
  refundPayment(paymentId: string, amount: number, notes: Record<string, string>): Promise<RazorpayRefund>;
}

/** GET /v1/orders/:id/payments - every payment attempt made against one Razorpay order. */
export interface RazorpayOrderPaymentsApi {
  fetchOrderPayments(razorpayOrderId: string): Promise<RazorpayPayment[]>;
}

/** GET /v1/payments/:id/refunds - every refund of one payment, wherever it was made (app, Dashboard, API). */
export interface RazorpayPaymentRefundsApi {
  fetchPaymentRefunds(paymentId: string): Promise<RazorpayRefund[]>;
}

/** GET /v1/payments?count=1 - a read-only authenticated call, used only by the owner's key-check probe (OD-2). */
export interface RazorpayPingApi {
  ping(): Promise<void>;
}

export class RazorpayApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function createRazorpayApi(
  keyId: string,
  keySecret: string,
  fetchImpl: typeof fetch = fetch,
  baseUrl = "https://api.razorpay.com/v1",
  timeoutMs = RAZORPAY_TIMEOUT_MS
): RazorpayApi & RazorpayOrderPaymentsApi & RazorpayRefundApi & RazorpayPaymentRefundsApi & RazorpayPingApi {
  const auth = `Basic ${btoa(`${keyId}:${keySecret}`)}`;
  const call = async <T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> => {
    let resp: Response;
    try {
      resp = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: { Authorization: auth, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined,
      });
    } catch (e) {
      // Network error or timeout. Never include the request (it carries the Authorization header).
      const name = (e as Error)?.name ?? "";
      throw new RazorpayApiError(0, name === "TimeoutError" || name === "AbortError" ? "razorpay_timeout" : "razorpay_network_error");
    }
    const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      const err = json.error as { description?: string } | undefined;
      throw new RazorpayApiError(resp.status, err?.description ?? `razorpay_http_${resp.status}`);
    }
    return json as T;
  };
  return {
    createOrder: (input) => call<RazorpayOrder>("POST", "/orders", input),
    fetchPayment: (id) => call<RazorpayPayment>("GET", `/payments/${encodeURIComponent(id)}`),
    capturePayment: (id, amount) => call<RazorpayPayment>("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount, currency: "INR" }),
    refundPayment: (id, amount, notes) => call<RazorpayRefund>("POST", `/payments/${encodeURIComponent(id)}/refund`, { amount, speed: "normal", notes }),
    fetchOrderPayments: async (id) => {
      const res = await call<{ items?: RazorpayPayment[] }>("GET", `/orders/${encodeURIComponent(id)}/payments`);
      return Array.isArray(res.items) ? res.items : [];
    },
    fetchPaymentRefunds: async (id) => {
      const res = await call<{ items?: RazorpayRefund[] }>("GET", `/payments/${encodeURIComponent(id)}/refunds?count=100`);
      return Array.isArray(res.items) ? res.items : [];
    },
    ping: async () => {
      await call<unknown>("GET", "/payments?count=1");
    },
  };
}

// ------------------------------------------------------------------
// razorpay-create-order
// ------------------------------------------------------------------

/** The subset of an orders row the create-order handler needs (loaded with service_role). */
export interface PayableOrder {
  id: string;
  user_id: string | null;
  order_number: string | null;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  order_status: string;
  razorpay_order_id: string | null;
  /** Phase 10/004: 'test' | 'live', stamped when the order was created (NULL before 004 = treated as 'test'). */
  payment_mode?: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
}

/** razorpay_begin_checkout RPC (phase-10/005). */
export type BeginCheckoutResult =
  | { ok: true; expires_at?: string; pay_by?: string; checkout_timeout_seconds?: number }
  | { ok: false; error: string; expires_at?: string; pay_by?: string };

/** Razorpay checkout `timeout` (seconds) when the database does not say otherwise (R-M1(b)). */
export const CHECKOUT_TIMEOUT_SECONDS = 900;

const BEGIN_CHECKOUT_REFUSALS: Record<string, number> = {
  order_expiring: 409,
  order_not_payable: 409,
  already_paid: 409,
  not_an_online_order: 400,
  order_not_found: 404,
};

export interface CreateOrderDeps {
  keyId: string;
  /** The mode of the configured keys (resolveRazorpayConfig). Must match the order's payment_mode. */
  mode: RazorpayMode;
  /** online_payments_allowed_for(user) RPC (phase-10/004): is online payment switched on for this user right now? */
  isAllowed: (userId: string) => Promise<boolean>;
  api: RazorpayApi;
  loadOrder: (orderId: string) => Promise<PayableOrder | null>;
  /** razorpay_attach_order RPC; returns the Razorpay order id actually stored (first writer wins). */
  attach: (orderId: string, razorpayOrderId: string) => Promise<string>;
  /**
   * Optional: asks Razorpay whether the existing Razorpay order was already paid (a delayed payment the browser
   * never confirmed) before opening checkout again, so a retry can never charge the customer twice.
   */
  reconcile?: (razorpayOrderId: string, expectedPaise: number) => Promise<ReconcileOutcome>;
  /**
   * razorpay_begin_checkout RPC (phase-10/005, R-M1): re-checks the order under a row lock with the DATABASE clock and
   * the live TTL setting, refuses 'order_expiring' in the last 30 min before auto-expiry, and stamps the checkout
   * time (expire_unconfirmed_orders keeps an order whose checkout was opened in the last 30 min).
   */
  beginCheckout: (orderId: string) => Promise<BeginCheckoutResult>;
}

export async function handleCreateOrder(input: unknown, userId: string | null, deps: CreateOrderDeps): Promise<HandlerResult> {
  if (!userId) return { status: 401, body: { error: "not_signed_in" } };
  const orderId = (input as { order_id?: unknown } | null)?.order_id;
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { status: 400, body: { error: "invalid_request" } };

  const order = await deps.loadOrder(orderId);
  // Someone else's order looks exactly like a missing one.
  if (!order || order.user_id !== userId) return { status: 404, body: { error: "order_not_found" } };
  if (order.payment_method !== "razorpay") return { status: 400, body: { error: "not_an_online_order" } };
  if (order.payment_status === "paid" || order.payment_status === "refunded") return { status: 409, body: { error: "already_paid" } };
  if (order.order_status !== "placed") return { status: 409, body: { error: "order_not_payable" } };
  // H1: online payments must be switched on for this user (test mode: admins/testers only), and a test-mode order
  // can only be paid with test keys (and live with live), so a test payment can never pass for real money.
  if (!(await deps.isAllowed(userId))) return { status: 403, body: { error: "online_payments_unavailable" } };
  if ((order.payment_mode ?? "test") !== deps.mode) return { status: 409, body: { error: "payment_mode_mismatch" } };

  const amount = toPaise(order.total_amount);
  if (!Number.isInteger(amount) || amount < 100) return { status: 400, body: { error: "invalid_amount" } };

  let razorpayOrderId = order.razorpay_order_id;
  if (razorpayOrderId && deps.reconcile) {
    const outcome = await deps.reconcile(razorpayOrderId, amount);
    if (outcome === "paid" || outcome === "already_paid" || outcome === "duplicate_payment") {
      return { status: 409, body: { error: "already_paid" } };
    }
  }
  // R-M1(a): never open (or reopen) checkout for an order about to auto-expire - a payment could land after the
  // order was cancelled and its stock released. Checked before a Razorpay order is created.
  const checkout = await deps.beginCheckout(order.id);
  if (!checkout || checkout.ok !== true) {
    const refused = (checkout ?? {}) as { error?: unknown };
    const code = typeof refused.error === "string" && refused.error in BEGIN_CHECKOUT_REFUSALS ? refused.error : "order_not_payable";
    return { status: BEGIN_CHECKOUT_REFUSALS[code], body: { error: code } };
  }
  const timeoutSeconds =
    Number.isInteger(checkout.checkout_timeout_seconds) && checkout.checkout_timeout_seconds! >= 60 && checkout.checkout_timeout_seconds! <= CHECKOUT_TIMEOUT_SECONDS
      ? checkout.checkout_timeout_seconds!
      : CHECKOUT_TIMEOUT_SECONDS;
  if (!razorpayOrderId) {
    const created = await deps.api.createOrder({
      amount,
      currency: "INR",
      receipt: (order.order_number ?? order.id).slice(0, 40),
      notes: { order_id: order.id, order_number: order.order_number ?? "" },
    });
    if (created.amount !== amount) return { status: 502, body: { error: "razorpay_amount_mismatch" } };
    razorpayOrderId = await deps.attach(order.id, created.id);
  }

  return {
    status: 200,
    body: {
      key_id: deps.keyId,
      razorpay_order_id: razorpayOrderId,
      amount,
      currency: "INR",
      order_number: order.order_number,
      checkout_timeout_seconds: timeoutSeconds,
      pay_by: checkout.pay_by ?? null,
      prefill: {
        name: order.customer_name ?? "",
        email: order.customer_email ?? "",
        contact: order.customer_phone ?? "",
      },
    },
  };
}

// ------------------------------------------------------------------
// razorpay-verify-payment
// ------------------------------------------------------------------

export type MarkPaidResult = {
  /** 'amount_mismatch' is returned (and recorded for a refund) by razorpay_mark_paid v2 (phase-10/004); v1 raised it. */
  result: "paid" | "already_paid" | "duplicate_payment" | "not_found" | "amount_mismatch";
  order_number?: string | null;
};

export interface VerifyDeps {
  keySecret: string;
  api: RazorpayApi;
  /**
   * Our order total in paise for a Razorpay order id (null when it is not ours). Used to refuse capturing an
   * authorized payment for a different amount - an uncaptured authorization is released by Razorpay on its own.
   */
  expectedPaise?: (razorpayOrderId: string) => Promise<number | null>;
  /** razorpay_mark_paid RPC. Throws (e.g. 'amount_mismatch:...') when the database refuses. */
  markPaid: (razorpayOrderId: string, paymentId: string, amountPaise: number, source: "verify" | "webhook") => Promise<MarkPaidResult>;
}

export async function handleVerifyPayment(input: unknown, deps: VerifyDeps): Promise<HandlerResult> {
  const body = (input ?? {}) as Record<string, unknown>;
  const orderId = body.razorpay_order_id;
  const paymentId = body.razorpay_payment_id;
  const signature = body.razorpay_signature;
  if (typeof orderId !== "string" || !RZP_ORDER_ID.test(orderId) || typeof paymentId !== "string" || !RZP_PAYMENT_ID.test(paymentId) || typeof signature !== "string") {
    return { status: 400, body: { error: "invalid_request" } };
  }

  if (!(await verifyPaymentSignature(deps.keySecret, orderId, paymentId, signature))) {
    return { status: 400, body: { error: "invalid_signature" } };
  }

  // The signature proves Razorpay issued this payment for this order; re-fetch it for the real amount/status.
  let payment = await deps.api.fetchPayment(paymentId);
  if (payment.order_id !== orderId) return { status: 400, body: { error: "payment_order_mismatch" } };

  if (payment.status === "authorized") {
    // Accounts with auto-capture switched off: capture now - but only an authorization of exactly our total.
    const expected = deps.expectedPaise ? await deps.expectedPaise(orderId) : null;
    if (expected !== null && payment.amount !== expected) return { status: 409, body: { error: "amount_mismatch" } };
    payment = await deps.api.capturePayment(paymentId, payment.amount);
  }
  if (payment.status !== "captured") {
    // Still settling; the payment.captured webhook will finish the job.
    return { status: 202, body: { status: "pending" } };
  }

  try {
    const res = await deps.markPaid(orderId, paymentId, payment.amount, "verify");
    if (res.result === "not_found") return { status: 404, body: { error: "order_not_found" } };
    if (res.result === "amount_mismatch") return { status: 409, body: { error: "amount_mismatch" } };
    return { status: 200, body: { status: "paid", order_number: res.order_number ?? null, duplicate: res.result === "duplicate_payment" } };
  } catch (e) {
    const msg = (e as Error).message ?? "";
    if (msg.includes("amount_mismatch")) return { status: 409, body: { error: "amount_mismatch" } };
    throw e;
  }
}

// ------------------------------------------------------------------
// Server-side reconciliation with the API keys (works WITHOUT the webhook)
// ------------------------------------------------------------------

export type ReconcileOutcome =
  | "paid" // this call recorded the payment
  | "already_paid" // the order was already recorded as paid with this payment
  | "duplicate_payment" // a different payment was already recorded: the store must refund this one
  | "pending" // nothing captured yet (still processing, or authorized for a different amount)
  | "failed" // every attempt failed; the order moved to payment 'failed' (the customer can retry)
  | "no_payment" // the customer never attempted to pay (abandoned checkout)
  | "amount_mismatch" // the database refused: the captured amount differs from the order total
  | "not_found"; // no order of ours carries this Razorpay order id

export interface ReconcileDeps {
  api: Pick<RazorpayApi, "capturePayment"> & RazorpayOrderPaymentsApi;
  markPaid: VerifyDeps["markPaid"];
  markFailed: (razorpayOrderId: string, paymentId: string, reason: string | null) => Promise<{ result: string }>;
}

/**
 * Asks Razorpay, server-side with the API key, what actually happened to one Razorpay order and records it.
 * This is the webhook-free source of truth for delayed and abandoned payments:
 *   - a captured payment -> razorpay_mark_paid (which re-checks the amount against the order total);
 *   - an authorized payment of exactly the order total -> captured first (accounts with auto-capture off);
 *   - only failed attempts -> razorpay_mark_failed (pending -> failed only; never downgrades 'paid');
 *   - anything else -> nothing is changed ('pending' / 'no_payment').
 * Recorded with source 'verify': the payment is verified directly with Razorpay's API, never from browser
 * input. `expectedPaise` comes from OUR orders row, never from the caller.
 */
export async function reconcileRazorpayOrder(razorpayOrderId: string, expectedPaise: number, deps: ReconcileDeps): Promise<ReconcileOutcome> {
  if (!RZP_ORDER_ID.test(razorpayOrderId) || !Number.isInteger(expectedPaise) || expectedPaise < 100) return "not_found";
  const payments = (await deps.api.fetchOrderPayments(razorpayOrderId)).filter(
    (p) => p && p.order_id === razorpayOrderId && typeof p.id === "string" && RZP_PAYMENT_ID.test(p.id)
  );

  let captured = payments.find((p) => p.status === "captured" && p.amount === expectedPaise) ?? payments.find((p) => p.status === "captured");
  if (!captured) {
    const authorized = payments.find((p) => p.status === "authorized" && p.amount === expectedPaise);
    if (authorized) {
      const after = await deps.api.capturePayment(authorized.id, authorized.amount);
      if (after.status !== "captured") return "pending";
      captured = after;
    }
  }

  if (captured) {
    try {
      return (await deps.markPaid(razorpayOrderId, captured.id, Number(captured.amount), "verify")).result;
    } catch (e) {
      if (((e as Error).message ?? "").includes("amount_mismatch")) return "amount_mismatch";
      throw e;
    }
  }

  if (payments.length === 0) return "no_payment";
  if (payments.every((p) => p.status === "failed")) {
    const last = payments[payments.length - 1];
    const res = await deps.markFailed(razorpayOrderId, last.id, last.error_description ?? null);
    return res.result === "not_found" ? "not_found" : "failed";
  }
  return "pending";
}

// ------------------------------------------------------------------
// razorpay-payment-status (signed-in customer: "did my payment go through?")
// ------------------------------------------------------------------

export interface PaymentStatusDeps {
  loadOrder: (orderId: string) => Promise<PayableOrder | null>;
  reconcile: (razorpayOrderId: string, expectedPaise: number) => Promise<ReconcileOutcome>;
  /**
   * R-L6: may this user trigger another Razorpay lookup now? (razorpay_rate_limit_hit, phase-10/007). When it says
   * no, the answer comes from our database only and Razorpay is not called; razorpay-reconcile still settles the order.
   */
  allowLookup?: (userId: string) => Promise<boolean>;
}

/** R-L6: Razorpay lookups allowed per user per window in razorpay-payment-status. */
export const PAYMENT_STATUS_RATE_LIMIT = { bucket: "payment_status", max: 20, windowSeconds: 300 } as const;

export type CustomerPaymentStatus = "paid" | "pending" | "failed" | "not_started" | "refunded";

/** The order's payment status for its owner, after asking Razorpay directly when it is not settled yet. */
export async function handlePaymentStatus(input: unknown, userId: string | null, deps: PaymentStatusDeps): Promise<HandlerResult> {
  if (!userId) return { status: 401, body: { error: "not_signed_in" } };
  const orderId = (input as { order_id?: unknown } | null)?.order_id;
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { status: 400, body: { error: "invalid_request" } };
  const order = await deps.loadOrder(orderId);
  // Someone else's order looks exactly like a missing one.
  if (!order || order.user_id !== userId) return { status: 404, body: { error: "order_not_found" } };
  if (order.payment_method !== "razorpay") return { status: 400, body: { error: "not_an_online_order" } };

  const reply = (status: CustomerPaymentStatus): HandlerResult => ({ status: 200, body: { status, order_number: order.order_number } });
  if (order.payment_status === "paid") return reply("paid");
  if (order.payment_status === "refunded") return reply("refunded");
  if (!order.razorpay_order_id) return reply("not_started");
  if (deps.allowLookup && !(await deps.allowLookup(userId))) {
    return { status: 200, body: { status: order.payment_status === "failed" ? "failed" : "pending", order_number: order.order_number, limited: true } };
  }

  switch (await deps.reconcile(order.razorpay_order_id, toPaise(order.total_amount))) {
    case "paid":
    case "already_paid":
    case "duplicate_payment":
      return reply("paid");
    case "failed":
      return reply("failed");
    case "no_payment":
      return reply(order.payment_status === "failed" ? "failed" : "not_started");
    default:
      return reply("pending");
  }
}

// ------------------------------------------------------------------
// razorpay-reconcile (scheduled safety net, authenticated with CRON_SECRET)
// ------------------------------------------------------------------

/** An online order whose payment is not settled yet (payment_status pending/failed, Razorpay order attached). */
export interface UnsettledOrder {
  id: string;
  razorpay_order_id: string;
  total_amount: number;
}

/** A recently paid online order, re-scanned for a second captured payment (M3). */
export interface PaidOrder {
  id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
}

// ------------------------------------------------------------------
// Refund sync (R-M2; phase-10/006 razorpay_sync_refunds)
// ------------------------------------------------------------------

const RZP_REFUND_ID = /^rfnd_[A-Za-z0-9]+$/;

/** One refund as razorpay_sync_refunds expects it. */
export interface SyncableRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
}

export type SyncRefundsResult = {
  result: "synced" | "not_found";
  payment_status?: string;
  recorded?: number;
  unchanged?: number;
  skipped?: number;
};

/** razorpay_sync_refunds RPC: records what Razorpay reports; "fully refunded" = SUM of non-failed refunds. */
export type SyncRefunds = (razorpayOrderId: string, refunds: SyncableRefund[]) => Promise<SyncRefundsResult>;

/** Did Razorpay refund any of this payment (fully, or partially - partial refunds leave status 'captured')? */
export function hasRefunds(p: Pick<RazorpayPayment, "status" | "amount_refunded">): boolean {
  return p.status === "refunded" || Number(p.amount_refunded ?? 0) > 0;
}

/** Keeps only well-formed refunds of THIS payment (a refund of another payment is never attributed to it). */
export function refundsOfPayment(refunds: RazorpayRefund[], paymentId: string): SyncableRefund[] {
  return (Array.isArray(refunds) ? refunds : [])
    .filter(
      (r) =>
        r &&
        typeof r.id === "string" &&
        RZP_REFUND_ID.test(r.id) &&
        (r.payment_id === undefined || r.payment_id === paymentId) &&
        Number.isInteger(Number(r.amount)) &&
        Number(r.amount) > 0
    )
    .map((r) => ({ id: r.id, payment_id: paymentId, amount: Number(r.amount), status: String(r.status ?? "pending") }));
}

/** Fetches every refund of one payment from Razorpay and records it (idempotent). */
export async function syncPaymentRefunds(
  razorpayOrderId: string,
  paymentId: string,
  deps: { api: RazorpayPaymentRefundsApi; syncRefunds: SyncRefunds }
): Promise<SyncRefundsResult> {
  if (!RZP_ORDER_ID.test(razorpayOrderId) || !RZP_PAYMENT_ID.test(paymentId)) return { result: "not_found" };
  const refunds = refundsOfPayment(await deps.api.fetchPaymentRefunds(paymentId), paymentId);
  return deps.syncRefunds(razorpayOrderId, refunds);
}

export interface PaidOrderScan {
  /** Captured payments other than the recorded one (reported to razorpay_mark_paid for a refund). */
  extra: number;
  /** Payments whose refunds were synced from Razorpay (Dashboard refunds included). */
  refundSyncs: number;
}

/**
 * One Razorpay lookup per PAID order (GET /orders/:id/payments), two checks:
 *   - M3: captured payments other than the recorded one -> razorpay_mark_paid (noted once for a refund + store email).
 *     Without the webhook this is the only way a double charge is ever noticed.
 *   - R-M2: any payment Razorpay reports as (partially) refunded -> its refunds are fetched and synced, so a refund
 *     made in the Razorpay Dashboard reaches the order (paid -> refunded once the SUM covers the total).
 */
export async function scanPaidOrder(
  order: PaidOrder,
  deps: { api: RazorpayOrderPaymentsApi & Partial<RazorpayPaymentRefundsApi>; markPaid: VerifyDeps["markPaid"]; syncRefunds?: SyncRefunds }
): Promise<PaidOrderScan> {
  if (!RZP_ORDER_ID.test(order.razorpay_order_id)) return { extra: 0, refundSyncs: 0 };
  const payments = (await deps.api.fetchOrderPayments(order.razorpay_order_id)).filter(
    (p) => p && p.order_id === order.razorpay_order_id && typeof p.id === "string" && RZP_PAYMENT_ID.test(p.id)
  );
  const extra = payments.filter((p) => p.status === "captured" && p.id !== order.razorpay_payment_id);
  for (const p of extra) await deps.markPaid(order.razorpay_order_id, p.id, Number(p.amount), "verify");

  let refundSyncs = 0;
  if (deps.syncRefunds && deps.api.fetchPaymentRefunds) {
    const refundsApi = { fetchPaymentRefunds: deps.api.fetchPaymentRefunds.bind(deps.api) };
    for (const p of payments.filter(hasRefunds)) {
      await syncPaymentRefunds(order.razorpay_order_id, p.id, { api: refundsApi, syncRefunds: deps.syncRefunds });
      refundSyncs++;
    }
  }
  return { extra: extra.length, refundSyncs };
}

/** M3 only (kept for callers that do not sync refunds). Returns how many extra payments were found. */
export async function scanPaidOrderForExtraPayments(
  order: PaidOrder,
  deps: { api: RazorpayOrderPaymentsApi; markPaid: VerifyDeps["markPaid"] }
): Promise<number> {
  return (await scanPaidOrder(order, { api: deps.api, markPaid: deps.markPaid })).extra;
}

export interface ReconcileBatchDeps {
  listUnsettled: (limit: number) => Promise<UnsettledOrder[]>;
  reconcile: (razorpayOrderId: string, expectedPaise: number) => Promise<ReconcileOutcome>;
  /** Optional M3 pass: recently paid online orders to re-scan for extra captured payments. */
  listRecentlyPaid?: (limit: number) => Promise<PaidOrder[]>;
  /** A number (extra payments, M3 only) or a full scan result (M3 + R-M2 refund sync). */
  scanPaid?: (order: PaidOrder) => Promise<number | PaidOrderScan>;
  sleep?: (ms: number) => Promise<void>;
  /** Pause between two Razorpay lookups. */
  paceMs?: number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

/** Reconciles a batch of unsettled online orders one at a time. One order's failure never stops the batch. */
export async function reconcileBatch(
  limit: number,
  deps: ReconcileBatchDeps
): Promise<{
  checked: number;
  outcomes: Record<string, number>;
  errors: number;
  paid_scanned?: number;
  extra_payments?: number;
  refund_syncs?: number;
}> {
  const orders = await deps.listUnsettled(limit);
  const outcomes: Record<string, number> = {};
  let errors = 0;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let i = 0; i < orders.length; i++) {
    if (i > 0 && (deps.paceMs ?? 0) > 0) await sleep(deps.paceMs!);
    const o = orders[i];
    try {
      const outcome = await deps.reconcile(o.razorpay_order_id, toPaise(o.total_amount));
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      if (outcome === "duplicate_payment" || outcome === "amount_mismatch") {
        deps.log?.(`razorpay reconcile: ${outcome} - investigate / refund`, { order_id: o.id, razorpay_order_id: o.razorpay_order_id });
      }
    } catch (e) {
      errors++;
      deps.log?.("razorpay reconcile: order failed", { order_id: o.id, error: (e as Error).message });
    }
  }
  if (!deps.listRecentlyPaid || !deps.scanPaid) return { checked: orders.length, outcomes, errors };

  const paid = await deps.listRecentlyPaid(limit);
  let extraPayments = 0;
  let refundSyncs = 0;
  for (let i = 0; i < paid.length; i++) {
    if ((orders.length > 0 || i > 0) && (deps.paceMs ?? 0) > 0) await sleep(deps.paceMs!);
    try {
      const scanned = await deps.scanPaid(paid[i]);
      const n = typeof scanned === "number" ? scanned : scanned.extra;
      if (typeof scanned !== "number") refundSyncs += scanned.refundSyncs;
      extraPayments += n;
      if (n > 0) deps.log?.("razorpay reconcile: extra captured payment on a paid order - refund it", { order_id: paid[i].id, count: n });
    } catch (e) {
      errors++;
      deps.log?.("razorpay reconcile: paid scan failed", { order_id: paid[i].id, error: (e as Error).message });
    }
  }
  return { checked: orders.length, outcomes, errors, paid_scanned: paid.length, extra_payments: extraPayments, refund_syncs: refundSyncs };
}

// ------------------------------------------------------------------
// razorpay-webhook
// ------------------------------------------------------------------

/** The events to tick in the Razorpay Dashboard webhook form (docs/deployment/RAZORPAY_WEBHOOK_SETUP.md). */
export const HANDLED_WEBHOOK_EVENTS = ["payment.captured", "order.paid", "payment.failed", "refund.processed", "refund.failed"] as const;

/** Refund events: the refund entity is synced into the ledger (R-M2). refund.created is accepted too (as 'pending'). */
const REFUND_WEBHOOK_EVENTS = ["refund.processed", "refund.failed", "refund.created"];

/** Razorpay webhook bodies are a few KB. Anything far larger is refused before the HMAC is computed. */
export const MAX_WEBHOOK_BODY_CHARS = 512 * 1024;

export interface WebhookDeps {
  webhookSecret: string;
  markPaid: VerifyDeps["markPaid"];
  markFailed: (razorpayOrderId: string, paymentId: string, reason: string | null) => Promise<{ result: string }>;
  /** razorpay_sync_refunds RPC (phase-10/006): refund.processed / refund.failed. */
  syncRefunds: SyncRefunds;
  /** razorpay_record_webhook_event RPC (audit + redelivery detection). */
  recordEvent: (eventId: string, eventType: string, payload: unknown) => Promise<boolean>;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

interface WebhookEvent {
  event?: string;
  payload?: { payment?: { entity?: Partial<RazorpayPayment> }; refund?: { entity?: Partial<RazorpayRefund> } };
}

/**
 * Always answers 2xx for anything that verified, except a database error we expect to recover from: Razorpay
 * retries non-2xx for ~24h and then DISABLES the webhook, so "not ours", "unhandled type" and "amount
 * mismatch" (retrying cannot fix it) are all acknowledged. The mark_* RPCs are idempotent, so processing a
 * redelivery again is harmless; the event is recorded only after it was processed successfully.
 */
export async function handleWebhook(rawBody: string, signature: string, eventIdHeader: string | null, deps: WebhookDeps): Promise<HandlerResult> {
  const log = deps.log ?? (() => {});
  if (rawBody.length > MAX_WEBHOOK_BODY_CHARS) return { status: 413, body: { error: "payload_too_large" } };
  if (!(await verifyWebhookSignature(deps.webhookSecret, rawBody, signature))) {
    return { status: 400, body: { error: "invalid_signature" } };
  }

  let event: WebhookEvent;
  try {
    event = JSON.parse(rawBody) as WebhookEvent;
  } catch {
    return { status: 400, body: { error: "invalid_json" } };
  }

  const type = typeof event?.event === "string" ? event.event : "";
  const payment = event?.payload?.payment?.entity;
  const refund = event?.payload?.refund?.entity;
  // x-razorpay-event-id is unique per event and repeated on redelivery. Without it, the entity id stands in.
  const eventId =
    (eventIdHeader && eventIdHeader.length <= 100 ? eventIdHeader : null) ||
    `${type}:${(REFUND_WEBHOOK_EVENTS.includes(type) ? refund?.id : payment?.id) ?? "unknown"}`.slice(0, 100);

  if (REFUND_WEBHOOK_EVENTS.includes(type)) {
    // R-M2: a refund made anywhere (the app, the Razorpay Dashboard, the API). Recorded idempotently; the database
    // decides "fully refunded" from the sum of the order's refunds. A refund of a payment that is not one of ours
    // (no Razorpay order, or an unknown one) is acknowledged and ignored.
    const orderId = payment?.order_id;
    const paymentId = refund?.payment_id ?? payment?.id;
    if (!refund?.id || !paymentId || !orderId || !RZP_ORDER_ID.test(orderId) || !RZP_PAYMENT_ID.test(paymentId)) {
      return { status: 200, body: { received: true, ignored: "no_order" } };
    }
    const refunds = refundsOfPayment([{ ...refund, payment_id: paymentId } as RazorpayRefund], paymentId).map((r) =>
      type === "refund.failed" ? { ...r, status: "failed" } : type === "refund.processed" ? { ...r, status: "processed" } : r
    );
    if (refunds.length === 0) return { status: 200, body: { received: true, ignored: "invalid_refund" } };
    const synced = await deps.syncRefunds(orderId, refunds);
    if (type === "refund.failed") log("razorpay webhook: refund failed - refund it again", { order_id: orderId, refund_id: refund.id });
    await deps.recordEvent(eventId, type, event);
    return { status: 200, body: { received: true, result: synced.result, payment_status: synced.payment_status ?? null } };
  }

  if (!(HANDLED_WEBHOOK_EVENTS as readonly string[]).includes(type)) {
    return { status: 200, body: { received: true, ignored: "unhandled_event" } };
  }
  // Positive assertion: a payment of ours always belongs to a Razorpay order (payment links, QR codes etc.
  // on the same account do not). Whether that order is OURS is decided by the database ('not_found').
  if (!payment?.id || !payment.order_id) {
    return { status: 200, body: { received: true, ignored: "no_order" } };
  }

  let outcome: string;
  if (type === "payment.failed") {
    outcome = (await deps.markFailed(payment.order_id, payment.id, payment.error_description ?? null)).result;
  } else {
    try {
      outcome = (await deps.markPaid(payment.order_id, payment.id, Number(payment.amount), "webhook")).result;
      if (outcome === "amount_mismatch") {
        log("razorpay webhook: amount mismatch - order NOT marked paid, recorded for a refund", { order_id: payment.order_id, payment_id: payment.id });
      }
    } catch (e) {
      const msg = (e as Error).message ?? "";
      if (!msg.includes("amount_mismatch")) throw e; // transient: let Razorpay retry
      log("razorpay webhook: amount mismatch - order NOT marked paid, investigate", { order_id: payment.order_id, payment_id: payment.id });
      outcome = "amount_mismatch";
    }
  }
  if (outcome === "duplicate_payment") {
    log("razorpay webhook: second payment captured for an already-paid order - refund it", { order_id: payment.order_id, payment_id: payment.id });
  }

  await deps.recordEvent(eventId, type, event);
  return { status: 200, body: { received: true, result: outcome } };
}

// ------------------------------------------------------------------
// razorpay-refund (admin only; phase-10/004 razorpay_record_refund)
// ------------------------------------------------------------------

/** Order statuses in which the order's OWN payment may be refunded: cancel (or record the return) first. */
export const REFUNDABLE_ORDER_STATUSES = ["cancelled", "returned"] as const;

export type RecordRefundResult = { result: "refunded" | "recorded" | "already_recorded"; payment_status?: string };

export interface RefundableOrder extends PayableOrder {
  razorpay_payment_id: string | null;
}

export interface RefundDeps {
  /** Is this user an admin (user_roles)? Checked server-side with service_role, never trusted from the browser. */
  isAdmin: (userId: string) => Promise<boolean>;
  loadOrder: (orderId: string) => Promise<RefundableOrder | null>;
  api: Pick<RazorpayApi, "fetchPayment"> & RazorpayRefundApi & RazorpayPaymentRefundsApi;
  /** razorpay_sync_refunds RPC (phase-10/006): records refunds made elsewhere (Razorpay Dashboard) first. */
  syncRefunds: SyncRefunds;
  recordRefund: (input: {
    orderId: string;
    paymentId: string;
    refundId: string;
    amountPaise: number;
    status: string;
    actor: string;
    reason: string | null;
  }) => Promise<RecordRefundResult>;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

/**
 * Refunds one captured payment of an online order through Razorpay, then records it. Only an admin may call it.
 *   - payment_id omitted -> the order's own recorded payment; the order must be cancelled/returned first, and on
 *     success its payment becomes 'refunded' (and the customer is emailed, by the 002/004 trigger).
 *   - payment_id given   -> any other captured payment of the same Razorpay order (a duplicate or an amount
 *     mismatch); it is refunded and added to the ledger without touching the order's payment status.
 * The amount is always what Razorpay says is still refundable on that payment, never a browser value.
 *
 * R-M2: when Razorpay reports the payment as (partially) refunded already - e.g. a refund made in the Razorpay
 * Dashboard - those refunds are synced into the ledger FIRST. A fully refunded payment then answers
 * {status:'synced'} (nothing new is refunded); a partially refunded one is topped up with only the remainder, and
 * the database marks the order refunded once the SUM of its refunds covers the total.
 */
export async function handleRefund(input: unknown, userId: string | null, deps: RefundDeps): Promise<HandlerResult> {
  if (!userId) return { status: 401, body: { error: "not_signed_in" } };
  if (!(await deps.isAdmin(userId))) return { status: 403, body: { error: "not_authorized" } };

  const body = (input ?? {}) as Record<string, unknown>;
  const orderId = body.order_id;
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { status: 400, body: { error: "invalid_request" } };
  const rawPaymentId = body.payment_id;
  if (rawPaymentId !== undefined && rawPaymentId !== null && rawPaymentId !== "" && (typeof rawPaymentId !== "string" || !RZP_PAYMENT_ID.test(rawPaymentId))) {
    return { status: 400, body: { error: "invalid_request" } };
  }
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 200) : null;

  const order = await deps.loadOrder(orderId);
  if (!order) return { status: 404, body: { error: "order_not_found" } };
  if (order.payment_method !== "razorpay" || !order.razorpay_order_id) return { status: 400, body: { error: "not_an_online_order" } };

  const paymentId = (typeof rawPaymentId === "string" && rawPaymentId) || order.razorpay_payment_id;
  if (!paymentId) return { status: 409, body: { error: "no_payment" } };
  const own = paymentId === order.razorpay_payment_id;
  if (own) {
    if (order.payment_status === "refunded") return { status: 409, body: { error: "already_refunded" } };
    if (order.payment_status !== "paid") return { status: 409, body: { error: "no_payment" } };
  }

  const payment = await deps.api.fetchPayment(paymentId);
  if (payment.order_id !== order.razorpay_order_id) return { status: 400, body: { error: "payment_order_mismatch" } };

  // R-M2: record refunds made outside the app before deciding anything.
  let synced: SyncRefundsResult | null = null;
  if (hasRefunds(payment)) {
    synced = await syncPaymentRefunds(order.razorpay_order_id, paymentId, deps);
    deps.log?.("razorpay refund: synced refunds made outside the app", { order_id: order.id, payment_id: paymentId, result: synced.result, payment_status: synced.payment_status });
  }
  const amount = Number(payment.amount) - Number(payment.amount_refunded ?? 0);
  if (payment.status === "refunded" || (hasRefunds(payment) && amount <= 0)) {
    return {
      status: 200,
      body: { status: "synced", payment_status: synced?.payment_status ?? null, refunded_paise: Number(payment.amount_refunded ?? payment.amount) },
    };
  }
  if (own && !(REFUNDABLE_ORDER_STATUSES as readonly string[]).includes(order.order_status)) {
    return { status: 409, body: { error: "cancel_before_refund", ...(synced ? { synced: true } : {}) } };
  }
  if (payment.status !== "captured") return { status: 409, body: { error: "payment_not_refundable" } };
  if (!Number.isInteger(amount) || amount <= 0) return { status: 409, body: { error: "already_refunded" } };

  const refund = await deps.api.refundPayment(paymentId, amount, { order_id: order.id, order_number: order.order_number ?? "" });
  if (!refund?.id || refund.status === "failed") {
    deps.log?.("razorpay refund: Razorpay did not accept the refund", { order_id: order.id, payment_id: paymentId, status: refund?.status });
    return { status: 502, body: { error: "refund_failed" } };
  }
  const refundedPaise = Number(refund.amount ?? amount);

  try {
    const recorded = await deps.recordRefund({
      orderId: order.id,
      paymentId,
      refundId: refund.id,
      amountPaise: refundedPaise,
      status: String(refund.status ?? "pending"),
      actor: userId,
      reason,
    });
    return { status: 200, body: { status: recorded.result, refund_id: refund.id, amount: refundedPaise, refund_status: refund.status } };
  } catch (e) {
    // The money IS going back; only our record failed. Surface the refund id so the admin can note it.
    deps.log?.("razorpay refund: issued but NOT recorded - record it by hand", { order_id: order.id, refund_id: refund.id, error: (e as Error).message });
    return { status: 502, body: { error: "refund_issued_not_recorded", refund_id: refund.id } };
  }
}

// ------------------------------------------------------------------
// RPC adapters shared by the Edge Functions (keeps the Deno entry points thin)
// ------------------------------------------------------------------

/** Calls a Postgres RPC with the service_role client and returns its data; throws on a database error. */
export type RpcCall = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export const rpcMarkPaid =
  (rpc: RpcCall): VerifyDeps["markPaid"] =>
  async (razorpayOrderId, paymentId, amountPaise, source) =>
    (await rpc("razorpay_mark_paid", {
      p_razorpay_order_id: razorpayOrderId,
      p_razorpay_payment_id: paymentId,
      p_amount_paise: amountPaise,
      p_source: source,
    })) as MarkPaidResult;

export const rpcMarkFailed =
  (rpc: RpcCall): ReconcileDeps["markFailed"] =>
  async (razorpayOrderId, paymentId, reason) =>
    (await rpc("razorpay_mark_failed", { p_razorpay_order_id: razorpayOrderId, p_razorpay_payment_id: paymentId, p_reason: reason })) as {
      result: string;
    };

/** A reconcile function bound to one API client and the database RPCs. */
export function makeReconciler(api: ReconcileDeps["api"], rpc: RpcCall) {
  const deps: ReconcileDeps = { api, markPaid: rpcMarkPaid(rpc), markFailed: rpcMarkFailed(rpc) };
  return (razorpayOrderId: string, expectedPaise: number) => reconcileRazorpayOrder(razorpayOrderId, expectedPaise, deps);
}

/** razorpay_sync_refunds (phase-10/006). */
export const rpcSyncRefunds =
  (rpc: RpcCall): SyncRefunds =>
  async (razorpayOrderId, refunds) =>
    (await rpc("razorpay_sync_refunds", { p_razorpay_order_id: razorpayOrderId, p_refunds: refunds })) as SyncRefundsResult;

/** razorpay_begin_checkout (phase-10/005). */
export const rpcBeginCheckout =
  (rpc: RpcCall): CreateOrderDeps["beginCheckout"] =>
  async (orderId) =>
    (await rpc("razorpay_begin_checkout", { p_order_id: orderId })) as BeginCheckoutResult;

/**
 * razorpay_rate_limit_hit (phase-10/007) for razorpay-payment-status. Fails OPEN (allows, and logs) when the limiter
 * itself errors - e.g. 007 not applied yet - so the limiter can never block a customer's payment confirmation.
 */
export const rpcAllowStatusLookup =
  (rpc: RpcCall, log?: (msg: string, extra?: Record<string, unknown>) => void) =>
  async (userId: string): Promise<boolean> => {
    try {
      const allowed = await rpc("razorpay_rate_limit_hit", {
        p_user: userId,
        p_bucket: PAYMENT_STATUS_RATE_LIMIT.bucket,
        p_max: PAYMENT_STATUS_RATE_LIMIT.max,
        p_window_seconds: PAYMENT_STATUS_RATE_LIMIT.windowSeconds,
      });
      return allowed !== false;
    } catch (e) {
      log?.("razorpay-payment-status: rate limiter unavailable - allowing", { error: (e as Error).message });
      return true;
    }
  };

// ------------------------------------------------------------------
// Owner-run test-key check (OD-2; docs/deployment/RAZORPAY_TEST_KEY_CHECK.md)
// ------------------------------------------------------------------

export type KeyCheckProbe = "config" | "api";

/**
 * Answers the owner's key-check probe on razorpay-reconcile (which already requires the CRON_SECRET bearer).
 *   probe 'config': which mode the DEPLOYED secrets resolve to - no Razorpay call at all.
 *   probe 'api'   : additionally one read-only GET /v1/payments?count=1 with the deployed key ("does the key work?").
 * The reply carries ONLY: probe, ok, mode, key_mode ('test'|'live', from the key-id prefix), api ('ok'|'auth_failed'|
 * 'error'), http_status, or a config error code. Never a key, a secret, a prefix beyond test/live, or Razorpay data.
 * It creates no order, payment, refund or secret. Returns null when the body is not a probe (normal reconcile run).
 */
export async function handleKeyCheckProbe(
  input: unknown,
  config: RazorpayConfigResult,
  makeApi: (keyId: string, keySecret: string) => RazorpayPingApi
): Promise<HandlerResult | null> {
  const probe = (input as { probe?: unknown } | null)?.probe;
  if (probe !== "config" && probe !== "api") return null;
  if (config.ok === false) return { status: 200, body: { probe, ok: false, error: config.error } };
  const keyMode: RazorpayMode = config.keyId.startsWith("rzp_test_") ? "test" : "live";
  const base = { probe, ok: true, mode: config.mode, key_mode: keyMode };
  if (probe === "config") return { status: 200, body: base };
  try {
    await makeApi(config.keyId, config.keySecret).ping();
    return { status: 200, body: { ...base, api: "ok" } };
  } catch (e) {
    const httpStatus = e instanceof RazorpayApiError ? e.status : 0;
    return { status: 200, body: { ...base, ok: false, api: httpStatus === 401 ? "auth_failed" : "error", http_status: httpStatus } };
  }
}

// ==================================================================
// Edge Function HTTP wiring (sprint 2026-11-26, R-L4)
// ==================================================================
// Each razorpay-*/index.ts is one line: Deno.serve(makeXxxHandler({ env: (k) => Deno.env.get(k), createClient })).
// Everything that used to live in index.ts - method checks, secret checks, the caller's JWT, the admin lookup, the exact
// RPC names and parameter names, the PostgREST queries - lives below, with the Supabase client and `fetch` injected, so
// src/test/razorpay/entry.test.ts runs it in Node with a recording fake client and a mocked fetch (no network). The
// client is described structurally (MinimalSupabase), which the real supabase-js client satisfies.

// ------------------------------------------------------------------
// Structural Supabase client (the subset these functions use)
// ------------------------------------------------------------------

export type DbResult<T = unknown> = { data: T | null; error: { message: string } | null };

export interface DbQuery extends PromiseLike<DbResult> {
  select(columns: string): DbQuery;
  eq(column: string, value: unknown): DbQuery;
  in(column: string, values: unknown[]): DbQuery;
  not(column: string, operator: string, value: unknown): DbQuery;
  gte(column: string, value: unknown): DbQuery;
  or(filters: string): DbQuery;
  order(column: string, options?: { ascending?: boolean }): DbQuery;
  limit(count: number): DbQuery;
  maybeSingle(): PromiseLike<DbResult>;
}

export interface MinimalSupabase {
  auth: { getUser(token: string): PromiseLike<{ data: { user: { id: string } | null } | null; error?: unknown }> };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResult>;
  from(table: string): DbQuery;
}

export type CreateClientFn = (url: string, key: string, options: { auth: { persistSession: boolean } }) => MinimalSupabase;

export interface EntryRuntime {
  env: (key: string) => string | undefined;
  createClient: CreateClientFn;
  /** Injected in tests; defaults to the global fetch (Deno). */
  fetch?: typeof fetch;
  /** Defaults to console. Log lines carry error codes and Razorpay ids only, never a key or secret. */
  logger?: Pick<Console, "error" | "warn" | "log">;
  /** Injected in tests so reconcile does not pause between Razorpay lookups. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected in tests for deterministic look-back windows. */
  now?: () => number;
}

export type Handler = (req: Request) => Promise<Response>;

/** Columns every customer/admin handler loads (service_role). */
export const ORDER_COLUMNS =
  "id, user_id, order_number, total_amount, payment_method, payment_status, order_status, razorpay_order_id, payment_mode, customer_name, customer_email, customer_phone";

const json = (status: number, body: Record<string, unknown>, cors = true) => toResponse({ status, body }, cors);

function serviceClient(rt: EntryRuntime): MinimalSupabase | null {
  const url = rt.env("SUPABASE_URL");
  const key = rt.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return rt.createClient(url, key, { auth: { persistSession: false } });
}

function rpcOf(supabase: MinimalSupabase): RpcCall {
  return async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
}

/** The caller's user id from their Supabase JWT (null when signed out or the token is invalid). */
async function callerId(supabase: MinimalSupabase, req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await supabase.auth.getUser(token);
  return data?.user?.id ?? null;
}

async function loadOrderRow<T>(supabase: MinimalSupabase, orderId: string, columns = ORDER_COLUMNS): Promise<T | null> {
  const { data, error } = await supabase.from("orders").select(columns).eq("id", orderId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as T | null) ?? null;
}

/** Shared preamble of the four customer/admin functions: CORS, POST only, Supabase + Razorpay configuration. */
function customerPreamble(rt: EntryRuntime, req: Request) {
  const log = rt.logger ?? console;
  if (req.method === "OPTIONS") return { response: new Response("ok", { headers: CORS_HEADERS }) } as const;
  if (req.method !== "POST") return { response: json(405, { error: "method_not_allowed" }) } as const;
  const supabase = serviceClient(rt);
  if (!supabase) return { response: json(500, { error: "payments_not_configured" }) } as const;
  // Keys come ONLY from the Function secrets. A live key is refused unless RAZORPAY_MODE=live.
  const config = resolveRazorpayConfig(rt.env);
  if (config.ok === false) {
    log.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
    return { response: json(500, { error: "payments_not_configured" }) } as const;
  }
  return { supabase, config, log } as const;
}

// ------------------------------------------------------------------
// razorpay-create-order (JWT on; the order must be the caller's)
// ------------------------------------------------------------------
export function makeCreateOrderHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    const api = createRazorpayApi(config.keyId, config.keySecret, rt.fetch);
    try {
      const result = await handleCreateOrder(await req.json().catch(() => null), userId, {
        keyId: config.keyId,
        mode: config.mode,
        api,
        isAllowed: async (uid) => (await rpc("online_payments_allowed_for", { p_user: uid })) === true,
        reconcile: makeReconciler(api, rpc),
        loadOrder: (orderId) => loadOrderRow<PayableOrder>(supabase, orderId),
        attach: async (orderId, razorpayOrderId) =>
          ((await rpc("razorpay_attach_order", { p_order_id: orderId, p_razorpay_order_id: razorpayOrderId })) as { razorpay_order_id: string })
            .razorpay_order_id,
        beginCheckout: rpcBeginCheckout(rpc),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-create-order failed", (e as Error).message);
      return json(502, { error: "payment_setup_failed" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-verify-payment (JWT on)
// ------------------------------------------------------------------
export function makeVerifyPaymentHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    try {
      const result = await handleVerifyPayment(await req.json().catch(() => null), {
        keySecret: config.keySecret,
        api: createRazorpayApi(config.keyId, config.keySecret, rt.fetch),
        // Never capture an authorization for a different amount than our order total.
        expectedPaise: async (razorpayOrderId) => {
          const { data, error } = await supabase.from("orders").select("total_amount").eq("razorpay_order_id", razorpayOrderId).maybeSingle();
          if (error) throw new Error(error.message);
          return data ? toPaise((data as { total_amount: number }).total_amount) : null;
        },
        markPaid: rpcMarkPaid(rpcOf(supabase)),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-verify-payment failed", (e as Error).message);
      // The customer may well have paid; reconcile / the webhook will settle it. "pending", never "failed".
      return json(202, { status: "pending" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-payment-status (JWT on; the order must be the caller's; per-user rate limit, R-L6)
// ------------------------------------------------------------------
export function makePaymentStatusHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    try {
      const result = await handlePaymentStatus(await req.json().catch(() => null), userId, {
        loadOrder: (orderId) => loadOrderRow<PayableOrder>(supabase, orderId),
        reconcile: makeReconciler(createRazorpayApi(config.keyId, config.keySecret, rt.fetch), rpc),
        allowLookup: rpcAllowStatusLookup(rpc, (msg, extra) => log.error(msg, JSON.stringify(extra ?? {}))),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-payment-status failed", (e as Error).message);
      // Could not reach Razorpay or the database: say "pending", never "failed" - the customer may have paid.
      return json(200, { status: "pending" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-refund (JWT on; ADMIN only, checked here against user_roles with service_role)
// ------------------------------------------------------------------
export function makeRefundHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    try {
      const result = await handleRefund(await req.json().catch(() => null), userId, {
        isAdmin: async (uid) => {
          const { data, error } = await supabase.from("user_roles").select("user_id").eq("user_id", uid).eq("role", "admin").maybeSingle();
          if (error) throw new Error(error.message);
          return !!data;
        },
        loadOrder: (orderId) => loadOrderRow<RefundableOrder>(supabase, orderId, `${ORDER_COLUMNS}, razorpay_payment_id`),
        api: createRazorpayApi(config.keyId, config.keySecret, rt.fetch),
        syncRefunds: rpcSyncRefunds(rpc),
        recordRefund: async (r) =>
          (await rpc("razorpay_record_refund", {
            p_order_id: r.orderId,
            p_payment_id: r.paymentId,
            p_refund_id: r.refundId,
            p_amount_paise: r.amountPaise,
            p_status: r.status,
            p_actor: r.actor,
            p_reason: r.reason,
          })) as RecordRefundResult,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
      });
      return toResponse(result);
    } catch (e) {
      // Razorpay refused (e.g. already fully refunded) or a lookup failed before any refund was requested.
      const message = (e as Error).message ?? "";
      log.error("razorpay-refund failed", message);
      return json(502, { error: "refund_failed", detail: message.slice(0, 200) });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-reconcile (--no-verify-jwt; CRON_SECRET bearer; also the owner's key-check probe, OD-2)
// ------------------------------------------------------------------
export const RECONCILE = {
  batchSize: 50,
  paceMs: 300,
  /** Unsettled online orders are re-checked for this long (cancelled ones included: a late payment is flagged). */
  lookbackDays: 7,
  /** Paid orders are re-scanned for a second captured payment (M3) and for refunds (R-M2) for this long. */
  paidScanHours: 48,
  /** Paid orders that were cancelled/returned ("Refund due") are re-scanned for Dashboard refunds for this long. */
  refundDueScanDays: 60,
} as const;

/** OD-2 key-check probe authentication header (value = CRON_SECRET). See docs/deployment/RAZORPAY_TEST_KEY_CHECK.md. */
export const PROBE_AUTH_HEADER = "x-probe-auth";

/** Constant-time string comparison for the bearer secret. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function makeReconcileHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const log = rt.logger ?? console;
    const cronSecret = rt.env("CRON_SECRET");
    const config = resolveRazorpayConfig(rt.env);

    // OD-2: the owner's key check authenticates with its OWN header (x-probe-auth: <CRON_SECRET>) and no Authorization
    // header. A razorpay-reconcile deployed before this change ignores that header and answers 401, so the probe can
    // never start a reconcile run by mistake. A probe request never touches the database.
    const probeAuth = req.headers.get(PROBE_AUTH_HEADER);
    if (probeAuth !== null) {
      if (!cronSecret || !safeEqual(probeAuth, cronSecret)) return json(401, { error: "unauthorized" }, false);
      const body = req.method === "POST" ? await req.json().catch(() => null) : null;
      const probe = await handleKeyCheckProbe(body, config, (keyId, keySecret) => createRazorpayApi(keyId, keySecret, rt.fetch));
      return probe ? toResponse(probe, false) : json(400, { error: "invalid_probe" }, false);
    }

    if (!cronSecret || !safeEqual(req.headers.get("Authorization") ?? "", `Bearer ${cronSecret}`)) {
      return json(401, { error: "unauthorized" }, false);
    }

    const supabase = serviceClient(rt);
    if (!supabase) return json(500, { error: "missing_configuration" }, false);
    if (config.ok === false) {
      log.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
      return json(500, { error: "payments_not_configured" }, false);
    }
    const rpc = rpcOf(supabase);
    const api = createRazorpayApi(config.keyId, config.keySecret, rt.fetch);
    const now = rt.now ?? Date.now;
    const syncRefunds = rpcSyncRefunds(rpc);
    try {
      const summary = await reconcileBatch(RECONCILE.batchSize, {
        listUnsettled: async (limit) => {
          const since = new Date(now() - RECONCILE.lookbackDays * 24 * 3600 * 1000).toISOString();
          const { data, error } = await supabase
            .from("orders")
            .select("id, razorpay_order_id, total_amount")
            .eq("payment_method", "razorpay")
            .in("payment_status", ["pending", "failed"])
            .not("razorpay_order_id", "is", null)
            .gte("created_at", since)
            .order("created_at", { ascending: false }) // newest first: a fresh delayed payment is never starved
            .limit(limit);
          if (error) throw new Error(error.message);
          return (data ?? []) as UnsettledOrder[];
        },
        reconcile: makeReconciler(api, rpc),
        listRecentlyPaid: async (limit) => {
          const recent = new Date(now() - RECONCILE.paidScanHours * 3600 * 1000).toISOString();
          const refundDue = new Date(now() - RECONCILE.refundDueScanDays * 24 * 3600 * 1000).toISOString();
          const { data, error } = await supabase
            .from("orders")
            .select("id, razorpay_order_id, razorpay_payment_id")
            .eq("payment_method", "razorpay")
            .eq("payment_status", "paid")
            .not("razorpay_order_id", "is", null)
            .gte("paid_at", refundDue)
            // Paid in the last 48 h (double charges, early refunds), or "Refund due" (cancelled/returned) within 60 days.
            .or(`paid_at.gte."${recent}",order_status.in.(cancelled,returned)`)
            .order("paid_at", { ascending: false })
            .limit(limit);
          if (error) throw new Error(error.message);
          return (data ?? []) as PaidOrder[];
        },
        scanPaid: (order) => scanPaidOrder(order, { api, markPaid: rpcMarkPaid(rpc), syncRefunds }),
        paceMs: RECONCILE.paceMs,
        sleep: rt.sleep,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
      });
      log.log(JSON.stringify({ evt: "razorpay_reconcile", ...summary }));
      return json(200, summary, false);
    } catch (e) {
      log.error("razorpay-reconcile failed", (e as Error).message);
      return json(500, { error: "reconcile_failed" }, false);
    }
  };
}

// ------------------------------------------------------------------
// razorpay-webhook (--no-verify-jwt; x-razorpay-signature HMAC with RAZORPAY_WEBHOOK_SECRET)
// ------------------------------------------------------------------
export function makeWebhookHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const log = rt.logger ?? console;
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, false);

    const webhookSecret = rt.env("RAZORPAY_WEBHOOK_SECRET")?.trim();
    // DISABLED until the owner sets its OWN secret (never the API key secret). Without it no request can be verified,
    // so none is processed: answered before the body is even read. Signature verification is never skipped.
    if (!webhookSecret) {
      log.warn(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "RAZORPAY_WEBHOOK_SECRET not set" }));
      return json(503, { error: "webhook_disabled" }, false);
    }
    if (webhookSecret === rt.env("RAZORPAY_KEY_SECRET")?.trim()) {
      log.error(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "webhook secret equals the API key secret" }));
      return json(503, { error: "webhook_disabled" }, false);
    }
    const supabase = serviceClient(rt);
    if (!supabase) return json(500, { error: "webhook_not_configured" }, false);
    const rpc = rpcOf(supabase);

    // RAW body: the signature is over these exact bytes. Parsed only after verifying.
    const rawBody = await req.text();
    try {
      const result = await handleWebhook(rawBody, req.headers.get("x-razorpay-signature") ?? "", req.headers.get("x-razorpay-event-id"), {
        webhookSecret,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
        markPaid: rpcMarkPaid(rpc),
        markFailed: rpcMarkFailed(rpc),
        syncRefunds: rpcSyncRefunds(rpc),
        recordEvent: async (eventId, eventType, payload) =>
          (await rpc("razorpay_record_webhook_event", { p_event_id: eventId, p_event_type: eventType, p_payload: payload })) === true,
      });
      return toResponse(result, false);
    } catch (e) {
      // A database error we expect to recover from: non-2xx so Razorpay retries (the RPCs are idempotent).
      log.error("razorpay-webhook failed", (e as Error).message);
      return json(500, { error: "temporary_failure" }, false);
    }
  };
}
