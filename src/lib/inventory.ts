/**
 * Pure inventory helpers for the admin "Adjust stock" / "Stock history" / "Low stock" UI
 * (see docs/orchestration/phase-04-06-07-contract.md "Phase 4"). No Supabase calls, no React
 * here - ProductsManagement.tsx owns the side effects (calling `admin_adjust_stock`, reading
 * `stock_movements`). Keeping this file pure makes it fully unit-testable
 * (see src/test/inventory.test.ts).
 *
 * `validateStockAdjustment` / `computeManagedStockStatus` intentionally mirror the matching
 * checks in `supabase/sql/phase-04/003_admin_adjust_stock.sql` exactly, so the dialog can show
 * an error (and a stock-status preview) before round-tripping to the RPC - the RPC remains
 * the only source of truth; this is UX only, never a substitute for the server check.
 */

/** The 4 reasons an admin can choose in the "Adjust stock" dialog. */
export const ADJUST_STOCK_REASONS = [
  { value: "receipt", label: "Stock receipt (new delivery)" },
  { value: "adjustment", label: "General adjustment" },
  { value: "damage", label: "Damage / loss" },
  { value: "correction", label: "Correction" },
] as const;

export type AdjustStockReason = (typeof ADJUST_STOCK_REASONS)[number]["value"];

/** Every reason a `stock_movements` row can carry, for the "Stock history" view. */
export const STOCK_MOVEMENT_REASON_LABELS: Record<string, string> = {
  opening: "Opening balance",
  receipt: "Stock receipt",
  sale: "Sale",
  cancel_release: "Order cancelled (restocked)",
  return: "Order returned (restocked)",
  adjustment: "Adjustment",
  damage: "Damage / loss",
  correction: "Correction",
};

export function stockMovementReasonLabel(reason: string): string {
  return STOCK_MOVEMENT_REASON_LABELS[reason] ?? reason;
}

export interface StockLikeProduct {
  stock_quantity: number;
  stock_status: string;
}

/** Matches the "Low stock" filter in the contract: low quantity, but not a product that is managed as backorder-only. */
export function isLowStock(product: StockLikeProduct): boolean {
  return product.stock_quantity <= 5 && product.stock_status !== "Available on Order";
}

/**
 * Same "managed status" rule as every Phase 2-4 SQL function that touches stock_quantity:
 * only recompute when the current status is one of the machine-managed values; anything
 * else ('Arriving Soon', 'Available on Order', ...) is left exactly as-is.
 */
export function computeManagedStockStatus(currentStatus: string, newQuantity: number): string {
  const isManaged = currentStatus === "In Stock" || currentStatus === "Limited Stock" || currentStatus === "Out of Stock" || /^\d+ left$/.test(currentStatus);
  if (!isManaged) return currentStatus;
  if (newQuantity === 0) return "Out of Stock";
  if (newQuantity <= 5) return "Limited Stock";
  return "In Stock";
}

export interface StockAdjustmentInput {
  delta: number;
  reason: string;
  /** Whether the product has any variants (non-empty `variant_stock`). */
  hasVariants: boolean;
  variantKey?: string | null;
  /** Current quantity the delta would apply against (product-level, or the chosen variant's). */
  currentQuantity: number;
}

export interface StockAdjustmentValidation {
  valid: boolean;
  /** One of the RPC's own error codes, e.g. "invalid_delta", "variant_required", "negative_stock". */
  error?: string;
}

/**
 * Client-side mirror of the checks `admin_adjust_stock()` makes server-side, in the same
 * order, so the dialog can disable "Confirm" / show an inline error before calling the RPC.
 */
export function validateStockAdjustment(input: StockAdjustmentInput): StockAdjustmentValidation {
  if (!["receipt", "adjustment", "damage", "correction"].includes(input.reason)) {
    return { valid: false, error: "invalid_reason" };
  }
  if (!Number.isInteger(input.delta) || input.delta === 0 || input.delta < -10000 || input.delta > 10000) {
    return { valid: false, error: "invalid_delta" };
  }
  if (input.reason === "damage" && input.delta > 0) {
    return { valid: false, error: "invalid_delta" };
  }
  if (input.hasVariants && !input.variantKey) {
    return { valid: false, error: "variant_required" };
  }
  if (input.currentQuantity + input.delta < 0) {
    return { valid: false, error: "negative_stock" };
  }
  return { valid: true };
}
