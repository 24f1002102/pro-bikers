/**
 * Pure cart logic: no Supabase calls, no React, no localStorage access here (CartContext owns the side effects).
 * Keeping this file pure makes it fully unit-testable (see src/test/cart.test.ts).
 */

export const CART_STORAGE_VERSION = 2;

export interface CartLineIssue {
  /** The product no longer exists, or is not active. */
  unavailable?: boolean;
  /** The product exists but there isn't enough stock for the quantity in the cart. */
  insufficientStock?: boolean;
  /** The server price differs from the price stored on the line. */
  priceChanged?: boolean;
  /** Customer-friendly summary of the issue, always set when any flag above is set. */
  message: string;
}

export interface CartItem {
  lineId: string;
  /** The product's real database UUID. Required: items without one must never reach the cart. */
  productId: string;
  /** The exact key used to look up `variant_stock`, or null when the product has no variants. */
  variantKey: string | null;
  name: string;
  brand: string;
  image: string;
  size: string;
  color: string;
  price: number;
  quantity: number;
  /** Set by `applyRevalidation`; stripped before persisting to storage. */
  issues?: CartLineIssue;
}

export interface NewCartLine {
  productId: string;
  variantKey: string | null;
  name: string;
  brand: string;
  image: string;
  size: string;
  color: string;
  price: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** The exact identity of a cart line: one product plus one resolved variant. */
export function makeLineId(productId: string, variantKey: string | null): string {
  return `${productId}::${variantKey ?? ""}`;
}

/**
 * Resolves the exact key used to look up a product's `variant_stock` map, mirroring the rule used by
 * DBProductPage.tsx and ProductPage.tsx: "{size} / {color}" when both are chosen, just the size or just the
 * color when only one applies, and null when the product carries no variants at all.
 */
export function resolveVariantKey(
  variantStock: Record<string, number> | null | undefined,
  size: string | null | undefined,
  color: string | null | undefined
): string | null {
  if (!variantStock || Object.keys(variantStock).length === 0) return null;
  if (size && color) return `${size} / ${color}`;
  if (size) return size;
  if (color) return color;
  return null;
}

/** Adds a line, merging into an existing line with the same product + variant (by lineId). */
export function addLine(items: CartItem[], input: NewCartLine, quantity: number = 1): CartItem[] {
  const safeQty = Math.max(1, Math.floor(Number(quantity)) || 1);
  const lineId = makeLineId(input.productId, input.variantKey);
  const idx = items.findIndex((i) => i.lineId === lineId);
  if (idx >= 0) {
    const next = [...items];
    const existing = next[idx];
    next[idx] = {
      ...existing,
      quantity: existing.quantity + safeQty,
      price: input.price,
      name: input.name,
      brand: input.brand,
      image: input.image,
      issues: undefined,
    };
    return next;
  }
  const newItem: CartItem = {
    lineId,
    productId: input.productId,
    variantKey: input.variantKey,
    name: input.name,
    brand: input.brand,
    image: input.image,
    size: input.size,
    color: input.color,
    price: input.price,
    quantity: safeQty,
  };
  return [...items, newItem];
}

/**
 * quantity <= 0 removes the line, matching the previous behaviour. Changing the quantity clears any stale
 * `issues` (R-02): the flag was computed against the old quantity (e.g. "Only 2 units available." at qty 5),
 * so it must not keep blocking checkout once the customer has adjusted it. The next `revalidate()` (on drawer
 * open, or opening the checkout modal) re-checks the new quantity and re-flags it if it's still a problem.
 */
export function updateLineQuantity(items: CartItem[], lineId: string, quantity: number): CartItem[] {
  if (quantity <= 0) {
    return items.filter((i) => i.lineId !== lineId);
  }
  return items.map((i) => (i.lineId === lineId ? { ...i, quantity, issues: undefined } : i));
}

export function removeLine(items: CartItem[], lineId: string): CartItem[] {
  return items.filter((i) => i.lineId !== lineId);
}

/** Strips the transient `issues` field and stamps the storage version. */
export function serializeCart(items: CartItem[]): string {
  const clean = items.map(({ issues: _issues, ...rest }) => rest);
  return JSON.stringify({ v: CART_STORAGE_VERSION, items: clean });
}

/**
 * Parses a persisted cart. Any entry that is malformed, or carries a legacy (pre-v2, numeric or missing)
 * product id, is silently dropped rather than crashing the app or re-entering the cart with a bad identity.
 */
export function deserializeCart(raw: string | null | undefined): CartItem[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { v?: unknown }).v !== CART_STORAGE_VERSION ||
    !Array.isArray((parsed as { items?: unknown }).items)
  ) {
    return [];
  }

  const result: CartItem[] = [];
  for (const entry of (parsed as { items: unknown[] }).items) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (!isUuid(e.productId)) continue; // drops malformed/legacy numeric-id entries
    const variantKey = e.variantKey === null || typeof e.variantKey === "string" ? (e.variantKey as string | null) : null;
    const quantity = Number(e.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    if (
      typeof e.name !== "string" ||
      typeof e.brand !== "string" ||
      typeof e.image !== "string" ||
      typeof e.size !== "string" ||
      typeof e.color !== "string"
    ) {
      continue;
    }
    const price = Number(e.price);
    result.push({
      lineId: makeLineId(e.productId as string, variantKey),
      productId: e.productId as string,
      variantKey,
      name: e.name,
      brand: e.brand,
      image: e.image,
      size: e.size,
      color: e.color,
      price: Number.isFinite(price) ? price : 0,
      quantity: Math.floor(quantity),
    });
  }
  return result;
}

/** The shape read back from `db_products` for revalidation (see the contract's CartContext.revalidate()). */
export interface RevalidationRow {
  id: string;
  name?: string;
  price: number;
  is_active?: boolean;
  stock_quantity?: number;
  stock_status?: string;
  variant_stock?: Record<string, number> | null;
  images?: unknown;
}

/**
 * Returns the maximum orderable units for a product/variant using the same rule as `create_order`:
 * - `0` when inactive, Out of Stock, or the selected variant does not exist in `variant_stock`
 * - `null` when unlimited (`stock_status === "Available on Order"` or no numeric stock count is provided)
 * - non-negative integer otherwise
 */
export function getAvailableStock(
  product: {
    is_active?: boolean;
    stock_status?: string | null;
    stock_quantity?: number | null;
    variant_stock?: Record<string, number> | null;
  },
  variantKey: string | null
): number | null {
  if (product.is_active === false) return 0;
  if (product.stock_status === "Available on Order") return null;

  const variantStock =
    product.variant_stock && Object.keys(product.variant_stock).length > 0
      ? product.variant_stock
      : null;

  if (variantStock) {
    if (!variantKey || !(variantKey in variantStock)) return 0;
    return Math.max(0, Number(variantStock[variantKey] ?? 0));
  }

  if (product.stock_status === "Out of Stock") return 0;
  if (typeof product.stock_quantity === "number") {
    return Math.max(0, product.stock_quantity);
  }
  return null;
}

/**
 * Re-checks every cart line against fresh product rows: updates the price and flags lines that are
 * `unavailable` (missing or inactive) or `insufficientStock` (not enough stock for the quantity), using the
 * same variant and "Available on Order" backorder rule as `create_order`.
 */
export function applyRevalidation(items: CartItem[], rows: RevalidationRow[]): CartItem[] {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  return items.map((item) => {
    const row = byId.get(item.productId);
    if (!row || row.is_active === false) {
      return { ...item, issues: { unavailable: true, message: "No longer available." } };
    }

    const priceChanged = typeof row.price === "number" && row.price !== item.price;
    const nextItem: CartItem = {
      ...item,
      price: typeof row.price === "number" ? row.price : item.price,
      issues: undefined,
    };

    if (row.stock_status === "Available on Order") {
      if (priceChanged) nextItem.issues = { priceChanged: true, message: "The price has changed." };
      return nextItem;
    }

    const variantStock = row.variant_stock && Object.keys(row.variant_stock).length > 0 ? row.variant_stock : null;
    if (variantStock && (!item.variantKey || !(item.variantKey in variantStock))) {
      return { ...nextItem, issues: { unavailable: true, message: "This size/colour is no longer available." } };
    }

    const available = getAvailableStock(
      {
        is_active: row.is_active,
        stock_status: row.stock_status,
        stock_quantity: row.stock_quantity ?? 0,
        variant_stock: row.variant_stock,
      },
      item.variantKey
    );

    if (available !== null && available < item.quantity) {
      return {
        ...nextItem,
        issues: {
          insufficientStock: true,
          message: available > 0 ? `Only ${available} unit${available === 1 ? "" : "s"} available.` : "Out of stock.",
        },
      };
    }

    if (priceChanged) nextItem.issues = { priceChanged: true, message: "The price has changed." };
    return nextItem;
  });
}

export interface OrderPayloadLine {
  product_id: string;
  variant_key: string | null;
  size: string | null;
  color: string | null;
  quantity: number;
}

/** Only unavailable or insufficient-stock lines block checkout; a price change is informational (the shown price is
 * already the live one) and must never dead-end the customer. Shared by the cart drawer and the checkout modal. */
export function hasBlockingIssues(items: CartItem[]): boolean {
  return items.some((item) => !!(item.issues?.unavailable || item.issues?.insufficientStock));
}

/** Builds `p_items` for `create_order`. Never includes a price: the server is the only source of truth for price. */
export function buildOrderPayload(items: CartItem[]): OrderPayloadLine[] {
  return items.map((item) => ({
    product_id: item.productId,
    variant_key: item.variantKey,
    size: item.size || null,
    color: item.color || null,
    quantity: item.quantity,
  }));
}

/**
 * Maps every error code in the phase-02 contract's shared error table to a customer-friendly message.
 * RPC errors arrive as `error.message` shaped like `<code>` or `<code>:<detail>`; this splits on the first ':'.
 */
export function parseRpcError(message: string | null | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  const idx = message.indexOf(":");
  const code = idx === -1 ? message : message.slice(0, idx);
  const detail = idx === -1 ? undefined : message.slice(idx + 1);

  switch (code) {
    case "invalid_customer":
      switch (detail) {
        case "name":
          return "Please enter your full name (2-100 characters).";
        case "phone":
          return "Please enter a valid phone number (10-15 digits).";
        case "address":
          return "Please enter a complete delivery address (10-500 characters).";
        case "email":
          return "Please enter a valid email address.";
        case "delivery_preference": // Phase 7
          return "Please choose Home Delivery or Store Pickup.";
        default:
          return "Please check your contact details and try again.";
      }
    case "invalid_payment_method":
      return "Please choose Cash on Delivery or Pay Online.";
    case "payment_required": // Phase 10/002: online order not paid yet
      return "This online order hasn't been paid yet. Confirm it once the payment shows as Paid.";
    case "online_payments_unavailable": // Phase 10/004
      return "Online payment isn't available right now. Please choose Cash on Delivery.";
    case "online_payment_requires_login":
      return "Please log in to pay online.";
    case "online_payment_managed_by_razorpay":
      return "Online payments are confirmed and refunded through Razorpay only. Use Refund via Razorpay for refunds.";
    case "payment_fields_via_rpc_only":
      return "Payment details can't be edited directly.";
    case "empty_cart":
      return "Your cart is empty.";
    case "too_many_items":
      return "You can order at most 50 line items at a time. Please remove a few items.";
    case "invalid_quantity":
      return "Please choose a quantity between 1 and 20 for each item.";
    case "product_unavailable":
      return "One of the items in your cart is no longer available.";
    case "variant_required":
      return "Please select a size or colour for one of the items in your cart.";
    case "invalid_variant":
      return "The selected size or colour for one of the items is no longer available.";
    case "insufficient_stock":
      return "One of the items in your cart doesn't have enough stock for the quantity you selected.";
    case "price_changed":
      return "Prices have changed since you added these items. Please review your cart and try again.";
    case "invalid_package":
      return "The selected service package is not available.";
    case "invalid_date":
      return "Please choose a valid weekday (Monday-Friday), today or later.";
    case "invalid_slot":
      return "Please choose a valid time slot.";
    case "slot_full":
      return "That time slot is fully booked. Please choose another.";
    case "invalid_request":
      return `Please check the ${detail || "form"} field and try again.`;
    case "not_authenticated":
      return "Please sign in to continue.";
    // Phase 3 (order lifecycle) error codes, see docs/orchestration/phase-03-contract.md "New error codes".
    case "not_authorized":
      return "You don't have permission to do that.";
    case "order_not_found":
      return "We couldn't find that order.";
    case "invalid_status":
      return "That status isn't recognised. Please refresh and try again.";
    case "invalid_transition":
      return "That status change isn't allowed from the current status. Please refresh and try again.";
    case "cannot_cancel":
      return "This can no longer be cancelled online. Please contact the store.";
    case "invalid_payment_transition":
      return "That payment status change isn't allowed from the current payment status.";
    case "too_many_open_orders":
      return "You already have 2 orders awaiting confirmation for this phone number. Please wait for us to confirm them, or contact the store.";
    case "status_change_via_rpc_only":
      return "Order status can only be changed through the proper workflow. Please refresh and try again.";
    // Phase 6 (service management) error codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 6".
    // Two of this phase's RPCs deliberately reuse codes already handled above (`cannot_cancel`, from
    // customer_cancel_service, and `invalid_transition`, from admin_set_service_status) with the exact same code
    // strings the contract gives for orders; that reuse is intentional per the contract, but means the generic
    // messages above ("order"-worded) also surface for a disallowed service cancel/transition (ORCH generalised the wording at integration). Not duplicated
    // here (a duplicate `case` label would be an ESLint error, and only the first match ever runs); flagged in
    // supabase/sql/phase-06/README.md "Assumptions and deviations" for ORCH to generalise during integration.
    case "request_not_found":
      return "We couldn't find that service request.";
    case "use_estimate":
      return "This status can only be set by creating an estimate for the customer to approve.";
    case "invalid_estimate":
      return "Please check the estimate's line items (each needs a description and a non-negative amount, up to 30 items).";
    case "estimate_not_pending":
      return "This estimate has already been decided or replaced by a newer one.";
    case "invalid_decision":
      return "Please choose Approve or Reject.";
    case "too_late_to_change":
      return "Changes aren't allowed within 24 hours of your appointment. Please call the store.";
    case "cannot_reschedule":
      return "This service request can no longer be rescheduled online. Please call the store.";
    case "service_change_via_rpc_only":
      return "Service status can only be changed through the proper workflow. Please refresh and try again.";
    // Phase 4 (inventory) error codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 4".
    // "not_authorized", "variant_required" and "invalid_variant" are already handled above and are shared
    // with admin_adjust_stock() (same codes, same meaning).
    case "invalid_reason":
      return "Please choose a valid reason for this stock adjustment.";
    case "invalid_delta":
      return "Please enter a non-zero quantity (at most 10,000) - damage must be a negative amount.";
    case "negative_stock":
      return "That adjustment would take stock below zero. Please check the quantity.";
    case "product_not_found":
      return "We couldn't find that product. Please refresh and try again.";
    case "stock_change_via_rpc_only":
      return "Stock can only be changed through Adjust Stock or a sale. Please refresh and try again.";
    // Phase 7 (delivery) error codes, see docs/orchestration/phase-04-06-07-contract.md "Phase 7".
    case "dispatch_details_required":
      return "Please complete the dispatch details (method, courier and tracking) for this order first.";
    case "invalid_dispatch":
      switch (detail) {
        case "method":
          return "Please choose a valid delivery method for this order.";
        case "courier_name":
          return "Please enter a valid courier name (up to 100 characters).";
        case "tracking_number":
          return "Please enter a valid tracking number (up to 50 characters).";
        case "tracking_url":
          return "Please enter a valid tracking link starting with https://.";
        case "delivery_person":
          return "Please enter a valid delivery person name (up to 100 characters).";
        case "note":
          return "Please shorten the dispatch note (up to 500 characters).";
        default:
          return "Please check the dispatch details and try again.";
      }
    case "dispatch_not_allowed":
      return "Dispatch details can't be set for this order in its current status.";
    // Phase 5 (notifications) error codes, see docs/orchestration/phase-05-contract.md.
    case "invalid_setting":
      switch (detail) {
        case "store_notify_email":
          return "Please enter a valid email address, or leave it blank to turn off store notifications.";
        case "store_name":
          return "Please enter a store name of 1 to 100 characters.";
        case "customer_email_hourly_limit":
          return "Please enter a whole number from 1 to 1000 for the hourly email limit.";
        case "notification_retention_days":
          return "Please enter a whole number of days from 7 to 3650 for how long to keep the email log.";
        default:
          return "That setting isn't recognised. Please refresh and try again.";
      }
    // Phase 8 Slice B/C (event registrations), see docs/orchestration/phase-08-contract.md "Slice C".
    // "not_authenticated" and "not_authorized" are already handled above and are shared with these RPCs.
    case "event_not_found":
      return "We couldn't find that event. Please refresh and try again.";
    case "registration_not_found":
      return "You don't have an active registration for this event.";
    // Phase 8 (event registrations + accounting export), see docs/orchestration/phase-08-contract.md "Slice C".
    case "invalid_range":
      return "Please choose a valid date range of at most 366 days.";
    // Phase 9 (Slice S security fixes), see docs/orchestration/phase-09-fix-contract.md.
    case "too_many_open_bookings":
      return "You already have 2 service bookings awaiting completion for this phone number. Please wait for us to get to them, or contact the store.";
    case "idempotency_conflict":
      return "This request can't be repeated from here. Please refresh and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

// ------------------------------------------------------------------
// Checkout attempt key (ORCH review U3, sprint 2026-11-26)
// ------------------------------------------------------------------
//
// create_order is idempotent on p_idempotency_key: a replayed key returns the order it created, but only to the same
// caller (same auth.uid() and the same normalised phone; anyone else gets 'idempotency_conflict' - phase-09/004 P9-08,
// kept in phase-10/001). The key used to live only in component state, so if create_order committed but its response
// was lost and the customer REFRESHED (the cart is still in localStorage), the next submit sent a new key and created a
// second order (double stock reservation). The key is now kept in sessionStorage per attempt and reused while the
// attempt is the same (same cart, payment method, account and phone) and under 30 minutes old.

export const CHECKOUT_ATTEMPT_STORAGE_KEY = "pb_checkout_attempt_v1";
export const CHECKOUT_ATTEMPT_TTL_MS = 30 * 60 * 1000;

export interface CheckoutAttempt {
  key: string;
  /** Hash of what makes it "the same attempt": cart lines, payment method, account, phone. */
  cartHash: string;
  paymentMethod: string;
  createdAt: number;
}

export interface CheckoutAttemptInput {
  items: Pick<CartItem, "productId" | "variantKey" | "quantity">[];
  paymentMethod: string;
  userId: string | null | undefined;
  phone: string;
}

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** sessionStorage, or null when it is unavailable (SSR, private mode, disabled storage). Never throws. */
function sessionStore(): KeyValueStorage | null {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** FNV-1a (32-bit): a stable, short fingerprint. Not a security hash; it only keeps the phone out of storage. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The fingerprint of one checkout attempt. Line order does not matter; quantities, method, account and phone do. */
export function checkoutAttemptHash(input: CheckoutAttemptInput): string {
  const lines = input.items
    .map((i) => `${i.productId}|${i.variantKey ?? ""}|${i.quantity}`)
    .sort()
    .join(";");
  const phone = (input.phone || "").replace(/\D/g, "").slice(-10); // like normalize_phone, for the replay check
  return fnv1a([lines, input.paymentMethod, input.userId ?? "guest", phone].join("#"));
}

function readAttempt(storage: KeyValueStorage | null): CheckoutAttempt | null {
  if (!storage) return null;
  try {
    const parsed = JSON.parse(storage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY) ?? "null") as Partial<CheckoutAttempt> | null;
    if (
      !parsed ||
      typeof parsed.key !== "string" ||
      !isUuid(parsed.key) ||
      typeof parsed.cartHash !== "string" ||
      typeof parsed.paymentMethod !== "string" ||
      typeof parsed.createdAt !== "number"
    ) {
      return null;
    }
    return parsed as CheckoutAttempt;
  } catch {
    return null;
  }
}

/**
 * The idempotency key for this checkout attempt, persisted BEFORE create_order is sent. Reuses the stored key when the
 * cart hash and payment method match and it is under 30 minutes old; otherwise starts a new attempt. When storage is
 * unavailable it still returns a key (in-memory behaviour, as before).
 */
export function checkoutAttemptKey(
  input: CheckoutAttemptInput,
  deps: { storage?: KeyValueStorage | null; now?: () => number; newKey?: () => string } = {}
): string {
  const storage = deps.storage === undefined ? sessionStore() : deps.storage;
  const now = (deps.now ?? Date.now)();
  const cartHash = checkoutAttemptHash(input);
  const existing = readAttempt(storage);
  if (
    existing &&
    existing.cartHash === cartHash &&
    existing.paymentMethod === input.paymentMethod &&
    now - existing.createdAt >= 0 &&
    now - existing.createdAt < CHECKOUT_ATTEMPT_TTL_MS
  ) {
    return existing.key;
  }
  const attempt: CheckoutAttempt = {
    key: (deps.newKey ?? (() => crypto.randomUUID()))(),
    cartHash,
    paymentMethod: input.paymentMethod,
    createdAt: now,
  };
  try {
    storage?.setItem(CHECKOUT_ATTEMPT_STORAGE_KEY, JSON.stringify(attempt));
  } catch {
    /* quota / private mode: the key still works for this page */
  }
  return attempt.key;
}

/** Forget the stored attempt: after success, or after a definitive server rejection. Never throws. */
export function clearCheckoutAttempt(storage: KeyValueStorage | null = sessionStore()): void {
  try {
    storage?.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * True when create_order definitely did NOT create an order: the database answered with a SQLSTATE (a business
 * refusal such as insufficient_stock / invalid_customer, or a permission error). A network error, timeout, 5xx or
 * connection-class code is NOT definitive: the order may exist, so the key must be kept and reused.
 */
export function isDefinitiveRpcRejection(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  const code = error?.code ?? "";
  if (!/^[0-9A-Z]{5}$/.test(code)) return false;
  // 08 connection exception, 53 insufficient resources, 57 operator intervention (incl. statement timeout), 58 system.
  return !/^(08|53|57|58)/.test(code);
}
