import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import PageShell from "@/components/PageShell";
import { supabase } from "@/lib/supabase";

const AdminLogin = () => {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        const checkSession = async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            const { data: isAdmin } = await supabase.rpc("is_admin");
            if (isAdmin) {
                navigate("/admin/dashboard");
            }
        };
        checkSession();
    }, [navigate]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email || !password) {
            toast.error("Please enter both email and password");
            return;
        }
        setLoading(true);
        try {
            const { error: signInError } = await supabase.auth.signInWithPassword({
                email: email.trim(),
                password,
            });

            if (signInError) {
                toast.error("Invalid admin credentials");
                return;
            }

            const { data: isAdmin, error: rpcError } = await supabase.rpc("is_admin");

            if (rpcError || !isAdmin) {
                await supabase.auth.signOut();
                toast.error("Not an admin account");
                return;
            }

            toast.success("Login successful");
            navigate("/admin/dashboard");
        } finally {
            setLoading(false);
        }
    };

    return (
        <PageShell>
            <div className="flex min-h-[60vh] items-center justify-center p-4">
                <div className="w-full max-w-md space-y-6 rounded-xl bg-white p-8 border border-black" style={{ boxShadow: "0 10px 25px rgba(0,0,0,0.08)" }}>
                    <div className="text-center">
                        <h2 className="text-2xl font-bold font-heading text-[#111827]">Admin Login</h2>
                        <p className="mt-2 text-sm text-[#6B7280] font-body">Sign in to manage your store</p>
                    </div>
                    <form className="space-y-4" onSubmit={handleLogin}>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="Admin email"
                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-black placeholder:text-[#9CA3AF] font-body text-sm focus:outline-none focus:border-primary transition-colors"
                            required
                        />
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Password"
                            className="w-full px-4 py-3 border border-[#D1D5DB] rounded-lg bg-[#F9FAFB] text-black placeholder:text-[#9CA3AF] font-body text-sm focus:outline-none focus:border-primary transition-colors"
                            required
                        />
                        <Button type="submit" className="w-full" disabled={loading}>
                            {loading ? "Signing in..." : "Sign In"}
                        </Button>
                    </form>
                </div>
            </div>
        </PageShell>
    );
};

export default AdminLogin;
