/**
 * Pure order status / payment status logic for Phase 3 (see docs/orchestration/phase-03-contract.md, "Status
 * model" and "Frontend (Agent3)"), extended in Phase 7 (see docs/orchestration/phase-04-06-07-contract.md,
 * "Phase 7") with the 3 delivery/pickup statuses and method-aware admin transitions. No Supabase calls, no
 * React — fully unit-tested in src/test/orderStatus.test.ts.
 */

/** The 10 canonical order statuses: Phase 3's 7, plus Phase 7's `ready_for_pickup`, `delivery_failed` and `returned`. */
export const ORDER_STATUSES = [
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "out_for_delivery",
  "ready_for_pickup",
  "delivery_failed",
  "delivered",
  "cancelled",
  "returned",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Customer-friendly labels for the 10 statuses. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  placed: "Order Placed",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for Delivery",
  ready_for_pickup: "Ready for Pickup",
  delivery_failed: "Delivery Failed",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

const ORDER_STATUS_SET: ReadonlySet<string> = new Set(ORDER_STATUSES);

/**
 * Legacy `order_status` strings written before the Phase 3 migration, mapped onto the 7-value model (contract
 * "Status model" -> "Legacy value mapping"). NULL/undefined is handled separately in `normalizeOrderStatus`.
 */
const LEGACY_STATUS_MAP: Record<string, OrderStatus> = {
  "order placed": "placed",
  to_be_delivered: "placed",
  "ready for dispatch": "packed",
  "out for delivery": "out_for_delivery",
  delivered: "delivered",
};

/**
 * Normalizes any stored `order_status` — a current canonical value, a legacy string, or null/undefined — to one
 * of the 7 canonical values, so old rows display correctly both before and after the Phase 3 migration is applied.
 * An unrecognised value falls back to `placed` (the same fallback the migration itself uses for NULL).
 */
export function normalizeOrderStatus(raw: string | null | undefined): OrderStatus {
  if (!raw) return "placed";
  if (ORDER_STATUS_SET.has(raw)) return raw as OrderStatus;
  return LEGACY_STATUS_MAP[raw] ?? "placed";
}

/** Admin-allowed next statuses, per the Phase 7 "Order statuses" table. Cancellation is included here. */
const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["shipped", "out_for_delivery", "ready_for_pickup", "cancelled"],
  shipped: ["out_for_delivery", "delivered", "delivery_failed"],
  out_for_delivery: ["delivered", "delivery_failed"],
  ready_for_pickup: ["delivered", "cancelled"],
  delivery_failed: ["out_for_delivery", "shipped", "cancelled"],
  delivered: ["returned"],
  cancelled: [],
  returned: [],
};

/** The delivery-related fields `allowedAdminTransitions`/`dispatchBlockReason` read off an order. A subset of
 * `Order` (src/lib/supabase.ts) kept narrow and structural so callers can pass a plain object in tests. */
export interface OrderDeliveryInfo {
  delivery_preference?: string | null;
  delivery_method?: string | null;
  courier_name?: string | null;
  tracking_number?: string | null;
}

/**
 * The statuses an admin may move `status` into next (normalizing legacy values first). Empty when terminal.
 *
 * Method-aware (Phase 7): when `order` is given and the current (normalized) status is `packed`, the result is
 * filtered by the order's `delivery_preference` — `ready_for_pickup` is only offered for a pickup order, and
 * `shipped`/`out_for_delivery` only for a delivery order — because offering the other path's option makes no
 * sense for that order regardless of whether its dispatch details are filled in yet. Omitting `order` (or
 * calling from a status other than `packed`) returns every state-machine-allowed next status, unfiltered —
 * this keeps every pre-Phase-7 call site and test passing unchanged.
 */
export function allowedAdminTransitions(status: string | null | undefined, order?: OrderDeliveryInfo): OrderStatus[] {
  const normalized = normalizeOrderStatus(status);
  const base = ADMIN_TRANSITIONS[normalized];
  if (normalized !== "packed" || !order) return base;
  const isPickup = order.delivery_preference === "pickup";
  return base.filter((s) => {
    if (s === "ready_for_pickup") return isPickup;
    if (s === "shipped" || s === "out_for_delivery") return !isPickup;
    return true; // cancelled
  });
}

/**
 * Explains why the button for a still-offered `nextStatus` (one `allowedAdminTransitions` already returned)
 * should be disabled right now, because the Phase 7 status table's dispatch condition for that transition is
 * not yet satisfied (contract: "a disabled button explains why"). Returns `null` when there is no condition
 * for this transition, or it is already met — i.e. the button should be enabled.
 */
export function dispatchBlockReason(
  status: string | null | undefined,
  nextStatus: OrderStatus,
  order: OrderDeliveryInfo
): string | null {
  if (normalizeOrderStatus(status) !== "packed") return null;
  if (nextStatus === "shipped") {
    if (order.delivery_method !== "courier" || !order.courier_name?.trim() || !order.tracking_number?.trim()) {
      return "Set the courier name and tracking number (Dispatch) before marking Shipped.";
    }
  } else if (nextStatus === "out_for_delivery") {
    if (order.delivery_method !== "store_delivery" && order.delivery_method !== "courier") {
      return "Choose a delivery method (Dispatch) before marking Out for Delivery.";
    }
  } else if (nextStatus === "ready_for_pickup") {
    if (order.delivery_method !== "pickup") {
      return "Set the delivery method to Pickup (Dispatch) before marking Ready for Pickup.";
    }
  }
  return null;
}

/** The payment fields the online-payment helpers need (a subset of an orders row). */
export interface OrderPaymentInfo {
  payment_method?: string | null;
  payment_status?: string | null;
  order_status?: string | null;
}

/**
 * Phase 10 (supabase/sql/phase-10/002_payment_safeguards.sql): an online (Razorpay) order can't move past
 * `placed` - except to `cancelled` - until it is paid. Returns the reason to show on the disabled button, or
 * `null` when the transition is fine. Mirrors the database's 'payment_required' guard.
 */
export function onlinePaymentBlockReason(order: OrderPaymentInfo, nextStatus: OrderStatus): string | null {
  if (order.payment_method !== "razorpay" || nextStatus === "cancelled") return null;
  if (order.payment_status === "paid" || order.payment_status === "refunded") return null;
  return "Waiting for the customer's online payment. Confirm it once the payment shows as Paid.";
}

/**
 * Payment buttons an admin may use. Online (Razorpay) payments are confirmed only by Razorpay and refunded only through
 * "Refund via Razorpay" (phase-10/004 refuses admin_set_payment_status for them), so they get none.
 */
export function allowedAdminPaymentTransitions(order: OrderPaymentInfo): PaymentStatus[] {
  if (order.payment_method === "razorpay") return [];
  return allowedPaymentTransitions(order.payment_status);
}

/**
 * An online order that may have money to return through Razorpay: its own payment (paid) or an extra payment
 * (duplicate / amount mismatch) on its Razorpay order. The server decides what is actually refundable.
 */
export function canRefundOnline(order: OrderPaymentInfo & { razorpay_order_id?: string | null }): boolean {
  return order.payment_method === "razorpay" && !!order.razorpay_order_id && order.payment_status !== "refunded";
}

/**
 * "Pay now" on My Orders (R-L6): an unpaid online order still awaiting confirmation, AND online payments are switched on
 * for this customer right now (online_payments_status(), phase-10/004). The server refuses otherwise anyway; this keeps
 * the button from promising something it can't do when online payments are off.
 */
export function canPayOrderOnline(order: OrderPaymentInfo, onlinePaymentsAvailable: boolean): boolean {
  return (
    onlinePaymentsAvailable &&
    order.payment_method === "razorpay" &&
    (order.payment_status === "pending" || order.payment_status === "failed") &&
    normalizeOrderStatus(order.order_status) === "placed"
  );
}

/**
 * Phase 12 (supabase/sql/phase-12/001_online_order_drafts.sql): an online (Razorpay / UPI) order counts as placed only
 * once it is paid. Until then it is a checkout draft: no "order placed" email, not listed in My Orders or (by default)
 * the admin order list, and cancelled automatically ~30 min after the last payment window opened. An unpaid online
 * order can only be `placed` or `cancelled` (the database refuses anything else: 'payment_required').
 */
export function isOnlineCheckoutDraft(order: OrderPaymentInfo): boolean {
  return order.payment_method === "razorpay" && order.payment_status !== "paid" && order.payment_status !== "refunded";
}

/** A paid online order that was cancelled or returned: the money has to be refunded through Razorpay. */
export function needsOnlineRefund(order: OrderPaymentInfo): boolean {
  const status = normalizeOrderStatus(order.order_status);
  return order.payment_method === "razorpay" && order.payment_status === "paid" && (status === "cancelled" || status === "returned");
}

/**
 * A logged-in customer may cancel their own order only while it is `placed` (contract "Owner decisions" ->
 * "Cancellation"). Admin cancellation has a wider allowance and is covered by `allowedAdminTransitions`.
 */
export function canCustomerCancel(status: string | null | undefined): boolean {
  return normalizeOrderStatus(status) === "placed";
}

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

const PAYMENT_STATUS_SET: ReadonlySet<string> = new Set(["pending", "paid", "failed", "refunded"]);

/** Payment status transitions (contract: "Payment status (unchanged values from Phase 2)"). Admin only. */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  pending: ["paid", "failed"],
  failed: ["paid"],
  paid: ["refunded"],
  refunded: [],
};

/** Allowed next payment statuses for `status`; a missing/unrecognised value is treated as `pending`. */
export function allowedPaymentTransitions(status: string | null | undefined): PaymentStatus[] {
  const normalized: PaymentStatus = status && PAYMENT_STATUS_SET.has(status) ? (status as PaymentStatus) : "pending";
  return PAYMENT_TRANSITIONS[normalized];
}

/** The non-terminal statuses of the **courier/store-delivery** path, in timeline order, used by `statusProgress`. */
const PROGRESS_STEPS: OrderStatus[] = ["placed", "confirmed", "packed", "shipped", "out_for_delivery", "delivered"];

/**
 * The 0-based step index of `status` within the courier/store-delivery timeline (`placed` = 0 .. `delivered` =
 * 5). `cancelled` is terminal and out of band for a forward timeline, so it returns `null`; callers render a
 * cancelled state separately (per the contract: "a cancelled state showing the reason").
 *
 * Phase 7: `ready_for_pickup` belongs to a *different* path (pickup orders skip `shipped`/`out_for_delivery`
 * entirely), and `delivery_failed`/`returned` are both out-of-band exceptions, so all three also return `null`
 * here — callers render the pickup path, and the failed/returned states, separately (contract: "a timeline
 * variant for the pickup path and for failed or returned orders").
 */
export function statusProgress(status: string | null | undefined): number | null {
  const normalized = normalizeOrderStatus(status);
  if (normalized === "cancelled" || normalized === "ready_for_pickup" || normalized === "delivery_failed" || normalized === "returned") {
    return null;
  }
  const index = PROGRESS_STEPS.indexOf(normalized);
  return index === -1 ? null : index;
}

/** Total number of (non-cancelled) steps in the timeline, for rendering a "step X of N" progress bar. */
export const PROGRESS_STEP_COUNT = PROGRESS_STEPS.length;
