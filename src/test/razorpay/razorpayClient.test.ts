/**
 * src/lib/razorpay.ts: the browser half of checkout, driven with a fake Razorpay constructor and a fake
 * Edge Function invoker. Asserts the browser never sends an amount, and maps every ending to an outcome.
 */
import { describe, it, expect, vi } from "vitest";
import { checkoutTimeoutSeconds, payForOrder, refundOnlinePayment, type RazorpayConstructor, type RazorpayDeps } from "@/lib/razorpay";

vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const SESSION = {
  key_id: "rzp_test_abc",
  razorpay_order_id: "order_R1",
  amount: 299950,
  currency: "INR",
  order_number: "PB-1",
  prefill: { name: "Asha", email: "asha@example.com", contact: "9000000001" },
};

type Options = Record<string, unknown> & {
  handler: (r: Record<string, string>) => Promise<void>;
  modal: { ondismiss: () => void };
};

/** A fake checkout.js; `behave` decides what the "customer" does once open() is called. */
function fakeRazorpay(behave: (opts: Options) => void) {
  const seen: Options[] = [];
  const Ctor = vi.fn(function (this: unknown, opts: Options) {
    seen.push(opts);
    return { open: () => behave(opts), on: vi.fn() };
  }) as unknown as RazorpayConstructor;
  return { Ctor, seen };
}

function deps(Ctor: RazorpayConstructor | null, invokeImpl?: RazorpayDeps["invoke"]): RazorpayDeps & { invoke: ReturnType<typeof vi.fn> } {
  const invoke = vi.fn(
    invokeImpl ??
      (async (fn: string) =>
        fn === "razorpay-create-order" ? { data: SESSION, error: null } : { data: { status: "paid", order_number: "PB-1" }, error: null })
  );
  return { invoke, loadCheckout: async () => Ctor, setTimer: () => 0 };
}

const SUCCESS = { razorpay_order_id: "order_R1", razorpay_payment_id: "pay_A1", razorpay_signature: "sig" };

describe("payForOrder", () => {
  it("creates the session with only the order id, opens checkout with the server amount, verifies, and resolves paid", async () => {
    const { Ctor, seen } = fakeRazorpay((o) => void o.handler(SUCCESS));
    const d = deps(Ctor);
    await expect(payForOrder(ORDER_ID, d)).resolves.toEqual({ status: "paid", orderNumber: "PB-1" });

    expect(d.invoke).toHaveBeenNthCalledWith(1, "razorpay-create-order", { order_id: ORDER_ID });
    expect(d.invoke).toHaveBeenNthCalledWith(2, "razorpay-verify-payment", SUCCESS);
    expect(seen[0]).toMatchObject({ key: "rzp_test_abc", order_id: "order_R1", amount: 299950, currency: "INR" });
  });

  it("resolves dismissed when the customer closes the window", async () => {
    const { Ctor } = fakeRazorpay((o) => o.modal.ondismiss());
    const d = deps(Ctor);
    await expect(payForOrder(ORDER_ID, d)).resolves.toEqual({ status: "dismissed" });
    expect(d.invoke).toHaveBeenCalledTimes(1);
  });

  it("resolves pending (never 'failed') when Razorpay succeeded but verify could not confirm", async () => {
    const { Ctor } = fakeRazorpay((o) => void o.handler(SUCCESS));
    const d = deps(Ctor, async (fn) =>
      fn === "razorpay-create-order" ? { data: SESSION, error: null } : { data: null, error: { message: "Edge Function returned a non-2xx status code" } }
    );
    await expect(payForOrder(ORDER_ID, d)).resolves.toEqual({ status: "pending" });
  });

  it("returns a friendly error when checkout.js cannot load, without calling the server", async () => {
    const d = deps(null);
    const out = await payForOrder(ORDER_ID, d);
    expect(out.status).toBe("error");
    expect(d.invoke).not.toHaveBeenCalled();
  });

  it("maps the create-order error code from the response body", async () => {
    const { Ctor } = fakeRazorpay(() => {});
    const d = deps(Ctor, async () => ({
      data: null,
      error: { message: "non-2xx", context: { json: async () => ({ error: "order_not_payable" }) } },
    }));
    await expect(payForOrder(ORDER_ID, d)).resolves.toEqual({ status: "error", message: "This order can no longer be paid online. Please contact us." });
  });

  it("treats 'already_paid' (Razorpay captured an earlier attempt) as paid and never opens checkout again", async () => {
    const { Ctor, seen } = fakeRazorpay(() => {});
    const d = deps(Ctor, async () => ({
      data: null,
      error: { message: "non-2xx", context: { json: async () => ({ error: "already_paid" }) } },
    }));
    await expect(payForOrder(ORDER_ID, d)).resolves.toEqual({ status: "paid", orderNumber: null });
    expect(seen).toHaveLength(0);
  });

  it("delayed payment: when verify can't confirm yet, re-checks payment status server-side until paid", async () => {
    const { Ctor } = fakeRazorpay((o) => void o.handler(SUCCESS));
    let statusCalls = 0;
    const d = deps(Ctor, async (fn) => {
      if (fn === "razorpay-create-order") return { data: SESSION, error: null };
      if (fn === "razorpay-verify-payment") return { data: { status: "pending" }, error: null };
      statusCalls++;
      return { data: { status: statusCalls < 2 ? "pending" : "paid", order_number: "PB-1" }, error: null };
    });
    const sleep = vi.fn(async () => {});
    await expect(payForOrder(ORDER_ID, { ...d, statusPollDelaysMs: [10, 20, 30], sleep })).resolves.toEqual({ status: "paid", orderNumber: "PB-1" });
    expect(d.invoke).toHaveBeenCalledWith("razorpay-payment-status", { order_id: ORDER_ID });
    expect(statusCalls).toBe(2);
  });

  it("delayed payment that never confirms stays 'pending' (never 'failed') after the last re-check", async () => {
    const { Ctor } = fakeRazorpay((o) => void o.handler(SUCCESS));
    const d = deps(Ctor, async (fn) =>
      fn === "razorpay-create-order" ? { data: SESSION, error: null } : { data: { status: "pending" }, error: null }
    );
    const sleep = vi.fn(async () => {});
    await expect(payForOrder(ORDER_ID, { ...d, statusPollDelaysMs: [10, 20], sleep })).resolves.toEqual({ status: "pending" });
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("ignores a dismiss that fires after the payment already succeeded", async () => {
    const { Ctor } = fakeRazorpay((o) => {
      void o.handler(SUCCESS);
      o.modal.ondismiss();
    });
    // verify resolves on a later tick than the dismiss; the success must still win.
    await expect(payForOrder(ORDER_ID, deps(Ctor))).resolves.toEqual({ status: "paid", orderNumber: "PB-1" });
  });
});

describe("R-M1(b): checkout timeout (sprint 2026-11-26)", () => {
  it("passes Razorpay checkout `timeout` = 900 s by default, or the server's checkout_timeout_seconds", async () => {
    const { Ctor, seen } = fakeRazorpay((o) => void o.handler(SUCCESS));
    await payForOrder(ORDER_ID, deps(Ctor));
    expect(seen[0].timeout).toBe(900);
    const custom = deps(Ctor, async (fn: string) =>
      fn === "razorpay-create-order" ? { data: { ...SESSION, checkout_timeout_seconds: 600 }, error: null } : { data: { status: "paid" }, error: null }
    );
    await payForOrder(ORDER_ID, custom);
    expect(seen[1].timeout).toBe(600);
  });

  it("checkoutTimeoutSeconds never exceeds 900 s and ignores nonsense", () => {
    expect(checkoutTimeoutSeconds({ checkout_timeout_seconds: 120 })).toBe(120);
    for (const v of [undefined, null, 0, 59, 901, 86400, 1.5, "900"]) expect(checkoutTimeoutSeconds({ checkout_timeout_seconds: v })).toBe(900);
  });

  it("a dismiss fired by the timeout resolves 'timed_out'; an early close is still 'dismissed'", async () => {
    let clock = 1_000_000;
    const timedOut = fakeRazorpay((o) => {
      clock += 900_000;
      o.modal.ondismiss();
    });
    await expect(payForOrder(ORDER_ID, { ...deps(timedOut.Ctor), now: () => clock })).resolves.toEqual({ status: "timed_out" });
    const early = fakeRazorpay((o) => {
      clock += 30_000;
      o.modal.ondismiss();
    });
    await expect(payForOrder(ORDER_ID, { ...deps(early.Ctor), now: () => clock })).resolves.toEqual({ status: "dismissed" });
  });

  it("safety net: if checkout.js never reports the timeout, resolves 'timed_out' after timeout + 30 s", async () => {
    const timers: Array<{ cb: () => void; ms: number }> = [];
    const silent = fakeRazorpay(() => {});
    const pending = payForOrder(ORDER_ID, { ...deps(silent.Ctor), setTimer: (cb, ms) => timers.push({ cb, ms }) });
    await vi.waitFor(() => expect(timers).toHaveLength(1));
    expect(timers[0].ms).toBe(930_000);
    timers[0].cb();
    await expect(pending).resolves.toEqual({ status: "timed_out" });
  });

  it("maps order_expiring (R-M1(a)) to a clear message and never opens checkout", async () => {
    const { Ctor, seen } = fakeRazorpay(() => {});
    const res = await payForOrder(
      ORDER_ID,
      deps(Ctor, async () => ({ data: null, error: { message: "409", context: { json: async () => ({ error: "order_expiring" }) } } }))
    );
    expect(res).toEqual({ status: "error", message: expect.stringMatching(/about to expire/) });
    expect(seen).toHaveLength(0);
  });
});

describe("R-M2: refundOnlinePayment reports a synced Dashboard refund", () => {
  it("maps {status:'synced'} to an ok outcome with the payment status", async () => {
    const invoke = vi.fn(async () => ({ data: { status: "synced", payment_status: "refunded", refunded_paise: 150000 }, error: null }));
    expect(await refundOnlinePayment({ orderId: ORDER_ID }, { invoke })).toEqual({ ok: true, status: "synced", paymentStatus: "refunded", amountPaise: 150000 });
  });
});

describe("U2: one payment flow per order at a time", () => {
  it("a synthetic double click (two calls in the same task) makes exactly one create-order call and one checkout window", async () => {
    let finishCheckout: () => void = () => {};
    const { Ctor, seen } = fakeRazorpay((o) => {
      finishCheckout = () => o.modal.ondismiss();
    });
    const d = deps(Ctor);
    const a = payForOrder(ORDER_ID, d);
    const b = payForOrder(ORDER_ID, d);
    expect(b).toBe(a);
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    finishCheckout();
    await expect(a).resolves.toEqual({ status: "dismissed" });
    expect(d.invoke.mock.calls.filter((c) => c[0] === "razorpay-create-order")).toHaveLength(1);
    // Once settled, paying again is allowed (a new flow).
    const { Ctor: Ctor2 } = fakeRazorpay((o) => o.modal.ondismiss());
    const d2 = deps(Ctor2);
    await payForOrder(ORDER_ID, d2);
    expect(d2.invoke).toHaveBeenCalledWith("razorpay-create-order", { order_id: ORDER_ID });
  });

  it("different orders are not blocked by each other", async () => {
    const { Ctor } = fakeRazorpay((o) => o.modal.ondismiss());
    const d = deps(Ctor);
    await Promise.all([payForOrder(ORDER_ID, d), payForOrder("33333333-3333-4333-8333-333333333333", d)]);
    expect(d.invoke.mock.calls.filter((c) => c[0] === "razorpay-create-order")).toHaveLength(2);
  });
});
