import { describe, it, expect } from "vitest";
import {
  ADJUST_STOCK_REASONS,
  stockMovementReasonLabel,
  isLowStock,
  computeManagedStockStatus,
  validateStockAdjustment,
} from "@/lib/inventory";

describe("ADJUST_STOCK_REASONS", () => {
  it("has exactly the 4 reasons admin_adjust_stock accepts", () => {
    expect(ADJUST_STOCK_REASONS.map((r) => r.value)).toEqual(["receipt", "adjustment", "damage", "correction"]);
  });
});

describe("stockMovementReasonLabel", () => {
  it("labels every reason stock_movements can carry", () => {
    expect(stockMovementReasonLabel("opening")).toBe("Opening balance");
    expect(stockMovementReasonLabel("sale")).toBe("Sale");
    expect(stockMovementReasonLabel("cancel_release")).toBe("Order cancelled (restocked)");
    expect(stockMovementReasonLabel("return")).toBe("Order returned (restocked)");
    expect(stockMovementReasonLabel("receipt")).toBe("Stock receipt");
    expect(stockMovementReasonLabel("damage")).toBe("Damage / loss");
    expect(stockMovementReasonLabel("correction")).toBe("Correction");
    expect(stockMovementReasonLabel("adjustment")).toBe("Adjustment");
  });

  it("falls back to the raw code for an unknown reason", () => {
    expect(stockMovementReasonLabel("mystery")).toBe("mystery");
  });
});

describe("isLowStock", () => {
  it("is true at or below 5, when not managed as backorder", () => {
    expect(isLowStock({ stock_quantity: 5, stock_status: "In Stock" })).toBe(true);
    expect(isLowStock({ stock_quantity: 0, stock_status: "Out of Stock" })).toBe(true);
  });

  it("is false above 5", () => {
    expect(isLowStock({ stock_quantity: 6, stock_status: "Limited Stock" })).toBe(false);
  });

  it("is false for a product managed as 'Available on Order', regardless of quantity", () => {
    expect(isLowStock({ stock_quantity: 0, stock_status: "Available on Order" })).toBe(false);
    expect(isLowStock({ stock_quantity: 3, stock_status: "Available on Order" })).toBe(false);
  });
});

describe("computeManagedStockStatus", () => {
  it("recomputes a managed status", () => {
    expect(computeManagedStockStatus("In Stock", 0)).toBe("Out of Stock");
    expect(computeManagedStockStatus("In Stock", 3)).toBe("Limited Stock");
    expect(computeManagedStockStatus("In Stock", 20)).toBe("In Stock");
    expect(computeManagedStockStatus("Out of Stock", 10)).toBe("In Stock");
    expect(computeManagedStockStatus("3 left", 10)).toBe("In Stock");
  });

  it("leaves a non-managed status exactly as-is, even at zero quantity", () => {
    expect(computeManagedStockStatus("Arriving Soon", 0)).toBe("Arriving Soon");
    expect(computeManagedStockStatus("Available on Order", 0)).toBe("Available on Order");
  });
});

describe("validateStockAdjustment", () => {
  const base = { delta: 5, reason: "receipt", hasVariants: false, currentQuantity: 10 };

  it("accepts a valid receipt", () => {
    expect(validateStockAdjustment(base)).toEqual({ valid: true });
  });

  it("rejects an unknown reason", () => {
    expect(validateStockAdjustment({ ...base, reason: "bonus" })).toEqual({ valid: false, error: "invalid_reason" });
  });

  it("rejects a zero delta and an out-of-range delta", () => {
    expect(validateStockAdjustment({ ...base, delta: 0 })).toEqual({ valid: false, error: "invalid_delta" });
    expect(validateStockAdjustment({ ...base, delta: 10001 })).toEqual({ valid: false, error: "invalid_delta" });
    expect(validateStockAdjustment({ ...base, delta: -10001 })).toEqual({ valid: false, error: "invalid_delta" });
  });

  it("rejects a positive delta for 'damage'", () => {
    expect(validateStockAdjustment({ ...base, reason: "damage", delta: 3 })).toEqual({
      valid: false,
      error: "invalid_delta",
    });
  });

  it("accepts a negative delta for 'damage'", () => {
    expect(validateStockAdjustment({ ...base, reason: "damage", delta: -3 })).toEqual({ valid: true });
  });

  it("requires a variant key when the product has variants", () => {
    expect(validateStockAdjustment({ ...base, hasVariants: true, variantKey: null })).toEqual({
      valid: false,
      error: "variant_required",
    });
    expect(validateStockAdjustment({ ...base, hasVariants: true, variantKey: "M" })).toEqual({ valid: true });
  });

  it("rejects a delta that would push the quantity below zero", () => {
    expect(validateStockAdjustment({ ...base, delta: -20, reason: "correction", currentQuantity: 10 })).toEqual({
      valid: false,
      error: "negative_stock",
    });
  });
});
