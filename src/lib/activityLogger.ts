import { supabase } from "./supabase";

export interface AdminActivityLog {
  id: string;
  admin_email: string;
  action: string;
  details: string;
  created_at: string;
}

export async function logAdminActivity(action: string, details: string) {
  const { data: { session } } = await supabase.auth.getSession();
  const adminEmail = session?.user?.email;

  if (!adminEmail) {
    console.error("logAdminActivity: no authenticated admin session, log not recorded", { action, details });
    return;
  }

  const payload = {
    admin_email: adminEmail,
    action,
    details,
  };

  const { error } = await supabase.from("admin_activity_logs").insert([payload]);
  if (error) {
    console.error("Failed to record admin activity log:", error.message);
  }
}

export async function fetchAdminActivities(): Promise<AdminActivityLog[]> {
  const { data, error } = await supabase
    .from("admin_activity_logs")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Failed to fetch admin activity logs:", error.message);
    return [];
  }

  return (data as AdminActivityLog[]) ?? [];
}
