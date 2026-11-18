import React, { createContext, useContext, useEffect, useState } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

interface AuthContextType {
    session: Session | null;
    user: User | null;
    loading: boolean;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
    session: null,
    user: null,
    loading: true,
    signOut: async () => { },
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
    const [session, setSession] = useState<Session | null>(null);
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    const upsertProfile = async (userId: string, email: string | undefined) => {
        await supabase.from("profiles").upsert({ id: userId, email: email ?? null }, { onConflict: "id" });
    };

    // Links earlier guest orders/service requests (matched by email) to this
    // account, once the account's email is confirmed. Failures are ignored:
    // this is a convenience, never a login-blocking step.
    const claimGuestOrders = async () => {
        try {
            await supabase.rpc("claim_guest_orders");
        } catch (err) {
            console.error("claim_guest_orders failed:", err);
        }
    };

    useEffect(() => {
        // Check initial auth state
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            setUser(session?.user ?? null);
            if (session?.user) {
                upsertProfile(session.user.id, session.user.email).catch(console.error);
            }
            setLoading(false);
        });

        // Listen for auth changes
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session);
            setUser(session?.user ?? null);
            if (session?.user && _event === "SIGNED_IN") {
                upsertProfile(session.user.id, session.user.email).catch(console.error);
                claimGuestOrders();
            }
            setLoading(false);
        });

        return () => subscription.unsubscribe();
    }, []);

    const signOut = async () => {
        await supabase.auth.signOut();
    };

    return (
        <AuthContext.Provider value={{ session, user, loading, signOut }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
