import { useEffect, useMemo, useState } from "react";
import { supabase, type NotificationOutboxRow } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Bell, Loader2, RotateCcw, Mail, Save } from "lucide-react";

type StatusFilter = "all" | "pending" | "failed" | "sent" | "skipped";

const FILTER_TABS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "failed", label: "Failed" },
  { id: "sent", label: "Sent" },
  { id: "skipped", label: "Skipped" },
];

const STATUS_BADGE_CLASS: Record<NotificationOutboxRow["status"], string> = {
  pending: "bg-amber-50 text-amber-700 border border-amber-200",
  sending: "bg-blue-50 text-blue-700 border border-blue-200",
  sent: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  failed: "bg-red-50 text-red-700 border border-red-200",
  skipped: "bg-gray-100 text-gray-500 border border-gray-200",
};

const EVENT_LABELS: Record<string, string> = {
  order_placed: "Order placed",
  order_status: "Order status",
  service_booked: "Service booked",
  service_status: "Service status",
  estimate_ready: "Estimate ready",
  service_rescheduled: "Service rescheduled",
};

const formatDateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "-";

const NotificationsManagement = () => {
  const [rows, setRows] = useState<NotificationOutboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [storeNotifyEmail, setStoreNotifyEmail] = useState("");
  const [savingSetting, setSavingSetting] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(true);

  useEffect(() => {
    loadOutbox();
    loadSettings();
  }, []);

  const loadOutbox = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("notification_outbox")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      toast.error("Failed to load notifications");
    } else {
      setRows((data ?? []) as NotificationOutboxRow[]);
    }
    setLoading(false);
  };

  const loadSettings = async () => {
    setLoadingSettings(true);
    const { data, error } = await supabase.from("app_settings").select("key, value").eq("key", "store_notify_email");
    if (!error && data && data.length > 0) {
      setStoreNotifyEmail(data[0].value ?? "");
    }
    setLoadingSettings(false);
  };

  const handleRetry = async (row: NotificationOutboxRow) => {
    setRetryingId(row.id);
    const { error } = await supabase.rpc("admin_retry_notification", { p_id: row.id });
    if (error) {
      toast.error(parseRpcError(error.message));
    } else {
      toast.success("Notification queued for retry.");
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: "pending", attempts: 0, last_error: null } : r))
      );
    }
    setRetryingId(null);
  };

  const handleSaveSetting = async () => {
    setSavingSetting(true);
    const { error } = await supabase.rpc("admin_set_setting", {
      p_key: "store_notify_email",
      p_value: storeNotifyEmail.trim(),
    });
    if (error) {
      toast.error(parseRpcError(error.message));
    } else {
      toast.success(
        storeNotifyEmail.trim() ? "Store notification email saved." : "Store notifications turned off."
      );
    }
    setSavingSetting(false);
  };

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: rows.length, pending: 0, failed: 0, sent: 0, skipped: 0 };
    for (const r of rows) {
      if (r.status === "pending" || r.status === "sending") c.pending++;
      else if (r.status in c) c[r.status as StatusFilter]++;
    }
    return c;
  }, [rows]);

  const filteredRows = rows.filter((r) => {
    if (filter === "all") return true;
    if (filter === "pending") return r.status === "pending" || r.status === "sending";
    return r.status === filter;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-gray-900 font-heading">Notifications</h2>
        <p className="text-sm text-gray-500 mt-0.5 font-body">
          Outgoing order and service emails, sent server-side via a transactional outbox (see
          docs/orchestration/phase-05-contract.md).
        </p>
      </div>

      {/* Store notification email */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-1.5">
            <Mail className="w-4 h-4 text-gray-400" />
            Store notification email
          </label>
          <Input
            type="email"
            value={storeNotifyEmail}
            onChange={(e) => setStoreNotifyEmail(e.target.value)}
            placeholder="store@example.com (leave blank to turn off)"
            disabled={loadingSettings}
          />
          <p className="text-xs text-gray-400 mt-1">
            When set, the store also gets a copy of every new order and service booking.
          </p>
        </div>
        <Button onClick={handleSaveSetting} disabled={savingSetting || loadingSettings} className="shrink-0">
          {savingSetting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
          Save
        </Button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`shrink-0 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
              filter === tab.id ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
            }`}
          >
            <span>{tab.label}</span>
            <span className="ml-1.5 opacity-70">{counts[tab.id]}</span>
          </button>
        ))}
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin text-primary mb-3" />
          <span>Loading notifications...</span>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-gray-400 flex flex-col items-center">
          <Bell className="w-12 h-12 mb-3 text-gray-300" />
          <h3 className="font-semibold text-gray-700">No notifications found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm">
            Notifications appear here once an order or service event is recorded.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-[10px] font-heading font-black uppercase tracking-wider text-gray-400 border-b border-gray-200">
                  <th className="py-3 px-5">Event</th>
                  <th className="py-3 px-5">Recipient</th>
                  <th className="py-3 px-5">Status</th>
                  <th className="py-3 px-5">Attempts</th>
                  <th className="py-3 px-5">Last error</th>
                  <th className="py-3 px-5">Created</th>
                  <th className="py-3 px-5">Sent</th>
                  <th className="py-3 px-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-150">
                {filteredRows.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="py-3.5 px-5 text-xs text-gray-900 font-semibold whitespace-nowrap">
                      {EVENT_LABELS[row.event] ?? row.event}
                      {row.audience && <span className="ml-1.5 text-gray-400 font-normal">({row.audience})</span>}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-gray-600 whitespace-nowrap">{row.recipient ?? "-"}</td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${STATUS_BADGE_CLASS[row.status]}`}>
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-gray-600">{row.attempts}</td>
                    <td className="py-3.5 px-5 text-xs text-red-600 max-w-[220px] truncate" title={row.last_error ?? ""}>
                      {row.last_error ?? "-"}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-gray-400 whitespace-nowrap">{formatDateTime(row.created_at)}</td>
                    <td className="py-3.5 px-5 text-xs text-gray-400 whitespace-nowrap">{formatDateTime(row.sent_at)}</td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      {row.status === "failed" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleRetry(row)}
                          disabled={retryingId === row.id}
                          className="text-xs"
                        >
                          {retryingId === row.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                          )}
                          Retry
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationsManagement;
