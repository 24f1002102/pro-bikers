// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CheckoutModal from "@/components/CheckoutModal";

vi.mock("@/lib/supabase", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({ items: [], clearCart: vi.fn(), revalidate: vi.fn().mockResolvedValue(undefined), revalidating: false }),
}));

describe("CheckoutModal safety guard", () => {
  it("a guest sees a sign-in prompt instead of the form and payment options", () => {
    render(
      <MemoryRouter>
        <CheckoutModal open onClose={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByText("Please log in or sign up to place your order.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log in or sign up" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Your full name")).toBeNull();
    expect(screen.queryByText(/Cash on Delivery/i)).toBeNull();
    expect(screen.queryByText(/UPI/i)).toBeNull();
  });
});
