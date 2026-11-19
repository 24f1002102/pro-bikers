// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CartDrawer from "@/components/CartDrawer";
import { useCart } from "@/contexts/CartContext";

vi.mock("@/lib/supabase", () => ({
  supabase: { from: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { email: "rider@example.com" } }),
}));

const revalidateMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/contexts/CartContext", () => ({
  useCart: vi.fn(),
}));

const baseItem = {
  lineId: "p1::",
  productId: "11111111-1111-1111-1111-111111111111",
  variantKey: null,
  name: "Test Product",
  brand: "TestBrand",
  image: "",
  size: "",
  color: "",
  price: 1000,
  quantity: 1,
};

function mockCart(items: Array<typeof baseItem & { issues?: Record<string, unknown> }>) {
  vi.mocked(useCart).mockReturnValue({
    items,
    removeItem: vi.fn(),
    updateQuantity: vi.fn(),
    clearCart: vi.fn(),
    totalItems: items.reduce((s, i) => s + i.quantity, 0),
    isOpen: true,
    setIsOpen: vi.fn(),
    revalidate: revalidateMock,
    revalidating: false,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}

/** R-02: only unavailable/insufficientStock block "Place Order"; priceChanged must not, and the drawer
 * re-revalidates whenever it opens. */
describe("CartDrawer (R-02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not block checkout for a priceChanged-only issue", () => {
    mockCart([{ ...baseItem, issues: { priceChanged: true, message: "The price has changed." } }]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: /Place Order/i });
    expect(btn).not.toBeDisabled();
  });

  it("blocks checkout for an insufficientStock issue", () => {
    mockCart([{ ...baseItem, issues: { insufficientStock: true, message: "Only 1 unit available." } }]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: /Resolve Issues to Continue/i });
    expect(btn).toBeDisabled();
  });

  it("blocks checkout for an unavailable issue", () => {
    mockCart([{ ...baseItem, issues: { unavailable: true, message: "No longer available." } }]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: /Resolve Issues to Continue/i });
    expect(btn).toBeDisabled();
  });

  it("does not block checkout when there are no issues", () => {
    mockCart([{ ...baseItem }]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: /Place Order/i });
    expect(btn).not.toBeDisabled();
  });

  it("calls revalidate() when the drawer is open", () => {
    mockCart([{ ...baseItem }]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    expect(revalidateMock).toHaveBeenCalled();
  });
});
