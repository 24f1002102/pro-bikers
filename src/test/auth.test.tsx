// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Auth from "@/pages/Auth";
import { supabase } from "@/lib/supabase";
import { AuthError, type User } from "@supabase/supabase-js";
import { toast } from "sonner";

vi.mock("@/lib/supabase", () => ({
    supabase: {
        auth: {
            signUp: vi.fn(),
            signInWithPassword: vi.fn(),
            resetPasswordForEmail: vi.fn(),
            updateUser: vi.fn(),
            onAuthStateChange: vi.fn(() => ({
                data: { subscription: { unsubscribe: vi.fn() } },
            })),
        },
    },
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

    it("Use Case 1: handles duplicate email on registration with exact helpful message", async () => {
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

        expect(toast.error).toHaveBeenCalledWith(
            "An account with this email address already exists. Please log in."
        );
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

        expect(toast.success).toHaveBeenCalledWith(
            "Your password has been reset successfully! Please log in."
        );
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
