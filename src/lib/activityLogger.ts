import { supabase } from "./supabase";

export interface AdminActivityLog {
  id: string;
  admin_email: string;
  action: string;
  details: string;
  created_at: string;
}

export async function logAdminActivity(action: string, details: string) {
  const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || "admin@probikershub.com";
  const payload = {
    admin_email: adminEmail,
    action,
    details,
  };

  // 1. Try to insert into Supabase
  try {
    const { error } = await supabase.from("admin_activity_logs").insert([payload]);
    if (!error) {
      return; // Success
    }
    console.warn("Supabase log insert failed (table might not exist):", error.message);
  } catch (err) {
    console.warn("Supabase log insert failed:", err);
  }

  // 2. Fallback to localStorage
  try {
    const localLogsStr = localStorage.getItem("prh_admin_activity_logs");
    const logs: AdminActivityLog[] = localLogsStr ? JSON.parse(localLogsStr) : [];
    const newLog: AdminActivityLog = {
      id: Math.random().toString(36).substring(2, 9),
      admin_email: adminEmail,
      action,
      details,
      created_at: new Date().toISOString(),
    };
    logs.unshift(newLog);
    // Limit to 200 logs to prevent localStorage from bloating
    localStorage.setItem("prh_admin_activity_logs", JSON.stringify(logs.slice(0, 200)));
  } catch (err) {
    console.error("Local storage logging failed:", err);
  }
}

export async function fetchAdminActivities(): Promise<AdminActivityLog[]> {
  // 1. Try to fetch from Supabase
  try {
    const { data, error } = await supabase
      .from("admin_activity_logs")
      .select("*")
      .order("created_at", { ascending: false });
    if (!error && data) {
      return data as AdminActivityLog[];
    }
  } catch (err) {
    console.warn("Supabase log fetch failed:", err);
  }

  // 2. Fallback to localStorage
  try {
    const localLogsStr = localStorage.getItem("prh_admin_activity_logs");
    return localLogsStr ? JSON.parse(localLogsStr) : [];
  } catch (err) {
    console.error("Local storage log fetch failed:", err);
    return [];
  }
}

export async function clearAdminActivities() {
  // 1. Try to clear from Supabase (using a range deletion or delete all matching)
  try {
    const { error } = await supabase
      .from("admin_activity_logs")
      .delete()
      .filter("admin_email", "neq", "null"); // delete all rows
    if (error) console.warn("Supabase logs clear failed:", error.message);
  } catch (err) {
    console.warn("Supabase logs clear failed:", err);
  }

  // 2. Clear from localStorage
  localStorage.removeItem("prh_admin_activity_logs");
}
