import { describe, it, expect } from "vitest";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  normalizeOrderStatus,
  allowedAdminTransitions,
  canCustomerCancel,
  PAYMENT_TRANSITIONS,
  allowedPaymentTransitions,
  statusProgress,
  PROGRESS_STEP_COUNT,
} from "../lib/orderStatus";

describe("normalizeOrderStatus", () => {
  it("passes through every canonical value unchanged", () => {
    for (const status of ORDER_STATUSES) {
      expect(normalizeOrderStatus(status)).toBe(status);
    }
  });

  it("maps every legacy value from the contract", () => {
    expect(normalizeOrderStatus("order placed")).toBe("placed");
    expect(normalizeOrderStatus("to_be_delivered")).toBe("placed");
    expect(normalizeOrderStatus("ready for dispatch")).toBe("packed");
    expect(normalizeOrderStatus("out for delivery")).toBe("out_for_delivery");
    expect(normalizeOrderStatus("delivered")).toBe("delivered");
  });

  it("treats null/undefined/empty as placed (same fallback as the migration)", () => {
    expect(normalizeOrderStatus(null)).toBe("placed");
    expect(normalizeOrderStatus(undefined)).toBe("placed");
    expect(normalizeOrderStatus("")).toBe("placed");
  });

  it("falls back to placed for an unrecognised value", () => {
    expect(normalizeOrderStatus("some-future-status")).toBe("placed");
  });

  it("every ORDER_STATUS_LABELS entry has a non-empty label", () => {
    for (const status of ORDER_STATUSES) {
      expect(ORDER_STATUS_LABELS[status]).toBeTruthy();
    }
  });
});

describe("allowedAdminTransitions", () => {
  it("matches the contract's status model table exactly", () => {
    expect(allowedAdminTransitions("placed")).toEqual(["confirmed", "cancelled"]);
    expect(allowedAdminTransitions("confirmed")).toEqual(["packed", "cancelled"]);
    expect(allowedAdminTransitions("packed")).toEqual(["shipped", "out_for_delivery", "cancelled"]);
    expect(allowedAdminTransitions("shipped")).toEqual(["out_for_delivery", "delivered"]);
    expect(allowedAdminTransitions("out_for_delivery")).toEqual(["delivered"]);
    expect(allowedAdminTransitions("delivered")).toEqual([]);
    expect(allowedAdminTransitions("cancelled")).toEqual([]);
  });

  it("normalizes legacy values before computing transitions", () => {
    expect(allowedAdminTransitions("ready for dispatch")).toEqual(allowedAdminTransitions("packed"));
    expect(allowedAdminTransitions("order placed")).toEqual(allowedAdminTransitions("placed"));
    expect(allowedAdminTransitions(null)).toEqual(allowedAdminTransitions("placed"));
  });

  it("every disallowed transition is absent from the allowed list", () => {
    // placed may not jump straight to packed, shipped, out_for_delivery or delivered
    const fromPlaced = allowedAdminTransitions("placed");
    for (const forbidden of ["packed", "shipped", "out_for_delivery", "delivered"]) {
      expect(fromPlaced).not.toContain(forbidden);
    }
    // delivered and cancelled are terminal
    expect(allowedAdminTransitions("delivered")).not.toContain("placed");
    expect(allowedAdminTransitions("cancelled")).not.toContain("placed");
  });
});

describe("canCustomerCancel", () => {
  it("is true only while placed", () => {
    expect(canCustomerCancel("placed")).toBe(true);
  });

  it("is false for every other status, including legacy equivalents of placed-adjacent statuses", () => {
    for (const status of ["confirmed", "packed", "shipped", "out_for_delivery", "delivered", "cancelled"]) {
      expect(canCustomerCancel(status)).toBe(false);
    }
    expect(canCustomerCancel("ready for dispatch")).toBe(false);
    expect(canCustomerCancel("out for delivery")).toBe(false);
  });

  it("treats a legacy placed-equivalent as cancellable", () => {
    expect(canCustomerCancel("order placed")).toBe(true);
    expect(canCustomerCancel("to_be_delivered")).toBe(true);
    expect(canCustomerCancel(null)).toBe(true);
  });
});

describe("payment transitions", () => {
  it("matches the contract: pending -> paid|failed; failed -> paid; paid -> refunded; refunded terminal", () => {
    expect(PAYMENT_TRANSITIONS.pending).toEqual(["paid", "failed"]);
    expect(PAYMENT_TRANSITIONS.failed).toEqual(["paid"]);
    expect(PAYMENT_TRANSITIONS.paid).toEqual(["refunded"]);
    expect(PAYMENT_TRANSITIONS.refunded).toEqual([]);
  });

  it("allowedPaymentTransitions mirrors the table and defaults an unknown value to pending", () => {
    expect(allowedPaymentTransitions("pending")).toEqual(["paid", "failed"]);
    expect(allowedPaymentTransitions("failed")).toEqual(["paid"]);
    expect(allowedPaymentTransitions("paid")).toEqual(["refunded"]);
    expect(allowedPaymentTransitions("refunded")).toEqual([]);
    expect(allowedPaymentTransitions(null)).toEqual(["paid", "failed"]);
    expect(allowedPaymentTransitions("something-else")).toEqual(["paid", "failed"]);
  });
});

describe("statusProgress", () => {
  it("returns the step index for every non-cancelled status", () => {
    expect(statusProgress("placed")).toBe(0);
    expect(statusProgress("confirmed")).toBe(1);
    expect(statusProgress("packed")).toBe(2);
    expect(statusProgress("shipped")).toBe(3);
    expect(statusProgress("out_for_delivery")).toBe(4);
    expect(statusProgress("delivered")).toBe(5);
  });

  it("returns null for cancelled (handled separately by callers)", () => {
    expect(statusProgress("cancelled")).toBeNull();
  });

  it("normalizes legacy values before computing the step", () => {
    expect(statusProgress("order placed")).toBe(0);
    expect(statusProgress("ready for dispatch")).toBe(2);
    expect(statusProgress("out for delivery")).toBe(4);
  });

  it("PROGRESS_STEP_COUNT matches the number of non-cancelled statuses", () => {
    expect(PROGRESS_STEP_COUNT).toBe(6);
  });
});
