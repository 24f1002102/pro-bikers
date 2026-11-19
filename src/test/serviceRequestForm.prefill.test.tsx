// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import ServiceRequestForm from "@/components/services/ServiceRequestForm";

// The profile lookup is held open until the test releases it, to reproduce "the customer types before it loads".
let releaseProfile: (value: { data: { full_name: string } | null; error: null }) => void = () => {};
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: () => new Promise((resolve) => { releaseProfile = resolve; }) }),
      }),
    }),
  },
}));
// A stable user object, as in the real AuthContext (a new object per render would re-run the effect).
const mockAuth = { user: { id: "u1", email: "rider@example.com" } };
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

describe("ServiceRequestForm name prefill", () => {
  it("never overwrites a name the customer typed while the profile was loading", async () => {
    render(<ServiceRequestForm />);
    const name = screen.getByPlaceholderText("e.g., John Doe") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Typed Name" } });
    await act(async () => releaseProfile({ data: { full_name: "Profile Name" }, error: null }));
    expect(name.value).toBe("Typed Name");
  });

  it("prefills the profile name when the field is still empty", async () => {
    render(<ServiceRequestForm />);
    const name = screen.getByPlaceholderText("e.g., John Doe") as HTMLInputElement;
    await act(async () => releaseProfile({ data: { full_name: "Profile Name" }, error: null }));
    expect(name.value).toBe("Profile Name");
  });
});
