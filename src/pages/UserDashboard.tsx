import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { supabase, Enquiry, Order, ServiceRequest } from "@/lib/supabase";
import { toast } from "sonner";
import { ShoppingBag, Calendar, Mail, Package, ChevronDown, ChevronUp, Truck, CheckCircle2, Wrench, Clock, XCircle } from "lucide-react";
import { ServiceStatusTracker } from "@/components/services";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const getOrderStatusInfo = (status?: string) => {
    switch (status) {
        case "delivered":
            return {
                label: "Delivered",
                className: "bg-green-100 text-green-700",
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
            };
        case "out for delivery":
            return {
                label: "Out For Delivery",
                className: "bg-amber-100 text-amber-700",
                icon: <Truck className="w-3.5 h-3.5" />,
            };
        case "ready for dispatch":
            return {
                label: "Ready for Dispatch",
                className: "bg-purple-100 text-purple-700",
                icon: <Package className="w-3.5 h-3.5" />,
            };
        case "order placed":
        case "to_be_delivered":
        default:
            return {
                label: "Order Placed",
                className: "bg-blue-100 text-blue-700",
                icon: <ShoppingBag className="w-3.5 h-3.5" />,
            };
    }
};

const UserDashboard = () => {
    const { user, loading: authLoading, signOut } = useAuth();
    const navigate = useNavigate();
    const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
    const [orders, setOrders] = useState<Order[]>([]);
    const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
    const [ordersHidden, setOrdersHidden] = useState(false);
    const [servicesHidden, setServicesHidden] = useState(false);

    useEffect(() => {
        if (!authLoading && !user) {
            navigate("/auth");
        } else if (user) {
            fetchData(user.email!, user.id);
        }
    }, [user, authLoading, navigate]);

    const fetchData = async (email: string, userId: string) => {
        try {
            const [enquiryRes, orderRes, servicesRes] = await Promise.allSettled([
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
            ]);

            if (enquiryRes.status === "fulfilled" && !enquiryRes.value.error) {
                setEnquiries(enquiryRes.value.data || []);
            }
            if (orderRes.status === "fulfilled" && !orderRes.value.error) {
                setOrders(orderRes.value.data || []);
            }
            if (servicesRes.status === "fulfilled" && !servicesRes.value.error) {
                setServiceRequests(servicesRes.value.data || []);
            }
        } catch (error) {
            console.error("Error fetching data:", error);
        } finally {
            setLoading(false);
        }
    };

    const handleLogout = async () => {
        await signOut();
        navigate("/");
        toast.success("Logged out successfully");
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

                {/* My Orders */}
                <div className="mb-14">
                    <div className="flex justify-between items-center mb-6">
                        <h2 className="text-2xl font-heading font-bold flex items-center gap-2">
                            <Package className="w-5 h-5 text-primary" />
                            My Orders
                            {orders.length > 0 && (
                                <span className="ml-2 bg-primary/10 text-primary text-sm font-semibold px-2.5 py-0.5 rounded-full">
                                    {orders.length}
                                </span>
                            )}
                        </h2>
                        {orders.length > 0 && (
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
                        ) : orders.length === 0 ? (
                            <div className="text-center py-12 px-4 border border-gray-200 rounded-xl bg-white">
                                <Package className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                                <p className="text-muted-foreground font-body mb-4">You haven't placed any orders yet.</p>
                                <Button onClick={() => navigate("/shop")}>Start Shopping</Button>
                            </div>
                        ) : (
                            <div className="grid gap-4">
                                {orders.map((order) => {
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
                                                <div className="flex items-center gap-3">
                                                    {(() => {
                                                        const statusInfo = getOrderStatusInfo(order.order_status);
                                                        return (
                                                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${statusInfo.className}`}>
                                                                {statusInfo.icon}
                                                                {statusInfo.label}
                                                            </span>
                                                        );
                                                    })()}
                                                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                                                </div>
                                            </div>

                                            {/* Expanded details */}
                                            {isExpanded && (
                                                <div className="border-t border-gray-200 px-5 py-4 bg-gray-50 space-y-4">
                                                    <div className="grid sm:grid-cols-2 gap-3 text-sm">
                                                        <div>
                                                            <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-0.5">Delivery Address</span>
                                                            <p className="font-body text-foreground">{order.delivery_address}</p>
                                                        </div>
                                                        <div>
                                                            <span className="text-xs text-muted-foreground uppercase tracking-wider font-heading block mb-0.5">Payment</span>
                                                            <p className="font-body text-foreground uppercase font-semibold">{order.payment_method}</p>
                                                        </div>
                                                    </div>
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
                                    const date = req.created_at ? new Date(req.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
                                    const isDelivered = req.status === "delivered";
                                    const isDenied = req.status === "denied";
                                    const statusLabel = req.status ? req.status.charAt(0).toUpperCase() + req.status.slice(1) : "Received";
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
                                                            Scheduled: {req.service_date} ({req.service_time_slot})
                                                        </span>
                                                        <span>Total: ₹{Number(req.total_price).toLocaleString("en-IN")}</span>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-3">
                                                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full ${
                                                        isDelivered
                                                            ? "bg-green-100 text-green-700"
                                                            : isDenied
                                                            ? "bg-red-100 text-red-700"
                                                            : "bg-blue-100 text-blue-700"
                                                    }`}>
                                                        {isDelivered
                                                            ? <><CheckCircle2 className="w-3.5 h-3.5" /> Completed</>
                                                            : isDenied
                                                            ? <><XCircle className="w-3.5 h-3.5" /> Denied / Rejected</>
                                                            : <><Clock className="w-3.5 h-3.5" /> {statusLabel}</>
                                                        }
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="mt-6 border-t pt-6">
                                                <ServiceStatusTracker currentStage={req.status || "received"} />
                                            </div>

                                            {req.problem_description && (
                                                <div className="mt-4 bg-gray-50 rounded-lg p-3 border border-gray-100 text-sm text-gray-600 font-body">
                                                    <span className="font-semibold text-gray-700 block mb-1">Issue reported:</span>
                                                    "{req.problem_description}"
                                                </div>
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
        </PageShell>
    );
};

export default UserDashboard;
