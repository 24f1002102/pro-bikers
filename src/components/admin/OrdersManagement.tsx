import { useState, useEffect } from "react";
import { supabase, Order, OrderItem, OrderStatusHistory, type DispatchDetails } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  normalizeOrderStatus,
  allowedAdminTransitions,
  dispatchBlockReason,
  onlinePaymentBlockReason,
  needsOnlineRefund,
  allowedAdminPaymentTransitions,
  canRefundOnline,
  isOnlineCheckoutDraft,
  type OrderStatus,
} from "@/lib/orderStatus";
import { refundOnlinePayment } from "@/lib/razorpay";
import { Input } from "@/components/ui/input";
import { logAdminActivity } from "@/lib/activityLogger";
import { buildWhatsAppUrl, buildOrderDispatchWhatsApp, buildOrderUpdateWhatsApp } from "@/lib/whatsapp";
import { playNotificationSound } from "@/lib/sound";
import { toast } from "sonner";
import { Loader2, ShoppingBag, CheckCircle2, Clock, ChevronDown, ChevronUp, Truck, Package, Ban, History, RotateCcw, AlertTriangle, PackageSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

type StatusFilter = "all" | "active" | OrderStatus;

/** Statuses dispatch may be recorded against (contract: admin_set_dispatch's "allowed in"). */
const DISPATCHABLE_STATUSES: OrderStatus[] = ["confirmed", "packed", "shipped", "out_for_delivery", "delivery_failed"];

type DispatchMethod = DispatchDetails["method"];

const ACTIVE_STATUSES: OrderStatus[] = ORDER_STATUSES.filter(
  (s) => s !== "delivered" && s !== "cancelled" && s !== "returned"
);

const STATUS_BADGE_CLASS: Record<OrderStatus, string> = {
  placed: "bg-blue-100 text-blue-700",
  confirmed: "bg-indigo-100 text-indigo-700",
  packed: "bg-purple-100 text-purple-700",
  shipped: "bg-cyan-100 text-cyan-700",
  out_for_delivery: "bg-amber-100 text-amber-700",
  ready_for_pickup: "bg-teal-100 text-teal-700",
  delivery_failed: "bg-orange-100 text-orange-700",
  delivered: "bg-green-100 text-green-700",
  cancelled: "bg-red-100 text-red-700",
  returned: "bg-gray-200 text-gray-700",
};

const STATUS_ICON: Record<OrderStatus, JSX.Element> = {
  placed: <ShoppingBag className="w-5 h-5 text-blue-600" />,
  confirmed: <CheckCircle2 className="w-5 h-5 text-indigo-600" />,
  packed: <Package className="w-5 h-5 text-purple-600" />,
  shipped: <Truck className="w-5 h-5 text-cyan-600" />,
  out_for_delivery: <Truck className="w-5 h-5 text-amber-600" />,
  ready_for_pickup: <PackageSearch className="w-5 h-5 text-teal-600" />,
  delivery_failed: <AlertTriangle className="w-5 h-5 text-orange-600" />,
  delivered: <CheckCircle2 className="w-5 h-5 text-green-600" />,
  cancelled: <Ban className="w-5 h-5 text-red-600" />,
  returned: <RotateCcw className="w-5 h-5 text-gray-600" />,
};

const DELIVERY_METHOD_LABELS: Record<DispatchMethod, string> = {
  courier: "Courier",
  store_delivery: "Store Delivery",
  pickup: "Store Pickup",
};

const PAYMENT_BADGE_CLASS: Record<string, string> = {
  paid: "bg-green-100 text-green-700",
  failed: "bg-red-100 text-red-700",
  refunded: "bg-gray-200 text-gray-700",
  pending: "bg-yellow-100 text-yellow-700",
};

const formatHistoryDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const historyLine = (h: OrderStatusHistory) => {
  const toLabel =
    h.kind === "status" ? ORDER_STATUS_LABELS[normalizeOrderStatus(h.to_value)] : h.to_value;
  const fromLabel = h.from_value
    ? h.kind === "status"
      ? ORDER_STATUS_LABELS[normalizeOrderStatus(h.from_value)]
      : h.from_value
    : null;
  const what = h.kind === "status" ? "Status" : "Payment";
  return `${what}: ${fromLabel ? `${fromLabel} → ` : ""}${toLabel} (${h.actor_role})`;
};

const OrdersManagement = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>("all");
  // Phase 12: unpaid online (UPI / Razorpay) checkouts are not orders yet; hidden unless an admin asks to see them.
  const [showDrafts, setShowDrafts] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [historyByOrder, setHistoryByOrder] = useState<Record<string, OrderStatusHistory[]>>({});
  const [historyLoading, setHistoryLoading] = useState<Record<string, boolean>>({});
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Refund dialog (Phase 10/004): refunds go through Razorpay (razorpay-refund), never a status flag.
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);
  const [refundPaymentId, setRefundPaymentId] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundSubmitting, setRefundSubmitting] = useState(false);

  // Dispatch dialog (Phase 7): method, courier, AWB, tracking URL, person, note.
  const [dispatchTarget, setDispatchTarget] = useState<Order | null>(null);
  const [dispatchMethod, setDispatchMethod] = useState<DispatchMethod | "">("");
  const [dispatchCourierName, setDispatchCourierName] = useState("");
  const [dispatchTrackingNumber, setDispatchTrackingNumber] = useState("");
  const [dispatchTrackingUrl, setDispatchTrackingUrl] = useState("");
  const [dispatchPerson, setDispatchPerson] = useState("");
  const [dispatchNote, setDispatchNote] = useState("");
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false);

  useEffect(() => {
    fetchOrders();
  }, []);

  const fetchOrders = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast.error("Failed to load orders");
    else setOrders(data || []);
    setLoading(false);
  };

  const fetchHistory = async (orderId: string) => {
    setHistoryLoading((prev) => ({ ...prev, [orderId]: true }));
    const { data, error } = await supabase
      .from("order_status_history")
      .select("*")
      .eq("order_id", orderId)
      .order("created_at", { ascending: true });
    if (error) {
      toast.error("Failed to load order history");
    } else {
      setHistoryByOrder((prev) => ({ ...prev, [orderId]: data || [] }));
    }
    setHistoryLoading((prev) => ({ ...prev, [orderId]: false }));
  };

  const toggleExpand = (orderId: string) => {
    const next = expandedOrder === orderId ? null : orderId;
    setExpandedOrder(next);
    if (next && !historyByOrder[next]) {
      fetchHistory(next);
    }
  };

  /** Shared by status and payment-status changes: calls the RPC, never a direct `.update()` on `orders`. */
  const runOrderStatusChange = async (order: Order, newStatus: OrderStatus, note?: string) => {
    const orderId = order.id!;
    setActionLoading((prev) => ({ ...prev, [orderId]: true }));
    const { data, error } = await supabase.rpc("admin_set_order_status", {
      p_order_id: orderId,
      p_new_status: newStatus,
      p_note: note || null,
    });
    setActionLoading((prev) => ({ ...prev, [orderId]: false }));
    if (error) {
      toast.error(parseRpcError(error.message));
      return false;
    }
    const resultStatus = (data as { order_status?: string } | null)?.order_status ?? newStatus;
    toast.success(`Order status updated to "${ORDER_STATUS_LABELS[normalizeOrderStatus(resultStatus)]}"`);
    await logAdminActivity("UPDATE_ORDER", `Updated order status to "${resultStatus}" for customer "${order.customer_name}"`);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, order_status: resultStatus as Order["order_status"] } : o)));
    if (historyByOrder[orderId]) fetchHistory(orderId);
    return true;
  };

  const runPaymentStatusChange = async (order: Order, newStatus: string) => {
    const orderId = order.id!;
    setActionLoading((prev) => ({ ...prev, [`pay-${orderId}`]: true }));
    const { data, error } = await supabase.rpc("admin_set_payment_status", {
      p_order_id: orderId,
      p_new_status: newStatus,
      p_note: null,
    });
    setActionLoading((prev) => ({ ...prev, [`pay-${orderId}`]: false }));
    if (error) {
      toast.error(parseRpcError(error.message));
      return;
    }
    const resultStatus = (data as { payment_status?: string } | null)?.payment_status ?? newStatus;
    toast.success(`Payment status updated to "${resultStatus}"`);
    await logAdminActivity("UPDATE_ORDER_PAYMENT", `Updated payment status to "${resultStatus}" for customer "${order.customer_name}"`);
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, payment_status: resultStatus as Order["payment_status"] } : o)));
    if (historyByOrder[orderId]) fetchHistory(orderId);
  };

  const openCancelDialog = (order: Order) => {
    setCancelReason("");
    setCancelTarget(order);
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelSubmitting(true);
    const ok = await runOrderStatusChange(cancelTarget, "cancelled", cancelReason.trim() || undefined);
    setCancelSubmitting(false);
    if (ok) setCancelTarget(null);
  };

  /** The order's own payment is prefilled only when it is actually refundable (cancelled/returned + paid). */
  const openRefundDialog = (order: Order) => {
    setRefundPaymentId(needsOnlineRefund(order) ? order.razorpay_payment_id || "" : "");
    setRefundReason("");
    setRefundTarget(order);
  };

  const confirmRefund = async () => {
    if (!refundTarget?.id) return;
    const target = refundTarget;
    const paymentId = refundPaymentId.trim();
    setRefundSubmitting(true);
    const outcome = await refundOnlinePayment({
      orderId: target.id!,
      // The order's own payment is the default on the server; send an id only for a different (extra) payment.
      paymentId: paymentId && paymentId !== target.razorpay_payment_id ? paymentId : null,
      reason: refundReason.trim() || null,
    });
    setRefundSubmitting(false);
    if (outcome.ok === true && outcome.status === "synced") {
      // R-M2: Razorpay had already refunded this payment (e.g. in the Razorpay Dashboard). Nothing new was refunded;
      // the existing refunds were recorded and the order updated from their total.
      const rupees = (outcome.amountPaise / 100).toLocaleString("en-IN");
      toast.success(`Already refunded in Razorpay (Rs ${rupees}). The refund has been recorded on this order.`);
      await logAdminActivity("SYNC_ORDER_REFUND", `Recorded an existing Razorpay refund of Rs ${rupees} for customer "${target.customer_name}"`);
      if (outcome.paymentStatus === "refunded") {
        setOrders((prev) => prev.map((o) => (o.id === target.id ? { ...o, payment_status: "refunded" } : o)));
      }
      if (historyByOrder[target.id!]) fetchHistory(target.id!);
      setRefundTarget(null);
      return;
    }
    if (!("refundId" in outcome) || outcome.ok !== true) {
      toast.error((outcome as { message?: string }).message ?? "Couldn't refund the payment.");
      return;
    }
    const rupees = (outcome.amountPaise / 100).toLocaleString("en-IN");
    toast.success(`Refund ${outcome.refundId} issued through Razorpay (Rs ${rupees}).`);
    await logAdminActivity("REFUND_ORDER_PAYMENT", `Refunded Rs ${rupees} (${outcome.refundId}) for customer "${target.customer_name}"`);
    if (outcome.status === "refunded") {
      setOrders((prev) => prev.map((o) => (o.id === target.id ? { ...o, payment_status: "refunded" } : o)));
    }
    if (historyByOrder[target.id!]) fetchHistory(target.id!);
    setRefundTarget(null);
  };

  const openDispatchDialog = (order: Order) => {
    setDispatchMethod((order.delivery_method as DispatchMethod) || (order.delivery_preference === "pickup" ? "pickup" : ""));
    setDispatchCourierName(order.courier_name || "");
    setDispatchTrackingNumber(order.tracking_number || "");
    setDispatchTrackingUrl(order.tracking_url || "");
    setDispatchPerson(order.delivery_person || "");
    setDispatchNote("");
    setDispatchTarget(order);
  };

  /** Calls `admin_set_dispatch`, never a direct `.update()` on `orders`. */
  const confirmDispatch = async () => {
    if (!dispatchTarget?.id || !dispatchMethod) return;
    const orderId = dispatchTarget.id;
    setDispatchSubmitting(true);
    const p_details: DispatchDetails = {
      method: dispatchMethod,
      courier_name: dispatchCourierName.trim() || null,
      tracking_number: dispatchTrackingNumber.trim() || null,
      tracking_url: dispatchTrackingUrl.trim() || null,
      delivery_person: dispatchPerson.trim() || null,
      note: dispatchNote.trim() || null,
    };
    const { data, error } = await supabase.rpc("admin_set_dispatch", { p_order_id: orderId, p_details });
    setDispatchSubmitting(false);
    if (error) {
      toast.error(parseRpcError(error.message));
      return;
    }
    const result = (data as Record<string, unknown>) || {};
    playNotificationSound();
    if (dispatchTarget.customer_phone) {
      const waUrl = buildWhatsAppUrl(
        dispatchTarget.customer_phone,
        buildOrderDispatchWhatsApp({
          customerName: dispatchTarget.customer_name || "Customer",
          orderNumber: dispatchTarget.order_number || dispatchTarget.id.slice(-8).toUpperCase(),
          courierName: p_details.courier_name,
          trackingNumber: p_details.tracking_number,
          trackingUrl: p_details.tracking_url,
        })
      );
      toast.success("Dispatch details saved.", {
        action: {
          label: "Send WhatsApp",
          onClick: () => window.open(waUrl, "_blank"),
        },
      });
    } else {
      toast.success("Dispatch details saved.");
    }
    await logAdminActivity(
      "UPDATE_ORDER",
      `Set dispatch (${dispatchMethod}) for customer "${dispatchTarget.customer_name}"`
    );
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              delivery_method: (result.delivery_method as Order["delivery_method"]) ?? dispatchMethod,
              courier_name: (result.courier_name as string | null) ?? p_details.courier_name,
              tracking_number: (result.tracking_number as string | null) ?? p_details.tracking_number,
              tracking_url: (result.tracking_url as string | null) ?? p_details.tracking_url,
              delivery_person: (result.delivery_person as string | null) ?? p_details.delivery_person,
            }
          : o
      )
    );
    if (historyByOrder[orderId]) fetchHistory(orderId);
    setDispatchTarget(null);
  };

  const normalizedStatus = (order: Order) => normalizeOrderStatus(order.order_status);

  const draftCount = orders.filter((o) => isOnlineCheckoutDraft(o)).length;
  const listed = showDrafts ? orders : orders.filter((o) => !isOnlineCheckoutDraft(o));

  const filtered = listed.filter((o) => {
    if (filter === "all") return true;
    const status = normalizedStatus(o);
    if (filter === "active") return ACTIVE_STATUSES.includes(status);
    return status === filter;
  });

  const countFor = (f: StatusFilter) => {
    if (f === "all") return listed.length;
    if (f === "active") return listed.filter((o) => ACTIVE_STATUSES.includes(normalizedStatus(o))).length;
    return listed.filter((o) => normalizedStatus(o) === f).length;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Orders</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          {listed.length} total — {countFor("active")} active, {countFor("delivered")} delivered, {countFor("cancelled")} cancelled
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">{listed.length}</p>
          <p className="text-xs text-gray-500 mt-0.5 font-medium font-heading">Total Orders</p>
        </div>
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-blue-700">{countFor("active")}</p>
          <p className="text-xs text-blue-600 mt-0.5 font-medium font-heading">Active</p>
        </div>
        <div className="bg-green-50 border border-green-100 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-green-700">{countFor("delivered")}</p>
          <p className="text-xs text-green-600 mt-0.5 font-medium font-heading font-semibold">Delivered</p>
        </div>
        <div className="bg-red-50 border border-red-100 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-red-700">{countFor("cancelled")}</p>
          <p className="text-xs text-red-600 mt-0.5 font-medium font-heading font-semibold">Cancelled</p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(["all", "active", ...ORDER_STATUSES] as StatusFilter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filter === f ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {f === "all" ? "All" : f === "active" ? "Active" : ORDER_STATUS_LABELS[f]}
            <span className="ml-1.5 opacity-70">{countFor(f)}</span>
          </button>
        ))}
      </div>

      {draftCount > 0 && (
        <label className="flex items-start gap-2 text-sm text-gray-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showDrafts}
            onChange={(e) => setShowDrafts(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-gray-300"
          />
          <span>
            Show unpaid online checkouts ({draftCount})
            <span className="block text-xs text-gray-400">
              The customer started a UPI / online payment but didn't finish it. These aren't orders yet and are cancelled automatically after about 30 minutes.
            </span>
          </span>
        </label>
      )}

      {/* Orders List */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading orders...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl">
          <ShoppingBag className="w-10 h-10 mb-3 opacity-50" />
          <p className="font-medium">No orders found</p>
          <p className="text-sm mt-1">Orders placed by customers will appear here</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const status = normalizedStatus(order);
            const isTerminal = status === "delivered" || status === "cancelled" || status === "returned";
            const isExpanded = expandedOrder === order.id;
            const items: OrderItem[] = Array.isArray(order.items) ? order.items : [];
            const allowed = allowedAdminTransitions(order.order_status, order);
            const nextStatuses = allowed.filter((s) => s !== "cancelled");
            const canCancel = allowed.includes("cancelled");
            const canDispatch = DISPATCHABLE_STATUSES.includes(status);
            const nextPayments = allowedAdminPaymentTransitions(order);
            const canRefund = canRefundOnline(order);
            const isActing = !!actionLoading[order.id!];
            const isPayActing = !!actionLoading[`pay-${order.id}`];

            return (
              <div
                key={order.id}
                className={`border rounded-xl overflow-hidden transition-all ${
                  isTerminal ? "border-gray-200 bg-gray-50 opacity-80" : "border-amber-200 bg-white shadow-sm"
                }`}
              >
                {/* Order Header */}
                <div className="p-4">
                  {/* Row 1: customer details (never squeezed) + order summary */}
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="flex items-start gap-3 min-w-[220px] flex-1">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${STATUS_BADGE_CLASS[status].split(" ")[0]}`}
                      >
                        {STATUS_ICON[status]}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 break-words">{order.customer_name || "Guest Customer"}</p>
                        <p className="text-xs text-gray-500 flex flex-wrap items-center gap-1">
                          {order.order_number ? (
                            <span className="font-mono font-semibold text-gray-600">{order.order_number}</span>
                          ) : (
                            `#${order.id?.slice(-8).toUpperCase()}`
                          )}
                          {" · "}{order.customer_phone}
                          {order.customer_phone && (
                            <a
                              href={buildWhatsAppUrl(
                                order.customer_phone,
                                order.dispatched_at
                                  ? buildOrderDispatchWhatsApp({
                                      customerName: order.customer_name || "Customer",
                                      orderNumber: order.order_number || order.id?.slice(-8).toUpperCase() || "",
                                      courierName: order.courier_name,
                                      trackingNumber: order.tracking_number,
                                      trackingUrl: order.tracking_url,
                                    })
                                  : buildOrderUpdateWhatsApp({
                                      customerName: order.customer_name || "Customer",
                                      orderNumber: order.order_number || order.id?.slice(-8).toUpperCase() || "",
                                      statusLabel: ORDER_STATUS_LABELS[status] || status,
                                      totalAmount: order.total_amount,
                                    })
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 ml-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded transition-colors"
                              title="Chat with customer on WhatsApp"
                            >
                              <svg className="w-3 h-3 fill-current text-[#25D366]" viewBox="0 0 24 24">
                                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                              </svg>
                              WhatsApp
                            </a>
                          )}
                        </p>
                        {order.customer_email && <p className="text-xs text-gray-500 break-all">{order.customer_email}</p>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-gray-900">₹{order.total_amount.toLocaleString()}</p>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold uppercase bg-gray-100 text-gray-700">
                        {order.payment_method}
                      </span>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[status]}`}>
                        {ORDER_STATUS_LABELS[status]}
                      </span>
                      {order.payment_status && (
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide ${
                            PAYMENT_BADGE_CLASS[order.payment_status] || "bg-yellow-100 text-yellow-700"
                          }`}
                        >
                          {order.payment_status}
                        </span>
                      )}
                      {order.payment_method === "razorpay" && order.payment_mode === "test" && (
                        <span
                          className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide bg-fuchsia-100 text-fuchsia-800"
                          title="Paid with Razorpay TEST keys: no real money was received. Do not ship."
                        >
                          Test payment
                        </span>
                      )}
                      {order.payment_method === "razorpay" && (order.payment_status === "pending" || order.payment_status === "failed") && status === "placed" && (
                        <span
                          className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800"
                          title="Online order: confirm it once the payment shows as Paid."
                        >
                          Awaiting online payment
                        </span>
                      )}
                      {needsOnlineRefund(order) && (
                        <span
                          className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700"
                          title="Use Refund via Razorpay on this order."
                        >
                          Refund due
                        </span>
                      )}
                      <button
                        onClick={() => toggleExpand(order.id!)}
                        aria-label={isExpanded ? "Hide order details" : "Show order details"}
                        aria-expanded={isExpanded}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Row 2: actions, wrapping freely below the details so they can never overlap them */}
                  {(nextStatuses.length > 0 || canDispatch || canCancel || nextPayments.length > 0 || canRefund) && (
                  <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Status action buttons: only the allowed next statuses, calling the RPC. A transition
                        whose dispatch condition isn't met yet is still shown, disabled, with the reason as its
                        title (contract: "a disabled button explains why"). */}
                    {nextStatuses.map((s) => {
                      const blockReason = onlinePaymentBlockReason(order, s) ?? dispatchBlockReason(order.order_status, s, order);
                      return (
                        <Button
                          key={s}
                          size="sm"
                          variant="outline"
                          disabled={isActing || !!blockReason}
                          title={blockReason || undefined}
                          onClick={() => runOrderStatusChange(order, s)}
                          className="text-xs font-semibold h-8 bg-white"
                        >
                          {isActing && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                          Mark {ORDER_STATUS_LABELS[s]}
                        </Button>
                      );
                    })}
                    {canDispatch && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDispatchDialog(order)}
                        className="text-xs font-semibold text-blue-600 border-blue-200 hover:bg-blue-50 hover:text-blue-700 h-8 bg-white"
                      >
                        <Truck className="w-3 h-3 mr-1" /> Dispatch
                      </Button>
                    )}
                    {canCancel && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isActing}
                        onClick={() => openCancelDialog(order)}
                        className="text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 h-8 bg-white"
                      >
                        Cancel
                      </Button>
                    )}
                  </div>

                  {/* Payment action buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {nextPayments.map((p) => (
                      <Button
                        key={p}
                        size="sm"
                        variant="outline"
                        disabled={isPayActing}
                        onClick={() => runPaymentStatusChange(order, p)}
                        className="text-xs font-semibold text-gray-700 h-8 bg-white"
                      >
                        {isPayActing && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                        Mark Payment {p.charAt(0).toUpperCase() + p.slice(1)}
                      </Button>
                    ))}
                    {canRefund && needsOnlineRefund(order) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openRefundDialog(order)}
                        className="text-xs font-semibold text-red-700 border-red-200 h-8 bg-white hover:bg-red-50"
                      >
                        <RotateCcw className="w-3 h-3 mr-1" />
                        Refund via Razorpay
                      </Button>
                    )}
                    {canRefund && !needsOnlineRefund(order) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openRefundDialog(order)}
                        title="Refund a duplicate or mismatched payment (its pay_ id is in the refund email / order history). The order's own payment is refunded after cancelling."
                        className="text-xs font-medium text-gray-500 h-8 hover:text-red-700"
                      >
                        Refund extra payment…
                      </Button>
                    )}
                  </div>
                  </div>
                  )}
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="border-t border-gray-100 px-4 pb-4 pt-3 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Order Number</p>
                        <p className="font-mono font-semibold text-gray-800 mt-0.5">{order.order_number || "—"}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Payment</p>
                        <p className="font-medium text-gray-800 mt-0.5 uppercase">
                          {order.payment_method}{order.payment_status ? ` · ${order.payment_status}` : ""}
                        </p>
                        {order.razorpay_payment_id && (
                          <p className="text-xs text-gray-500 mt-0.5 break-all">
                            Razorpay: <span className="font-mono">{order.razorpay_payment_id}</span>
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Total</p>
                        <p className="font-bold text-gray-900 mt-0.5">₹{order.total_amount.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</p>
                        <p className="font-medium text-gray-800 mt-0.5">
                          {order.created_at ? new Date(order.created_at).toLocaleDateString("en-IN", {
                            day: "numeric", month: "short", year: "numeric"
                          }) : "—"}
                        </p>
                      </div>
                    </div>

                    {status === "cancelled" && order.cancel_reason && (
                      <div className="bg-red-50 border border-red-100 rounded-lg p-3">
                        <p className="text-xs font-semibold text-red-700 uppercase tracking-wide mb-1">Cancellation reason</p>
                        <p className="text-sm text-red-700">{order.cancel_reason}</p>
                      </div>
                    )}

                    {/* Dispatch summary (Phase 7) */}
                    <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-sm">
                      <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-1 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5" />
                        {order.delivery_preference === "pickup" ? "Store Pickup" : "Home Delivery"}
                      </p>
                      {order.delivery_method ? (
                        <div className="space-y-0.5 text-blue-800">
                          <p>Method: {DELIVERY_METHOD_LABELS[order.delivery_method]}</p>
                          {order.courier_name && <p>Courier: {order.courier_name}</p>}
                          {order.tracking_number && <p>AWB: {order.tracking_number}</p>}
                          {order.tracking_url && (
                            <p>
                              <a
                                href={order.tracking_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-blue-600"
                              >
                                Track shipment
                              </a>
                            </p>
                          )}
                          {order.delivery_person && <p>Delivery person: {order.delivery_person}</p>}
                          {order.dispatched_at && (
                            <p>Dispatched: {formatHistoryDate(order.dispatched_at)}</p>
                          )}
                          {order.delivery_attempts ? <p>Delivery attempts: {order.delivery_attempts}</p> : null}
                          {order.delivered_at && <p>Delivered: {formatHistoryDate(order.delivered_at)}</p>}
                        </div>
                      ) : (
                        <p className="text-blue-600">Dispatch details not set yet.</p>
                      )}
                    </div>

                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Delivery Address</p>
                      <p className="text-sm text-gray-700">{order.delivery_address || "— (store pickup)"}</p>
                    </div>

                    {items.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Items</p>
                        <div className="space-y-2">
                          {items.map((item, i) => (
                            <div key={i} className="flex items-center gap-3 bg-white rounded-lg p-2.5 border border-gray-100">
                              {item.image && (
                                <img
                                  src={item.image}
                                  alt={item.name}
                                  className="w-10 h-10 rounded object-cover border border-gray-200 shrink-0"
                                />
                              )}
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-sm text-gray-900 truncate">{item.name}</p>
                                <p className="text-xs text-gray-500">
                                  {item.brand} · {item.color} · {item.size}
                                  {item.variant_key ? ` · variant: ${item.variant_key}` : ""}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-xs text-gray-500">×{item.quantity}</p>
                                {(item.line_total || item.price) && (
                                  <p className="text-sm font-semibold text-gray-900">
                                    ₹{(item.line_total ?? (item.price ?? 0) * item.quantity).toLocaleString()}
                                  </p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* History timeline */}
                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5" /> History
                      </p>
                      {historyLoading[order.id!] ? (
                        <div className="flex items-center text-xs text-gray-400 gap-1.5 py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading history...
                        </div>
                      ) : (historyByOrder[order.id!] || []).length === 0 ? (
                        <p className="text-xs text-gray-400">No history yet.</p>
                      ) : (
                        <ol className="space-y-1.5 border-l border-gray-200 ml-1.5 pl-3">
                          {(historyByOrder[order.id!] || []).map((h) => (
                            <li key={h.id} className="text-xs text-gray-600">
                              <span className="font-medium text-gray-800">{historyLine(h)}</span>
                              {" · "}
                              <span className="text-gray-400">{formatHistoryDate(h.created_at)}</span>
                              {h.note && <span className="block text-gray-500 italic mt-0.5">“{h.note}”</span>}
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

      {/* Cancel reason dialog */}
      <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this order?</DialogTitle>
            <DialogDescription>
              {cancelTarget
                ? `Cancelling ${cancelTarget.order_number || `#${cancelTarget.id?.slice(-8).toUpperCase()}`} for ${cancelTarget.customer_name} releases any reserved stock. This cannot be undone.`
                : ""}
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

      {/* Refund dialog (Phase 10/004): refunds one captured Razorpay payment through the Refunds API */}
      <Dialog open={!!refundTarget} onOpenChange={(open) => !open && !refundSubmitting && setRefundTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refund via Razorpay</DialogTitle>
            <DialogDescription>
              {refundTarget
                ? `Refunds the full remaining amount of one payment on ${refundTarget.order_number || `#${refundTarget.id?.slice(-8).toUpperCase()}`} to the customer's original payment method. The order's own payment can be refunded only after the order is cancelled or returned. This cannot be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label htmlFor="refund-payment-id" className="block text-xs font-semibold text-gray-600 mb-1">
                Razorpay payment id
              </label>
              <Input
                id="refund-payment-id"
                value={refundPaymentId}
                onChange={(e) => setRefundPaymentId(e.target.value)}
                placeholder="pay_..."
                className="font-mono text-sm"
              />
              <p className="text-xs text-gray-500 mt-1">
                Leave the order's own payment to refund the order. For a duplicate or mismatched payment, use the pay_ id from the refund email or the order history.
              </p>
            </div>
            <Textarea value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Reason (kept in the order history)" rows={2} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)} disabled={refundSubmitting}>
              Back
            </Button>
            <Button variant="destructive" onClick={confirmRefund} disabled={refundSubmitting || !/^pay_[A-Za-z0-9]+$/.test(refundPaymentId.trim())}>
              {refundSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Issue Refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dispatch dialog (Phase 7): method, courier, AWB, tracking URL, person, note */}
      <Dialog open={!!dispatchTarget} onOpenChange={(open) => !open && setDispatchTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dispatch details</DialogTitle>
            <DialogDescription>
              {dispatchTarget
                ? `For ${dispatchTarget.order_number || `#${dispatchTarget.id?.slice(-8).toUpperCase()}`} — ${dispatchTarget.customer_name}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Method *</label>
              <div className="grid grid-cols-3 gap-2">
                {(["courier", "store_delivery", "pickup"] as DispatchMethod[]).map((m) => {
                  const disabled = m === "pickup" && dispatchTarget?.delivery_preference !== "pickup";
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={disabled}
                      onClick={() => setDispatchMethod(m)}
                      title={disabled ? "This order was placed for home delivery, not pickup." : undefined}
                      className={`text-xs font-semibold px-2 py-2 rounded-lg border transition-colors ${
                        dispatchMethod === m
                          ? "border-gray-900 bg-gray-900 text-white"
                          : disabled
                            ? "border-gray-100 bg-gray-50 text-gray-300 cursor-not-allowed"
                            : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                      }`}
                    >
                      {DELIVERY_METHOD_LABELS[m]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Courier name</label>
              <input
                type="text"
                value={dispatchCourierName}
                onChange={(e) => setDispatchCourierName(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                placeholder="e.g. BlueDart"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Tracking number (AWB)</label>
              <input
                type="text"
                value={dispatchTrackingNumber}
                onChange={(e) => setDispatchTrackingNumber(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                placeholder="e.g. BD1234567890"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Tracking URL</label>
              <input
                type="text"
                value={dispatchTrackingUrl}
                onChange={(e) => setDispatchTrackingUrl(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                placeholder="https://..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Delivery person</label>
              <input
                type="text"
                value={dispatchPerson}
                onChange={(e) => setDispatchPerson(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-gray-500"
                placeholder="e.g. Ravi (store rider)"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Note</label>
              <Textarea
                value={dispatchNote}
                onChange={(e) => setDispatchNote(e.target.value)}
                placeholder="Optional note (e.g. expected delivery date)"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDispatchTarget(null)} disabled={dispatchSubmitting}>
              Cancel
            </Button>
            <Button onClick={confirmDispatch} disabled={dispatchSubmitting || !dispatchMethod}>
              {dispatchSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Save Dispatch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default OrdersManagement;
