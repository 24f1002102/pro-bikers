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
  | { status: "error"; message: string };

interface CheckoutSession {
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  order_number: string | null;
  prefill: { name: string; email: string; contact: string };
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
  order_not_payable: "This order can no longer be paid online. Please contact us.",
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
export async function payForOrder(orderId: string, deps: RazorpayDeps = defaultDeps): Promise<PaymentOutcome> {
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

  return new Promise<PaymentOutcome>((resolve) => {
    let settled = false;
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
        ondismiss: () => {
          if (!paymentReported) finish({ status: "dismissed" });
        },
        confirm_close: true,
      },
      retry: { enabled: true },
    });
    rzp.open();
  });
}
