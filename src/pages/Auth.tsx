import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const Auth = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const redirect = searchParams.get("redirect") || "/dashboard";
    const initialTab = (searchParams.get("tab") as "login" | "signup") || "login";

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [view, setView] = useState<"auth" | "forgot" | "reset">("auth");
    const [activeTab, setActiveTab] = useState<"login" | "signup">(initialTab);

    // Detect password recovery callback
    useEffect(() => {
        const type = searchParams.get("type");
        if (type === "recovery" || window.location.hash.includes("type=recovery")) {
            setView("reset");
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
                error = signUpError;
                if (!error) {
                    toast.success("Account created! Check your email to confirm, then log in.");
                    setActiveTab("login");
                }
            } else {
                const { error: signInError } = await supabase.auth.signInWithPassword({
                    email: trimmedEmail,
                    password,
                });
                error = signInError;
                if (!error) {
                    toast.success("Welcome back!");
                    navigate(redirect);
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
            } else if (lowerMsg.includes("user already registered") || lowerMsg.includes("already exists") || lowerMsg.includes("already registered")) {
                toast.error("An account with this email address already exists. Please log in.");
                setActiveTab("login");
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
                toast.success("Your password has been reset successfully! Please log in.");
                setView("auth");
                setActiveTab("login");
                setNewPassword("");
                setConfirmPassword("");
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
                                <h2 className="text-2xl font-heading font-bold text-[#111827]">Reset Password</h2>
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
                    ) : view === "reset" ? (
                        <div>
                            <div className="text-center mb-6">
                                <h2 className="text-2xl font-heading font-bold text-[#111827]">Set New Password</h2>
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
                                    <h2 className="text-2xl font-heading font-bold text-[#111827]">Welcome Back</h2>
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
                                    <h2 className="text-2xl font-heading font-bold text-[#111827]">Create an Account</h2>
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
