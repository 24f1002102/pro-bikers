/**
 * src/lib/razorpay.ts: the browser half of checkout, driven with a fake Razorpay constructor and a fake
 * Edge Function invoker. Asserts the browser never sends an amount, and maps every ending to an outcome.
 */
import { describe, it, expect, vi } from "vitest";
import { payForOrder, type RazorpayConstructor, type RazorpayDeps } from "@/lib/razorpay";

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
  return { invoke, loadCheckout: async () => Ctor };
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
