import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { safeRedirect } from "@/lib/safeRedirect";
import { CHECKOUT_REDIRECT, takeCheckoutReturn } from "@/lib/checkoutReturn";
import { useCart } from "@/contexts/CartContext";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Same neutral message whether the email is new or already registered, so sign-up can never be used to probe
// which emails exist (P9-12).
const NEUTRAL_SIGNUP_MESSAGE = "If this email can be used, you'll receive a confirmation email shortly.";

const Auth = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    // P9-04: never hand an attacker-controlled `?redirect=` straight to navigate() (open redirect).
    const redirect = safeRedirect(searchParams.get("redirect"));
    // "?redirect=checkout" (from the cart): go back to the page the shopper was on and reopen their cart.
    const returnToCheckout = searchParams.get("redirect") === CHECKOUT_REDIRECT;
    const { setIsOpen: setCartOpen } = useCart();
    // R-09(a): whitelist ?tab= to "login"/"signup" -- anything else (e.g. /auth?tab=foo) must fall back to
    // the login tab instead of rendering the tab bar with no form selected.
    const initialTab: "login" | "signup" = searchParams.get("tab") === "signup" ? "signup" : "login";

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [view, setView] = useState<"auth" | "forgot" | "reset" | "reset-invalid">("auth");
    const [activeTab, setActiveTab] = useState<"login" | "signup">(initialTab);

    // Detect password recovery callback. R-09(d): a recovery view must only ever be shown when a session
    // actually exists -- otherwise anyone can open /auth?type=recovery with no token at all and reach a
    // reset form that then fails with Supabase's raw "Auth session missing" error.
    useEffect(() => {
        const type = searchParams.get("type");
        const expectingRecovery = type === "recovery" || window.location.hash.includes("type=recovery");

        if (expectingRecovery) {
            // Optimistic: Supabase is still exchanging the recovery token in the URL for a session. Show the
            // reset form immediately (matches the PASSWORD_RECOVERY event below, which fires for a real
            // link), then correct to the "invalid/expired" view if no session actually materialises.
            setView("reset");
            supabase.auth.getSession().then(({ data: { session } }) => {
                if (!session) setView("reset-invalid");
            });
        }

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (event === "PASSWORD_RECOVERY") {
                setView("reset");
            }
        });

        return () => subscription.unsubscribe();
    }, [searchParams]);

    const handleAuth = async (action: "login" | "signup", e: React.FormEvent) => {
        e.preventDefault();

        const trimmedEmail = email.trim();
        if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
            toast.error("Please enter a valid email address");
            return;
        }

        if (!password || password.length < 6) {
            toast.error("Password must be at least 6 characters");
            return;
        }

        if (action === "signup") {
            const trimmedName = name.trim();
            if (!trimmedName || trimmedName.length < 2) {
                toast.error("Please enter your full name (at least 2 characters)");
                return;
            }
        }

        setLoading(true);
        let error = null;

        try {
            if (action === "signup") {
                const { error: signUpError } = await supabase.auth.signUp({
                    email: trimmedEmail,
                    password,
                    options: {
                        data: {
                            full_name: name.trim(),
                        },
                    },
                });

                const signupMsg = (signUpError?.message || "").toLowerCase();
                const isEnumerationRisk = !!signUpError && (
                    signupMsg.includes("user already registered") ||
                    signupMsg.includes("already registered") ||
                    signupMsg.includes("already exists")
                );

                if (!signUpError || isEnumerationRisk) {
                    // P9-12 / R-03: identical outcome (message + tab switch) every time signUp doesn't return a
                    // genuine, non-enumeration error -- whether the email was free, already registered with an
                    // explicit error (confirmations off), or already registered with no error at all and an
                    // empty `data.user.identities` (confirmations on, Supabase's own anti-enumeration shape).
                    // We never need to inspect `identities`: the response is the same regardless, so it can
                    // never be used to probe which emails exist, and we never claim "Account created" when the
                    // address may already belong to someone who will receive no email at all.
                    toast.success(NEUTRAL_SIGNUP_MESSAGE);
                    setActiveTab("login");
                } else {
                    error = signUpError;
                }
            } else {
                const { error: signInError } = await supabase.auth.signInWithPassword({
                    email: trimmedEmail,
                    password,
                });
                error = signInError;
                if (!error) {
                    toast.success("Welcome back!");
                    if (returnToCheckout) {
                        navigate(takeCheckoutReturn());
                        setCartOpen(true);
                    } else {
                        navigate(redirect);
                    }
                }
            }
        } catch (err: unknown) {
            error = err;
        }

        if (error) {
            console.error("Supabase Auth Error:", error);
            const msg = (error as { message?: string }).message || "";
            const lowerMsg = msg.toLowerCase();

            if (lowerMsg.includes("email not confirmed")) {
                toast.error("Please confirm your email first — check your inbox for the confirmation link.");
            } else if (lowerMsg.includes("invalid login credentials")) {
                toast.error("Invalid email or password. Please try again.");
            } else {
                toast.error(msg || "An error occurred during authentication.");
            }
        }

        setLoading(false);
    };

    const handleForgotPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedEmail = email.trim();
        if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
            toast.error("Please enter a valid email address");
            return;
        }

        setLoading(true);
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
                redirectTo: `${window.location.origin}/auth?type=recovery`,
            });
            if (error) {
                console.error("Password reset error:", error);
            }
            // Always display neutral success message to prevent account enumeration
            toast.success("If this email is registered, a password recovery link has been sent to your inbox.");
            setView("auth");
            setActiveTab("login");
        } catch (err) {
            console.error("Reset password error:", err);
            toast.success("If this email is registered, a password recovery link has been sent to your inbox.");
            setView("auth");
        } finally {
            setLoading(false);
        }
    };

    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newPassword || newPassword.length < 6) {
            toast.error("New password must be at least 6 characters");
            return;
        }
        if (newPassword !== confirmPassword) {
            toast.error("Passwords do not match");
            return;
        }

        setLoading(true);
        try {
            const { error } = await supabase.auth.updateUser({
                password: newPassword,
            });
            if (error) {
                toast.error(error.message || "Failed to update password");
            } else {
                // R-09(c): the recovery session from the email link is still active after updateUser() --
                // the customer is already signed in as themselves, so send them straight to the dashboard
                // instead of a login tab that wrongly implies they need to sign in again.
                toast.success("Your password has been reset. You're signed in.");
                setNewPassword("");
                setConfirmPassword("");
                navigate("/dashboard");
            }
        } catch (err: unknown) {
            const msg = (err as { message?: string }).message || "Failed to update password";
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    };

    return (
        <PageShell>
            <div className="container mx-auto px-5 flex items-center justify-center min-h-[70vh] py-12">
                <div className="w-full max-w-md bg-[#FFFFFF] border border-[#000000] rounded-xl p-8" style={{ boxShadow: "0 10px 25px rgba(0,0,0,0.08)" }}>
                    {view === "forgot" ? (
                        <div>
                            <div className="text-center mb-6">
                                <h1 className="text-2xl font-heading font-bold text-[#111827]">Reset Password</h1>
                                <p className="text-sm text-[#6B7280] font-body mt-2">Enter your registered email address to receive a recovery link.</p>
                            </div>
                            <form onSubmit={handleForgotPassword} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Email Address</label>
                                    <input
                                        type="email"
                                        placeholder="you@example.com"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                        required
                                    />
                                </div>
                                <Button className="w-full" size="lg" disabled={loading}>
                                    {loading ? "Sending link..." : "Send Recovery Link"}
                                </Button>
                                <div className="text-center pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setView("auth")}
                                        className="text-sm text-primary hover:underline font-body"
                                    >
                                        ← Back to Sign In
                                    </button>
                                </div>
                            </form>
                        </div>
                    ) : view === "reset-invalid" ? (
                        <div className="text-center">
                            <h1 className="text-2xl font-heading font-bold text-[#111827] mb-2">Link Expired</h1>
                            <p className="text-sm text-[#6B7280] font-body mb-6">
                                This reset link is invalid or expired.
                            </p>
                            <Button
                                className="w-full"
                                size="lg"
                                onClick={() => setView("forgot")}
                            >
                                Request a new reset link
                            </Button>
                        </div>
                    ) : view === "reset" ? (
                        <div>
                            <div className="text-center mb-6">
                                <h1 className="text-2xl font-heading font-bold text-[#111827]">Set New Password</h1>
                                <p className="text-sm text-[#6B7280] font-body mt-2">Enter your new password below.</p>
                            </div>
                            <form onSubmit={handleResetPassword} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">New Password</label>
                                    <input
                                        type="password"
                                        placeholder="Min. 6 characters"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                        required
                                        minLength={6}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Confirm Password</label>
                                    <input
                                        type="password"
                                        placeholder="Confirm new password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                        required
                                        minLength={6}
                                    />
                                </div>
                                <Button className="w-full" size="lg" disabled={loading}>
                                    {loading ? "Updating..." : "Update Password"}
                                </Button>
                            </form>
                        </div>
                    ) : (
                        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "login" | "signup")} className="w-full">
                            <TabsList className="grid w-full grid-cols-2 mb-8">
                                <TabsTrigger value="login">Login</TabsTrigger>
                                <TabsTrigger value="signup">Sign Up</TabsTrigger>
                            </TabsList>

                            <TabsContent value="login">
                                <div className="text-center mb-6">
                                    <h1 className="text-2xl font-heading font-bold text-[#111827]">Welcome Back</h1>
                                    <p className="text-sm text-[#6B7280] font-body mt-2">Enter your email to sign in</p>
                                </div>
                                <form onSubmit={(e) => handleAuth("login", e)} className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Email Address</label>
                                        <input
                                            type="email"
                                            placeholder="you@example.com"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide">Password</label>
                                            <button
                                                type="button"
                                                onClick={() => setView("forgot")}
                                                className="text-xs text-primary hover:underline font-body"
                                            >
                                                Forgot Password?
                                            </button>
                                        </div>
                                        <input
                                            type="password"
                                            placeholder="••••••••"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                            required
                                        />
                                    </div>
                                    <Button className="w-full" size="lg" disabled={loading}>
                                        {loading ? "Signing in..." : "Sign In"}
                                    </Button>
                                </form>
                            </TabsContent>

                            <TabsContent value="signup">
                                <div className="text-center mb-6">
                                    <h1 className="text-2xl font-heading font-bold text-[#111827]">Create an Account</h1>
                                    <p className="text-sm text-[#6B7280] font-body mt-2">Join us to manage your orders & bookings</p>
                                </div>
                                <form onSubmit={(e) => handleAuth("signup", e)} className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Full Name</label>
                                        <input
                                            type="text"
                                            placeholder="Your full name"
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                            required
                                            minLength={2}
                                            maxLength={100}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Email Address</label>
                                        <input
                                            type="email"
                                            placeholder="you@example.com"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wide mb-1.5">Password</label>
                                        <input
                                            type="password"
                                            placeholder="Min. 6 characters"
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-[#000000] placeholder:text-[#9CA3AF] text-sm font-body focus:border-primary focus:outline-none transition-colors"
                                            required
                                            minLength={6}
                                        />
                                    </div>
                                    <Button className="w-full" size="lg" disabled={loading}>
                                        {loading ? "Creating account..." : "Sign Up"}
                                    </Button>
                                </form>
                            </TabsContent>
                        </Tabs>
                    )}
                </div>
            </div>
        </PageShell>
    );
};

export default Auth;
