import { useState, useEffect } from "react";
import { supabase, Order, OrderItem, OrderStatusHistory } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  normalizeOrderStatus,
  allowedAdminTransitions,
  allowedPaymentTransitions,
  type OrderStatus,
} from "@/lib/orderStatus";
import { logAdminActivity } from "@/lib/activityLogger";
import { toast } from "sonner";
import { Loader2, ShoppingBag, CheckCircle2, Clock, ChevronDown, ChevronUp, Truck, Package, Ban, History } from "lucide-react";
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

const ACTIVE_STATUSES: OrderStatus[] = ORDER_STATUSES.filter((s) => s !== "delivered" && s !== "cancelled");

const STATUS_BADGE_CLASS: Record<OrderStatus, string> = {
  placed: "bg-blue-100 text-blue-700",
  confirmed: "bg-indigo-100 text-indigo-700",
  packed: "bg-purple-100 text-purple-700",
  shipped: "bg-cyan-100 text-cyan-700",
  out_for_delivery: "bg-amber-100 text-amber-700",
  delivered: "bg-green-100 text-green-700",
  cancelled: "bg-red-100 text-red-700",
};

const STATUS_ICON: Record<OrderStatus, JSX.Element> = {
  placed: <ShoppingBag className="w-5 h-5 text-blue-600" />,
  confirmed: <CheckCircle2 className="w-5 h-5 text-indigo-600" />,
  packed: <Package className="w-5 h-5 text-purple-600" />,
  shipped: <Truck className="w-5 h-5 text-cyan-600" />,
  out_for_delivery: <Truck className="w-5 h-5 text-amber-600" />,
  delivered: <CheckCircle2 className="w-5 h-5 text-green-600" />,
  cancelled: <Ban className="w-5 h-5 text-red-600" />,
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
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [historyByOrder, setHistoryByOrder] = useState<Record<string, OrderStatusHistory[]>>({});
  const [historyLoading, setHistoryLoading] = useState<Record<string, boolean>>({});
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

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

  const normalizedStatus = (order: Order) => normalizeOrderStatus(order.order_status);

  const filtered = orders.filter((o) => {
    if (filter === "all") return true;
    const status = normalizedStatus(o);
    if (filter === "active") return ACTIVE_STATUSES.includes(status);
    return status === filter;
  });

  const countFor = (f: StatusFilter) => {
    if (f === "all") return orders.length;
    if (f === "active") return orders.filter((o) => ACTIVE_STATUSES.includes(normalizedStatus(o))).length;
    return orders.filter((o) => normalizedStatus(o) === f).length;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Orders</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          {orders.length} total — {countFor("active")} active, {countFor("delivered")} delivered, {countFor("cancelled")} cancelled
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">{orders.length}</p>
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
            const isTerminal = status === "delivered" || status === "cancelled";
            const isExpanded = expandedOrder === order.id;
            const items: OrderItem[] = Array.isArray(order.items) ? order.items : [];
            const nextStatuses = allowedAdminTransitions(order.order_status).filter((s) => s !== "cancelled");
            const canCancel = allowedAdminTransitions(order.order_status).includes("cancelled");
            const nextPayments = allowedPaymentTransitions(order.payment_status);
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
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${STATUS_BADGE_CLASS[status].split(" ")[0]}`}
                    >
                      {STATUS_ICON[status]}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 truncate">{order.customer_name}</p>
                      <p className="text-xs text-gray-500">
                        {order.order_number ? (
                          <span className="font-mono font-semibold text-gray-600">{order.order_number}</span>
                        ) : (
                          `#${order.id?.slice(-8).toUpperCase()}`
                        )}
                        {" · "}{order.customer_phone}
                        {order.customer_email ? ` · ${order.customer_email}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="text-right mr-2">
                      <p className="font-bold text-gray-900">₹{order.total_amount.toLocaleString()}</p>
                      <p className="text-xs text-gray-500 uppercase">{order.payment_method}</p>
                    </div>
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

                    {/* Status action buttons: only the allowed next statuses, calling the RPC */}
                    {nextStatuses.map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant="outline"
                        disabled={isActing}
                        onClick={() => runOrderStatusChange(order, s)}
                        className="text-xs font-semibold"
                      >
                        {isActing && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                        Mark {ORDER_STATUS_LABELS[s]}
                      </Button>
                    ))}
                    {canCancel && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isActing}
                        onClick={() => openCancelDialog(order)}
                        className="text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        Cancel
                      </Button>
                    )}

                    {/* Payment action buttons */}
                    {nextPayments.map((p) => (
                      <Button
                        key={p}
                        size="sm"
                        variant="outline"
                        disabled={isPayActing}
                        onClick={() => runPaymentStatusChange(order, p)}
                        className="text-xs font-semibold text-gray-600"
                      >
                        {isPayActing && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                        Mark Payment {p.charAt(0).toUpperCase() + p.slice(1)}
                      </Button>
                    ))}

                    <button
                      onClick={() => toggleExpand(order.id!)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                    >
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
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

                    <div>
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Delivery Address</p>
                      <p className="text-sm text-gray-700">{order.delivery_address}</p>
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
    </div>
  );
};

export default OrdersManagement;
