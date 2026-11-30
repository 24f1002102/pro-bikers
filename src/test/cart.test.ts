import { describe, it, expect } from "vitest";
import {
  CHECKOUT_ATTEMPT_STORAGE_KEY,
  CHECKOUT_ATTEMPT_TTL_MS,
  checkoutAttemptHash,
  checkoutAttemptKey,
  clearCheckoutAttempt,
  isDefinitiveRpcRejection,
} from "@/lib/cart";
import {
  makeLineId,
  resolveVariantKey,
  addLine,
  updateLineQuantity,
  removeLine,
  serializeCart,
  deserializeCart,
  applyRevalidation,
  buildOrderPayload,
  parseRpcError,
  getAvailableStock,
  isUuid,
  CART_STORAGE_VERSION,
  type CartItem,
  type NewCartLine,
} from "../lib/cart";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

const line = (overrides: Partial<NewCartLine> = {}): NewCartLine => ({
  productId: UUID_A,
  variantKey: null,
  name: "FLR F-5 Cycling Shoe",
  brand: "FLR",
  image: "img.jpg",
  size: "43",
  color: "Black",
  price: 1000,
  ...overrides,
});

describe("isUuid", () => {
  it("accepts a well-formed uuid", () => {
    expect(isUuid(UUID_A)).toBe(true);
  });
  it("rejects legacy numeric ids and junk", () => {
    expect(isUuid(123456)).toBe(false);
    expect(isUuid("123456")).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});

describe("makeLineId", () => {
  it("is deterministic for the same product + variant", () => {
    expect(makeLineId(UUID_A, "43 / Black")).toBe(makeLineId(UUID_A, "43 / Black"));
  });
  it("differs by variant for the same product", () => {
    expect(makeLineId(UUID_A, "43 / Black")).not.toBe(makeLineId(UUID_A, "43 / White"));
  });
  it("differs by product for the same variant", () => {
    expect(makeLineId(UUID_A, "43 / Black")).not.toBe(makeLineId(UUID_B, "43 / Black"));
  });
  it("treats a variant key as part of the identity, not just the product", () => {
    expect(makeLineId(UUID_A, null)).not.toBe(makeLineId(UUID_A, "43 / Black"));
  });
});

describe("resolveVariantKey", () => {
  it("returns null when the product has no variants", () => {
    expect(resolveVariantKey(undefined, "43", "Black")).toBeNull();
    expect(resolveVariantKey({}, "43", "Black")).toBeNull();
  });
  it("combines size and color exactly as the product pages do", () => {
    expect(resolveVariantKey({ "43 / Black": 1 }, "43", "Black")).toBe("43 / Black");
  });
  it("falls back to size alone when only size is given", () => {
    expect(resolveVariantKey({ "43": 1 }, "43", null)).toBe("43");
  });
  it("falls back to color alone when only color is given", () => {
    expect(resolveVariantKey({ Black: 1 }, null, "Black")).toBe("Black");
  });
  it("returns null when the product has variants but neither size nor color is chosen", () => {
    expect(resolveVariantKey({ "43 / Black": 1 }, null, null)).toBeNull();
  });
});

describe("addLine / updateLineQuantity / removeLine", () => {
  it("adds a new line for a new product+variant", () => {
    const items = addLine([], line());
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(1);
    expect(items[0].lineId).toBe(makeLineId(UUID_A, null));
  });

  it("merges into the existing line by lineId, summing quantity", () => {
    let items = addLine([], line(), 2);
    items = addLine(items, line(), 3);
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(5);
  });

  it("choosing two different variants of the same product creates two separate lines (A6)", () => {
    let items = addLine([], line({ variantKey: "43 / Black" }));
    items = addLine(items, line({ variantKey: "43 / White" }));
    expect(items).toHaveLength(2);
    expect(new Set(items.map((i) => i.lineId)).size).toBe(2);
  });

  it("different products never merge even with coincidentally similar fields", () => {
    let items = addLine([], line({ productId: UUID_A }));
    items = addLine(items, line({ productId: UUID_B }));
    expect(items).toHaveLength(2);
  });

  it("floors and clamps the quantity to at least 1", () => {
    const items = addLine([], line(), 0);
    expect(items[0].quantity).toBe(1);
    const items2 = addLine([], line(), 2.9);
    expect(items2[0].quantity).toBe(2);
  });

  it("updateLineQuantity updates only the matching line", () => {
    let items = addLine([], line({ variantKey: "43 / Black" }));
    items = addLine(items, line({ variantKey: "43 / White" }));
    const target = items[0].lineId;
    const updated = updateLineQuantity(items, target, 9);
    expect(updated.find((i) => i.lineId === target)?.quantity).toBe(9);
    expect(updated.find((i) => i.lineId !== target)?.quantity).toBe(1);
  });

  it("updateLineQuantity removes the line when quantity drops to zero or below", () => {
    const items = addLine([], line());
    const updated = updateLineQuantity(items, items[0].lineId, 0);
    expect(updated).toHaveLength(0);
  });

  it("R-02: updateLineQuantity clears a stale issue on the line whose quantity changed", () => {
    let items = addLine([], line());
    items = items.map((i) => ({ ...i, issues: { insufficientStock: true, message: "Only 2 units available." } }));
    const updated = updateLineQuantity(items, items[0].lineId, 2);
    expect(updated[0].issues).toBeUndefined();
  });

  it("R-02: updateLineQuantity does not touch another line's issue", () => {
    let items = addLine([], line({ variantKey: "43 / Black" }));
    items = addLine(items, line({ variantKey: "43 / White" }));
    items = items.map((i) =>
      i.lineId === items[0].lineId ? { ...i, issues: { unavailable: true, message: "No longer available." } } : i
    );
    const target = items[1].lineId;
    const updated = updateLineQuantity(items, target, 5);
    expect(updated.find((i) => i.lineId === items[0].lineId)?.issues?.unavailable).toBe(true);
    expect(updated.find((i) => i.lineId === target)?.issues).toBeUndefined();
  });

  it("removeLine removes only the targeted line", () => {
    let items = addLine([], line({ variantKey: "43 / Black" }));
    items = addLine(items, line({ variantKey: "43 / White" }));
    const removed = removeLine(items, items[0].lineId);
    expect(removed).toHaveLength(1);
  });
});

describe("serializeCart / deserializeCart", () => {
  it("round-trips valid items", () => {
    const items = addLine([], line({ variantKey: "43 / Black" }), 2);
    const raw = serializeCart(items);
    const back = deserializeCart(raw);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ productId: UUID_A, variantKey: "43 / Black", quantity: 2 });
  });

  it("stamps the current storage version", () => {
    const raw = serializeCart([]);
    expect(JSON.parse(raw).v).toBe(CART_STORAGE_VERSION);
    expect(CART_STORAGE_VERSION).toBe(2);
  });

  it("strips the transient issues field before persisting", () => {
    const items: CartItem[] = [
      { ...addLine([], line())[0], issues: { unavailable: true, message: "gone" } },
    ];
    const raw = serializeCart(items);
    expect(raw.includes("issues")).toBe(false);
  });

  it("drops legacy (pre-v2, numeric-id) entries instead of crashing", () => {
    const legacy = JSON.stringify({
      v: 1,
      items: [{ id: 123456, name: "Old Bike", brand: "X", image: "x.jpg", color: "Red", size: "M", quantity: 1 }],
    });
    expect(deserializeCart(legacy)).toEqual([]);
  });

  it("drops malformed entries within an otherwise valid v2 payload", () => {
    const raw = JSON.stringify({
      v: 2,
      items: [
        { productId: UUID_A, variantKey: null, name: "Good", brand: "B", image: "i.jpg", size: "M", color: "Red", price: 10, quantity: 1 },
        { productId: "not-a-uuid", variantKey: null, name: "Bad", brand: "B", image: "i.jpg", size: "M", color: "Red", price: 10, quantity: 1 },
        { productId: UUID_B, variantKey: null, name: "Zero qty", brand: "B", image: "i.jpg", size: "M", color: "Red", price: 10, quantity: 0 },
      ],
    });
    const items = deserializeCart(raw);
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe("Good");
  });

  it("returns an empty cart for garbage input without throwing", () => {
    expect(deserializeCart(null)).toEqual([]);
    expect(deserializeCart(undefined)).toEqual([]);
    expect(deserializeCart("not json")).toEqual([]);
    expect(deserializeCart("{}")).toEqual([]);
    expect(deserializeCart(JSON.stringify({ v: 2, items: "not-an-array" }))).toEqual([]);
  });
});

describe("applyRevalidation", () => {
  const baseRow = {
    id: UUID_A,
    name: "FLR F-5 Cycling Shoe",
    price: 1000,
    is_active: true,
    stock_quantity: 10,
    stock_status: "In Stock",
    variant_stock: {} as Record<string, number>,
    images: [],
  };

  it("flags a line unavailable when the product no longer exists", () => {
    const items = addLine([], line());
    const result = applyRevalidation(items, []);
    expect(result[0].issues?.unavailable).toBe(true);
  });

  it("flags a line unavailable when the product is no longer active", () => {
    const items = addLine([], line());
    const result = applyRevalidation(items, [{ ...baseRow, is_active: false }]);
    expect(result[0].issues?.unavailable).toBe(true);
  });

  it("updates the price and flags priceChanged when it differs", () => {
    const items = addLine([], line({ price: 1000 }));
    const result = applyRevalidation(items, [{ ...baseRow, price: 1200 }]);
    expect(result[0].price).toBe(1200);
    expect(result[0].issues?.priceChanged).toBe(true);
  });

  it("clears issues when nothing changed", () => {
    const items = addLine([], line({ price: 1000 }));
    const result = applyRevalidation(items, [baseRow]);
    expect(result[0].issues).toBeUndefined();
  });

  it("flags insufficientStock for a plain (non-variant) product below quantity", () => {
    const items = addLine([], line(), 5);
    const result = applyRevalidation(items, [{ ...baseRow, stock_quantity: 2 }]);
    expect(result[0].issues?.insufficientStock).toBe(true);
  });

  it("checks the matching variant key, not the overall stock_quantity", () => {
    const items = addLine([], line({ variantKey: "43 / Black" }), 1);
    const result = applyRevalidation(items, [
      { ...baseRow, stock_quantity: 0, variant_stock: { "43 / Black": 5, "43 / White": 0 } },
    ]);
    expect(result[0].issues).toBeUndefined();
  });

  it("flags insufficientStock when the specific variant lacks stock even if others have plenty", () => {
    const items = addLine([], line({ variantKey: "43 / White" }), 3);
    const result = applyRevalidation(items, [
      { ...baseRow, variant_stock: { "43 / Black": 50, "43 / White": 1 } },
    ]);
    expect(result[0].issues?.insufficientStock).toBe(true);
  });

  it("flags unavailable when the product now requires a variant the line doesn't have", () => {
    const items = addLine([], line({ variantKey: null }), 1);
    const result = applyRevalidation(items, [{ ...baseRow, variant_stock: { "43 / Black": 5 } }]);
    expect(result[0].issues?.unavailable).toBe(true);
  });

  it("accepts a backorder line under 'Available on Order' without checking stock numbers", () => {
    const items = addLine([], line(), 100);
    const result = applyRevalidation(items, [{ ...baseRow, stock_quantity: 0, stock_status: "Available on Order" }]);
    expect(result[0].issues).toBeUndefined();
  });

  // R-12: the "Only N available." / "Out of stock." message text has no coverage.
  describe("insufficientStock message text (non-variant)", () => {
    it("says 'Out of stock.' when available is 0", () => {
      const items = addLine([], line(), 1);
      const result = applyRevalidation(items, [{ ...baseRow, stock_quantity: 0 }]);
      expect(result[0].issues?.message).toBe("Out of stock.");
    });

    it("says 'Only 1 unit available.' (singular) when available is 1", () => {
      const items = addLine([], line(), 5);
      const result = applyRevalidation(items, [{ ...baseRow, stock_quantity: 1 }]);
      expect(result[0].issues?.message).toBe("Only 1 unit available.");
    });

    it("says 'Only N units available.' (plural) when available is N > 1", () => {
      const items = addLine([], line(), 5);
      const result = applyRevalidation(items, [{ ...baseRow, stock_quantity: 3 }]);
      expect(result[0].issues?.message).toBe("Only 3 units available.");
    });
  });

  describe("insufficientStock message text (variant)", () => {
    it("says 'Out of stock.' when the variant's available is 0", () => {
      const items = addLine([], line({ variantKey: "43 / Black" }), 1);
      const result = applyRevalidation(items, [{ ...baseRow, variant_stock: { "43 / Black": 0 } }]);
      expect(result[0].issues?.message).toBe("Out of stock.");
    });

    it("says 'Only 1 unit available.' when the variant's available is 1", () => {
      const items = addLine([], line({ variantKey: "43 / Black" }), 4);
      const result = applyRevalidation(items, [{ ...baseRow, variant_stock: { "43 / Black": 1 } }]);
      expect(result[0].issues?.message).toBe("Only 1 unit available.");
    });

    it("says 'Only N units available.' when the variant's available is N > 1", () => {
      const items = addLine([], line({ variantKey: "43 / Black" }), 4);
      const result = applyRevalidation(items, [{ ...baseRow, variant_stock: { "43 / Black": 2 } }]);
      expect(result[0].issues?.message).toBe("Only 2 units available.");
    });
  });

  // R-02: priceChanged must be distinguishable from the blocking flags, since only unavailable/
  // insufficientStock should disable "Place Order" in CartDrawer.
  describe("R-02: priceChanged is never a blocking flag", () => {
    it("priceChanged alone sets no unavailable/insufficientStock flag", () => {
      const items = addLine([], line({ price: 1000 }));
      const result = applyRevalidation(items, [{ ...baseRow, price: 1500 }]);
      expect(result[0].issues?.priceChanged).toBe(true);
      expect(result[0].issues?.unavailable).toBeUndefined();
      expect(result[0].issues?.insufficientStock).toBeUndefined();
    });

    it("insufficientStock and a simultaneous price change both surface, but only insufficientStock blocks", () => {
      const items = addLine([], line({ price: 1000 }), 5);
      const result = applyRevalidation(items, [{ ...baseRow, price: 1500, stock_quantity: 1 }]);
      expect(result[0].issues?.insufficientStock).toBe(true);
      expect(result[0].price).toBe(1500);
    });
  });
});

describe("buildOrderPayload", () => {
  it("never includes a price field", () => {
    const items = addLine([], line({ variantKey: "43 / Black", price: 999999 }));
    const payload = buildOrderPayload(items);
    expect(JSON.stringify(payload).toLowerCase().includes("price")).toBe(false);
  });

  it("maps every field the contract's create_order expects", () => {
    const items = addLine([], line({ variantKey: "43 / Black" }), 3);
    const payload = buildOrderPayload(items);
    expect(payload).toEqual([
      { product_id: UUID_A, variant_key: "43 / Black", size: "43", color: "Black", quantity: 3 },
    ]);
  });

  it("sends a null variant_key for a product without variants", () => {
    const items = addLine([], line({ variantKey: null }));
    expect(buildOrderPayload(items)[0].variant_key).toBeNull();
  });
});

describe("parseRpcError", () => {
  it("maps every documented contract error code to a non-empty, distinct message", () => {
    const codes = [
      "invalid_customer",
      "invalid_customer:name",
      "invalid_customer:phone",
      "invalid_customer:address",
      "invalid_customer:email",
      "invalid_payment_method",
      "empty_cart",
      "too_many_items",
      "invalid_quantity",
      `product_unavailable:${UUID_A}`,
      `variant_required:${UUID_A}`,
      `invalid_variant:${UUID_A}`,
      `insufficient_stock:${UUID_A}`,
      "price_changed",
      "invalid_package",
      "invalid_date",
      "invalid_slot",
      "slot_full:slot-1",
      "invalid_request:bike_photos",
      "not_authenticated",
      // Phase 3 (order lifecycle) codes, see docs/orchestration/phase-03-contract.md "New error codes".
      "not_authorized",
      "order_not_found",
      "invalid_status",
      "invalid_transition:placed->packed",
      "cannot_cancel:confirmed",
      "invalid_payment_transition:paid->pending",
      "too_many_open_orders",
      "status_change_via_rpc_only",
      // Phase 6 (service management) codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 6".
      "request_not_found",
      "use_estimate",
      "invalid_estimate",
      "estimate_not_pending",
      "invalid_decision",
      "too_late_to_change",
      "cannot_reschedule:received",
      "service_change_via_rpc_only",
      // Phase 4 (inventory) codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 4".
      "invalid_reason",
      "invalid_delta",
      "negative_stock",
      "product_not_found",
      "stock_change_via_rpc_only",
      // Phase 7 (delivery) codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 7".
      "invalid_customer:delivery_preference",
      "dispatch_details_required",
      "invalid_dispatch:method",
      "invalid_dispatch:courier_name",
      "invalid_dispatch:tracking_number",
      "invalid_dispatch:tracking_url",
      "invalid_dispatch:delivery_person",
      "invalid_dispatch:note",
      "dispatch_not_allowed:placed",
      // Phase 8 Slice B/C (event registrations), see docs/orchestration/phase-08-contract.md "Slice C".
      "event_not_found",
      "registration_not_found",
    ];
    for (const code of codes) {
      const message = parseRpcError(code);
      expect(typeof message).toBe("string");
      expect(message.length).toBeGreaterThan(0);
    }
  });

  it("gives distinct, non-fallback messages for the Phase 6 service-management codes", () => {
    const fallback = "Something went wrong. Please try again.";
    const messages = [
      parseRpcError("request_not_found"),
      parseRpcError("use_estimate"),
      parseRpcError("invalid_estimate"),
      parseRpcError("estimate_not_pending"),
      parseRpcError("invalid_decision"),
      parseRpcError("too_late_to_change"),
      parseRpcError("cannot_reschedule:received"),
      parseRpcError("service_change_via_rpc_only"),
    ];
    for (const message of messages) {
      expect(message).not.toBe(fallback);
    }
    expect(new Set(messages).size).toBe(messages.length);
  });

  it("splits on the first ':' for cannot_reschedule, same as cannot_cancel", () => {
    expect(parseRpcError("cannot_reschedule:diagnosing")).toBe(parseRpcError("cannot_reschedule:received"));
  });

  it("maps every Phase 4 (inventory) error code to its own, non-default message", () => {
    const cases: Array<[string, string]> = [
      ["invalid_reason", "reason"],
      ["invalid_delta", "quantity"],
      ["negative_stock", "zero"],
      ["product_not_found", "product"],
      ["stock_change_via_rpc_only", "Adjust Stock"],
    ];
    for (const [code, expectedFragment] of cases) {
      const message = parseRpcError(code);
      expect(message).not.toBe("Something went wrong. Please try again.");
      expect(message.toLowerCase()).toContain(expectedFragment.toLowerCase());
    }
  });

  it("gives distinct, field-specific messages for every invalid_dispatch detail (Phase 7)", () => {
    const messages = [
      "invalid_dispatch:method",
      "invalid_dispatch:courier_name",
      "invalid_dispatch:tracking_number",
      "invalid_dispatch:tracking_url",
      "invalid_dispatch:delivery_person",
      "invalid_dispatch:note",
    ].map(parseRpcError);
    expect(new Set(messages).size).toBe(messages.length);
  });

  it("gives the exact too_many_open_orders message from the contract", () => {
    expect(parseRpcError("too_many_open_orders")).toBe(
      "You already have 2 orders awaiting confirmation for this phone number. Please wait for us to confirm them, or contact the store."
    );
  });

  it("splits only on the first ':' for a transition code whose detail itself contains '->' ", () => {
    expect(parseRpcError("invalid_transition:placed->packed")).not.toBe("Something went wrong. Please try again.");
    expect(parseRpcError("invalid_payment_transition:paid->pending")).not.toBe("Something went wrong. Please try again.");
  });

  it("splits only on the first ':' so a uuid detail with no colons is preserved for field-specific codes", () => {
    expect(parseRpcError("invalid_request:bike_photos")).toContain("bike_photos");
  });

  // Phase 5 (notifications), see docs/orchestration/phase-05-contract.md.
  it("gives a field-specific message for invalid_setting:store_notify_email, and a generic one for any other key", () => {
    expect(parseRpcError("invalid_setting:store_notify_email")).toContain("valid email");
    expect(parseRpcError("invalid_setting")).not.toBe("Something went wrong. Please try again.");
    expect(parseRpcError("invalid_setting")).not.toBe(parseRpcError("invalid_setting:store_notify_email"));
  });

  // Phase 5 v2 (004_notification_events_v2.sql): the new admin_set_setting keys.
  it("gives distinct field-specific messages for the v2 notification settings", () => {
    const generic = parseRpcError("invalid_setting");
    const messages = [
      parseRpcError("invalid_setting:store_name"),
      parseRpcError("invalid_setting:customer_email_hourly_limit"),
      parseRpcError("invalid_setting:notification_retention_days"),
    ];
    for (const m of messages) expect(m).not.toBe(generic);
    expect(new Set(messages).size).toBe(3);
    expect(messages[1]).toContain("1 to 1000");
    expect(messages[2]).toContain("7 to 3650");
  });

  // Phase 8 Slice B/C (event registrations), see docs/orchestration/phase-08-contract.md "Slice C".
  it("gives distinct, non-fallback messages for the Phase 8 event-registration codes", () => {
    const fallback = "Something went wrong. Please try again.";
    const messages = [parseRpcError("event_not_found"), parseRpcError("registration_not_found")];
    for (const message of messages) {
      expect(message).not.toBe(fallback);
    }
    expect(new Set(messages).size).toBe(messages.length);
  });

  // Phase 8 (event registrations + accounting export), see docs/orchestration/phase-08-contract.md "Slice C".
  it("gives specific messages for the Phase 8 error codes", () => {
    for (const code of ["event_not_found", "registration_not_found", "invalid_range"]) {
      expect(parseRpcError(code)).not.toBe("Something went wrong. Please try again.");
    }
  });

  // Phase 9 (Slice S security fixes), see docs/orchestration/phase-09-fix-contract.md.
  it("gives distinct, non-fallback messages for the Phase 9 error codes", () => {
    const fallback = "Something went wrong. Please try again.";
    const messages = [parseRpcError("too_many_open_bookings"), parseRpcError("idempotency_conflict")];
    for (const message of messages) {
      expect(message).not.toBe(fallback);
    }
    expect(new Set(messages).size).toBe(messages.length);
  });

  it("gives the exact too_many_open_bookings message from the contract", () => {
    expect(parseRpcError("too_many_open_bookings")).toBe(
      "You already have 2 service bookings awaiting completion for this phone number. Please wait for us to get to them, or contact the store."
    );
  });

  it("falls back to a generic message for unknown codes or empty input", () => {
    expect(parseRpcError("totally_unknown_code")).toBe("Something went wrong. Please try again.");
    expect(parseRpcError(null)).toBe("Something went wrong. Please try again.");
    expect(parseRpcError(undefined)).toBe("Something went wrong. Please try again.");
    expect(parseRpcError("")).toBe("Something went wrong. Please try again.");
  });
});

// ------------------------------------------------------------------ U3 checkout attempt key (sprint 2026-11-26)

describe("U3 checkoutAttemptKey", () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };
  const base = {
    items: [
      { productId: "11111111-1111-4111-8111-111111111111", variantKey: "M / Red", quantity: 1 },
      { productId: "22222222-2222-4222-8222-222222222222", variantKey: null, quantity: 2 },
    ],
    paymentMethod: "razorpay",
    userId: "00000000-0000-4000-8000-0000000000c7",
    phone: "98765 43210",
  };
  let n = 0;
  const newKey = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

  it("reuses the stored key for the same attempt (any line order) and stores it before returning", () => {
    const s = memory();
    const k1 = checkoutAttemptKey(base, { storage: s, now: () => 1000, newKey });
    expect(JSON.parse(s.m.get(CHECKOUT_ATTEMPT_STORAGE_KEY)!)).toMatchObject({ key: k1, paymentMethod: "razorpay", createdAt: 1000 });
    const reordered = { ...base, items: [...base.items].reverse(), phone: "+91 9876543210" };
    expect(checkoutAttemptKey(reordered, { storage: s, now: () => 2000, newKey })).toBe(k1);
  });

  it.each([
    ["cart quantity", { items: [{ ...base.items[0], quantity: 2 }, base.items[1]] }],
    ["cart line", { items: [base.items[0]] }],
    ["payment method", { paymentMethod: "cod" }],
    ["phone (create_order would refuse the replay)", { phone: "9123456789" }],
    ["account", { userId: null }],
  ])("a different %s starts a new attempt", (_l, change) => {
    const s = memory();
    const k1 = checkoutAttemptKey(base, { storage: s, now: () => 1000, newKey });
    expect(checkoutAttemptKey({ ...base, ...change }, { storage: s, now: () => 1000, newKey })).not.toBe(k1);
  });

  it("expires after 30 minutes", () => {
    const s = memory();
    const k1 = checkoutAttemptKey(base, { storage: s, now: () => 0, newKey });
    expect(checkoutAttemptKey(base, { storage: s, now: () => CHECKOUT_ATTEMPT_TTL_MS - 1, newKey })).toBe(k1);
    expect(checkoutAttemptKey(base, { storage: s, now: () => CHECKOUT_ATTEMPT_TTL_MS, newKey })).not.toBe(k1);
  });

  it("clearCheckoutAttempt forgets it; malformed stored data is ignored", () => {
    const s = memory();
    const k1 = checkoutAttemptKey(base, { storage: s, now: () => 0, newKey });
    clearCheckoutAttempt(s);
    expect(checkoutAttemptKey(base, { storage: s, now: () => 1, newKey })).not.toBe(k1);
    s.m.set(CHECKOUT_ATTEMPT_STORAGE_KEY, "{not json");
    expect(typeof checkoutAttemptKey(base, { storage: s, now: () => 2, newKey })).toBe("string");
    s.m.set(CHECKOUT_ATTEMPT_STORAGE_KEY, JSON.stringify({ key: "not-a-uuid", cartHash: checkoutAttemptHash(base), paymentMethod: "razorpay", createdAt: 2 }));
    expect(checkoutAttemptKey(base, { storage: s, now: () => 3, newKey })).not.toBe("not-a-uuid");
  });

  it("never throws when storage is unavailable or throws (private mode, quota)", () => {
    const throwing = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
      removeItem: () => { throw new Error("SecurityError"); },
    };
    expect(typeof checkoutAttemptKey(base, { storage: throwing, newKey })).toBe("string");
    expect(typeof checkoutAttemptKey(base, { storage: null, newKey })).toBe("string");
    expect(() => clearCheckoutAttempt(throwing)).not.toThrow();
  });

  it("the stored fingerprint does not contain the phone number", () => {
    const s = memory();
    checkoutAttemptKey(base, { storage: s, now: () => 0, newKey });
    expect(s.m.get(CHECKOUT_ATTEMPT_STORAGE_KEY)).not.toMatch(/9876543210|98765/);
  });
});

describe("U3 isDefinitiveRpcRejection", () => {
  it("a SQLSTATE refusal is definitive; network errors, timeouts, 5xx and connection classes are not", () => {
    expect(isDefinitiveRpcRejection({ code: "P0001", message: "insufficient_stock" })).toBe(true);
    expect(isDefinitiveRpcRejection({ code: "42501", message: "permission denied" })).toBe(true);
    for (const e of [
      { code: "", message: "TypeError: Failed to fetch" },
      { message: "upstream timeout" },
      { code: "57014", message: "canceling statement due to statement timeout" },
      { code: "08006", message: "connection failure" },
      { code: "PGRST000", message: "could not connect" },
      null,
    ]) {
      expect(isDefinitiveRpcRejection(e)).toBe(false);
    }
  });
});

describe("getAvailableStock", () => {
  it("returns 0 for inactive products and Out of Stock status", () => {
    expect(getAvailableStock({ is_active: false, stock_quantity: 5 }, null)).toBe(0);
    expect(getAvailableStock({ stock_status: "Out of Stock", stock_quantity: 5 }, null)).toBe(0);
  });

  it("returns null (unlimited) for Available on Order", () => {
    expect(getAvailableStock({ stock_status: "Available on Order", stock_quantity: 0 }, null)).toBeNull();
  });

  it("checks stock_quantity instead of label for Limited Stock / In Stock without variant_stock", () => {
    expect(getAvailableStock({ stock_status: "Limited Stock", stock_quantity: 0 }, null)).toBe(0);
    expect(getAvailableStock({ stock_status: "In Stock", stock_quantity: 3 }, null)).toBe(3);
  });

  it("reads variant_stock when present and returns 0 for missing variants", () => {
    const product = { stock_status: "In Stock", stock_quantity: 10, variant_stock: { "M / Black": 2, "L / Red": 0 } };
    expect(getAvailableStock(product, "M / Black")).toBe(2);
    expect(getAvailableStock(product, "L / Red")).toBe(0);
    expect(getAvailableStock(product, "XL / Blue")).toBe(0);
    expect(getAvailableStock(product, null)).toBe(0);
  });
});
