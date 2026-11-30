// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CartDrawer from "@/components/CartDrawer";
import { CartProvider, useCart } from "@/contexts/CartContext";

const UUID_A = "11111111-1111-1111-1111-111111111111";
const UUID_B = "22222222-2222-2222-2222-222222222222";

const dbRows: Record<string, Record<string, unknown>> = {
  [UUID_A]: {
    id: UUID_A,
    name: "Mako 250 Headlight",
    price: 1500,
    is_active: true,
    stock_quantity: 9,
    stock_status: "In Stock",
    variant_stock: null,
    images: [],
  },
  [UUID_B]: {
    id: UUID_B,
    name: "Brake Shoes Road 50mm",
    price: 450,
    is_active: true,
    stock_quantity: 8,
    stock_status: "In Stock",
    variant_stock: null,
    images: [],
  },
};

const inSpy = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: (_col: string, ids: string[]) => {
          inSpy(ids);
          const data = ids.map((id) => dbRows[id]).filter(Boolean);
          return Promise.resolve({ data, error: null });
        },
      }),
    }),
  },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "rider@example.com" } }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const Harness = () => {
  const { addItem } = useCart();
  return (
    <div>
      <button
        onClick={() =>
          addItem({
            productId: UUID_A,
            variantKey: null,
            name: "Mako 250 Headlight",
            brand: "Mako",
            image: "",
            size: "One Size",
            color: "Black",
            price: 1500,
          })
        }
      >
        Add A
      </button>
      <button
        onClick={() =>
          addItem({
            productId: UUID_B,
            variantKey: null,
            name: "Brake Shoes Road 50mm",
            brand: "Pro",
            image: "",
            size: "50mm",
            color: "Black",
            price: 450,
          })
        }
      >
        Add B
      </button>
      <CartDrawer />
    </div>
  );
};

describe("CartProvider + CartDrawer revalidation timing", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    dbRows[UUID_A].stock_quantity = 9;
    dbRows[UUID_A].stock_status = "In Stock";
  });

  it("revalidates a 0-stock item immediately when added to an empty cart", async () => {
    dbRows[UUID_A].stock_quantity = 0;
    dbRows[UUID_A].stock_status = "Limited Stock";

    render(
      <MemoryRouter>
        <CartProvider>
          <Harness />
        </CartProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add A" }));

    await waitFor(() => {
      expect(inSpy).toHaveBeenCalledWith([UUID_A]);
    });
    expect(await screen.findByText("Out of stock.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Resolve Issues to Continue/i })).toBeDisabled();
  });

  it("includes newly added item B when revalidating a non-empty cart on drawer open", async () => {
    render(
      <MemoryRouter>
        <CartProvider>
          <Harness />
        </CartProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add A" }));
    await waitFor(() => expect(inSpy).toHaveBeenCalledWith([UUID_A]));

    // Close drawer, then add second product B
    fireEvent.keyDown(document, { key: "Escape" });
    inSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Add B" }));
    await waitFor(() => {
      expect(inSpy).toHaveBeenCalledWith([UUID_A, UUID_B]);
    });

    expect(screen.queryByText("No longer available.")).toBeNull();
    expect(screen.getByRole("button", { name: /Place Order/i })).not.toBeDisabled();
  });
});
