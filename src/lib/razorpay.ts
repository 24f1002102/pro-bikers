/**
 * Browser half of Razorpay checkout. The flow for an order created with payment_method = 'razorpay':
 *   1. razorpay-create-order (Edge Function) -> Razorpay order for OUR server-computed total + public key id
 *   2. checkout.js opens; the customer pays (UPI / card / netbanking / wallet)
 *   3. razorpay-verify-payment (Edge Function) checks the signature and marks the order paid
 * The browser never sends an amount and never marks anything paid itself. If step 3 never happens (tab closed,
 * network drop), the razorpay-webhook Edge Function marks the order paid anyway.
 *
 * Dependencies are injectable so src/test/razorpay/razorpayClient.test.ts can drive the whole flow without the
 * real script or network.
 */
import { supabase } from "@/lib/supabase";

export const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export type PaymentOutcome =
  | { status: "paid"; orderNumber: string | null }
  | { status: "pending" } // money may have moved; the webhook will confirm
  | { status: "dismissed" } // customer closed the payment window without paying
  | { status: "timed_out" } // R-M1: the checkout window closed itself after checkout_timeout_seconds
  | { status: "error"; message: string };

/** R-M1(b): Razorpay checkout `timeout` in seconds when the server does not send one (matches phase-10/005). */
export const DEFAULT_CHECKOUT_TIMEOUT_SECONDS = 900;

interface CheckoutSession {
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  order_number: string | null;
  /** R-M1: how long checkout may stay open (phase-10/005 razorpay_begin_checkout); the browser passes it as `timeout`. */
  checkout_timeout_seconds?: number;
  prefill: { name: string; email: string; contact: string };
}

/** The checkout `timeout` to use: the server's value when sane (60-900 s), otherwise the 900 s default. */
export function checkoutTimeoutSeconds(session: { checkout_timeout_seconds?: unknown }): number {
  const t = session.checkout_timeout_seconds;
  return typeof t === "number" && Number.isInteger(t) && t >= 60 && t <= DEFAULT_CHECKOUT_TIMEOUT_SECONDS ? t : DEFAULT_CHECKOUT_TIMEOUT_SECONDS;
}

interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", cb: (resp: { error?: { description?: string } }) => void): void;
}
export type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

export interface RazorpayDeps {
  invoke: (fn: string, body: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; context?: unknown } | null }>;
  loadCheckout: () => Promise<RazorpayConstructor | null>;
  /**
   * When verification can't confirm a payment straight away (a delayed payment), ask razorpay-payment-status
   * again after each of these delays before reporting "pending". The server asks Razorpay directly with the
   * API key, so this works without the webhook. Empty/omitted = don't re-check (tests).
   */
  statusPollDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  /** Injected in tests (defaults to Date.now / setTimeout). */
  now?: () => number;
  setTimer?: (cb: () => void, ms: number) => unknown;
}

/** What razorpay-payment-status reports for an order (decided server-side by asking Razorpay). */
export type ServerPaymentStatus = "paid" | "pending" | "failed" | "not_started" | "refunded";

let scriptPromise: Promise<RazorpayConstructor | null> | null = null;

/** Injects checkout.js once. Resolves null if it cannot load (offline, blocked by an extension or CSP). */
export function loadRazorpayCheckout(): Promise<RazorpayConstructor | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = RAZORPAY_CHECKOUT_SRC;
    script.async = true;
    script.onload = () => resolve(window.Razorpay ?? null);
    script.onerror = () => {
      scriptPromise = null; // allow a retry
      script.remove();
      resolve(null);
    };
    document.body.appendChild(script);
  });
  return scriptPromise;
}

const defaultDeps: RazorpayDeps = {
  invoke: async (fn, body) => {
    const { data, error } = await supabase.functions.invoke(fn, { body });
    return { data, error: error ? { message: error.message, context: (error as { context?: unknown }).context } : null };
  },
  loadCheckout: loadRazorpayCheckout,
  statusPollDelaysMs: [2000, 4000, 8000],
};

/** Whether the signed-in (or anonymous) caller may pay online, decided server-side (phase-10/004). */
export interface OnlinePaymentsStatus {
  available: boolean;
  mode: "off" | "test" | "live";
  /**
   * U1: true only when the status could NOT be read (error, throw, malformed reply or a timeout). The checkout then
   * says "temporarily unavailable"; a deliberate 'off' (normal customers in test mode) stays silent.
   */
  unavailable?: boolean;
}

const OFF: OnlinePaymentsStatus = { available: false, mode: "off" };
const UNAVAILABLE: OnlinePaymentsStatus = { available: false, mode: "off", unavailable: true };

/** U1: how long the checkout waits for online_payments_status() before treating it as unavailable. */
export const ONLINE_STATUS_TIMEOUT_MS = 8000;

/**
 * Asks the database whether "Pay Online" may be offered to the current user. Fails CLOSED: any error (including
 * phase-10/004 not applied yet) means Cash on Delivery only. The database enforces the same rule on create_order.
 */
export async function getOnlinePaymentsStatus(
  rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> = (fn) => supabase.rpc(fn),
  timeoutMs: number = ONLINE_STATUS_TIMEOUT_MS
): Promise<OnlinePaymentsStatus> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    const res = await Promise.race([Promise.resolve(rpc("online_payments_status")), timeout]);
    if (res === "timeout") return UNAVAILABLE;
    const { data, error } = res;
    if (error) return UNAVAILABLE;
    const body = (typeof data === "string" ? JSON.parse(data) : data) as Partial<OnlinePaymentsStatus> | null;
    if (!body || typeof body !== "object" || typeof body.available !== "boolean") return UNAVAILABLE;
    if (body.available !== true) return OFF; // deliberately off for this user: silent
    return { available: true, mode: body.mode === "live" ? "live" : "test" };
  } catch {
    return UNAVAILABLE;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const REFUND_ERRORS: Record<string, string> = {
  not_authorized: "Only an admin can refund payments.",
  not_signed_in: "Please log in again.",
  cancel_before_refund: "Cancel the order (or mark it returned) before refunding its payment.",
  already_refunded: "This payment has already been refunded.",
  no_payment: "There is no captured payment to refund on this order.",
  payment_not_refundable: "Razorpay can only refund a captured payment.",
  payment_order_mismatch: "That payment does not belong to this order.",
  not_an_online_order: "Only online (Razorpay) payments can be refunded here.",
  invalid_request: "Check the payment id (it starts with pay_).",
  refund_failed: "Razorpay did not accept the refund. Check the Razorpay Dashboard and try again.",
  payments_not_configured: "Online payments are not configured on the server.",
};

export type RefundOutcome =
  | { ok: true; status: "refunded" | "recorded" | "already_recorded"; refundId: string; amountPaise: number }
  /** R-M2: Razorpay had already refunded the payment (e.g. in the Razorpay Dashboard); those refunds were recorded. */
  | { ok: true; status: "synced"; paymentStatus: string | null; amountPaise: number }
  | { ok: false; message: string; refundId?: string };

/**
 * Admin: refund one captured Razorpay payment of an order through the razorpay-refund Edge Function. The server
 * checks the admin role, takes the amount from Razorpay and records the refund only after Razorpay accepted it.
 */
export async function refundOnlinePayment(
  input: { orderId: string; paymentId?: string | null; reason?: string | null },
  deps: Pick<RazorpayDeps, "invoke"> = defaultDeps
): Promise<RefundOutcome> {
  try {
    const { data, error } = await deps.invoke("razorpay-refund", {
      order_id: input.orderId,
      ...(input.paymentId ? { payment_id: input.paymentId } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
    });
    if (error) {
      const ctx = error.context as { json?: () => Promise<unknown> } | undefined;
      let body: { error?: string; refund_id?: string } | null = null;
      if (ctx && typeof ctx.json === "function") body = ((await ctx.json().catch(() => null)) as typeof body) ?? null;
      if (body?.error === "refund_issued_not_recorded") {
        return {
          ok: false,
          refundId: body.refund_id,
          message: `Razorpay issued refund ${body.refund_id ?? ""} but it could not be recorded here. Note the refund id on the order.`,
        };
      }
      return { ok: false, message: (body?.error && REFUND_ERRORS[body.error]) || "Couldn't refund the payment. Please try again." };
    }
    const body = data as {
      status?: "refunded" | "recorded" | "already_recorded" | "synced";
      refund_id?: string;
      amount?: number;
      payment_status?: string | null;
      refunded_paise?: number;
    } | null;
    if (body?.status === "synced") {
      return { ok: true, status: "synced", paymentStatus: body.payment_status ?? null, amountPaise: Number(body.refunded_paise ?? 0) };
    }
    if (!body?.refund_id || !body.status) return { ok: false, message: "Couldn't refund the payment. Please try again." };
    return { ok: true, status: body.status, refundId: body.refund_id, amountPaise: Number(body.amount ?? 0) };
  } catch {
    return { ok: false, message: "Couldn't reach the server. Check the Razorpay Dashboard before retrying." };
  }
}

/**
 * Asks the server for an online order's payment status. The server checks with Razorpay itself (never trusting
 * the browser) and records a captured payment as paid. Resolves "pending" when it can't tell (network etc.).
 */
export async function checkPaymentStatus(
  orderId: string,
  deps: Pick<RazorpayDeps, "invoke"> = defaultDeps
): Promise<{ status: ServerPaymentStatus; orderNumber: string | null }> {
  try {
    const { data, error } = await deps.invoke("razorpay-payment-status", { order_id: orderId });
    const body = data as { status?: string; order_number?: string | null } | null;
    const known: ServerPaymentStatus[] = ["paid", "pending", "failed", "not_started", "refunded"];
    if (!error && body && known.includes(body.status as ServerPaymentStatus)) {
      return { status: body.status as ServerPaymentStatus, orderNumber: body.order_number ?? null };
    }
  } catch {
    /* fall through */
  }
  return { status: "pending", orderNumber: null };
}

/** Re-checks a delayed payment a few times; resolves paid as soon as the server confirms it. */
async function confirmDelayedPayment(orderId: string, deps: RazorpayDeps): Promise<{ status: "paid"; orderNumber: string | null } | null> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (const delay of deps.statusPollDelaysMs ?? []) {
    await sleep(delay);
    const res = await checkPaymentStatus(orderId, deps);
    if (res.status === "paid") return { status: "paid", orderNumber: res.orderNumber };
    if (res.status === "failed" || res.status === "refunded") return null;
  }
  return null;
}

const CREATE_ERRORS: Record<string, string> = {
  already_paid: "This order is already paid.",
  online_payments_unavailable: "Online payment isn't available right now. Please contact us, or place a new order with Cash on Delivery.",
  payment_mode_mismatch: "Online payment isn't available right now. Please try again later or contact us.",
  order_not_payable: "This order can no longer be paid online. Please contact us.",
  order_expiring: "This order is about to expire, so it can no longer be paid online. Please place a new order.",
  order_not_found: "We couldn't find this order.",
  not_signed_in: "Please log in again to pay for your order.",
  payments_not_configured: "Online payment isn't available right now. Please try again later or choose Cash on Delivery.",
};

/** Reads `{error: code}` from a non-2xx Edge Function response (supabase-js puts the Response in `context`). */
async function errorCodeOf(error: { message: string; context?: unknown }): Promise<string | null> {
  const ctx = error.context as { json?: () => Promise<unknown> } | undefined;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = (await ctx.json()) as { error?: unknown };
      if (typeof body?.error === "string") return body.error;
    } catch {
      /* not JSON */
    }
  }
  return null;
}

/**
 * Opens Razorpay checkout for one of the signed-in customer's orders and resolves once the customer has paid,
 * closed the window, or something failed. Never rejects.
 */
/**
 * U2: one payment flow per order at a time. A second call for the same order while the first is still running (two
 * clicks landing in the same task, a double-tap) gets the SAME promise: exactly one razorpay-create-order call and one
 * checkout window.
 */
const paymentsInFlight = new Map<string, Promise<PaymentOutcome>>();

export function payForOrder(orderId: string, deps: RazorpayDeps = defaultDeps): Promise<PaymentOutcome> {
  const running = paymentsInFlight.get(orderId);
  if (running) return running;
  const flow = runPaymentFlow(orderId, deps).finally(() => paymentsInFlight.delete(orderId));
  paymentsInFlight.set(orderId, flow);
  return flow;
}

async function runPaymentFlow(orderId: string, deps: RazorpayDeps): Promise<PaymentOutcome> {
  const Razorpay = await deps.loadCheckout();
  if (!Razorpay) {
    return { status: "error", message: "Couldn't load the payment window. Check your connection (or disable ad blockers) and try again." };
  }

  const created = await deps.invoke("razorpay-create-order", { order_id: orderId });
  if (created.error || !created.data) {
    const code = created.error ? await errorCodeOf(created.error) : null;
    // The server found (with Razorpay) that this order is already paid - e.g. a delayed payment from an earlier
    // attempt. Never open checkout again: that could charge the customer twice.
    if (code === "already_paid") return { status: "paid", orderNumber: null };
    return { status: "error", message: (code && CREATE_ERRORS[code]) || "Couldn't start the payment. Please try again." };
  }
  const session = created.data as CheckoutSession;

  const timeoutSeconds = checkoutTimeoutSeconds(session);
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((cb: () => void, ms: number) => setTimeout(cb, ms));

  return new Promise<PaymentOutcome>((resolve) => {
    let settled = false;
    let openedAt = 0;
    // Once Razorpay reports a success, a later dismiss must not turn it into "not paid".
    let paymentReported = false;
    const finish = (outcome: PaymentOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const rzp = new Razorpay({
      key: session.key_id,
      order_id: session.razorpay_order_id,
      amount: session.amount,
      currency: session.currency,
      name: "Pro Bikers",
      description: session.order_number ? `Order ${session.order_number}` : "Order payment",
      prefill: session.prefill,
      theme: { color: "#111827" },
      // R-M1(b): the window closes itself, so a payment can never be started minutes before the order auto-expires.
      timeout: timeoutSeconds,
      handler: async (resp: RazorpaySuccess) => {
        paymentReported = true;
        try {
          const verified = await deps.invoke("razorpay-verify-payment", { ...resp });
          const body = verified.data as { status?: string; order_number?: string | null } | null;
          if (!verified.error && body?.status === "paid") {
            finish({ status: "paid", orderNumber: body.order_number ?? session.order_number });
            return;
          }
        } catch {
          /* fall through to the server-side re-check */
        }
        // Razorpay says the customer paid; the server couldn't confirm it yet (a delayed payment). Ask the server
        // to check with Razorpay again a few times; it records the payment as soon as Razorpay has captured it.
        const confirmed = await confirmDelayedPayment(orderId, deps);
        finish(confirmed?.status === "paid" ? { status: "paid", orderNumber: confirmed.orderNumber ?? session.order_number } : { status: "pending" });
      },
      modal: {
        // Razorpay keeps the window open after a failed attempt so the customer can retry with another
        // method; closing it is what ends the attempt.
        // It also fires when the `timeout` closes the window: tell those apart, so the customer knows why.
        ondismiss: () => {
          if (paymentReported) return;
          finish(openedAt > 0 && now() - openedAt >= timeoutSeconds * 1000 - 2000 ? { status: "timed_out" } : { status: "dismissed" });
        },
        confirm_close: true,
      },
      retry: { enabled: true },
    });
    openedAt = now();
    rzp.open();
    // Safety net: if checkout.js never reports the timeout, stop waiting shortly after it. A payment reported after
    // this still reaches razorpay-verify-payment (the handler runs regardless) and reconcile.
    setTimer(() => {
      if (!paymentReported) finish({ status: "timed_out" });
    }, (timeoutSeconds + 30) * 1000);
  });
}
