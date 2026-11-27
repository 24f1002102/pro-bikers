import { describe, it, expect } from "vitest";
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  normalizeOrderStatus,
  allowedAdminTransitions,
  dispatchBlockReason,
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
  it("matches the Phase 7 status model table exactly (unfiltered, no `order` given)", () => {
    expect(allowedAdminTransitions("placed")).toEqual(["confirmed", "cancelled"]);
    expect(allowedAdminTransitions("confirmed")).toEqual(["packed", "cancelled"]);
    expect(allowedAdminTransitions("packed")).toEqual(["shipped", "out_for_delivery", "ready_for_pickup", "cancelled"]);
    expect(allowedAdminTransitions("shipped")).toEqual(["out_for_delivery", "delivered", "delivery_failed"]);
    expect(allowedAdminTransitions("out_for_delivery")).toEqual(["delivered", "delivery_failed"]);
    expect(allowedAdminTransitions("ready_for_pickup")).toEqual(["delivered", "cancelled"]);
    expect(allowedAdminTransitions("delivery_failed")).toEqual(["out_for_delivery", "shipped", "cancelled"]);
    expect(allowedAdminTransitions("delivered")).toEqual(["returned"]);
    expect(allowedAdminTransitions("cancelled")).toEqual([]);
    expect(allowedAdminTransitions("returned")).toEqual([]);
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
    // delivered and cancelled/returned are terminal (except delivered -> returned)
    expect(allowedAdminTransitions("delivered")).not.toContain("placed");
    expect(allowedAdminTransitions("cancelled")).not.toContain("placed");
    expect(allowedAdminTransitions("returned")).not.toContain("placed");
  });

  describe("method-aware filtering (Phase 7, `order` given while packed)", () => {
    it("offers shipped/out_for_delivery but not ready_for_pickup for a delivery order", () => {
      const r = allowedAdminTransitions("packed", { delivery_preference: "delivery" });
      expect(r).toEqual(["shipped", "out_for_delivery", "cancelled"]);
    });

    it("offers ready_for_pickup but not shipped/out_for_delivery for a pickup order", () => {
      const r = allowedAdminTransitions("packed", { delivery_preference: "pickup" });
      expect(r).toEqual(["ready_for_pickup", "cancelled"]);
    });

    it("does not filter outside of `packed`, even when `order` is given", () => {
      expect(allowedAdminTransitions("shipped", { delivery_preference: "pickup" })).toEqual([
        "out_for_delivery",
        "delivered",
        "delivery_failed",
      ]);
    });

    it("is unfiltered when `order` is omitted", () => {
      expect(allowedAdminTransitions("packed")).toEqual(["shipped", "out_for_delivery", "ready_for_pickup", "cancelled"]);
    });
  });
});

describe("dispatchBlockReason", () => {
  it("returns null outside of `packed`", () => {
    expect(dispatchBlockReason("shipped", "delivered", {})).toBeNull();
  });

  it("blocks `shipped` until method=courier with courier_name and tracking_number are all set", () => {
    expect(dispatchBlockReason("packed", "shipped", {})).toBeTruthy();
    expect(dispatchBlockReason("packed", "shipped", { delivery_method: "courier" })).toBeTruthy();
    expect(
      dispatchBlockReason("packed", "shipped", { delivery_method: "courier", courier_name: "BlueDart" })
    ).toBeTruthy();
    expect(
      dispatchBlockReason("packed", "shipped", {
        delivery_method: "courier",
        courier_name: "BlueDart",
        tracking_number: "BD1",
      })
    ).toBeNull();
  });

  it("blocks `out_for_delivery` until a store_delivery/courier method is set", () => {
    expect(dispatchBlockReason("packed", "out_for_delivery", {})).toBeTruthy();
    expect(dispatchBlockReason("packed", "out_for_delivery", { delivery_method: "store_delivery" })).toBeNull();
    expect(dispatchBlockReason("packed", "out_for_delivery", { delivery_method: "courier" })).toBeNull();
  });

  it("blocks `ready_for_pickup` until method=pickup is set", () => {
    expect(dispatchBlockReason("packed", "ready_for_pickup", {})).toBeTruthy();
    expect(dispatchBlockReason("packed", "ready_for_pickup", { delivery_method: "pickup" })).toBeNull();
  });

  it("never blocks cancelled", () => {
    expect(dispatchBlockReason("packed", "cancelled", {})).toBeNull();
  });
});

describe("canCustomerCancel", () => {
  it("is true only while placed", () => {
    expect(canCustomerCancel("placed")).toBe(true);
  });

  it("is false for every other status, including legacy equivalents of placed-adjacent statuses", () => {
    for (const status of [
      "confirmed",
      "packed",
      "shipped",
      "out_for_delivery",
      "ready_for_pickup",
      "delivery_failed",
      "delivered",
      "cancelled",
      "returned",
    ]) {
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

  it("returns null for the 3 Phase 7 statuses outside the courier/store-delivery path", () => {
    expect(statusProgress("ready_for_pickup")).toBeNull();
    expect(statusProgress("delivery_failed")).toBeNull();
    expect(statusProgress("returned")).toBeNull();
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

describe("canPayOrderOnline (R-L6: Pay now only while online payments are on)", () => {
  const unpaid = { payment_method: "razorpay", payment_status: "pending", order_status: "placed" };
  it("offers Pay now for an unpaid/failed placed online order only when online payments are available", async () => {
    const { canPayOrderOnline } = await import("@/lib/orderStatus");
    expect(canPayOrderOnline(unpaid, true)).toBe(true);
    expect(canPayOrderOnline({ ...unpaid, payment_status: "failed" }, true)).toBe(true);
    expect(canPayOrderOnline(unpaid, false)).toBe(false);
  });
  it("never offers it for paid/refunded, non-placed or non-online orders", async () => {
    const { canPayOrderOnline } = await import("@/lib/orderStatus");
    for (const o of [
      { ...unpaid, payment_status: "paid" },
      { ...unpaid, payment_status: "refunded" },
      { ...unpaid, order_status: "cancelled" },
      { ...unpaid, order_status: "confirmed" },
      { ...unpaid, payment_method: "cod" },
    ]) {
      expect(canPayOrderOnline(o, true)).toBe(false);
    }
  });
});

describe("isOnlineCheckoutDraft (phase 12: an online order is placed only once paid)", () => {
  it("treats an unpaid online order as a draft, whether still open, failed or cancelled", async () => {
    const { isOnlineCheckoutDraft } = await import("@/lib/orderStatus");
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "pending", order_status: "placed" })).toBe(true);
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "failed", order_status: "placed" })).toBe(true);
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "pending", order_status: "cancelled" })).toBe(true);
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: null, order_status: "placed" })).toBe(true);
  });

  it("shows paid or refunded online orders (including a paid order cancelled later) and every COD / UPI / legacy order", async () => {
    const { isOnlineCheckoutDraft } = await import("@/lib/orderStatus");
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "paid", order_status: "placed" })).toBe(false);
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "paid", order_status: "cancelled" })).toBe(false);
    expect(isOnlineCheckoutDraft({ payment_method: "razorpay", payment_status: "refunded", order_status: "cancelled" })).toBe(false);
    expect(isOnlineCheckoutDraft({ payment_method: "cod", payment_status: "pending", order_status: "placed" })).toBe(false);
    expect(isOnlineCheckoutDraft({ payment_method: "upi", payment_status: "pending", order_status: "placed" })).toBe(false);
    expect(isOnlineCheckoutDraft({ payment_method: null, payment_status: null, order_status: "placed" })).toBe(false);
  });
});
