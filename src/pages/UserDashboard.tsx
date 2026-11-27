import { useEffect, useRef, useState, Fragment } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase, Enquiry, Order, ServiceRequest, ServiceEstimate, Profile } from "@/lib/supabase";
import { parseRpcError } from "@/lib/cart";
import { payForOrder, checkPaymentStatus, getOnlinePaymentsStatus } from "@/lib/razorpay";
import {
    ORDER_STATUS_LABELS,
    normalizeOrderStatus,
    canCustomerCancel,
    canPayOrderOnline,
    isOnlineCheckoutDraft,
    type OrderStatus,
} from "@/lib/orderStatus";
import {
    normalizeServiceStatus,
    canCustomerCancelService,
    canCustomerRescheduleService,
    isAtLeast24hAway,
} from "@/lib/serviceStatus";
import { toast } from "sonner";
import { ShoppingBag, Calendar, Mail, Package, ChevronDown, ChevronUp, Truck, CheckCircle2, Wrench, Clock, XCircle, Loader2, CalendarClock, Store, PackageSearch, AlertTriangle, RotateCcw, ExternalLink, UserCircle, CreditCard } from "lucide-react";
import { ServiceStatusTracker, EstimateApproval, BookingCalendar, TimeSlotSelector } from "@/components/services";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog";

/** The 6 non-terminal statuses of the courier/store-delivery path, in timeline order (mirrors `statusProgress`
 * in src/lib/orderStatus.ts). */
const PROGRESS_TIMELINE: OrderStatus[] = ["placed", "confirmed", "packed", "shipped", "out_for_delivery", "delivered"];

/** Phase 7: the pickup path skips `shipped`/`out_for_delivery` entirely in favour of `ready_for_pickup`. */
const PICKUP_TIMELINE: OrderStatus[] = ["placed", "confirmed", "packed", "ready_for_pickup", "delivered"];

const getOrderStatusInfo = (status?: string | null) => {
    const normalized = normalizeOrderStatus(status);
    switch (normalized) {
        case "delivered":
            return {
                label: ORDER_STATUS_LABELS.delivered,
                className: "bg-green-100 text-green-700",
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
            };
        case "returned":
            return {
                label: ORDER_STATUS_LABELS.returned,
                className: "bg-gray-200 text-gray-700",
                icon: <RotateCcw className="w-3.5 h-3.5" />,
            };
        case "cancelled":
            return {
                label: ORDER_STATUS_LABELS.cancelled,
                className: "bg-red-100 text-red-700",
                icon: <XCircle className="w-3.5 h-3.5" />,
            };
        case "delivery_failed":
            return {
                label: ORDER_STATUS_LABELS.delivery_failed,
                className: "bg-orange-100 text-orange-700",
                icon: <AlertTriangle className="w-3.5 h-3.5" />,
            };
        case "ready_for_pickup":
            return {
                label: ORDER_STATUS_LABELS.ready_for_pickup,
                className: "bg-teal-100 text-teal-700",
                icon: <PackageSearch className="w-3.5 h-3.5" />,
            };
        case "out_for_delivery":
            return {
                label: ORDER_STATUS_LABELS.out_for_delivery,
                className: "bg-amber-100 text-amber-700",
                icon: <Truck className="w-3.5 h-3.5" />,
            };
        case "shipped":
            return {
                label: ORDER_STATUS_LABELS.shipped,
                className: "bg-cyan-100 text-cyan-700",
                icon: <Truck className="w-3.5 h-3.5" />,
            };
        case "packed":
            return {
                label: ORDER_STATUS_LABELS.packed,
                className: "bg-purple-100 text-purple-700",
                icon: <Package className="w-3.5 h-3.5" />,
            };
        case "confirmed":
            return {
                label: ORDER_STATUS_LABELS.confirmed,
                className: "bg-indigo-100 text-indigo-700",
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
            };
        case "placed":
        default:
            return {
                label: ORDER_STATUS_LABELS.placed,
                className: "bg-blue-100 text-blue-700",
                icon: <ShoppingBag className="w-3.5 h-3.5" />,
            };
    }
};

/**
 * A compact step timeline for an order's delivery progress. Terminal/exception states — cancelled, delivery
 * failed, returned — show a dedicated panel instead of the step bar (Phase 7 contract: "a timeline variant for
 * the pickup path and for failed or returned orders"). A pickup order (`delivery_preference === 'pickup'`)
 * walks a shorter path (`PICKUP_TIMELINE`) that skips `shipped`/`out_for_delivery` in favour of
 * `ready_for_pickup`.
 */
/**
 * A payment can be captured after the customer left checkout (a delayed payment). For the few most recent unpaid
 * online orders that already have a Razorpay order, ask the server to check with Razorpay; it records a captured
 * payment as paid (never on the browser's word) and the card is updated. Works without the Razorpay webhook.
 */
async function refreshDelayedPayments(list: Order[], setOrders: React.Dispatch<React.SetStateAction<Order[]>>) {
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    const candidates = list
        .filter(
            (o) =>
                o.id &&
                o.payment_method === "razorpay" &&
                o.razorpay_order_id &&
                (o.payment_status === "pending" || o.payment_status === "failed") &&
                (!o.created_at || new Date(o.created_at).getTime() >= cutoff)
        )
        .slice(0, 3);
    for (const o of candidates) {
        const res = await checkPaymentStatus(o.id!);
        if (res.status === "paid" || res.status === "failed") {
            setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, payment_status: res.status as Order["payment_status"] } : x)));
        }
    }
}


const paymentLabel = (order: Order): string => {
    if (order.payment_method === "cod") return "Cash on Delivery";
    if (order.payment_method === "upi") return "UPI";
    switch (order.payment_status) {
        case "paid":
            return "Paid online";
        case "refunded":
            return "Refunded";
        case "failed":
            return "Online · payment failed";
        default:
            return "Online · awaiting payment";
    }
};

const OrderProgressTimeline = ({ order }: { order: Order }) => {
    const normalized = normalizeOrderStatus(order.order_status);

    if (normalized === "cancelled") {
        return (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2 text-red-700">
                <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                    <p className="text-sm font-semibold font-heading">Order Cancelled</p>
                    {order.cancel_reason && (
                        <p className="text-xs text-red-600 mt-0.5 font-body">Reason: {order.cancel_reason}</p>
                    )}
                </div>
            </div>
        );
    }

    if (normalized === "delivery_failed") {
        return (
            <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 flex items-start gap-2 text-orange-700">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                    <p className="text-sm font-semibold font-heading">Delivery Attempt Failed</p>
                    <p className="text-xs text-orange-600 mt-0.5 font-body">
                        {(order.delivery_attempts ?? 1) > 1
                            ? `We've attempted delivery ${order.delivery_attempts} times. We'll be in touch to arrange another attempt.`
                            : "We couldn't deliver your order. We'll be in touch to arrange another attempt."}
                    </p>
                </div>
            </div>
        );
    }

    if (normalized === "returned") {
        return (
            <div className="bg-gray-100 border border-gray-200 rounded-lg p-3 flex items-start gap-2 text-gray-700">
                <RotateCcw className="w-4 h-4 mt-0.5 shrink-0" />
                <div>
                    <p className="text-sm font-semibold font-heading">Order Returned</p>
                    <p className="text-xs text-gray-600 mt-0.5 font-body">This order was delivered and later returned.</p>
                </div>
            </div>
        );
    }

    const isPickup = order.delivery_preference === "pickup";
    const timeline = isPickup ? PICKUP_TIMELINE : PROGRESS_TIMELINE;
    const step = Math.max(timeline.indexOf(normalized), 0);
    return (
        <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
            <div className="flex items-center min-w-[480px] sm:min-w-0">
                {timeline.map((s, i) => (
                    <Fragment key={s}>
                        <div className="flex flex-col items-center shrink-0">
                            <div
                                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold font-heading transition-colors ${
                                    i <= step ? "bg-primary text-primary-foreground" : "bg-gray-200 text-gray-400"
                                }`}
                            >
                                {i + 1}
                            </div>
                            <span
                                className={`mt-1 text-[10px] text-center w-16 font-body leading-tight ${
                                    i <= step ? "text-primary font-semibold" : "text-muted-foreground"
                                }`}
                            >
                                {ORDER_STATUS_LABELS[s]}
                            </span>
                        </div>
                        {i < timeline.length - 1 && (
                            <div className={`flex-1 h-0.5 min-w-[16px] ${i < step ? "bg-primary" : "bg-gray-200"}`} />
                        )}
                    </Fragment>
                ))}
            </div>
        </div>
    );
};

const UserDashboard = () => {
    const { user, loading: authLoading, signOut } = useAuth();
    const navigate = useNavigate();
    const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
    const [orders, setOrders] = useState<Order[]>([]);
    // Phase 12: unpaid online (UPI / Razorpay) checkouts are not orders yet. They stay in `orders` so a delayed payment
    // found by refreshDelayedPayments appears as soon as it is recorded, but are never listed while unpaid.
    const visibleOrders = orders.filter((o) => !isOnlineCheckoutDraft(o));
    const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
    const [ordersHidden, setOrdersHidden] = useState(false);
    const [servicesHidden, setServicesHidden] = useState(false);
    const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
    const [cancelReason, setCancelReason] = useState("");
    const [cancelSubmitting, setCancelSubmitting] = useState(false);
    const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
    // U2: synchronous in-flight guard. React state is only updated after the event, so two clicks landing in the same
    // task would both see payingOrderId === null; the ref is set immediately.
    const payingRef = useRef(false);
    // R-L6: "Pay now" only while online payments are switched on for this customer (fails closed: hidden on error).
    const [onlinePayAvailable, setOnlinePayAvailable] = useState(false);

    // --- Phase 6 (service management) state: the pending estimate per request, slot start times (for the 24h
    // rule), and the cancel/reschedule dialogs. Named distinctly from the orders state above (Agent4 owns the
    // orders section of this file in parallel) so the two sections never collide.
    const [pendingEstimateByRequest, setPendingEstimateByRequest] = useState<Record<string, ServiceEstimate>>({});
    const [slotInfoById, setSlotInfoById] = useState<Record<string, { startTime: string; label: string }>>({});
    const [serviceCancelTarget, setServiceCancelTarget] = useState<ServiceRequest | null>(null);
    const [serviceCancelReason, setServiceCancelReason] = useState("");
    const [serviceCancelSubmitting, setServiceCancelSubmitting] = useState(false);
    const [rescheduleTarget, setRescheduleTarget] = useState<ServiceRequest | null>(null);
    const [rescheduleDate, setRescheduleDate] = useState<Date | null>(null);
    const [rescheduleSlot, setRescheduleSlot] = useState<string | null>(null);
    const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

    // --- Profile section state (Phase 8 Slice B, docs/orchestration/phase-08-contract.md: "a profile section in
    // UserDashboard.tsx lets a customer edit full_name (2-100 characters) with a direct update of their own
    // profiles row"). A new, self-contained block, added without touching the orders/services state above.
    const [fullName, setFullName] = useState("");
    const [profileLoading, setProfileLoading] = useState(true);
    const [profileSaving, setProfileSaving] = useState(false);
    const [profileError, setProfileError] = useState<string | null>(null);
    const [profileSavedAt, setProfileSavedAt] = useState<number | null>(null);

    useEffect(() => {
        if (!authLoading && !user) {
            navigate("/auth");
        } else if (user) {
            fetchData(user.email!, user.id);
            fetchProfile(user.id);
        }
    }, [user, authLoading, navigate]);

    useEffect(() => {
        if (!user) return;
        let active = true;
        getOnlinePaymentsStatus().then((s) => {
            if (active) setOnlinePayAvailable(s.available);
        });
        return () => {
            active = false;
        };
    }, [user]);

    const fetchProfile = async (userId: string) => {
        setProfileLoading(true);
        setProfileError(null);
        try {
            const { data, error } = await supabase
                .from("profiles")
                .select("id, email, full_name, created_at")
                .eq("id", userId)
                .maybeSingle();
            if (error) throw error;
            setFullName((data as Profile | null)?.full_name || "");
        } catch (error) {
            console.error("Error fetching profile:", error);
        } finally {
            setProfileLoading(false);
        }
    };

    /** Direct update of the caller's own `profiles` row -- RLS allows a user to update only their own row.
     * Never a request made on anyone else's behalf. */
    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user) return;
        const trimmed = fullName.trim();
        if (trimmed.length < 2 || trimmed.length > 100) {
            setProfileError("Please enter your full name (2-100 characters).");
            return;
        }
        setProfileSaving(true);
        setProfileError(null);
        try {
            const { error } = await supabase
                .from("profiles")
                .update({ full_name: trimmed })
                .eq("id", user.id);
            if (error) throw error;
            setFullName(trimmed);
            setProfileSavedAt(Date.now());
            toast.success("Your profile has been updated.");
        } catch (error) {
            console.error("Error updating profile:", error);
            setProfileError("We couldn't save your profile. Please try again.");
            toast.error("We couldn't save your profile. Please try again.");
        } finally {
            setProfileSaving(false);
        }
    };

    const fetchData = async (email: string, userId: string) => {
        try {
            const [enquiryRes, orderRes, servicesRes, estimatesRes, slotsRes] = await Promise.allSettled([
                supabase
                    .from("enquiries")
                    .select("*")
                    .eq("email", email)
                    .order("created_at", { ascending: false }),
                supabase
                    .from("orders")
                    .select("*")
                    .eq("user_id", userId)
                    .order("created_at", { ascending: false }),
                supabase
                    .from("service_requests")
                    .select("*")
                    .eq("user_id", userId)
                    .order("created_at", { ascending: false }),
                // RLS restricts this to the caller's own requests (or admin), so no extra filter is needed here.
                supabase.from("service_estimates").select("*").eq("status", "pending"),
                supabase.from("service_slots").select("id, start_time, label"),
            ]);

            if (enquiryRes.status === "fulfilled" && !enquiryRes.value.error) {
                setEnquiries(enquiryRes.value.data || []);
            }
            if (orderRes.status === "fulfilled" && !orderRes.value.error) {
                const loaded = (orderRes.value.data || []) as Order[];
                setOrders(loaded);
                void refreshDelayedPayments(loaded, setOrders);
            }
            if (servicesRes.status === "fulfilled" && !servicesRes.value.error) {
                setServiceRequests(servicesRes.value.data || []);
            }
            if (estimatesRes.status === "fulfilled" && !estimatesRes.value.error) {
                const byRequest: Record<string, ServiceEstimate> = {};
                for (const est of (estimatesRes.value.data || []) as ServiceEstimate[]) {
                    byRequest[est.service_request_id] = est;
                }
                setPendingEstimateByRequest(byRequest);
            }
            if (slotsRes.status === "fulfilled" && !slotsRes.value.error) {
                const byId: Record<string, { startTime: string; label: string }> = {};
                for (const slot of (slotsRes.value.data || []) as { id: string; start_time: string; label: string }[]) {
                    byId[slot.id] = { startTime: slot.start_time, label: slot.label };
                }
                setSlotInfoById(byId);
            }
        } catch (error) {
            console.error("Error fetching data:", error);
        } finally {
            setLoading(false);
        }
    };

    /** Customer self-service-cancel, only while received/diagnosing and >=24h before the slot. Never a direct
     * `.update()` on service_requests. */
    const confirmServiceCancel = async () => {
        if (!serviceCancelTarget?.id) return;
        setServiceCancelSubmitting(true);
        const { data, error } = await supabase.rpc("customer_cancel_service", {
            p_request_id: serviceCancelTarget.id,
            p_reason: serviceCancelReason.trim() || null,
        });
        setServiceCancelSubmitting(false);
        if (error) {
            toast.error(parseRpcError(error.message));
            return;
        }
        const resultStatus = (data as { status?: string } | null)?.status ?? "cancelled";
        setServiceRequests((prev) =>
            prev.map((r) =>
                r.id === serviceCancelTarget.id
                    ? { ...r, status: resultStatus as ServiceRequest["status"], cancel_reason: serviceCancelReason.trim() || null }
                    : r
            )
        );
        toast.success("Your service request has been cancelled.");
        setServiceCancelTarget(null);
    };

    const openRescheduleDialog = (req: ServiceRequest) => {
        setRescheduleDate(null);
        setRescheduleSlot(null);
        setRescheduleTarget(req);
    };

    const confirmReschedule = async () => {
        if (!rescheduleTarget?.id || !rescheduleDate || !rescheduleSlot) return;
        setRescheduleSubmitting(true);
        const dateIso = `${rescheduleDate.getFullYear()}-${String(rescheduleDate.getMonth() + 1).padStart(2, "0")}-${String(
            rescheduleDate.getDate()
        ).padStart(2, "0")}`;
        const { data, error } = await supabase.rpc("customer_reschedule_service", {
            p_request_id: rescheduleTarget.id,
            p_date: dateIso,
            p_slot_id: rescheduleSlot,
        });
        setRescheduleSubmitting(false);
        if (error) {
            toast.error(parseRpcError(error.message));
            return;
        }
        const result = data as { scheduled_date?: string; slot_id?: string } | null;
        setServiceRequests((prev) =>
            prev.map((r) =>
                r.id === rescheduleTarget.id
                    ? {
                          ...r,
                          scheduled_date: result?.scheduled_date ?? dateIso,
                          service_date: result?.scheduled_date ?? dateIso,
                          service_time_slot: result?.slot_id ?? rescheduleSlot,
                      }
                    : r
            )
        );
        toast.success("Your appointment has been rescheduled.");
        setRescheduleTarget(null);
    };

    const handleLogout = async () => {
        await signOut();
        navigate("/");
        toast.success("Logged out successfully");
    };

    /** Opens Razorpay for an unpaid online order. The order is marked paid server-side only (verify/status/webhook). */
    const handlePayNow = async (order: Order, e?: React.MouseEvent) => {
        e?.stopPropagation();
        if (!order.id || payingOrderId || payingRef.current) return;
        payingRef.current = true;
        setPayingOrderId(order.id);
        let outcome: Awaited<ReturnType<typeof payForOrder>>;
        try {
            outcome = await payForOrder(order.id);
        } finally {
            payingRef.current = false;
            setPayingOrderId(null);
        }
        if (outcome.status === "paid") {
            setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, payment_status: "paid" } : o)));
            toast.success("Payment received. Thank you!");
        } else if (outcome.status === "pending") {
            toast.info("We're confirming your payment. This page will show it as paid within a few minutes.");
        } else if (outcome.status === "timed_out") {
            toast.info("The payment window timed out. You can try again with Pay now.");
        } else if (outcome.status === "error") {
            toast.error(outcome.message);
        }
    };

    const openCancelDialog = (order: Order, e?: React.MouseEvent) => {
        e?.stopPropagation();
        setCancelReason("");
        setCancelTarget(order);
    };

    /** Customer self-cancel, only while `placed` (see canCustomerCancel). Never a direct `.update()` on orders. */
    const confirmCancelOrder = async () => {
        if (!cancelTarget?.id) return;
        setCancelSubmitting(true);
        const { data, error } = await supabase.rpc("customer_cancel_order", {
            p_order_id: cancelTarget.id,
            p_reason: cancelReason.trim() || null,
        });
        setCancelSubmitting(false);
        if (error) {
            toast.error(parseRpcError(error.message));
            return;
        }
        const resultStatus = (data as { order_status?: string } | null)?.order_status ?? "cancelled";
        setOrders((prev) =>
            prev.map((o) =>
                o.id === cancelTarget.id
                    ? { ...o, order_status: resultStatus as Order["order_status"], cancel_reason: cancelReason.trim() || null }
                    : o
            )
        );
        toast.success(
            cancelTarget.payment_status === "paid"
                ? "Your order has been cancelled. Our team will refund your online payment."
                : "Your order has been cancelled."
        );
        setCancelTarget(null);
    };

    if (authLoading || loading) {
        return <PageShell><div className="container mx-auto px-5 min-h-[60vh] flex items-center justify-center">Loading...</div></PageShell>;
    }

    return (
        <PageShell>
            <div className="container mx-auto px-5 md:px-8 space-section min-h-[70vh]">
                {/* Header */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-12">
                    <div>
                        <h1 className="text-3xl md:text-4xl font-heading font-bold mb-2">My Account</h1>
                        <div className="flex items-center gap-2 text-muted-foreground font-body">
                            <Mail className="w-4 h-4" />
                            <span>{user?.email}</span>
                        </div>
                    </div>
                    <div className="flex gap-3">
                        <Button variant="outline" onClick={() => navigate("/shop")}>Browse Shop</Button>
                        <Button variant="outline" onClick={handleLogout}>Log Out</Button>
                    </div>
                </div>

                {/* My Profile (Phase 8 Slice B) */}
                <div className="mb-14">
                    <h2 className="text-2xl font-heading font-bold flex items-center gap-2 mb-6">
                        <UserCircle className="w-5 h-5 text-primary" />
                        My Profile
                    </h2>
                    <div className="border border-gray-200 rounded-xl bg-white p-5 md:p-6 max-w-xl">
                        {profileLoading ? (
                            <div className="text-sm text-muted-foreground font-body flex items-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin" /> Loading your profile...
                            </div>
                        ) : (
                            <form onSubmit={handleSaveProfile} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label htmlFor="profile-full-name" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider font-heading block">
                                        Full Name
                                    </label>
                                    <Input
                                        id="profile-full-name"
                                        type="text"
                                        value={fullName}
                                        onChange={(e) => {
                                            setFullName(e.target.value);
                                            setProfileError(null);
                                        }}
                                        placeholder="Your full name"
                                        maxLength={100}
                                    />
                                    {profileError ? (
                                        <p className="text-xs text-red-600 font-body" role="alert">{profileError}</p>
                                    ) : (
                                        <p className="text-xs text-muted-foreground font-body">2-100 characters.</p>
                                    )}
                                </div>
                                <div className="flex items-center gap-3">
                                    <Button type="submit" disabled={profileSaving} size="sm">
                                        {profileSaving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                                        Save Changes
                                    </Button>
                                    {profileSavedAt && !profileSaving && !profileError && (
                                        <span className="text-xs text-green-600 font-body flex items-center gap-1">
                                            <CheckCircle2 className="w-3.5 h-3.5" /> Saved
                                        </span>
                                    )}
                                </div>
                            </form>
                        )}
                    </div>
                </div>

                {/* My Orders */}
                <div className="mb-14">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="text-2xl font-heading font-bold flex items-center gap-2">
                            <Package className="w-5 h-5 text-primary" />
                            My Orders
                            {visibleOrders.length > 0 && (
                                <span className="ml-2 bg-primary/10 text-primary text-sm font-semibold px-2.5 py-0.5 rounded-full">
                                    {visibleOrders.length}
                                </span>
                            )}
                        </h2>
                        {visibleOrders.length > 0 && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setOrdersHidden(!ordersHidden)}
                                className="font-heading font-semibold text-xs shadow-sm"
                            >
                                {ordersHidden ? "Show Orders" : "Hide Orders"}
                            </Button>
                        )}
                    </div>

                    {!ordersHidden && (
                        loading ? (
                            <div className="text-center py-10">Loading your orders...</div>
                        ) : visibleOrders.length === 0 ? (
                            <div className="text-center py-12 px-4 border border-gray-200 rounded-xl bg-white">
                                <Package className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                                <p className="text-muted-foreground font-body mb-4">You haven't placed any orders yet.</p>
                                <Button onClick={() => navigate("/shop")}>Start Shopping</Button>
                            </div>
                        ) : (
                            <div className="grid gap-4">
                                {visibleOrders.map((order) => {
                                    const isExpanded = expandedOrder === order.id;
                                    const itemsArr = Array.isArray(order.items) ? order.items : [];
                                    const date = order.created_at ? new Date(order.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
                                    return (
                                        <div key={order.id} className="border border-gray-200 rounded-xl bg-white overflow-hidden">
                                            {/* Order summary row */}
                                            <div
                                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5 cursor-pointer hover:bg-gray-50 transition-colors"
                                                onClick={() => setExpandedOrder(isExpanded ? null : (order.id ?? null))}
                                            >
                                                <div className="flex items-start gap-4">
                                                    <div className="flex flex-col">
                                                        <span className="text-xs text-muted-foreground font-body uppercase tracking-wider mb-0.5">Order</span>
                                                        <span className="font-heading font-bold text-sm truncate max-w-[140px]">
                                                            {order.order_number || `#${order.id?.slice(-8).toUpperCase()}`}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-xs text-muted-foreground font-body uppercase tracking-wider mb-0.5">Date</span>
                                                        <span className="font-heading font-semibold text-sm flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{date}</span>
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-xs text-muted-foreground font-body uppercase tracking-wider mb-0.5">Total</span>
                                                        <span className="font-heading font-bold text-sm">₹{order.total_amount?.toLocaleString("en-IN")}</span>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-3">
                                                    {(() => {
                                                        const statusInfo = getOrderStatusInfo(order.order_status);
                                                        return (
                                                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${statusInfo.className}`}>
                                                                {statusInfo.icon}
                                                                {statusInfo.label}
                                                            </span>
                                                        );
                                                    })()}
                                                    {canPayOrderOnline(order, onlinePayAvailable) && (
                                                        <Button
                                                            size="sm"
                                                            onClick={(e) => handlePayNow(order, e)}
                                                            disabled={payingOrderId !== null}
                                                            className="text-xs font-semibold gap-1.5"
                                                        >
                                                            {payingOrderId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                                                            Pay now
                                                        </Button>
                                                    )}
                                                    {canCustomerCancel(order.order_status) && (
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={(e) => openCancelDialog(order, e)}
                                                            className="text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                                                        >
                                                            Cancel Order
                                                        </Button>
                                                    )}
                                                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                                                </div>
                                            </div>

                                            {/* Expanded details */}
                                            {isExpanded && (
                                                <div className="border-t border-gray-200 px-5 py-4 bg-gray-50 space-y-4">
                                                    <div>
                                                        <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-2">Order Progress</span>
                                                        <OrderProgressTimeline order={order} />
                                                    </div>
                                                    <div className="grid sm:grid-cols-2 gap-3 text-sm">
                                                        <div>
                                                            <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-0.5 flex items-center gap-1">
                                                                {order.delivery_preference === "pickup" ? <Store className="w-3.5 h-3.5" /> : <Truck className="w-3.5 h-3.5" />}
                                                                {order.delivery_preference === "pickup" ? "Pickup Location" : "Delivery Address"}
                                                            </span>
                                                            <p className="font-body text-foreground">
                                                                {order.delivery_preference === "pickup"
                                                                    ? (order.delivery_address || "Pro Bikers store, Chennai")
                                                                    : order.delivery_address}
                                                            </p>
                                                        </div>
                                                        <div>
                                                            <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-0.5">Payment</span>
                                                            <p className="font-body text-foreground font-semibold">{paymentLabel(order)}</p>
                                                        </div>
                                                    </div>

                                                    {/* Dispatch info (Phase 7): courier/person and a tracking link, when set */}
                                                    {order.delivery_method && (
                                                        <div className="bg-white border border-gray-200 rounded-lg p-3 text-sm">
                                                            <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-1">
                                                                {order.delivery_method === "pickup" ? "Pickup" : "Dispatch"} Details
                                                            </span>
                                                            <div className="space-y-0.5 font-body text-foreground">
                                                                {order.courier_name && <p>Courier: {order.courier_name}</p>}
                                                                {order.tracking_number && <p>Tracking No.: {order.tracking_number}</p>}
                                                                {order.delivery_person && <p>Delivery person: {order.delivery_person}</p>}
                                                                {order.tracking_url && (
                                                                    <a
                                                                        href={order.tracking_url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                                                                    >
                                                                        Track your order <ExternalLink className="w-3 h-3" />
                                                                    </a>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                    <div>
                                                        <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-2">Items ({itemsArr.length})</span>
                                                        <div className="space-y-2">
                                                            {itemsArr.map((item: { id?: string | number; name?: string; brand?: string; image?: string; color?: string; size?: string; quantity?: number; price?: number }, idx: number) => (
                                                                <div key={idx} className="flex items-center gap-3 bg-white border border-gray-200 rounded-lg p-3">
                                                                    {item.image && (
                                                                        <img src={item.image} alt={item.name} className="w-12 h-12 object-contain rounded-md bg-white border border-gray-200 shrink-0" />
                                                                    )}
                                                                    <div className="flex-1 min-w-0">
                                                                        <p className="font-heading font-bold text-sm truncate">{item.name}</p>
                                                                        <p className="text-xs text-muted-foreground">{item.brand} · {item.color} · {item.size} · ×{item.quantity}</p>
                                                                    </div>
                                                                    {item.price && (
                                                                        <span className="text-sm font-semibold shrink-0">₹{((item.price ?? 0) * (item.quantity ?? 1)).toLocaleString("en-IN")}</span>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )
                    )}
                </div>

                {/* My Service Requests */}
                <div className="mb-14">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="text-2xl font-heading font-bold flex items-center gap-2">
                            <Wrench className="w-5 h-5 text-primary" />
                            My Service Requests
                            {serviceRequests.length > 0 && (
                                <span className="ml-2 bg-primary/10 text-primary text-sm font-semibold px-2.5 py-0.5 rounded-full font-body">
                                    {serviceRequests.length}
                                </span>
                            )}
                        </h2>
                        {serviceRequests.length > 0 && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setServicesHidden(!servicesHidden)}
                                className="font-heading font-semibold text-xs shadow-sm"
                            >
                                {servicesHidden ? "Show Services" : "Hide Services"}
                            </Button>
                        )}
                    </div>

                    {!servicesHidden && (
                        serviceRequests.length === 0 ? (
                            <div className="text-center py-12 px-4 border border-gray-200 rounded-xl bg-white shadow-sm">
                                <Wrench className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                                <p className="text-muted-foreground font-body mb-4">You haven't requested any services yet.</p>
                                <Button onClick={() => navigate("/servicing")}>Book a Service</Button>
                            </div>
        ) : (
                            <div className="grid gap-4">
                                {serviceRequests.map((req) => {
                                    const isDelivered = req.status === "delivered";
                                    const isDenied = req.status === "denied";
                                    const isCancelled = req.status === "cancelled";
                                    const status = normalizeServiceStatus(req.status);
                                    const statusLabel = req.status ? req.status.charAt(0).toUpperCase() + req.status.slice(1) : "Received";
                                    const pendingEstimate = req.id ? pendingEstimateByRequest[req.id] : undefined;
                                    const slotInfo = req.service_time_slot ? slotInfoById[req.service_time_slot] : undefined;
                                    const withinWindow = isAtLeast24hAway(Date.now(), req.scheduled_date, slotInfo?.startTime);
                                    const canCancelNow = canCustomerCancelService(status) && withinWindow;
                                    const canRescheduleNow = canCustomerRescheduleService(status) && withinWindow;
                                    const eligibleButTooLate =
                                        (canCustomerCancelService(status) || canCustomerRescheduleService(status)) && !withinWindow;

                                    return (
                                        <div key={req.id} className="border border-gray-200 rounded-xl bg-white p-5 hover:border-gray-300 transition-colors shadow-sm">
                                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                                <div className="space-y-1">
                                                    <h3 className="font-heading font-bold text-lg text-gray-900">{req.package_name}</h3>
                                                    <p className="text-xs text-muted-foreground font-body">
                                                        Bike: <span className="font-medium text-gray-700">{req.bike_brand || "N/A"} {req.bike_model || "N/A"}</span>
                                                    </p>
                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground font-body mt-2">
                                                        <span className="flex items-center gap-1">
                                                            <Calendar className="w-3.5 h-3.5" />
                                                            Scheduled: {req.service_date} ({slotInfo?.label || req.service_time_slot})
                                                        </span>
                                                        <span>
                                                            Total: ₹{Number(req.approved_estimate_total ?? req.total_price).toLocaleString("en-IN")}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-3">
                                                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                                                        isDelivered
                                                            ? "bg-green-100 text-green-700"
                                                            : isDenied
                                                            ? "bg-red-100 text-red-700"
                                                            : isCancelled
                                                            ? "bg-gray-100 text-gray-600"
                                                            : "bg-blue-100 text-blue-700"
                                                    }`}>
                                                        {isDelivered
                                                            ? <><CheckCircle2 className="w-3.5 h-3.5" /> Completed</>
                                                            : isDenied
                                                            ? <><XCircle className="w-3.5 h-3.5" /> Denied / Rejected</>
                                                            : isCancelled
                                                            ? <><XCircle className="w-3.5 h-3.5" /> Cancelled</>
                                                            : <><Clock className="w-3.5 h-3.5" /> {statusLabel}</>
                                                        }
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Pending estimate: shown through EstimateApproval, rewired to call customer_decide_estimate directly */}
                                            {pendingEstimate && (
                                                <div className="mt-6 border-t pt-6">
                                                    <EstimateApproval
                                                        estimate={pendingEstimate}
                                                        onDecided={(newStatus) => {
                                                            setServiceRequests((prev) =>
                                                                prev.map((r) =>
                                                                    r.id === req.id ? { ...r, status: newStatus as ServiceRequest["status"] } : r
                                                                )
                                                            );
                                                            if (req.id) {
                                                                setPendingEstimateByRequest((prev) => {
                                                                    const next = { ...prev };
                                                                    delete next[req.id!];
                                                                    return next;
                                                                });
                                                            }
                                                        }}
                                                    />
                                                </div>
                                            )}

                                            <div className="mt-6 border-t pt-6">
                                                <ServiceStatusTracker currentStage={status} />
                                            </div>

                                            {req.problem_description && (
                                                <div className="mt-4 bg-gray-50 rounded-lg p-3 border border-gray-100 text-sm text-gray-600 font-body">
                                                    <span className="font-semibold text-gray-700 block mb-1">Issue reported:</span>
                                                    "{req.problem_description}"
                                                </div>
                                            )}

                                            {isCancelled && req.cancel_reason && (
                                                <div className="mt-4 bg-gray-50 rounded-lg p-3 border border-gray-200 text-sm text-gray-600 font-body">
                                                    <span className="font-semibold text-gray-700 block mb-1">Cancellation reason:</span>
                                                    "{req.cancel_reason}"
                                                </div>
                                            )}

                                            {/* Cancel / Reschedule, or the 24h-rule explanation when a change is no longer allowed */}
                                            {(canCancelNow || canRescheduleNow) && (
                                                <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-center gap-2">
                                                    {canRescheduleNow && (
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => openRescheduleDialog(req)}
                                                            className="text-xs font-semibold"
                                                        >
                                                            <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
                                                            Reschedule
                                                        </Button>
                                                    )}
                                                    {canCancelNow && (
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => {
                                                                setServiceCancelReason("");
                                                                setServiceCancelTarget(req);
                                                            }}
                                                            className="text-xs font-semibold text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                                                        >
                                                            Cancel Request
                                                        </Button>
                                                    )}
                                                </div>
                                            )}
                                            {eligibleButTooLate && (
                                                <p className="mt-4 pt-4 border-t border-gray-100 text-xs text-muted-foreground font-body">
                                                    {parseRpcError("too_late_to_change")}
                                                </p>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )
                    )}
                </div>

                {/* My Enquiries */}
                <div>
                    <h2 className="text-2xl font-heading font-bold mb-6 flex items-center gap-2">
                        <ShoppingBag className="w-5 h-5 text-primary" />
                        My Enquiries
                    </h2>

                    {loading ? (
                        <div className="text-center py-10">Loading your enquiries...</div>
                    ) : enquiries.length === 0 ? (
                        <div className="text-center py-12 px-4 border border-gray-200 rounded-xl bg-white">
                            <p className="text-muted-foreground font-body mb-4">You haven't made any enquiries yet.</p>
                            <Button onClick={() => navigate("/shop")}>Browse Shop</Button>
                        </div>
                    ) : (
                        <div className="grid gap-4">
                            {enquiries.map((enq) => (
                                <div key={enq.id} className="p-6 border border-gray-200 rounded-xl bg-white hover:border-gray-300 transition-colors">
                                    <div className="flex flex-col md:flex-row justify-between gap-4 mb-4">
                                        <h3 className="font-heading font-bold text-lg">{enq.subject || "General Enquiry"}</h3>
                                        <div className="flex items-center gap-2 text-sm text-muted-foreground pt-1">
                                            <Calendar className="w-4 h-4" />
                                            {new Date(enq.created_at || "").toLocaleDateString()}
                                        </div>
                                    </div>
                                    <p className="text-muted-foreground font-body text-sm line-clamp-3 bg-gray-50 p-4 rounded-lg">
                                        {enq.message}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Cancel order dialog */}
            <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && setCancelTarget(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Cancel this order?</DialogTitle>
                        <DialogDescription>
                            {cancelTarget
                                ? `Cancelling ${cancelTarget.order_number || `#${cancelTarget.id?.slice(-8).toUpperCase()}`} cannot be undone. You can only cancel an order while it's still "Order Placed".`
                                : ""}
                        </DialogDescription>
                    </DialogHeader>
                    <Textarea
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Reason for cancelling (optional)"
                        rows={3}
                    />
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelSubmitting}>
                            Keep Order
                        </Button>
                        <Button variant="destructive" onClick={confirmCancelOrder} disabled={cancelSubmitting}>
                            {cancelSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                            Confirm Cancellation
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Cancel service request dialog */}
            <Dialog open={!!serviceCancelTarget} onOpenChange={(open) => !open && setServiceCancelTarget(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Cancel this service request?</DialogTitle>
                        <DialogDescription>
                            {serviceCancelTarget
                                ? `Cancelling your ${serviceCancelTarget.package_name} appointment cannot be undone. Changes are only allowed until 24 hours before your slot.`
                                : ""}
                        </DialogDescription>
                    </DialogHeader>
                    <Textarea
                        value={serviceCancelReason}
                        onChange={(e) => setServiceCancelReason(e.target.value)}
                        placeholder="Reason for cancelling (optional)"
                        rows={3}
                    />
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setServiceCancelTarget(null)} disabled={serviceCancelSubmitting}>
                            Keep Appointment
                        </Button>
                        <Button variant="destructive" onClick={confirmServiceCancel} disabled={serviceCancelSubmitting}>
                            {serviceCancelSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                            Confirm Cancellation
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Reschedule service request dialog: reuses BookingCalendar + TimeSlotSelector (get_slot_availability) */}
            <Dialog open={!!rescheduleTarget} onOpenChange={(open) => !open && setRescheduleTarget(null)}>
                <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Reschedule your appointment</DialogTitle>
                        <DialogDescription>
                            {rescheduleTarget
                                ? `Choose a new date and time for your ${rescheduleTarget.package_name} appointment.`
                                : ""}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 md:grid-cols-2">
                        <BookingCalendar selectedDate={rescheduleDate} onDateSelect={(d) => { setRescheduleDate(d); setRescheduleSlot(null); }} />
                        <TimeSlotSelector
                            selectedSlot={rescheduleSlot}
                            onSlotSelect={setRescheduleSlot}
                            dateIso={
                                rescheduleDate
                                    ? `${rescheduleDate.getFullYear()}-${String(rescheduleDate.getMonth() + 1).padStart(2, "0")}-${String(
                                          rescheduleDate.getDate()
                                      ).padStart(2, "0")}`
                                    : null
                            }
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRescheduleTarget(null)} disabled={rescheduleSubmitting}>
                            Cancel
                        </Button>
                        <Button onClick={confirmReschedule} disabled={rescheduleSubmitting || !rescheduleDate || !rescheduleSlot}>
                            {rescheduleSubmitting && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                            Confirm Reschedule
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </PageShell>
    );
};

export default UserDashboard;
