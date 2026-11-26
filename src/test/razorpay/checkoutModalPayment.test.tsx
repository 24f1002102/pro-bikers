// @vitest-environment jsdom
/**
 * ORCH review (2026-11-26) U1, U3, U4 in src/components/CheckoutModal.tsx, driven through the real component with a
 * mocked Supabase client (no network):
 *   U1  a status error shows "Online payment is temporarily unavailable..." (fail-closed to COD); a deliberate 'off'
 *       stays silent.
 *   U3  the create_order idempotency key survives a lost response + remount ("refresh"), changes with the cart, and is
 *       dropped after a definitive refusal or a success.
 *   U4  the result screen is a live region and its heading receives focus.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CheckoutModal from "@/components/CheckoutModal";
import { CHECKOUT_ATTEMPT_STORAGE_KEY } from "@/lib/cart";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "00000000-0000-4000-8000-0000000000c7", email: "rzp@example.com" } }) }));

const cart = {
  items: [
    { lineId: "p1::", productId: "11111111-1111-4111-8111-111111111111", variantKey: null, name: "Tyre", brand: "B", image: "", size: "", color: "", price: 1000, quantity: 1 },
  ],
};
vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({ items: cart.items, clearCart: vi.fn(), revalidate: vi.fn().mockResolvedValue(undefined), revalidating: false }),
}));

type StatusMode = "off" | "error";
let statusMode: StatusMode = "off";
let createOrder: (args: Record<string, unknown>) => { data: unknown; error: unknown };
const createCalls: Array<Record<string, unknown>> = [];

function wireRpc() {
  rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
    if (fn === "online_payments_status") {
      if (statusMode === "error") return { data: null, error: { message: "boom", code: "" } };
      return { data: { available: false, mode: "off" }, error: null };
    }
    if (fn === "create_order") {
      createCalls.push(args);
      return createOrder(args);
    }
    return { data: null, error: null };
  });
}

const mount = () =>
  render(
    <MemoryRouter>
      <CheckoutModal open onClose={() => {}} />
    </MemoryRouter>
  );

function fillAndSubmit(phone = "9876543210") {
  fireEvent.change(screen.getByPlaceholderText("Your full name"), { target: { value: "Jamie Rider" } });
  fireEvent.change(screen.getByPlaceholderText("10-digit mobile number"), { target: { value: phone } });
  fireEvent.change(screen.getByPlaceholderText("your@email.com"), { target: { value: "rzp@example.com" } });
  fireEvent.change(screen.getByPlaceholderText("Full delivery address..."), { target: { value: "221B Baker Street, Chennai 600001" } });
  const submit = document.querySelector('form button[type="submit"]') as HTMLButtonElement;
  fireEvent.click(submit);
}

const NETWORK_ERROR = () => ({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } });
const OK = () => ({ data: { order_id: "22222222-2222-4222-8222-222222222222", order_number: "PB-1", total_amount: 1000, created: true }, error: null });

beforeEach(() => {
  cleanup();
  sessionStorage.clear();
  createCalls.length = 0;
  statusMode = "off";
  createOrder = OK;
  cart.items = [{ ...cart.items[0], quantity: 1 }];
  wireRpc();
});

describe("U1: online payment status", () => {
  it("a status error shows the 'temporarily unavailable' note and keeps Cash on Delivery", async () => {
    statusMode = "error";
    mount();
    expect(await screen.findByText("Online payment is temporarily unavailable. You can still order with Cash on Delivery.")).toBeTruthy();
    expect(screen.queryByText("Pay Online")).toBeNull();
    expect(screen.getByText("Cash on Delivery")).toBeTruthy();
  });

  it("a deliberate 'off' stays silent", async () => {
    mount();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("online_payments_status"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/temporarily unavailable/)).toBeNull();
  });
});

describe("U3: idempotency key across a lost response and a refresh", () => {
  it("response lost -> remount (refresh) -> resubmit sends the SAME key; the key is stored before the call", async () => {
    createOrder = NETWORK_ERROR;
    mount();
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    const first = createCalls[0].p_idempotency_key as string;
    expect(JSON.parse(sessionStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY)!).key).toBe(first);
    cleanup(); // the page is refreshed: all component state is gone, sessionStorage survives
    createOrder = OK;
    mount();
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(2));
    expect(createCalls[1].p_idempotency_key).toBe(first);
    // Success forgets the attempt.
    await waitFor(() => expect(sessionStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY)).toBeNull());
  });

  it("control: a changed cart gets a NEW key", async () => {
    createOrder = NETWORK_ERROR;
    mount();
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    cleanup();
    cart.items = [{ ...cart.items[0], quantity: 2 }];
    mount();
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(2));
    expect(createCalls[1].p_idempotency_key).not.toBe(createCalls[0].p_idempotency_key);
  });

  it("a definitive refusal (SQLSTATE) drops the attempt, so the next submit uses a new key", async () => {
    createOrder = () => ({ data: null, error: { message: "insufficient_stock:x", code: "P0001" } });
    mount();
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(1));
    await waitFor(() => expect(sessionStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY)).toBeNull());
    createOrder = OK;
    fillAndSubmit();
    await waitFor(() => expect(createCalls).toHaveLength(2));
    expect(createCalls[1].p_idempotency_key).not.toBe(createCalls[0].p_idempotency_key);
  });
});

describe("U4: result screen accessibility", () => {
  it("the success screen is a live region and its heading receives focus", async () => {
    mount();
    fillAndSubmit();
    const heading = await screen.findByText(/Thank you, Jamie Rider!/);
    expect(heading.closest('[role="status"][aria-live="polite"]')).toBeTruthy();
    expect(heading.getAttribute("tabindex")).toBe("-1");
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
