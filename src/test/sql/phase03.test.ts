// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

// ------------------------------------------------------------------
// Apply order (see supabase/sql/phase-03/README.md "Apply order"):
// 001 -> 002 -> 003, applied together as ONE script (one implicit
// Postgres transaction, since a multi-statement query sent in a single
// message commits atomically) rather than as three separate `exec` calls.
// That is the chosen safe order: 002 and 003 both depend on objects
// 001 creates (order_status_history, the new `orders` columns), so 001
// cannot run after either of them; and applying all three atomically
// means no other session ever observes 001's CHECK constraint without
// 003's fixed create_order() (or vice versa) - there is no window in
// which a live create_order() call could write a status value the new
// CHECK constraint rejects.
// ------------------------------------------------------------------
const PHASE_03_FILES = [
  "supabase/sql/phase-03/001_order_status.sql",
  "supabase/sql/phase-03/002_order_rpcs.sql",
  "supabase/sql/phase-03/003_create_order_v2.sql",
];

const phase03Sql = () => PHASE_03_FILES.map(readSql).join("\n");

async function applyPhase03(sb: SupabaseDb) {
  await sb.admin(phase03Sql());
}

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

async function rpcErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the call to raise, but it did not");
}

// ------------------------------------------------------------------
// Fixture helpers (run as the superuser - like the Supabase SQL editor -
// bypassing RLS, exactly like the Phase 2 fixtures in
// supabase/sql/phase-02/tests/phase02_checks.sql).
// ------------------------------------------------------------------
async function insertAuthUser(sb: SupabaseDb, id: string, email: string) {
  await sb.db.query(
    `INSERT INTO auth.users (
       instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
       created_at, updated_at, confirmation_token, recovery_token,
       email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin
     ) VALUES (
       '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(),
       now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false
     ) ON CONFLICT (id) DO NOTHING`,
    [id, email]
  );
}

async function grantAdmin(sb: SupabaseDb, userId: string) {
  await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [
    userId,
  ]);
}

interface ProductFixture {
  id?: string;
  stockQuantity?: number;
  stockStatus?: string;
  variantStock?: Record<string, number>;
  isActive?: boolean;
}

async function insertProduct(sb: SupabaseDb, overrides: ProductFixture = {}): Promise<string> {
  const id = overrides.id ?? randomUUID();
  const stockQuantity = overrides.stockQuantity ?? 10;
  const stockStatus = overrides.stockStatus ?? "In Stock";
  const variantStock = overrides.variantStock ?? {};
  const isActive = overrides.isActive ?? true;
  await sb.db.query(
    `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
     VALUES ($1, 'Phase03 Test Product', 'TestBrand', 'bike', 'bike', 1000, $2, $3, $4::jsonb, $5)`,
    [id, stockQuantity, stockStatus, JSON.stringify(variantStock), isActive]
  );
  return id;
}

async function insertOrderDirect(
  sb: SupabaseDb,
  opts: {
    id?: string;
    userId?: string | null;
    phone?: string;
    orderStatus: string;
    paymentStatus?: string;
  }
): Promise<string> {
  const id = opts.id ?? randomUUID();
  await sb.db.query(
    `INSERT INTO orders (id, user_id, customer_name, customer_email, customer_phone, delivery_address, items, total_amount, payment_method, order_status, payment_status)
     VALUES ($1, $2, 'Fixture Customer', 'fixture@example.com', $3, 'Fixture address, Chennai', '[]'::jsonb, 100, 'cod', $4, $5)`,
    [id, opts.userId ?? null, opts.phone ?? "9999900000", opts.orderStatus, opts.paymentStatus ?? "pending"]
  );
  return id;
}

async function getProduct(sb: SupabaseDb, id: string) {
  const r = await sb.db.query<{ stock_quantity: number; variant_stock: unknown; stock_status: string }>(
    "SELECT stock_quantity, variant_stock, stock_status FROM db_products WHERE id = $1",
    [id]
  );
  return r.rows[0];
}

async function getOrder(sb: SupabaseDb, id: string) {
  const r = await sb.db.query<Record<string, unknown>>("SELECT * FROM orders WHERE id = $1", [id]);
  return r.rows[0];
}

async function getHistory(sb: SupabaseDb, orderId: string) {
  const r = await sb.db.query<Record<string, unknown>>(
    "SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id",
    [orderId]
  );
  return r.rows;
}

// RPC call helpers, going through `sb.as()` exactly the way PostgREST would.
async function callCreateOrder(
  sb: SupabaseDb,
  who: Who,
  args: {
    items: unknown;
    phone: string;
    name?: string;
    address?: string;
    paymentMethod?: string;
    idempotencyKey?: string | null;
    expectedTotal?: number | null;
  }
) {
  const customer = {
    name: args.name ?? "Jane Doe",
    phone: args.phone,
    address: args.address ?? "123 Main Street, Chennai",
  };
  const rows = await sb.as<{ result: unknown }>(
    who,
    "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid, $5::numeric) AS result",
    [
      JSON.stringify(args.items),
      JSON.stringify(customer),
      args.paymentMethod ?? "cod",
      args.idempotencyKey ?? randomUUID(),
      args.expectedTotal ?? null,
    ]
  );
  return asJson<{ order_id: string; order_number: string; total_amount: number; created: boolean }>(
    rows[0].result
  );
}

async function callAdminSetOrderStatus(sb: SupabaseDb, who: Who, orderId: string, newStatus: string, note: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_set_order_status($1::uuid, $2, $3) AS result", [
    orderId,
    newStatus,
    note,
  ]);
  return asJson<{ order_id: string; previous_status: string; order_status: string }>(rows[0].result);
}

async function callCustomerCancelOrder(sb: SupabaseDb, who: Who, orderId: string, reason: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT customer_cancel_order($1::uuid, $2) AS result", [
    orderId,
    reason,
  ]);
  return asJson<{ order_id: string; order_status: string }>(rows[0].result);
}

async function callAdminSetPaymentStatus(sb: SupabaseDb, who: Who, orderId: string, newStatus: string, note: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_set_payment_status($1::uuid, $2, $3) AS result", [
    orderId,
    newStatus,
    note,
  ]);
  return asJson<{ order_id: string; previous_payment_status: string; payment_status: string }>(rows[0].result);
}

describe("Phase 3 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  let admin: Who;
  let customerA: Who;
  let customerB: Who;

  const adminId = "22222222-2222-2222-2222-222222222222";
  const customerAId = "11111111-1111-1111-1111-111111111111";
  const customerBId = "33333333-3333-3333-3333-333333333333";

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyPhase03(sb);

    await insertAuthUser(sb, adminId, "phase03-admin@example.com");
    await insertAuthUser(sb, customerAId, "phase03-customer-a@example.com");
    await insertAuthUser(sb, customerBId, "phase03-customer-b@example.com");
    await grantAdmin(sb, adminId);

    admin = { role: "authenticated", sub: adminId, email: "phase03-admin@example.com" };
    customerA = { role: "authenticated", sub: customerAId, email: "phase03-customer-a@example.com" };
    customerB = { role: "authenticated", sub: customerBId, email: "phase03-customer-b@example.com" };
  }, 120_000);

  it("applies Phase 2 + Phase 3 a second time without errors (idempotent)", async () => {
    const fresh = await createSupabaseDb(PHASE_02);
    await applyPhase03(fresh);
    await expect(applyPhase03(fresh)).resolves.toBeUndefined();
  }, 120_000);

  // ----------------------------------------------------------------
  // Legacy status mapping + history backfill (needs its own db, with
  // legacy order rows inserted BEFORE Phase 3 is applied).
  // ----------------------------------------------------------------
  describe("legacy status mapping and history backfill", () => {
    it("maps known legacy values, leaves an unknown one, and backfills history", async () => {
      const legacy = await createSupabaseDb(PHASE_02);

      const idPlaced = await insertOrderDirect(legacy, { orderStatus: "order placed" });
      const idToBeDelivered = await insertOrderDirect(legacy, { orderStatus: "to_be_delivered" });
      const idNull = randomUUID();
      await legacy.db.query(
        `INSERT INTO orders (id, customer_name, customer_phone, delivery_address, items, total_amount, payment_method, order_status)
         VALUES ($1, 'Fixture Customer', '9999900001', 'Fixture address', '[]'::jsonb, 100, 'cod', NULL)`,
        [idNull]
      );
      const idReadyForDispatch = await insertOrderDirect(legacy, { orderStatus: "ready for dispatch" });
      const idOutForDelivery = await insertOrderDirect(legacy, { orderStatus: "out for delivery" });
      const idDelivered = await insertOrderDirect(legacy, { orderStatus: "delivered" });
      const idUnknown = await insertOrderDirect(legacy, { orderStatus: "awaiting_pickup_at_depot" });

      const notices = await legacy.script(readSql("supabase/sql/phase-03/001_order_status.sql"));
      expect(notices.some((n) => /left NOT VALID: 1 row\(s\)/.test(n))).toBe(true);

      const mapped = await Promise.all(
        [idPlaced, idToBeDelivered, idNull, idReadyForDispatch, idOutForDelivery, idDelivered, idUnknown].map((id) =>
          getOrder(legacy, id)
        )
      );
      expect(mapped[0].order_status).toBe("placed");
      expect(mapped[1].order_status).toBe("placed");
      expect(mapped[2].order_status).toBe("placed");
      expect(mapped[3].order_status).toBe("packed");
      expect(mapped[4].order_status).toBe("out_for_delivery");
      expect(mapped[5].order_status).toBe("delivered");
      expect(mapped[6].order_status).toBe("awaiting_pickup_at_depot"); // left unmapped

      const constraintRow = await legacy.db.query<{ convalidated: boolean }>(
        "SELECT convalidated FROM pg_constraint WHERE conname = 'orders_order_status_check'"
      );
      expect(constraintRow.rows[0].convalidated).toBe(false);

      // Every one of the seven orders above got exactly one backfilled
      // history row (actor 'system'), including the unknown-status one.
      for (const id of [idPlaced, idToBeDelivered, idNull, idReadyForDispatch, idOutForDelivery, idDelivered, idUnknown]) {
        const hist = await getHistory(legacy, id);
        expect(hist).toHaveLength(1);
        expect(hist[0].actor_role).toBe("system");
        expect(hist[0].kind).toBe("status");
        expect(hist[0].from_value).toBeNull();
        expect(String(hist[0].note)).toMatch(/^backfill:/);
      }
    }, 120_000);

    it("leaves the CHECK constraint VALID when every legacy value is known", async () => {
      const legacy = await createSupabaseDb(PHASE_02);
      await insertOrderDirect(legacy, { orderStatus: "order placed" });
      await insertOrderDirect(legacy, { orderStatus: "delivered" });

      await legacy.admin(readSql("supabase/sql/phase-03/001_order_status.sql"));

      const constraintRow = await legacy.db.query<{ convalidated: boolean }>(
        "SELECT convalidated FROM pg_constraint WHERE conname = 'orders_order_status_check'"
      );
      expect(constraintRow.rows[0].convalidated).toBe(true);
    }, 120_000);
  });

  // ----------------------------------------------------------------
  // Status transitions
  // ----------------------------------------------------------------
  describe("admin_set_order_status transitions", () => {
    it("walks the full happy path placed -> confirmed -> packed -> shipped -> out_for_delivery -> delivered", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });

      let r = await callAdminSetOrderStatus(sb, admin, orderId, "confirmed");
      expect(r).toEqual({ order_id: orderId, previous_status: "placed", order_status: "confirmed" });

      r = await callAdminSetOrderStatus(sb, admin, orderId, "packed");
      expect(r.order_status).toBe("packed");

      r = await callAdminSetOrderStatus(sb, admin, orderId, "shipped");
      expect(r.order_status).toBe("shipped");

      r = await callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery");
      expect(r.order_status).toBe("out_for_delivery");

      r = await callAdminSetOrderStatus(sb, admin, orderId, "delivered");
      expect(r.order_status).toBe("delivered");

      const hist = await getHistory(sb, orderId);
      expect(hist.map((h) => h.to_value)).toEqual(["confirmed", "packed", "shipped", "out_for_delivery", "delivered"]);
      expect(hist.every((h) => h.actor_role === "admin")).toBe(true);
    });

    it("allows packed -> out_for_delivery directly (skipping shipped)", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const r = await callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery");
      expect(r.order_status).toBe("out_for_delivery");
    });

    it("allows shipped -> delivered directly", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "shipped" });
      const r = await callAdminSetOrderStatus(sb, admin, orderId, "delivered");
      expect(r.order_status).toBe("delivered");
    });

    it("allows cancellation from placed, confirmed and packed", async () => {
      for (const from of ["placed", "confirmed", "packed"]) {
        const orderId = await insertOrderDirect(sb, { orderStatus: from });
        const r = await callAdminSetOrderStatus(sb, admin, orderId, "cancelled", "admin test cancel");
        expect(r.order_status).toBe("cancelled");
        const order = await getOrder(sb, orderId);
        expect(order.cancelled_at).not.toBeNull();
        expect(order.cancel_reason).toBe("admin test cancel");
      }
    });

    it("rejects at least 5 disallowed transitions with invalid_transition:<from>-><to>", async () => {
      const cases: Array<[string, string]> = [
        ["placed", "packed"],
        ["placed", "shipped"],
        ["confirmed", "shipped"],
        ["shipped", "cancelled"],
        ["out_for_delivery", "cancelled"],
        ["delivered", "confirmed"],
        ["cancelled", "placed"],
      ];
      for (const [from, to] of cases) {
        const orderId = await insertOrderDirect(sb, { orderStatus: from });
        const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, to));
        expect(msg).toContain(`invalid_transition:${from}->${to}`);
      }
    });

    it("rejects an unknown status value with invalid_status", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, "teleported"));
      expect(msg).toContain("invalid_status");
    });

    it("rejects a missing order with order_not_found", async () => {
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, randomUUID(), "confirmed"));
      expect(msg).toContain("order_not_found");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, customerA, orderId, "confirmed"));
      expect(msg).toContain("not_authorized");
    });
  });

  // ----------------------------------------------------------------
  // Cancellation + exactly-once restock
  // ----------------------------------------------------------------
  describe("cancellation and stock release", () => {
    it("admin cancel restores stock_quantity and variant_stock exactly once", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, variant_key: "M", quantity: 3 }],
        phone: "9888800001",
      });

      const afterOrder = await getProduct(sb, productId);
      expect(afterOrder.stock_quantity).toBe(7);
      expect((afterOrder.variant_stock as Record<string, number>).M).toBe(1);

      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled", "test");

      const afterCancel = await getProduct(sb, productId);
      expect(afterCancel.stock_quantity).toBe(10);
      expect((afterCancel.variant_stock as Record<string, number>).M).toBe(4);

      const orderRow = await getOrder(sb, order.order_id);
      expect(orderRow.stock_released_at).not.toBeNull();

      // A direct second call to the internal release function (bypassing
      // the RPC's own transition guard entirely) must be a true no-op:
      // _release_order_stock's "exactly once" guard, not just the state
      // machine, is what's protecting the stock here.
      await sb.db.query("SELECT _release_order_stock($1)", [order.order_id]);
      const afterSecondRelease = await getProduct(sb, productId);
      expect(afterSecondRelease.stock_quantity).toBe(10);
      expect((afterSecondRelease.variant_stock as Record<string, number>).M).toBe(4);

      // And the RPC path for a second cancel attempt raises instead of
      // silently restocking again.
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled"));
      expect(msg).toContain("invalid_transition:cancelled->cancelled");
      const afterSecondAttempt = await getProduct(sb, productId);
      expect(afterSecondAttempt.stock_quantity).toBe(10);
    });

    it("does not restock backorder lines", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 5, stockStatus: "Available on Order" });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 3 }],
        phone: "9888800002",
      });

      const afterOrder = await getProduct(sb, productId);
      expect(afterOrder.stock_quantity).toBe(5); // backorder: untouched at checkout

      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled");

      const afterCancel = await getProduct(sb, productId);
      expect(afterCancel.stock_quantity).toBe(5); // still untouched: backorder lines are skipped
    });

    it("refuses direct calls to _release_order_stock from anon or authenticated users", async () => {
      const anonCall = sb.as({ role: "anon" }, "SELECT _release_order_stock($1)", ["00000000-0000-0000-0000-000000000000"]);
      await expect(anonCall).rejects.toThrow(/permission denied/i);

      const authCall = sb.as({ role: "authenticated", sub: "11111111-1111-1111-1111-111111111111" }, "SELECT _release_order_stock($1)", ["00000000-0000-0000-0000-000000000000"]);
      await expect(authCall).rejects.toThrow(/permission denied/i);
    });

    it("sets stock_released_at even for a legacy order with no order_items", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      await callAdminSetOrderStatus(sb, admin, orderId, "cancelled");
      const order = await getOrder(sb, orderId);
      expect(order.stock_released_at).not.toBeNull();
    });
  });

  // ----------------------------------------------------------------
  // customer_cancel_order
  // ----------------------------------------------------------------
  describe("customer_cancel_order", () => {
    it("lets a customer cancel their own placed order", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerAId });
      const r = await callCustomerCancelOrder(sb, customerA, orderId, "changed my mind");
      expect(r).toEqual({ order_id: orderId, order_status: "cancelled" });
      const order = await getOrder(sb, orderId);
      expect(order.cancel_reason).toBe("changed my mind");
      expect(order.cancelled_by).toBe(customerAId);
    });

    it("refuses to cancel a confirmed order with cannot_cancel:confirmed", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "confirmed", userId: customerAId });
      const msg = await rpcErrorOf(callCustomerCancelOrder(sb, customerA, orderId));
      expect(msg).toContain("cannot_cancel:confirmed");
    });

    it("refuses to cancel another customer's order with order_not_found", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerBId });
      const msg = await rpcErrorOf(callCustomerCancelOrder(sb, customerA, orderId));
      expect(msg).toContain("order_not_found");
    });

    it("refuses anon with not_authenticated", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callCustomerCancelOrder(sb, { role: "anon" }, orderId));
      expect(msg).toContain("not_authenticated");
    });
  });

  // ----------------------------------------------------------------
  // Guard trigger
  // ----------------------------------------------------------------
  describe("orders_guard_status_payment", () => {
    it("rejects a direct UPDATE of order_status, even by an admin through RLS", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE orders SET order_status = 'confirmed' WHERE id = $1", [orderId])
      );
      expect(msg).toContain("status_change_via_rpc_only");
      const order = await getOrder(sb, orderId);
      expect(order.order_status).toBe("placed");
    });

    it("rejects a direct UPDATE of payment_status", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE orders SET payment_status = 'paid' WHERE id = $1", [orderId])
      );
      expect(msg).toContain("status_change_via_rpc_only");
    });

    it("does not interfere with unrelated columns", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      await expect(
        sb.as(admin, "UPDATE orders SET delivery_address = 'New address' WHERE id = $1", [orderId])
      ).resolves.toBeTruthy();
    });
  });

  // ----------------------------------------------------------------
  // Payment status
  // ----------------------------------------------------------------
  describe("admin_set_payment_status", () => {
    it("allows pending -> paid", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", paymentStatus: "pending" });
      const r = await callAdminSetPaymentStatus(sb, admin, orderId, "paid");
      expect(r).toEqual({ order_id: orderId, previous_payment_status: "pending", payment_status: "paid" });
    });

    it("rejects pending -> refunded with invalid_payment_transition", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", paymentStatus: "pending" });
      const msg = await rpcErrorOf(callAdminSetPaymentStatus(sb, admin, orderId, "refunded"));
      expect(msg).toContain("invalid_payment_transition:pending->refunded");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callAdminSetPaymentStatus(sb, customerA, orderId, "paid"));
      expect(msg).toContain("not_authorized");
    });

    it("writes a payment history row distinct from status rows", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      await callAdminSetPaymentStatus(sb, admin, orderId, "paid", "cash collected");
      const hist = await getHistory(sb, orderId);
      const paymentRows = hist.filter((h) => h.kind === "payment");
      expect(paymentRows).toHaveLength(1);
      expect(paymentRows[0]).toMatchObject({ from_value: "pending", to_value: "paid", actor_role: "admin" });
    });
  });

  // ----------------------------------------------------------------
  // Per-phone open-order limit
  // ----------------------------------------------------------------
  describe("per-phone open-order limit", () => {
    it("allows 2 open orders per phone, rejects the 3rd, and frees a slot once one is confirmed", async () => {
      const phone = "9777700001";
      const productId = await insertProduct(sb, { stockQuantity: 100 });
      const who: Who = { role: "anon" };
      const item = { items: [{ product_id: productId, quantity: 1 }], phone };

      const first = await callCreateOrder(sb, who, item);
      const second = await callCreateOrder(sb, who, item);
      expect(first.created).toBe(true);
      expect(second.created).toBe(true);

      const msg = await rpcErrorOf(callCreateOrder(sb, who, item));
      expect(msg).toContain("too_many_open_orders");

      await callAdminSetOrderStatus(sb, admin, first.order_id, "confirmed");

      const third = await callCreateOrder(sb, who, item);
      expect(third.created).toBe(true);
    });
  });

  // ----------------------------------------------------------------
  // create_order v2: initial history row
  // ----------------------------------------------------------------
  describe("create_order writes an initial history row", () => {
    it("records actor_role 'guest' for an anonymous checkout", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone: "9666600001",
      });
      const hist = await getHistory(sb, order.order_id);
      expect(hist).toHaveLength(1);
      expect(hist[0]).toMatchObject({ kind: "status", from_value: null, to_value: "placed", actor_role: "guest" });
    });

    it("records actor_role 'customer' for a signed-in checkout", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, customerA, {
        items: [{ product_id: productId, quantity: 1 }],
        phone: "9666600002",
      });
      const hist = await getHistory(sb, order.order_id);
      expect(hist).toHaveLength(1);
      expect(hist[0]).toMatchObject({ actor_role: "customer", actor_id: customerAId });
    });
  });

  // ----------------------------------------------------------------
  // order_status_history RLS
  // ----------------------------------------------------------------
  describe("order_status_history RLS", () => {
    it("lets a customer read only their own order's history", async () => {
      const orderA = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerAId });
      const orderB = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerBId });
      await callAdminSetOrderStatus(sb, admin, orderA, "confirmed");
      await callAdminSetOrderStatus(sb, admin, orderB, "confirmed");

      const ownHistory = await sb.as(customerA, "SELECT * FROM order_status_history WHERE order_id = $1", [orderA]);
      expect(ownHistory.length).toBeGreaterThan(0);

      const othersHistory = await sb.as(customerA, "SELECT * FROM order_status_history WHERE order_id = $1", [orderB]);
      expect(othersHistory).toEqual([]);
    });

    it("lets an admin read any order's history", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerBId });
      await callAdminSetOrderStatus(sb, admin, orderId, "confirmed");
      const rows = await sb.as(admin, "SELECT * FROM order_status_history WHERE order_id = $1", [orderId]);
      expect(rows.length).toBeGreaterThan(0);
    });

    it("refuses anon entirely", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerAId });
      const rows = await sb.as({ role: "anon" }, "SELECT * FROM order_status_history WHERE order_id = $1", [orderId]);
      expect(rows).toEqual([]);
    });
  });
});
