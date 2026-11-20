import { describe, it, expect, beforeEach } from "vitest";
import { rememberCheckoutReturn, takeCheckoutReturn } from "@/lib/checkoutReturn";
import { hasBlockingIssues } from "@/lib/cart";
import type { CartItem } from "@/lib/cart";

describe("checkout return after login", () => {
  beforeEach(() => sessionStorage.clear());

  it("returns to the remembered page once, then falls back to /shop", () => {
    rememberCheckoutReturn("/db-product/abc?x=1");
    expect(takeCheckoutReturn()).toBe("/db-product/abc?x=1");
    expect(takeCheckoutReturn()).toBe("/shop");
  });

  it("never returns an external or protocol-relative URL", () => {
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil", "javascript:alert(1)"]) {
      rememberCheckoutReturn(bad);
      expect(takeCheckoutReturn()).toBe("/shop");
    }
  });
});

describe("hasBlockingIssues", () => {
  const line = (issues?: CartItem["issues"]): CartItem => ({
    lineId: "p::", productId: "p", variantKey: null, name: "n", brand: "b", image: "", size: "", color: "", price: 1, quantity: 1, issues,
  });

  it("blocks on unavailable or insufficient stock", () => {
    expect(hasBlockingIssues([line({ unavailable: true, message: "x" })])).toBe(true);
    expect(hasBlockingIssues([line({ insufficientStock: true, message: "x" })])).toBe(true);
  });

  it("does not block on an informational price change, or a clean cart", () => {
    expect(hasBlockingIssues([line({ priceChanged: true, message: "x" })])).toBe(false);
    expect(hasBlockingIssues([line()])).toBe(false);
  });
});
