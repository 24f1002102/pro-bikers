// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ReviewSection from "@/components/ReviewSection";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

/**
 * P9-09 (UI): a submitted review is no longer published at once (it needs admin approval), so the customer
 * must be told it is pending, not that it is already visible.
 */
describe("ReviewSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the 'awaiting moderation' message after a successful submission", async () => {
    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === "product_reviews_public") {
        return {
          select: () => ({
            eq: () => ({
              order: () => Promise.resolve({ data: [] }),
            }),
          }),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any;
      }
      if (table === "product_reviews") {
        return {
          insert: () => Promise.resolve({ error: null }),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any;
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    render(<ReviewSection productId="p1" productName="Test Bike" showForm />);

    await waitFor(() => screen.getByPlaceholderText("John Doe"));

    fireEvent.change(screen.getByPlaceholderText("John Doe"), { target: { value: "Rider" } });
    fireEvent.change(screen.getByPlaceholderText("john@example.com"), { target: { value: "rider@example.com" } });
    fireEvent.change(
      screen.getByPlaceholderText("Share your experience with this product..."),
      { target: { value: "Great bike!" } }
    );

    const starButtons = document.querySelectorAll("button.hover\\:scale-110");
    expect(starButtons.length).toBe(5);
    fireEvent.click(starButtons[3]); // 4 stars

    fireEvent.click(screen.getByRole("button", { name: "Submit Review" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Thanks! Your review will appear after moderation.");
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("does not claim the review is already published anywhere in the submitted-review message", async () => {
    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === "product_reviews_public") {
        return {
          select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [] }) }) }),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any;
      }
      return {
        insert: () => Promise.resolve({ error: null }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any;
    });

    render(<ReviewSection productId="p1" productName="Test Bike" showForm />);
    await waitFor(() => screen.getByPlaceholderText("John Doe"));

    fireEvent.change(screen.getByPlaceholderText("John Doe"), { target: { value: "Rider" } });
    fireEvent.change(screen.getByPlaceholderText("john@example.com"), { target: { value: "rider@example.com" } });
    fireEvent.change(
      screen.getByPlaceholderText("Share your experience with this product..."),
      { target: { value: "Great bike!" } }
    );
    fireEvent.click(document.querySelectorAll("button.hover\\:scale-110")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Submit Review" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [message] = vi.mocked(toast.success).mock.calls[0];
    expect(String(message).toLowerCase()).not.toContain("thank you");
    expect(String(message).toLowerCase()).toContain("moderation");
  });
});
