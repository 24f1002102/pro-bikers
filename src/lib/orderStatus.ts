/**
 * Pure order status / payment status logic for Phase 3 (see docs/orchestration/phase-03-contract.md, "Status
 * model" and "Frontend (Agent3)"). No Supabase calls, no React — fully unit-tested in src/test/orderStatus.test.ts.
 */

/** The 7 canonical order statuses (contract "Owner decisions"). */
export const ORDER_STATUSES = [
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Customer-friendly labels for the 7 statuses. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  placed: "Order Placed",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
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

/** Admin-allowed next statuses, per the contract's "Status model" table. Cancellation is included here. */
const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["shipped", "out_for_delivery", "cancelled"],
  shipped: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};

/** The statuses an admin may move `status` into next (normalizing legacy values first). Empty when terminal. */
export function allowedAdminTransitions(status: string | null | undefined): OrderStatus[] {
  return ADMIN_TRANSITIONS[normalizeOrderStatus(status)];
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

/** The non-terminal statuses, in timeline order, used by `statusProgress`. */
const PROGRESS_STEPS: OrderStatus[] = ["placed", "confirmed", "packed", "shipped", "out_for_delivery", "delivered"];

/**
 * The 0-based step index of `status` within the delivery timeline (`placed` = 0 .. `delivered` = 5).
 * `cancelled` is terminal and out of band for a forward timeline, so it returns `null`; callers render a
 * cancelled state separately (per the contract: "a cancelled state showing the reason").
 */
export function statusProgress(status: string | null | undefined): number | null {
  const normalized = normalizeOrderStatus(status);
  if (normalized === "cancelled") return null;
  return PROGRESS_STEPS.indexOf(normalized);
}

/** Total number of (non-cancelled) steps in the timeline, for rendering a "step X of N" progress bar. */
export const PROGRESS_STEP_COUNT = PROGRESS_STEPS.length;
