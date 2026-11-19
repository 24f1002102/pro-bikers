// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import Auth from "@/pages/Auth";
import { supabase } from "@/lib/supabase";
import { AuthError, type Session, type User } from "@supabase/supabase-js";
import { toast } from "sonner";

const NEUTRAL_SIGNUP_MESSAGE = "If this email can be used, you'll receive a confirmation email shortly.";

/** Renders the current route's path+search alongside <Auth/> so a test can observe where navigate() landed. */
const LocationProbe = () => {
    const location = useLocation();
    return <span data-testid="location-probe">{location.pathname}{location.search}</span>;
};

vi.mock("@/lib/supabase", () => ({
    supabase: {
        auth: {
            signUp: vi.fn(),
            signInWithPassword: vi.fn(),
            resetPasswordForEmail: vi.fn(),
            updateUser: vi.fn(),
            // Default: a session exists, matching a real recovery-link click (R-09). A test for the "no
            // session at all" case overrides this once with mockResolvedValueOnce.
            getSession: vi.fn(() =>
                Promise.resolve({ data: { session: { user: { id: "recovery-user" } } } })
            ),
            onAuthStateChange: vi.fn(() => ({
                data: { subscription: { unsubscribe: vi.fn() } },
            })),
        },
    },
}));

// Auth reopens the cart after a "?redirect=checkout" login, so it reads the cart context.
const setCartOpen = vi.fn();
vi.mock("@/contexts/CartContext", () => ({
    useCart: () => ({ setIsOpen: setCartOpen }),
}));

vi.mock("sonner", () => ({
    toast: {
        error: vi.fn(),
        success: vi.fn(),
    },
}));

vi.mock("@/components/PageShell", () => ({
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe("Auth Page - Revised Use Cases", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("Use Case 1 (P9-12): a duplicate sign-up never says the account already exists", async () => {
        const signUpMock = vi.mocked(supabase.auth.signUp);
        signUpMock.mockResolvedValueOnce({
            data: { user: null, session: null },
            error: new AuthError("User already registered", 400),
        });

        render(
            <MemoryRouter initialEntries={["/auth?tab=signup"]}>
                <Auth />
            </MemoryRouter>
        );

        const nameInput = screen.getByPlaceholderText("Your full name");
        const emailInput = screen.getByPlaceholderText("you@example.com");
        const passwordInput = screen.getByPlaceholderText("Min. 6 characters");
        const submitBtn = screen.getByRole("button", { name: "Sign Up" });

        fireEvent.change(nameInput, { target: { value: "John Rider" } });
        fireEvent.change(emailInput, { target: { value: "existing@example.com" } });
        fireEvent.change(passwordInput, { target: { value: "secret123" } });

        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(signUpMock).toHaveBeenCalledWith({
                email: "existing@example.com",
                password: "secret123",
                options: {
                    data: {
                        full_name: "John Rider",
                    },
                },
            });
        });

        expect(toast.success).toHaveBeenCalledWith(NEUTRAL_SIGNUP_MESSAGE);
        expect(toast.error).not.toHaveBeenCalled();
        for (const call of [...vi.mocked(toast.success).mock.calls, ...vi.mocked(toast.error).mock.calls]) {
            expect(String(call[0]).toLowerCase()).not.toContain("already exists");
        }
    });

    it("Use Case 1b (P9-12): a brand-new sign-up gets the exact same neutral message", async () => {
        const signUpMock = vi.mocked(supabase.auth.signUp);
        signUpMock.mockResolvedValueOnce({
            data: { user: { id: "new-user-id" } as unknown as User, session: null },
            error: null,
        });

        render(
            <MemoryRouter initialEntries={["/auth?tab=signup"]}>
                <Auth />
            </MemoryRouter>
        );

        fireEvent.change(screen.getByPlaceholderText("Your full name"), { target: { value: "Jane Rider" } });
        fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "brand-new@example.com" } });
        fireEvent.change(screen.getByPlaceholderText("Min. 6 characters"), { target: { value: "secret123" } });

        fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));

        await waitFor(() => {
            expect(signUpMock).toHaveBeenCalled();
        });

        expect(toast.success).toHaveBeenCalledWith(NEUTRAL_SIGNUP_MESSAGE);
    });

    it("Use Case 1c (R-03): with email confirmation on, Supabase returns success with identities: [] for an existing email -- still the neutral message, never 'Account created'", async () => {
        const signUpMock = vi.mocked(supabase.auth.signUp);
        // This is the real shape Supabase returns for an already-registered address when "Confirm email" is
        // on: no error at all, an obfuscated user, and an empty identities array. The old mock (an explicit
        // AuthError) never happens in that configuration, so it never caught this path.
        signUpMock.mockResolvedValueOnce({
            data: { user: { id: "obfuscated-id", identities: [] } as unknown as User, session: null },
            error: null,
        });

        render(
            <MemoryRouter initialEntries={["/auth?tab=signup"]}>
                <Auth />
            </MemoryRouter>
        );

        fireEvent.change(screen.getByPlaceholderText("Your full name"), { target: { value: "Existing Rider" } });
        fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "existing@example.com" } });
        fireEvent.change(screen.getByPlaceholderText("Min. 6 characters"), { target: { value: "secret123" } });

        fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));

        await waitFor(() => {
            expect(signUpMock).toHaveBeenCalled();
        });

        expect(toast.success).toHaveBeenCalledWith(NEUTRAL_SIGNUP_MESSAGE);
        for (const call of vi.mocked(toast.success).mock.calls) {
            expect(String(call[0]).toLowerCase()).not.toContain("account created");
        }
    });

    it("P9-04: sanitizes an open-redirect ?redirect= value before navigating after login", async () => {
        const signInMock = vi.mocked(supabase.auth.signInWithPassword);
        signInMock.mockResolvedValueOnce({
            data: { user: { id: "u1" } as unknown as User, session: {} as Session },
            error: null,
        });

        render(
            <MemoryRouter initialEntries={["/auth?redirect=//evil.example/phish"]}>
                <Auth />
                <LocationProbe />
            </MemoryRouter>
        );

        fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "rider@example.com" } });
        fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "secret123" } });
        fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

        await waitFor(() => {
            expect(signInMock).toHaveBeenCalled();
        });

        await waitFor(() => {
            expect(screen.getByTestId("location-probe").textContent).toBe("/dashboard");
        });
    });

    it("P9-04: still honours a safe same-origin ?redirect= value after login", async () => {
        const signInMock = vi.mocked(supabase.auth.signInWithPassword);
        signInMock.mockResolvedValueOnce({
            data: { user: { id: "u1" } as unknown as User, session: {} as Session },
            error: null,
        });

        render(
            <MemoryRouter initialEntries={["/auth?redirect=/orders"]}>
                <Auth />
                <LocationProbe />
            </MemoryRouter>
        );

        fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "rider@example.com" } });
        fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "secret123" } });
        fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

        await waitFor(() => {
            expect(screen.getByTestId("location-probe").textContent).toBe("/orders");
        });
    });

    it("checkout login: ?redirect=checkout returns to the remembered page and reopens the cart", async () => {
        const signInMock = vi.mocked(supabase.auth.signInWithPassword);
        signInMock.mockResolvedValueOnce({
            data: { user: { id: "u1" } as unknown as User, session: {} as Session },
            error: null,
        });
        sessionStorage.setItem("pb_checkout_return", "/db-product/abc");
        setCartOpen.mockClear();

        render(
            <MemoryRouter initialEntries={["/auth?redirect=checkout"]}>
                <Auth />
                <LocationProbe />
            </MemoryRouter>
        );

        fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "rider@example.com" } });
        fireEvent.change(screen.getByPlaceholderText("••••••••"), { target: { value: "secret123" } });
        fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

        await waitFor(() => {
            expect(screen.getByTestId("location-probe").textContent).toBe("/db-product/abc");
        });
        expect(setCartOpen).toHaveBeenCalledWith(true);
    });

    it("Use Case 2: allows requesting password reset email", async () => {
        const resetMock = vi.mocked(supabase.auth.resetPasswordForEmail);
        resetMock.mockResolvedValueOnce({ data: {}, error: null });

        render(
            <MemoryRouter initialEntries={["/auth"]}>
                <Auth />
            </MemoryRouter>
        );

        const forgotBtn = screen.getByRole("button", { name: /Forgot Password\?/i });
        fireEvent.click(forgotBtn);

        expect(screen.getByRole("heading", { name: "Reset Password" })).toBeDefined();

        const emailInput = screen.getByPlaceholderText("you@example.com");
        const submitBtn = screen.getByRole("button", { name: "Send Recovery Link" });

        fireEvent.change(emailInput, { target: { value: "forgotten@example.com" } });
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(resetMock).toHaveBeenCalledWith("forgotten@example.com", {
                redirectTo: expect.stringContaining("/auth?type=recovery"),
            });
        });

        expect(toast.success).toHaveBeenCalledWith(
            "If this email is registered, a password recovery link has been sent to your inbox."
        );
    });

    it("Use Case 2: renders Set New Password view on recovery callback and updates password", async () => {
        const updateMock = vi.mocked(supabase.auth.updateUser);
        updateMock.mockResolvedValueOnce({
            data: { user: { id: "test-user-id" } as unknown as User },
            error: null,
        });

        render(
            <MemoryRouter initialEntries={["/auth?type=recovery"]}>
                <Auth />
                <LocationProbe />
            </MemoryRouter>
        );

        expect(screen.getByRole("heading", { name: "Set New Password" })).toBeDefined();

        const newPassInput = screen.getByPlaceholderText("Min. 6 characters");
        const confirmPassInput = screen.getByPlaceholderText("Confirm new password");
        const updateBtn = screen.getByRole("button", { name: "Update Password" });

        fireEvent.change(newPassInput, { target: { value: "brandNewPass123" } });
        fireEvent.change(confirmPassInput, { target: { value: "brandNewPass123" } });
        fireEvent.click(updateBtn);

        await waitFor(() => {
            expect(updateMock).toHaveBeenCalledWith({ password: "brandNewPass123" });
        });

        // R-09(c): stays signed in (the recovery session is still active) and lands on the dashboard,
        // instead of being told to log in again.
        expect(toast.success).toHaveBeenCalledWith("Your password has been reset. You're signed in.");
        await waitFor(() => {
            expect(screen.getByTestId("location-probe").textContent).toBe("/dashboard");
        });
    });

    it("R-09(a): an unrecognised ?tab= value falls back to the login tab", () => {
        render(
            <MemoryRouter initialEntries={["/auth?tab=foo"]}>
                <Auth />
            </MemoryRouter>
        );
        expect(screen.getByRole("heading", { name: "Welcome Back" })).toBeDefined();
        expect(screen.getByPlaceholderText("••••••••")).toBeDefined();
    });

    it("R-09(d): ?type=recovery with no session shows an 'invalid or expired' message, not a dead reset form", async () => {
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
            data: { session: null },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);

        render(
            <MemoryRouter initialEntries={["/auth?type=recovery"]}>
                <Auth />
            </MemoryRouter>
        );

        await waitFor(() => {
            expect(screen.getByText(/This reset link is invalid or expired/i)).toBeDefined();
        });
        expect(screen.getByRole("button", { name: /Request a new reset link/i })).toBeDefined();
    });

    it("R-09(d): the 'invalid or expired' view can request a new link", async () => {
        vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
            data: { session: null },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);

        render(
            <MemoryRouter initialEntries={["/auth?type=recovery"]}>
                <Auth />
            </MemoryRouter>
        );

        await waitFor(() => {
            expect(screen.getByRole("button", { name: /Request a new reset link/i })).toBeDefined();
        });
        fireEvent.click(screen.getByRole("button", { name: /Request a new reset link/i }));
        expect(screen.getByRole("heading", { name: "Reset Password" })).toBeDefined();
    });

    it("Use Case 3: rejects mismatched passwords on reset", async () => {
        const updateMock = vi.mocked(supabase.auth.updateUser);

        render(
            <MemoryRouter initialEntries={["/auth?type=recovery"]}>
                <Auth />
            </MemoryRouter>
        );

        const newPassInput = screen.getByPlaceholderText("Min. 6 characters");
        const confirmPassInput = screen.getByPlaceholderText("Confirm new password");
        const updateBtn = screen.getByRole("button", { name: "Update Password" });

        fireEvent.change(newPassInput, { target: { value: "passwordA123" } });
        fireEvent.change(confirmPassInput, { target: { value: "passwordB456" } });
        fireEvent.click(updateBtn);

        await waitFor(() => {
            expect(toast.error).toHaveBeenCalledWith("Passwords do not match");
        });

        expect(updateMock).not.toHaveBeenCalled();
    });
});
