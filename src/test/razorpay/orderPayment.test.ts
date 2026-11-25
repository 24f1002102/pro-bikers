/**
 * Admin-side helpers for online orders (src/lib/orderStatus.ts), mirroring
 * supabase/sql/phase-10/002_payment_safeguards.sql.
 */
import { describe, it, expect } from "vitest";
import { onlinePaymentBlockReason, needsOnlineRefund } from "@/lib/orderStatus";

describe("onlinePaymentBlockReason", () => {
  it("blocks fulfilling an unpaid or failed online order, but never blocks cancelling it", () => {
    for (const payment_status of ["pending", "failed", null]) {
      expect(onlinePaymentBlockReason({ payment_method: "razorpay", payment_status }, "confirmed")).toMatch(/online payment/);
      expect(onlinePaymentBlockReason({ payment_method: "razorpay", payment_status }, "cancelled")).toBeNull();
    }
  });

  it("allows a paid online order, and never affects COD or legacy UPI orders", () => {
    expect(onlinePaymentBlockReason({ payment_method: "razorpay", payment_status: "paid" }, "confirmed")).toBeNull();
    expect(onlinePaymentBlockReason({ payment_method: "cod", payment_status: "pending" }, "confirmed")).toBeNull();
    expect(onlinePaymentBlockReason({ payment_method: "upi", payment_status: "pending" }, "confirmed")).toBeNull();
  });
});

describe("needsOnlineRefund", () => {
  it("is true only for a paid online order that was cancelled or returned", () => {
    expect(needsOnlineRefund({ payment_method: "razorpay", payment_status: "paid", order_status: "cancelled" })).toBe(true);
    expect(needsOnlineRefund({ payment_method: "razorpay", payment_status: "paid", order_status: "returned" })).toBe(true);
    expect(needsOnlineRefund({ payment_method: "razorpay", payment_status: "refunded", order_status: "cancelled" })).toBe(false);
    expect(needsOnlineRefund({ payment_method: "razorpay", payment_status: "paid", order_status: "confirmed" })).toBe(false);
    expect(needsOnlineRefund({ payment_method: "cod", payment_status: "paid", order_status: "cancelled" })).toBe(false);
  });
});
