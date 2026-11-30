import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import type { CartItem } from "@/contexts/CartContext";
import {
  buildOrderPayload,
  checkoutAttemptKey,
  clearCheckoutAttempt,
  hasBlockingIssues as cartHasBlockingIssues,
  isDefinitiveRpcRejection,
  parseRpcError,
} from "@/lib/cart";
import { CHECKOUT_REDIRECT, rememberCheckoutReturn } from "@/lib/checkoutReturn";
import { getOnlinePaymentsStatus, payForOrder, type OnlinePaymentsStatus, type PaymentOutcome } from "@/lib/razorpay";
import { useLocation, useNavigate } from "react-router-dom";
import { STORE } from "@/lib/storeInfo";
import { playSuccessChime } from "@/lib/sound";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { X, Loader2, Truck, CreditCard, Clock, MapPin, Phone, User, CheckCircle2, ShoppingBag, AlertTriangle, RefreshCw, Store, Mail, ShieldCheck } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

interface Props {
  open: boolean;
  onClose: () => void;
  onBackToCart?: () => void;
}

type PaymentMethod = "cod" | "razorpay";
type DeliveryPreference = "delivery" | "pickup";

/** Pickup location text, centralised in STORE (src/lib/storeInfo.ts) so the owner edits one file. */
const STORE_PICKUP_ADDRESS = `${STORE.addressLine}, ${STORE.city}`;

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

// RPC error codes that mean "the cart changed since it was shown" — re-run revalidation so the customer sees
// the current state instead of retrying blindly against stale data.
const REVALIDATE_ON_CODES = new Set([
  "price_changed",
  "insufficient_stock",
  "invalid_variant",
  "product_unavailable",
  "variant_required",
]);

const CheckoutModal = ({ open, onClose, onBackToCart }: Props) => {
  const { items, clearCart, revalidate, revalidating } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [deliveryPreference, setDeliveryPreference] = useState<DeliveryPreference>("delivery");
  const [payment, setPayment] = useState<PaymentMethod>("cod");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  // Online payment (Razorpay): the order is created first (create_order reserves stock and fixes the total),
  // then paid. Phase 12: it only counts as placed once paid, so the cart and the checkout attempt key are kept until
  // then (a retry reuses the same unpaid order instead of creating a second one).
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [placedTotal, setPlacedTotal] = useState(0);
  const [paying, setPaying] = useState(false);
  const [paymentResult, setPaymentResult] = useState<PaymentOutcome["status"] | null>(null);
  const payingRef = useRef(false);
  // U4 (a11y): the payment result is announced (role=status) and focus moves to its heading when it changes.
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  // Phase 10/004: "Pay Online" is offered only when the server says this user may pay online (off by default;
  // admins/testers only in test mode). create_order enforces the same rule, so this is presentation only.
  const [onlinePay, setOnlinePay] = useState<OnlinePaymentsStatus>({ available: false, mode: "off" });

  useEffect(() => {
    if (user?.email) setEmail(user.email);
  }, [user]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void getOnlinePaymentsStatus().then((s) => {
      if (!cancelled) setOnlinePay(s);
    });
    return () => {
      cancelled = true;
    };
  }, [open, user?.id]);

  useEffect(() => {
    if (!onlinePay.available && payment === "razorpay" && !success) setPayment("cod");
  }, [onlinePay.available, payment, success]);

  // Every checkout attempt gets one idempotency key (checkoutAttemptKey, src/lib/cart.ts). It is kept in
  // sessionStorage and reused for the same cart / payment method / account / phone for 30 minutes, so a retry, a double
  // click or a refresh after a lost response can never create two orders (U3).
  useEffect(() => {
    if (open) {
      void revalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Lock body scroll and listen for Escape key to close modal
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  // Same rule as the cart drawer: a price change is informational and must not block the order.
  const hasBlockingIssues = cartHasBlockingIssues(items);

  const reset = () => {
    setName("");
    setEmail(user?.email || "");
    setPhone("");
    setAddress("");
    setHoneypot("");
    setDeliveryPreference("delivery");
    setPayment("cod");
    setSuccess(false);
    setOrderNumber(null);
    setPlacedOrderId(null);
    setPlacedTotal(0);
    setPaying(false);
    setPaymentResult(null);
  };

  // U4: when the payment step or its result changes, move focus to the new heading so screen readers and keyboard users
  // land on it (the Razorpay window otherwise leaves focus on <body>).
  useEffect(() => {
    if (!success) return;
    const id = window.requestAnimationFrame(() => resultHeadingRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [success, payment, paying, paymentResult]);

  const startPayment = async (orderId: string) => {
    setPaying(true);
    payingRef.current = true;
    const outcome = await payForOrder(orderId);
    payingRef.current = false;
    setPaying(false);
    setPaymentResult(outcome.status);
    if (outcome.status === "paid" && outcome.orderNumber) setOrderNumber(outcome.orderNumber);
    // Phase 12: the order is placed only once the payment went through ("pending" = the bank is still confirming money
    // that already moved). Cancelled / timed-out payments keep the cart and the attempt key, so trying again reuses
    // this same unpaid order. An error (e.g. the unpaid order can no longer be paid) drops the key so the next attempt
    // starts a fresh order.
    if (outcome.status === "paid" || outcome.status === "pending") {
      clearCheckoutAttempt();
      clearCart();
      playSuccessChime();
    } else if (outcome.status === "error") {
      clearCheckoutAttempt();
      toast.error(outcome.message);
    }
  };

  const handleClose = () => {
    // The Razorpay window sits on top while paying; never reset the modal underneath it (the Escape listener
    // holds a stale closure, hence the ref).
    if (payingRef.current) return;
    reset();
    onClose();
  };

  const goToLogin = () => {
    rememberCheckoutReturn(location.pathname + location.search);
    handleClose();
    navigate(`/auth?redirect=${CHECKOUT_REDIRECT}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return; // checkout requires login; the form isn't even rendered for guests
    if (items.length === 0) return;

    // Honeypot anti-bot check: silent rejection for automated bot submissions
    if (honeypot) {
      setSubmitting(true);
      setTimeout(() => {
        setSubmitting(false);
        toast.error("Submission rejected.");
      }, 400);
      return;
    }

    const trimmedName = name.trim();
    const trimmedPhone = phone.trim().replace(/\D/g, "");
    const trimmedEmail = email.trim();
    const trimmedAddress = address.trim();

    // Required fields: name, phone, email, and address (for delivery)
    if (!trimmedName || !trimmedPhone || !trimmedEmail || (deliveryPreference === "delivery" && !trimmedAddress)) {
      toast.error("Please fill all required fields.");
      return;
    }
    if (trimmedPhone.length < 10) {
      toast.error("Please enter a valid 10-digit phone number.");
      return;
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }
    if (hasBlockingIssues) {
      toast.error("Please resolve the issues shown below before placing your order.");
      return;
    }

    // Persisted BEFORE create_order is sent (U3).
    const key = checkoutAttemptKey({ items, paymentMethod: payment, userId: user?.id, phone: trimmedPhone });

    setSubmitting(true);
    try {
      const p_items = buildOrderPayload(items);
      const p_customer = {
        name: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone,
        address: trimmedAddress,
        delivery_preference: deliveryPreference,
      };

      const { data, error } = await supabase.rpc("create_order", {
        p_items,
        p_customer,
        p_payment_method: payment,
        p_idempotency_key: key,
        p_expected_total: total,
      });

      if (error) {
        // A definitive refusal (the database answered with a SQLSTATE) created nothing: start a new attempt next time.
        // A network error / timeout / 5xx keeps the key: the order may exist, and the retry must replay it.
        if (isDefinitiveRpcRejection(error)) clearCheckoutAttempt();
        toast.error(parseRpcError(error.message));
        const code = (error.message || "").split(":")[0];
        if (REVALIDATE_ON_CODES.has(code)) {
          await revalidate();
        }
        return;
      }

      const placed = data as { order_id?: string; order_number?: string } | null;
      setOrderNumber(placed?.order_number ?? null);
      if (payment === "razorpay" && placed?.order_id) {
        // Not placed yet: the cart and the attempt key are cleared only once the payment succeeds (startPayment).
        setPlacedOrderId(placed.order_id);
        setPlacedTotal(total);
        setSuccess(true);
        await startPayment(placed.order_id);
      } else {
        clearCheckoutAttempt();
        setSuccess(true);
        clearCart();
        playSuccessChime();
      }
    } catch {
      toast.error("Failed to place order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 sm:p-6 overflow-y-auto"
          onClick={handleClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 20 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden my-auto"
          >
            {/* Header: Always pinned at the top, never scrolls away */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-white shrink-0">
              <h2 id="checkout-modal-title" className="text-lg font-bold text-gray-900">
                {!success ? "Checkout" : payment === "razorpay" && paymentResult !== "paid" ? "Payment" : "Order Placed!"}
              </h2>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close checkout"
                className="p-1 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto flex-1 overscroll-contain">
              {/* Success State */}
              {success && payment === "razorpay" && paymentResult !== "paid" ? (
                <div role="status" aria-live="polite" className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  {paying ? (
                    <>
                      <Loader2 className="w-10 h-10 text-gray-400 animate-spin mb-4" />
                      <h3 ref={resultHeadingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 mb-2 outline-none">Complete your payment</h3>
                      <p className="text-gray-500 text-sm">Finish paying in the Razorpay window.</p>
                    </>
                  ) : paymentResult === "pending" ? (
                    <>
                      <div className="w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center mb-4">
                        <Clock className="w-9 h-9 text-amber-600" />
                      </div>
                      <h3 ref={resultHeadingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 mb-2 outline-none">Payment processing</h3>
                      <p className="text-gray-500 text-sm mb-1">
                        We're confirming your payment with the bank. Your order will show as paid in My Orders within a few minutes.
                      </p>
                      {orderNumber && (
                        <p className="text-gray-700 text-sm font-semibold mb-6">
                          Order Number: <span className="font-mono">{orderNumber}</span>
                        </p>
                      )}
                      <Button onClick={handleClose} className="w-full">Back to Shopping</Button>
                    </>
                  ) : (
                    <>
                      <div className="w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center mb-4">
                        <AlertTriangle className="w-9 h-9 text-amber-600" />
                      </div>
                      <h3 ref={resultHeadingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 mb-2 outline-none">Payment not completed</h3>
                      <p className="text-gray-500 text-sm mb-1">
                        {paymentResult === "timed_out" ? "The payment window timed out. " : null}
                        We haven't received your payment, so your order has not been placed.
                      </p>
                      <p className="text-gray-400 text-xs mb-6">
                        Your cart is saved. Try the payment again, or go back and choose Cash on Delivery.
                      </p>
                      <div className="w-full space-y-2">
                        <Button onClick={() => placedOrderId && startPayment(placedOrderId)} disabled={!placedOrderId} className="w-full gap-2">
                          <CreditCard className="w-4 h-4" /> Try again · Pay ₹{placedTotal.toLocaleString()}
                        </Button>
                        <Button variant="ghost" onClick={handleClose} className="w-full text-gray-600 hover:text-gray-900">
                          Back to cart
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ) : success ? (
                <div role="status" aria-live="polite" className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mb-4">
                    <CheckCircle2 className="w-9 h-9 text-green-600" />
                  </div>
                  <h3 ref={resultHeadingRef} tabIndex={-1} className="text-xl font-bold text-gray-900 mb-2 outline-none">Thank you, {name}!</h3>
                  <p className="text-gray-500 text-sm mb-1">
                    {payment === "razorpay" ? "Payment received. Your order has been placed." : "Your order has been placed successfully."}
                  </p>
                  {orderNumber && (
                    <p className="text-gray-700 text-sm font-semibold mb-1">
                      Order Number: <span className="font-mono">{orderNumber}</span>
                    </p>
                  )}
                  <p className="text-gray-400 text-xs mb-6">
                    Payment: <span className="font-semibold text-gray-600">{payment === "razorpay" ? `Paid online · ₹${placedTotal.toLocaleString()}` : "Cash on Delivery"}</span>
                  </p>
                  <a
                    href={STORE.whatsappUrl(
                      `Hi Pro-Bikers, I just placed order ${orderNumber ? `#${orderNumber}` : ""} (Total: ₹${placedTotal.toLocaleString()}). I have a query / delivery note:`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full mb-3 block"
                  >
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full flex items-center justify-center gap-2 border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-semibold"
                    >
                      <svg className="w-4 h-4 fill-current text-[#25D366]" viewBox="0 0 24 24">
                        <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                      </svg>
                      Chat on WhatsApp about this Order
                    </Button>
                  </a>
                  <Button onClick={handleClose} className="w-full">Back to Shopping</Button>
                </div>
              ) : !user ? (
                <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                  <p className="text-gray-700 text-sm mb-6">Please log in or sign up to place your order.</p>
                  <div className="w-full space-y-2">
                    <Button onClick={goToLogin} className="w-full">Log in or sign up</Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={handleClose}
                      className="w-full text-gray-600 hover:text-gray-900"
                    >
                      Cancel & Return to Store
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="px-6 py-5 space-y-5">
                {/* Order Summary */}
                <div className="bg-gray-50 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5" /> Order Summary
                    </p>
                    {revalidating && (
                      <span className="text-[11px] text-gray-400 flex items-center gap-1">
                        <RefreshCw className="w-3 h-3 animate-spin" /> Checking availability...
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {items.map((item: CartItem) => (
                      <div key={item.lineId} className="flex items-start gap-3">
                        <img
                          src={item.image}
                          alt={item.name}
                          className="w-10 h-10 rounded-lg object-cover border border-gray-200 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-800 truncate">{item.name}</p>
                          <p className="text-xs text-gray-500">{item.color} · {item.size} · ×{item.quantity}</p>
                          {item.issues && (
                            <p className="text-xs text-red-600 font-semibold flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3" /> {item.issues.message}
                            </p>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-gray-900 shrink-0">
                          ₹{(item.price * item.quantity).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 pt-3 border-t border-gray-200 flex justify-between">
                    <span className="font-semibold text-gray-900">Total</span>
                    <span className="font-bold text-gray-900 text-lg">₹{total.toLocaleString()}</span>
                  </div>
                </div>

                {/* Delivery / Pickup */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2 uppercase tracking-wide">Delivery Method</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setDeliveryPreference("delivery")}
                      className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all ${
                        deliveryPreference === "delivery"
                          ? "border-gray-900 bg-gray-900 text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                      }`}
                    >
                      <Truck className="w-6 h-6" />
                      <span className="text-sm font-semibold">Home Delivery</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeliveryPreference("pickup")}
                      className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all ${
                        deliveryPreference === "pickup"
                          ? "border-gray-900 bg-gray-900 text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                      }`}
                    >
                      <Store className="w-6 h-6" />
                      <span className="text-sm font-semibold">Store Pickup</span>
                    </button>
                  </div>

                  {deliveryPreference === "pickup" && (
                    <div className="mt-3 bg-gray-50 border border-gray-200 rounded-xl p-4 flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-gray-500 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-gray-700">Collect your order from</p>
                        <p className="text-sm text-gray-600">{STORE_PICKUP_ADDRESS}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Honeypot anti-bot trap: invisible to legitimate users */}
                <input
                  type="text"
                  name="preferred_contact_extra"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  className="absolute opacity-0 pointer-events-none -z-10 h-0 w-0 overflow-hidden"
                  aria-hidden="true"
                />

                {/* Contact Info */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5" /> Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-500"
                      placeholder="Your full name"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5" /> Phone Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-500"
                      placeholder="10-digit mobile number"
                      maxLength={10}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5" /> Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-500"
                      placeholder="your@email.com"
                    />
                    <p className="text-[11px] text-gray-500 mt-1 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Order receipt & live delivery tracking will be sent to this email.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> Delivery Address {deliveryPreference === "delivery" ? "*" : "(optional)"}
                    </label>
                    <textarea
                      required={deliveryPreference === "delivery"}
                      rows={3}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-gray-500 resize-none"
                      placeholder={deliveryPreference === "pickup" ? "Optional for store pickup..." : "Full delivery address..."}
                    />
                  </div>
                </div>

                {/* Payment Method */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2 uppercase tracking-wide">Payment Method</label>
                  <div className={`grid gap-3 ${onlinePay.available ? "grid-cols-2" : "grid-cols-1"}`}>
                    <button
                      type="button"
                      onClick={() => setPayment("cod")}
                      aria-pressed={payment === "cod"}
                      className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all ${
                        payment === "cod"
                          ? "border-gray-900 bg-gray-900 text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                      }`}
                    >
                      <Truck className="w-6 h-6" />
                      <span className="text-sm font-semibold">Cash on Delivery</span>
                    </button>

                    {onlinePay.available && (
                    <button
                      type="button"
                      onClick={() => setPayment("razorpay")}
                      aria-pressed={payment === "razorpay"}
                      className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all ${
                        payment === "razorpay"
                          ? "border-gray-900 bg-gray-900 text-white"
                          : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                      }`}
                    >
                      <CreditCard className="w-6 h-6" />
                      <span className="text-sm font-semibold">Pay Online</span>
                      <span className={`text-[11px] leading-tight ${payment === "razorpay" ? "text-gray-300" : "text-gray-500"}`}>UPI · Cards · Netbanking</span>
                    </button>
                    )}
                  </div>

                  {onlinePay.unavailable && (
                    <p role="status" className="mt-3 flex items-start gap-2 bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-600">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-px" />
                      <span>Online payment is temporarily unavailable. You can still order with Cash on Delivery.</span>
                    </p>
                  )}
                  {payment === "razorpay" && (
                    <p className="mt-3 flex items-start gap-2 bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-600">
                      <ShieldCheck className="w-4 h-4 text-green-600 shrink-0 mt-px" />
                      <span>Secure payment by Razorpay. The payment window opens as soon as you place the order.</span>
                    </p>
                  )}
                  {payment === "razorpay" && onlinePay.mode === "test" && (
                    <p role="note" className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-px" />
                      <span>
                        <strong>Test mode:</strong> no real money is charged. Use a Razorpay test card or the UPI id <span className="font-mono">success@razorpay</span>.
                      </span>
                    </p>
                  )}
                </div>

                  <div className="space-y-2 pt-2">
                    <Button
                      type="submit"
                      disabled={submitting || items.length === 0 || hasBlockingIssues || revalidating}
                      className="w-full gap-2 h-12 text-base font-semibold"
                    >
                      {submitting ? (
                        <><Loader2 className="w-5 h-5 animate-spin" /> {payment === "razorpay" ? "Opening payment..." : "Placing Order..."}</>
                      ) : hasBlockingIssues ? (
                        "Resolve Cart Issues to Continue"
                      ) : (
                        <>{payment === "razorpay" ? "Place Order & Pay" : "Place Order"} · ₹{total.toLocaleString()}</>
                      )}
                    </Button>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1 pb-2">
                      {onBackToCart && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            reset();
                            onBackToCart();
                          }}
                          className="w-full sm:flex-1 text-sm font-medium h-10"
                        >
                          Back to Cart
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={handleClose}
                        className="w-full sm:flex-1 text-sm font-medium text-gray-600 hover:text-gray-900 h-10"
                      >
                        Cancel & Keep Shopping
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default CheckoutModal;
