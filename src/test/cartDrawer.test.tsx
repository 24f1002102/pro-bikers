// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import CartDrawer from "@/components/CartDrawer";
import { useCart } from "@/contexts/CartContext";

vi.mock("@/lib/supabase", () => ({
  supabase: { from: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

let mockUser: { email: string } | null = { email: "rider@example.com" };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

const LocationProbe = () => {
  const location = useLocation();
  return <span data-testid="location-probe">{location.pathname}{location.search}</span>;
};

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

/** Checkout requires login: a guest is sent to sign in with the cart kept, never into the checkout form. */
describe("CartDrawer: login required to place an order", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("a guest clicking Place Order is asked to log in and sent to /auth?redirect=checkout", () => {
    mockUser = null;
    mockCart([baseItem]);
    render(
      <MemoryRouter initialEntries={["/db-product/abc"]}>
        <CartDrawer />
        <LocationProbe />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));
    expect(toast.info).toHaveBeenCalledWith("Please log in or sign up to place your order.");
    expect(screen.getByTestId("location-probe").textContent).toBe("/auth?redirect=checkout");
    expect(sessionStorage.getItem("pb_checkout_return")).toBe("/db-product/abc");
    expect(screen.queryByPlaceholderText("Your full name")).toBeNull();
    mockUser = { email: "rider@example.com" };
  });

  it("a signed-in shopper opens the checkout form", () => {
    mockUser = { email: "rider@example.com" };
    mockCart([baseItem]);
    render(<MemoryRouter><CartDrawer /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Place Order/i }));
    expect(toast.info).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText("Your full name")).toBeTruthy();
  });
});
