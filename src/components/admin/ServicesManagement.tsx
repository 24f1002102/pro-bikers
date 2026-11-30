import { useState, useEffect } from "react";
import { supabase, ServiceRequest, ServiceStatusHistory, ServiceEstimate, ServiceEstimateItem } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import {
  SERVICE_STATUS_LABELS,
  normalizeServiceStatus,
  allowedAdminServiceTransitions,
  canCreateEstimate,
  sumEstimateItems,
  isValidEstimateDraft,
  type ServiceStatus,
} from "@/lib/serviceStatus";
import { logAdminActivity } from "@/lib/activityLogger";
import { getServiceFileUrl } from "@/lib/upload";
import { isAllowedLegacyMediaType, parseDataUrl } from "@/lib/legacyMedia";
import { buildWhatsAppUrl, buildServiceStatusWhatsApp } from "@/lib/whatsapp";
import { playNotificationSound } from "@/lib/sound";
import { toast } from "sonner";
import {
  Loader2,
  Wrench,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  User,
  Phone,
  Mail,
  Calendar,
  Bike,
  ExternalLink,
  Search,
  ZoomIn,
  X,
  FileText,
  XCircle,
  History,
  Plus,
  Trash2,
  FileSignature,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

type StatusFilter = "all" | "pending" | "completed" | "denied" | "cancelled";

/** Static fallback matching TimeSlotSelector.tsx's defaultTimeSlots / the Phase 2 seed, used until (or if) the
 * live `service_slots` fetch below resolves -- the slot is always shown as its time label, never the raw id. */
const FALLBACK_SLOT_LABELS: Record<string, string> = {
  "slot-1": "9:00 AM",
  "slot-2": "11:00 AM",
  "slot-3": "1:00 PM",
  "slot-4": "3:00 PM",
  "slot-5": "5:00 PM",
};

const STATUS_BADGE_CLASS: Record<ServiceStatus, string> = {
  received: "bg-blue-50 text-blue-700 border-blue-200",
  diagnosing: "bg-purple-50 text-purple-700 border-purple-200",
  "awaiting-approval": "bg-yellow-50 text-yellow-700 border-yellow-200",
  "in-service": "bg-amber-50 text-amber-700 border-amber-200",
  ready: "bg-green-50 text-green-700 border-green-200",
  delivered: "bg-gray-100 text-gray-700 border-gray-300",
  denied: "bg-red-50 text-red-700 border-red-200",
  cancelled: "bg-gray-100 text-gray-500 border-gray-300",
};

const formatHistoryDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const historyLine = (h: ServiceStatusHistory) => {
  const label = (v: string) => (h.kind === "status" ? SERVICE_STATUS_LABELS[normalizeServiceStatus(v)] : v);
  const toLabel = label(h.to_value);
  const fromLabel = h.from_value ? label(h.from_value) : null;
  const what = h.kind === "status" ? "Status" : h.kind === "estimate" ? "Estimate" : "Schedule";
  return `${what}: ${fromLabel ? `${fromLabel} → ` : ""}${toLabel} (${h.actor_role})`;
};

/** Resolves a storage path to a signed URL (or passes a legacy URL through) before rendering a thumbnail. */
const ResolvedThumbnail = ({ url, alt, onClick }: { url: string; alt: string; onClick: () => void }) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSrc(null);
    getServiceFileUrl(url)
      .then((resolved) => {
        if (active) setSrc(resolved);
      })
      .catch(() => {
        if (active) setSrc(null);
      });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="relative w-20 h-20 border rounded-lg overflow-hidden block bg-gray-100 hover:ring-2 hover:ring-primary transition-all shadow-sm focus:outline-none group text-left cursor-pointer"
    >
      {src ? (
        <img src={src} alt={alt} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <Loader2 className="w-4 h-4 text-gray-300 animate-spin" />
        </div>
      )}
      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
        <ZoomIn className="w-5 h-5 text-white" />
      </div>
    </button>
  );
};

const ServicesManagement = () => {
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedRequest, setExpandedRequest] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ title: string; url: string } | null>(null);
  const [slotLabels, setSlotLabels] = useState<Record<string, string>>(FALLBACK_SLOT_LABELS);

  const [historyByRequest, setHistoryByRequest] = useState<Record<string, ServiceStatusHistory[]>>({});
  const [estimatesByRequest, setEstimatesByRequest] = useState<Record<string, ServiceEstimate[]>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  const [cancelTarget, setCancelTarget] = useState<ServiceRequest | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  const [estimateTarget, setEstimateTarget] = useState<ServiceRequest | null>(null);
  const [estimateItems, setEstimateItems] = useState<ServiceEstimateItem[]>([{ description: "", amount: 0 }]);
  const [estimateNote, setEstimateNote] = useState("");
  const [estimateSubmitting, setEstimateSubmitting] = useState(false);

  useEffect(() => {
    fetchRequests();
    fetchSlotLabels();
  }, []);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("service_requests")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        throw error;
      }
      setRequests(data || []);
    } catch (err: unknown) {
      console.error(err);
      toast.error("Failed to load service requests from database.");
    } finally {
      setLoading(false);
    }
  };

  const fetchSlotLabels = async () => {
    const { data, error } = await supabase.from("service_slots").select("id, label");
    if (!error && Array.isArray(data) && data.length > 0) {
      setSlotLabels((prev) => ({
        ...prev,
        ...Object.fromEntries((data as { id: string; label: string }[]).map((s) => [s.id, s.label])),
      }));
    }
  };

  const slotLabel = (slotId?: string | null) => (slotId ? slotLabels[slotId] || slotId : "—");

  const fetchDetails = async (requestId: string) => {
    setDetailLoading((prev) => ({ ...prev, [requestId]: true }));
    const [historyRes, estimatesRes] = await Promise.all([
      supabase.from("service_status_history").select("*").eq("service_request_id", requestId).order("created_at", { ascending: true }),
      supabase.from("service_estimates").select("*").eq("service_request_id", requestId).order("version", { ascending: true }),
    ]);
    if (!historyRes.error) setHistoryByRequest((prev) => ({ ...prev, [requestId]: historyRes.data || [] }));
    if (!estimatesRes.error) setEstimatesByRequest((prev) => ({ ...prev, [requestId]: estimatesRes.data || [] }));
    setDetailLoading((prev) => ({ ...prev, [requestId]: false }));
  };

  const toggleExpand = (requestId: string) => {
    const next = expandedRequest === requestId ? null : requestId;
    setExpandedRequest(next);
    if (next && !historyByRequest[next]) {
      fetchDetails(next);
    }
  };

  /** Shared by every status button: calls admin_set_service_status, never a direct `.update()` on service_requests. */
  const runStatusChange = async (req: ServiceRequest, newStatus: ServiceStatus, note?: string) => {
    const id = req.id!;
    setActionLoading((prev) => ({ ...prev, [id]: true }));
    const { data, error } = await supabase.rpc("admin_set_service_status", {
      p_request_id: id,
      p_new_status: newStatus,
      p_note: note || null,
    });
    setActionLoading((prev) => ({ ...prev, [id]: false }));
    if (error) {
      toast.error(parseRpcError(error.message));
      return false;
    }
    const resultStatus = (data as { status?: string } | null)?.status ?? newStatus;
    playNotificationSound();
    if (normalizeServiceStatus(resultStatus) === "ready" && req.customer_phone) {
      const waUrl = buildWhatsAppUrl(
        req.customer_phone,
        buildServiceStatusWhatsApp({
          customerName: req.customer_name || "Customer",
          bikeDetails: `${req.bike_brand || "Bike"} ${req.bike_model || ""}`.trim(),
          statusLabel: "Ready for Pickup",
          readyForPickup: true,
          totalEstimate: (estimatesByRequest[id] || []).slice(-1)[0]?.total ?? null,
        })
      );
      toast.success(`Status updated to "Ready for Pickup"`, {
        action: {
          label: "Send WhatsApp",
          onClick: () => window.open(waUrl, "_blank"),
        },
      });
    } else {
      toast.success(`Status updated to "${SERVICE_STATUS_LABELS[normalizeServiceStatus(resultStatus)]}"`);
    }
    await logAdminActivity(
      "UPDATE_SERVICE",
      `Updated service request status to "${resultStatus}" for customer "${req.customer_name}" (${req.bike_brand || ""} ${req.bike_model || ""})`
    );
    setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: resultStatus as ServiceRequest["status"] } : r)));
    if (historyByRequest[id]) fetchDetails(id);
    return true;
  };

  const openCancelDialog = (req: ServiceRequest) => {
    setCancelReason("");
    setCancelTarget(req);
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelSubmitting(true);
    const ok = await runStatusChange(cancelTarget, "cancelled", cancelReason.trim() || undefined);
    setCancelSubmitting(false);
    if (ok) setCancelTarget(null);
  };

  const openEstimateDialog = (req: ServiceRequest) => {
    setEstimateItems([{ description: "", amount: 0 }]);
    setEstimateNote("");
    setEstimateTarget(req);
  };

  const updateEstimateItem = (index: number, patch: Partial<ServiceEstimateItem>) => {
    setEstimateItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const addEstimateItem = () => setEstimateItems((prev) => [...prev, { description: "", amount: 0 }]);
  const removeEstimateItem = (index: number) => setEstimateItems((prev) => prev.filter((_, i) => i !== index));

  const submitEstimate = async () => {
    if (!estimateTarget?.id || !isValidEstimateDraft(estimateItems)) return;
    setEstimateSubmitting(true);
    const { error } = await supabase.rpc("admin_create_estimate", {
      p_request_id: estimateTarget.id,
      p_items: estimateItems.map((i) => ({ description: i.description.trim(), amount: Number(i.amount) })),
      p_note: estimateNote.trim() || null,
    });
    setEstimateSubmitting(false);
    if (error) {
      toast.error(parseRpcError(error.message));
      return;
    }
    toast.success("Estimate sent to the customer for approval.");
    await logAdminActivity(
      "CREATE_SERVICE_ESTIMATE",
      `Created a service estimate for customer "${estimateTarget.customer_name}" (${sumEstimateItems(estimateItems).toLocaleString("en-IN")})`
    );
    setRequests((prev) =>
      prev.map((r) => (r.id === estimateTarget.id ? { ...r, status: "awaiting-approval" as ServiceRequest["status"] } : r))
    );
    if (historyByRequest[estimateTarget.id]) fetchDetails(estimateTarget.id);
    setEstimateTarget(null);
  };

  // Filtering
  const filtered = requests.filter((r) => {
    const status = normalizeServiceStatus(r.status);
    if (filter === "pending" && (status === "delivered" || status === "denied" || status === "cancelled")) return false;
    if (filter === "completed" && status !== "delivered") return false;
    if (filter === "denied" && status !== "denied") return false;
    if (filter === "cancelled" && status !== "cancelled") return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const nameMatch = r.customer_name?.toLowerCase().includes(q);
      const emailMatch = r.customer_email?.toLowerCase().includes(q);
      const brandMatch = r.bike_brand?.toLowerCase().includes(q);
      const modelMatch = r.bike_model?.toLowerCase().includes(q);
      const packageMatch = r.package_name?.toLowerCase().includes(q);
      return nameMatch || emailMatch || brandMatch || modelMatch || packageMatch;
    }

    return true;
  });

  const pendingCount = requests.filter((r) => {
    const s = normalizeServiceStatus(r.status);
    return s !== "delivered" && s !== "denied" && s !== "cancelled";
  }).length;
  const completedCount = requests.filter((r) => normalizeServiceStatus(r.status) === "delivered").length;
  const deniedCount = requests.filter((r) => normalizeServiceStatus(r.status) === "denied").length;
  const cancelledCount = requests.filter((r) => normalizeServiceStatus(r.status) === "cancelled").length;

  /** Opens a storage path or legacy URL in a new tab. Resolves a signed URL first; never injects markup. */
  const handleOpenInNewTab = async (pathOrUrl: string) => {
    try {
      const resolved = await getServiceFileUrl(pathOrUrl);
      if (resolved.startsWith("data:")) {
        // P9-16: a legacy data: URL's declared MIME type is attacker-chosen (rows written before Phase 2
        // locked the table down). Only ever build a blob for the types we actually expect to show here;
        // anything else is refused rather than opened under the admin origin.
        const parsed = parseDataUrl(resolved);
        if (!parsed || !isAllowedLegacyMediaType(parsed.contentType)) {
          toast.error("Unsupported legacy file");
          return;
        }
        const raw = window.atob(parsed.base64);
        const uInt8Array = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; ++i) {
          uInt8Array[i] = raw.charCodeAt(i);
        }
        const blob = new Blob([uInt8Array], { type: parsed.contentType });
        const blobUrl = URL.createObjectURL(blob);
        window.open(blobUrl, "_blank");
      } else {
        window.open(resolved, "_blank");
      }
    } catch (err) {
      console.error(err);
      toast.error("Could not open this file.");
    }
  };

  /** Resolves a storage path (or returns a legacy URL unchanged) so it can be used as an <img>/<iframe> src. */
  const openPreview = async (title: string, pathOrUrl: string) => {
    try {
      const resolved = await getServiceFileUrl(pathOrUrl);
      setPreviewMedia({ title, url: resolved });
    } catch (err) {
      console.error(err);
      toast.error("Could not load this file.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 font-heading">Service Orders</h2>
          <p className="text-sm text-gray-500 mt-0.5 font-body">
            {requests.length} total — {pendingCount} pending, {completedCount} completed
          </p>
        </div>
        <Button onClick={fetchRequests} variant="outline" size="sm" className="w-fit">
          Refresh List
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 text-center shadow-sm">
          <p className="text-2xl font-bold text-gray-900">{requests.length}</p>
          <p className="text-xs text-gray-500 mt-0.5 font-medium uppercase tracking-wider">Total Requests</p>
        </div>
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-center shadow-sm">
          <p className="text-2xl font-bold text-blue-700">{pendingCount}</p>
          <p className="text-xs text-blue-600 mt-0.5 font-medium uppercase tracking-wider font-body">Pending Services</p>
        </div>
        <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-center shadow-sm">
          <p className="text-2xl font-bold text-green-700">{completedCount}</p>
          <p className="text-xs text-green-600 mt-0.5 font-medium uppercase tracking-wider font-body">Completed</p>
        </div>
        <div className="bg-red-50 border border-red-100 rounded-xl p-4 text-center shadow-sm">
          <p className="text-2xl font-bold text-red-700">{deniedCount}</p>
          <p className="text-xs text-red-600 mt-0.5 font-medium uppercase tracking-wider font-body">Denied / Rejected</p>
        </div>
        <div className="bg-gray-100 border border-gray-200 rounded-xl p-4 text-center shadow-sm">
          <p className="text-2xl font-bold text-gray-700">{cancelledCount}</p>
          <p className="text-xs text-gray-500 mt-0.5 font-medium uppercase tracking-wider font-body">Cancelled</p>
        </div>
      </div>

      {/* Controls: Filter and Search */}
      <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
        {/* Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {(["all", "pending", "completed", "denied", "cancelled"] as StatusFilter[]).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors font-heading ${
                filter === f
                  ? "bg-gray-900 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {f === "all" ? "All" : f === "pending" ? "Pending" : f === "completed" ? "Completed" : f === "denied" ? "Denied" : "Cancelled"}
              {f === "pending" && pendingCount > 0 && (
                <span className="ml-1.5 bg-blue-600 text-white text-xs rounded-full px-1.5 py-0.5">
                  {pendingCount}
                </span>
              )}
              {f === "denied" && deniedCount > 0 && (
                <span className="ml-1.5 bg-red-600 text-white text-xs rounded-full px-1.5 py-0.5">
                  {deniedCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by customer, bike, or package..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 pr-4 py-2 border rounded-lg text-sm w-full bg-white focus:outline-none focus:ring-1 focus:ring-gray-900"
          />
        </div>
      </div>

      {/* Requests List */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading service requests...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl bg-white shadow-sm">
          <Wrench className="w-10 h-10 mb-3 opacity-50 text-gray-500" />
          <p className="font-semibold text-gray-700 font-heading">No service requests found</p>
          <p className="text-sm mt-1 text-gray-500 font-body">Customer bike servicing requests will appear here</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((req) => {
            const status = normalizeServiceStatus(req.status);
            const isTerminal = status === "delivered" || status === "denied" || status === "cancelled";
            const isExpanded = expandedRequest === req.id;
            const statusClass = STATUS_BADGE_CLASS[status];
            const isActing = !!actionLoading[req.id!];
            const nextStatuses = allowedAdminServiceTransitions(req.status).filter((s) => s !== "cancelled");
            const canCancel = allowedAdminServiceTransitions(req.status).includes("cancelled");
            const canEstimate = canCreateEstimate(req.status);

            return (
              <div
                key={req.id}
                className={`border rounded-xl bg-white overflow-hidden shadow-sm transition-all ${
                  isTerminal ? "border-gray-200" : "border-blue-100 ring-1 ring-blue-50/50"
                }`}
              >
                {/* Request Header Summary */}
                <div
                  onClick={() => setExpandedRequest(isExpanded ? null : req.id!)}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 cursor-pointer hover:bg-gray-50/50 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center flex-wrap gap-2.5">
                      <span className="font-semibold text-gray-900 text-base font-heading">
                        {req.customer_name}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 text-xs font-semibold rounded-full border ${statusClass} font-body`}
                      >
                        {SERVICE_STATUS_LABELS[status]}
                      </span>
                      {req.priority_booking && (
                        <span className="bg-red-50 text-red-700 border border-red-200 px-2.5 py-0.5 text-[10px] font-bold rounded-full font-body uppercase tracking-wider">
                          Priority
                        </span>
                      )}
                      {req.pickup_delivery && (
                        <span className="bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-0.5 text-[10px] font-bold rounded-full font-body uppercase tracking-wider">
                          Pickup/Delivery
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 font-body mt-1">
                      <span className="flex items-center gap-1">
                        <Wrench className="w-3.5 h-3.5 text-gray-400" />
                        {req.package_name}
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-gray-400" />
                        {req.service_date} ({slotLabel(req.service_time_slot)})
                      </span>
                      <span className="flex items-center gap-1">
                        <Bike className="w-3.5 h-3.5 text-gray-400" />
                        {req.bike_brand} {req.bike_model}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-4">
                    <div className="text-left lg:text-right">
                      <p className="text-sm text-gray-500 font-medium font-body">
                        {req.approved_estimate_total != null ? "Approved Total" : "Total Bill"}
                      </p>
                      <p className="text-lg font-black text-gray-900 font-heading">
                        ₹{Number(req.approved_estimate_total ?? req.total_price).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpandedRequest(isExpanded ? null : req.id!)}
                        className="text-gray-500 hover:text-gray-800 p-2"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-5 h-5" />
                        ) : (
                          <ChevronDown className="w-5 h-5" />
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="border-t border-gray-100 bg-gray-50/50 p-6 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {/* Customer Info Card */}
                      <div className="bg-white border rounded-xl p-4 space-y-3 shadow-sm">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading flex items-center gap-1">
                          <User className="w-3.5 h-3.5" /> Customer Info
                        </h4>
                        <div className="space-y-2 text-sm text-gray-700 font-body">
                          <p className="font-semibold text-gray-900">{req.customer_name}</p>
                          <p className="flex items-center gap-2">
                            <Phone className="w-4 h-4 text-gray-400" />
                            <a href={`tel:${req.customer_phone}`} className="hover:underline text-blue-600 font-medium">
                              {req.customer_phone}
                            </a>
                            {req.customer_phone && (
                              <a
                                href={buildWhatsAppUrl(
                                  req.customer_phone,
                                  buildServiceStatusWhatsApp({
                                    customerName: req.customer_name || "Customer",
                                    bikeDetails: `${req.bike_brand || "Bike"} ${req.bike_model || ""}`.trim(),
                                    statusLabel: SERVICE_STATUS_LABELS[normalizeServiceStatus(req.status)] || req.status,
                                    readyForPickup: normalizeServiceStatus(req.status) === "ready",
                                    totalEstimate: (estimatesByRequest[req.id!] || []).slice(-1)[0]?.total ?? null,
                                  })
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 ml-auto text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full transition-colors"
                                title="Chat with customer on WhatsApp"
                              >
                                <svg className="w-3 h-3 fill-current text-[#25D366]" viewBox="0 0 24 24">
                                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                                </svg>
                                WhatsApp
                              </a>
                            )}
                          </p>
                          <p className="flex items-center gap-2">
                            <Mail className="w-4 h-4 text-gray-400" />
                            <a href={`mailto:${req.customer_email}`} className="hover:underline text-blue-600 break-all">
                              {req.customer_email}
                            </a>
                          </p>
                        </div>
                      </div>

                      {/* Bike & Issue Card */}
                      <div className="bg-white border rounded-xl p-4 space-y-3 shadow-sm md:col-span-2 lg:col-span-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading flex items-center gap-1">
                          <Bike className="w-3.5 h-3.5" /> Bike & Problem Details
                        </h4>
                        <div className="space-y-2 text-sm text-gray-700 font-body">
                          <p>
                            <span className="font-semibold text-gray-900">Bike:</span>{" "}
                            {req.bike_brand || "N/A"} {req.bike_model || "N/A"}
                          </p>
                          <div className="bg-gray-50 rounded-lg p-3 border border-gray-100 text-gray-600 italic">
                            "{req.problem_description}"
                          </div>
                        </div>
                      </div>
                    </div>

                    {status === "cancelled" && req.cancel_reason && (
                      <div className="bg-gray-100 border border-gray-200 rounded-lg p-3">
                        <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1">Cancellation reason</p>
                        <p className="text-sm text-gray-700">{req.cancel_reason}</p>
                      </div>
                    )}

                    {/* Photos & Invoice section */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Bike Photos */}
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading">
                          Uploaded Photos ({req.bike_photos?.length || 0})
                        </h4>
                        {req.bike_photos && req.bike_photos.length > 0 ? (
                          <div className="flex flex-wrap gap-3">
                            {req.bike_photos.map((url, idx) => (
                              <ResolvedThumbnail
                                key={idx}
                                url={url}
                                alt={`Bike issue ${idx + 1}`}
                                onClick={() => openPreview(`Bike Photo ${idx + 1} - ${req.customer_name}`, url)}
                              />
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500 italic font-body">No photos uploaded by customer</p>
                        )}
                      </div>

                      {/* Invoice Link */}
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading">
                          Purchase Invoice
                        </h4>
                        {req.invoice_url ? (
                          <button
                            type="button"
                            onClick={() => openPreview(`Invoice - ${req.customer_name}`, req.invoice_url!)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:underline bg-white border px-3.5 py-2 rounded-lg shadow-sm cursor-pointer"
                          >
                            <FileText className="w-4 h-4 text-blue-600" />
                            View Invoice Document <ZoomIn className="w-3.5 h-3.5 ml-1" />
                          </button>
                        ) : (
                          <p className="text-xs text-gray-500 italic font-body">No invoice document attached</p>
                        )}
                      </div>
                    </div>

                    {/* Status Management Bar: allowed-transition buttons only, via admin_set_service_status/admin_create_estimate */}
                    <div className="bg-white border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                      <div className="space-y-1">
                        <p className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading">
                          Update Service Status
                        </p>
                        <p className="text-xs text-gray-500 font-body">
                          {isTerminal ? "This request is in a final state." : "Only the allowed next steps are shown."}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 justify-end">
                        {canEstimate && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isActing}
                            onClick={() => openEstimateDialog(req)}
                            className="text-xs font-bold font-heading uppercase text-yellow-700 border-yellow-200 hover:bg-yellow-50"
                          >
                            <FileSignature className="w-4 h-4 mr-1.5" />
                            Create Estimate
                          </Button>
                        )}
                        {nextStatuses.map((s) => (
                          <Button
                            key={s}
                            size="sm"
                            variant={s === "denied" ? "outline" : "default"}
                            disabled={isActing}
                            onClick={() => runStatusChange(req, s)}
                            className={`text-xs font-bold font-heading uppercase px-3.5 h-9 ${
                              s === "denied"
                                ? "border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                                : "bg-green-600 hover:bg-green-700 text-white"
                            }`}
                          >
                            {isActing && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                            {s === "denied" ? <XCircle className="w-4 h-4 mr-1.5" /> : <CheckCircle2 className="w-4 h-4 mr-1.5" />}
                            {s === "delivered" ? "Mark Completed" : `Mark ${SERVICE_STATUS_LABELS[s]}`}
                          </Button>
                        ))}
                        {canCancel && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isActing}
                            onClick={() => openCancelDialog(req)}
                            className="text-xs font-bold font-heading uppercase px-3.5 h-9 text-gray-600 border-gray-300 hover:bg-gray-50"
                          >
                            Cancel
                          </Button>
                        )}
                        {isTerminal && (
                          <span
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold font-heading uppercase tracking-wider border ${statusClass}`}
                          >
                            <CheckCircle2 className="w-4 h-4" /> {SERVICE_STATUS_LABELS[status]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Estimate history */}
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading mb-2 flex items-center gap-1.5">
                        <FileSignature className="w-3.5 h-3.5" /> Estimates
                      </p>
                      {detailLoading[req.id!] ? (
                        <div className="flex items-center text-xs text-gray-400 gap-1.5 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading...
                        </div>
                      ) : (estimatesByRequest[req.id!] || []).length === 0 ? (
                        <p className="text-xs text-gray-400">No estimates yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {(estimatesByRequest[req.id!] || []).map((est) => (
                            <div key={est.id} className="bg-white border rounded-lg p-3 text-xs">
                              <div className="flex items-center justify-between mb-1">
                                <span className="font-semibold text-gray-800">
                                  v{est.version} · ₹{Number(est.total).toLocaleString("en-IN")}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    est.status === "approved"
                                      ? "bg-green-100 text-green-700"
                                      : est.status === "rejected"
                                      ? "bg-red-100 text-red-700"
                                      : est.status === "superseded"
                                      ? "bg-gray-100 text-gray-500"
                                      : "bg-yellow-100 text-yellow-700"
                                  }`}
                                >
                                  {est.status}
                                </span>
                              </div>
                              <ul className="text-gray-500 space-y-0.5">
                                {(Array.isArray(est.items) ? est.items : []).map((item, idx) => (
                                  <li key={idx} className="flex justify-between">
                                    <span>{item.description}</span>
                                    <span>₹{Number(item.amount).toLocaleString("en-IN")}</span>
                                  </li>
                                ))}
                              </ul>
                              {est.note && <p className="mt-1 italic text-gray-400">"{est.note}"</p>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Status history */}
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-gray-400 font-heading mb-2 flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5" /> History
                      </p>
                      {detailLoading[req.id!] ? (
                        <div className="flex items-center text-xs text-gray-400 gap-1.5 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading history...
                        </div>
                      ) : (historyByRequest[req.id!] || []).length === 0 ? (
                        <p className="text-xs text-gray-400">No history yet.</p>
                      ) : (
                        <ol className="space-y-1.5 border-l border-gray-200 ml-1.5 pl-3">
                          {(historyByRequest[req.id!] || []).map((h) => (
                            <li key={h.id} className="text-xs text-gray-600">
                              <span className="font-medium text-gray-800">{historyLine(h)}</span>
                              {" · "}
                              <span className="text-gray-400">{formatHistoryDate(h.created_at)}</span>
                              {h.note && <span className="block text-gray-500 italic mt-0.5">"{h.note}"</span>}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Photo & Invoice Fullscreen Preview Modal */}
      {previewMedia && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          onClick={() => setPreviewMedia(null)}
        >
          <div
            className="relative bg-white dark:bg-gray-900 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-2xl animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/80">
              <h3 className="font-bold text-sm text-gray-900 dark:text-white truncate">
                {previewMedia.title}
              </h3>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenInNewTab(previewMedia.url)}
                  className="gap-1.5 text-xs h-8"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open Full Tab
                </Button>
                <button
                  onClick={() => setPreviewMedia(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                  aria-label="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content Body */}
            <div className="p-4 flex-1 overflow-auto flex items-center justify-center bg-gray-950/5 min-h-[300px]">
              {previewMedia.url.startsWith("data:application/pdf") || previewMedia.url.toLowerCase().endsWith(".pdf") ? (
                <iframe
                  src={previewMedia.url}
                  className="w-full h-[70vh] border-0 rounded-lg"
                  title="PDF Document Preview"
                />
              ) : (
                <img
                  src={previewMedia.url}
                  alt={previewMedia.title}
                  className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-md"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cancel reason dialog */}
      <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this service request?</DialogTitle>
            <DialogDescription>
              {cancelTarget ? `Cancelling the request for ${cancelTarget.customer_name} cannot be undone.` : ""}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancellation (shown to the customer)"
            rows={3}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelSubmitting}>
              Back
            </Button>
            <Button variant="destructive" onClick={confirmCancel} disabled={cancelSubmitting}>
              {cancelSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Confirm Cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Estimate builder dialog */}
      <Dialog open={!!estimateTarget} onOpenChange={(open) => !open && setEstimateTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create an estimate</DialogTitle>
            <DialogDescription>
              {estimateTarget
                ? `For ${estimateTarget.customer_name}'s ${estimateTarget.bike_brand || ""} ${estimateTarget.bike_model || ""}. This sends the request to "Awaiting Approval".`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {estimateItems.map((item, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={item.description}
                  onChange={(e) => updateEstimateItem(index, { description: e.target.value })}
                  placeholder="Description (e.g. Brake pads)"
                  className="flex-1"
                />
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.amount}
                  onChange={(e) => updateEstimateItem(index, { amount: Number(e.target.value) })}
                  placeholder="Amount"
                  className="w-28"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={estimateItems.length <= 1}
                  onClick={() => removeEstimateItem(index)}
                  className="text-gray-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={addEstimateItem}
            disabled={estimateItems.length >= 30}
            className="w-fit text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add line item
          </Button>

          <Textarea
            value={estimateNote}
            onChange={(e) => setEstimateNote(e.target.value)}
            placeholder="Note for the customer (optional)"
            rows={2}
          />

          <div className="bg-muted rounded-lg p-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-600">Total</span>
            <span className="text-lg font-bold text-gray-900">₹{sumEstimateItems(estimateItems).toLocaleString("en-IN")}</span>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEstimateTarget(null)} disabled={estimateSubmitting}>
              Cancel
            </Button>
            <Button onClick={submitEstimate} disabled={estimateSubmitting || !isValidEstimateDraft(estimateItems)}>
              {estimateSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Send to Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ServicesManagement;
