// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import ReviewsManagement from "@/components/admin/ReviewsManagement";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { email: "admin@probikers.test" } } } }) },
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/activityLogger", () => ({
  logAdminActivity: vi.fn().mockResolvedValue(undefined),
}));

const REVIEWS = [
  { id: "r1", product_id: "p1", product_name: "Trail Bike", customer_name: "Alex", customer_email: "alex@example.com", rating: 5, review_text: "Great!", is_approved: true, created_at: "2026-01-01T00:00:00Z" },
  { id: "r2", product_id: "p2", product_name: "Road Bike", customer_name: "Sam", customer_email: "sam@example.com", rating: 1, review_text: "scam store", is_approved: false, created_at: "2026-01-02T00:00:00Z" },
];

/** P9-09: admin moderation UI (Approve/Hide toggle, Pending filter, pending count). */
describe("ReviewsManagement moderation (P9-09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockSelect(rows: typeof REVIEWS) {
    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === "product_reviews") {
        return {
          select: () => ({ order: () => Promise.resolve({ data: rows, error: null }) }),
          update: () => ({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: "r2" }], error: null }) }) }),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any;
      }
      throw new Error(`Unexpected table: ${table}`);
    });
  }

  it("shows a pending count and an Approve/Hide toggle per review", async () => {
    mockSelect(REVIEWS);
    render(<ReviewsManagement />);

    await waitFor(() => expect(screen.getByText("Sam")).toBeDefined());

    expect(screen.getByText(/1 pending moderation/i)).toBeDefined();
    expect(screen.getByText(/Pending \(1\)/)).toBeDefined();

    const pendingCard = screen.getByText("Sam").closest("div.bg-white") as HTMLElement;
    expect(within(pendingCard).getByText("Pending moderation")).toBeDefined();
    expect(within(pendingCard).getByRole("button", { name: /Approve/i })).toBeDefined();

    const approvedCard = screen.getByText("Alex").closest("div.bg-white") as HTMLElement;
    expect(within(approvedCard).queryByText("Pending moderation")).toBeNull();
    expect(within(approvedCard).getByRole("button", { name: /Hide/i })).toBeDefined();
  });

  it("filters to pending-only reviews when the Pending filter is toggled", async () => {
    mockSelect(REVIEWS);
    render(<ReviewsManagement />);

    await waitFor(() => expect(screen.getByText("Sam")).toBeDefined());
    expect(screen.getByText("Alex")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Pending \(1\)/ }));

    expect(screen.queryByText("Alex")).toBeNull();
    expect(screen.getByText("Sam")).toBeDefined();
  });

  it("approving a pending review calls update({ is_approved: true }) and refreshes", async () => {
    mockSelect(REVIEWS);
    const updateSpy = vi.fn(() => ({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: "r2" }], error: null }) }) }));
    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table !== "product_reviews") throw new Error(`Unexpected table: ${table}`);
      return {
        select: () => ({ order: () => Promise.resolve({ data: REVIEWS, error: null }) }),
        update: updateSpy,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any;
    });

    render(<ReviewsManagement />);
    await waitFor(() => expect(screen.getByText("Sam")).toBeDefined());

    const pendingCard = screen.getByText("Sam").closest("div.bg-white") as HTMLElement;
    fireEvent.click(within(pendingCard).getByRole("button", { name: /Approve/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith({ is_approved: true }));
    expect(toast.success).toHaveBeenCalled();
  });
});
