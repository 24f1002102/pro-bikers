import { useEffect, useMemo, useState } from "react";
import { supabase, type NotificationOutboxRow, type NotificationHoldRow, type AppSettingKey } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import { EVENT_LABELS, isRetriable, notificationErrorMessage, reasonFor, statusLabel } from "@/lib/notifications";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Bell, Loader2, RotateCcw, Mail, Save, RefreshCw, PauseCircle } from "lucide-react";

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

const formatDateTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })
    : "-";

/** Editable settings, in display order. `store_notify_email` stays first (and the only `type="email"` input). */
const SETTING_FIELDS: { key: AppSettingKey; label: string; type: string; placeholder: string; help: string }[] = [
  {
    key: "store_notify_email",
    label: "Store notification email",
    type: "email",
    placeholder: "Store inbox (leave blank to turn off)",
    help: "Receives new orders and bookings, enquiries, product questions, and customer cancellations, reschedules and estimate decisions.",
  },
  {
    key: "store_name",
    label: "Store name in emails",
    type: "text",
    placeholder: "Pro Bikers",
    help: "Shown at the top of every email.",
  },
  {
    key: "customer_email_hourly_limit",
    label: "Emails per customer address per hour",
    type: "number",
    placeholder: "10",
    help: "Limits how many emails one address can receive in an hour (1-1000). Extra emails are held back and can be released here.",
  },
  {
    key: "notification_retention_days",
    label: "Keep the email log for (days)",
    type: "number",
    placeholder: "90",
    help: "Sent, skipped and failed entries older than this are deleted daily (7-3650).",
  },
];

const NotificationsManagement = () => {
  const [rows, setRows] = useState<NotificationOutboxRow[]>([]);
  /** outbox id -> hold (email-delivery/003). Held rows are never sent and cannot be retried from here. */
  const [holds, setHolds] = useState<Record<string, NotificationHoldRow>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [eventFilter, setEventFilter] = useState<string>("all");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [savedSettings, setSavedSettings] = useState<Record<string, string>>({});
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
    // Readable by admins only (RLS, email-delivery/004). On a database without 004 this fails quietly: no badges.
    const { data: holdRows } = await supabase.from("notification_outbox_hold").select("outbox_id, reason, held_at");
    const byId: Record<string, NotificationHoldRow> = {};
    for (const h of (holdRows ?? []) as NotificationHoldRow[]) byId[h.outbox_id] = h;
    setHolds(byId);
    setLoading(false);
  };

  const loadSettings = async () => {
    setLoadingSettings(true);
    const { data, error } = await supabase
      .from("app_settings")
      .select("key, value")
      .in("key", SETTING_FIELDS.map((f) => f.key));
    if (!error && data) {
      const values: Record<string, string> = {};
      for (const row of data as { key: string; value: string }[]) values[row.key] = row.value ?? "";
      setSettings(values);
      setSavedSettings(values);
    }
    setLoadingSettings(false);
  };

  const handleRetry = async (row: NotificationOutboxRow) => {
    setRetryingId(row.id);
    const { error } = await supabase.rpc("admin_retry_notification", { p_id: row.id });
    if (error) {
      toast.error(notificationErrorMessage(error.message) ?? parseRpcError(error.message));
    } else {
      toast.success(row.status === "skipped" ? "Email released and queued." : "Notification queued for retry.");
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: "pending", attempts: 0, last_error: null, skip_reason: null } : r))
      );
    }
    setRetryingId(null);
  };

  /** Saves only the settings that changed, one admin_set_setting call each; stops at the first error. */
  const handleSaveSettings = async () => {
    const changed = SETTING_FIELDS.filter((f) => (settings[f.key] ?? "").trim() !== (savedSettings[f.key] ?? "").trim());
    if (changed.length === 0) {
      toast.info("No changes to save.");
      return;
    }
    setSavingSetting(true);
    for (const field of changed) {
      const value = (settings[field.key] ?? "").trim();
      const { error } = await supabase.rpc("admin_set_setting", { p_key: field.key, p_value: value });
      if (error) {
        toast.error(parseRpcError(error.message));
        setSavingSetting(false);
        return;
      }
      setSavedSettings((prev) => ({ ...prev, [field.key]: value }));
    }
    const onlyStoreEmail = changed.length === 1 && changed[0].key === "store_notify_email";
    const storeEmail = (settings.store_notify_email ?? "").trim();
    toast.success(
      onlyStoreEmail
        ? storeEmail
          ? "Store notification email saved."
          : "Store notifications turned off."
        : "Notification settings saved."
    );
    setSavingSetting(false);
  };

  const eventOptions = useMemo(() => {
    const present = new Set<string>(rows.map((r) => r.event));
    return Object.keys(EVENT_LABELS).filter((e) => present.has(e));
  }, [rows]);

  const eventRows = useMemo(() => rows.filter((r) => eventFilter === "all" || r.event === eventFilter), [rows, eventFilter]);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: eventRows.length, pending: 0, failed: 0, sent: 0, skipped: 0 };
    for (const r of eventRows) {
      if (r.status === "pending" || r.status === "sending") c.pending++;
      else if (r.status in c) c[r.status as StatusFilter]++;
    }
    return c;
  }, [eventRows]);

  const filteredRows = eventRows.filter((r) => {
    if (filter === "all") return true;
    if (filter === "pending") return r.status === "pending" || r.status === "sending";
    return r.status === filter;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 font-heading">Notifications</h2>
          <p className="text-sm text-gray-500 mt-0.5 font-body">
            Outgoing emails for orders, services, enquiries and replies. They are sent from the server; failed
            sends are retried automatically.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadOutbox} className="gap-2 shrink-0 self-start">
          <RefreshCw className="w-4 h-4" /> Refresh
        </Button>
      </div>

      {/* Settings */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {SETTING_FIELDS.map((field) => (
            <div key={field.key} className="min-w-0">
              <label htmlFor={`setting-${field.key}`} className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-1.5">
                {field.key === "store_notify_email" && <Mail className="w-4 h-4 text-gray-400" />}
                {field.label}
              </label>
              <Input
                id={`setting-${field.key}`}
                type={field.type}
                inputMode={field.type === "number" ? "numeric" : undefined}
                min={field.type === "number" ? 1 : undefined}
                value={settings[field.key] ?? ""}
                onChange={(e) => setSettings((prev) => ({ ...prev, [field.key]: e.target.value }))}
                placeholder={field.placeholder}
                disabled={loadingSettings}
              />
              <p className="text-xs text-gray-400 mt-1">{field.help}</p>
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button onClick={handleSaveSettings} disabled={savingSetting || loadingSettings} className="shrink-0">
            {savingSetting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            Save
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1 flex-1 min-w-0">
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
        <label className="flex items-center gap-2 text-sm text-gray-600 shrink-0">
          <span className="whitespace-nowrap">Event type</span>
          <select
            aria-label="Filter by event type"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-700 max-w-[220px]"
          >
            <option value="all">All events</option>
            {eventOptions.map((e) => (
              <option key={e} value={e}>
                {EVENT_LABELS[e]}
              </option>
            ))}
          </select>
        </label>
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
            Notifications appear here once an order, service, enquiry or reply is recorded.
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
                  <th className="py-3 px-5">Reason / last error</th>
                  <th className="py-3 px-5">Created</th>
                  <th className="py-3 px-5">Sent</th>
                  <th className="py-3 px-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-150">
                {filteredRows.map((row) => {
                  const hold = holds[row.id];
                  const reason = hold ? `Held: ${hold.reason}` : reasonFor(row);
                  return (
                    <tr key={row.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="py-3.5 px-5 text-xs text-gray-900 font-semibold whitespace-nowrap">
                        {EVENT_LABELS[row.event] ?? row.event}
                        {row.audience && <span className="ml-1.5 text-gray-400 font-normal">({row.audience})</span>}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-gray-600 whitespace-nowrap">{row.recipient ?? "-"}</td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${STATUS_BADGE_CLASS[row.status]}`}>
                          {statusLabel(row)}
                        </span>
                        {hold && (
                          <span
                            className="ml-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200"
                            title="Held: never sent until the store owner reviews the order and releases it"
                          >
                            <PauseCircle className="w-3 h-3" /> Held
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-gray-600">{row.attempts}</td>
                      <td
                        className={`py-3.5 px-5 text-xs max-w-[240px] truncate ${hold ? "text-purple-700" : row.status === "failed" ? "text-red-600" : "text-gray-500"}`}
                        title={reason}
                      >
                        {reason}
                      </td>
                      <td className="py-3.5 px-5 text-xs text-gray-400 whitespace-nowrap">{formatDateTime(row.created_at)}</td>
                      <td className="py-3.5 px-5 text-xs text-gray-400 whitespace-nowrap">{formatDateTime(row.sent_at)}</td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        {isRetriable(row, !!hold) && (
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
                            {row.status === "skipped" ? "Release" : "Retry"}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationsManagement;
