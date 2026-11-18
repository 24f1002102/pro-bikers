// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";

// ------------------------------------------------------------------
// Apply order (see supabase/sql/phase-07/README.md "Apply order"):
// Phase 2 -> Phase 3 (001 -> 002 -> 003) -> Phase 7 (001 -> 002 -> 003), each
// phase's files applied together as one script. Phase 7's 002/003 CREATE OR
// REPLACE two functions Phase 3 owns and depend on the columns/constraint
// Phase 7's own 001 adds, so the Phase 7 set cannot run before Phase 3, and
// 001 cannot run after 002/003 within Phase 7 itself.
// ------------------------------------------------------------------
const PHASE_07_FILES = [
  "supabase/sql/phase-07/001_delivery_columns.sql",
  "supabase/sql/phase-07/002_dispatch_and_status.sql",
  "supabase/sql/phase-07/003_create_order_v3.sql",
];

const phase03Sql = () => PHASE_03.map(readSql).join("\n");
const phase07Sql = () => PHASE_07_FILES.map(readSql).join("\n");

async function applyPhase03(sb: SupabaseDb) {
  await sb.admin(phase03Sql());
}

async function applyPhase07(sb: SupabaseDb) {
  await sb.admin(phase07Sql());
}

async function createPhase07Db(): Promise<SupabaseDb> {
  const sb = await createSupabaseDb(PHASE_02);
  await applyPhase03(sb);
  await applyPhase07(sb);
  return sb;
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
// bypassing RLS, exactly like supabase/sql/phase-02/tests/phase02_checks.sql
// and src/test/sql/phase03.test.ts).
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
     VALUES ($1, 'Phase07 Test Product', 'TestBrand', 'bike', 'bike', 1000, $2, $3, $4::jsonb, $5)`,
    [id, stockQuantity, stockStatus, JSON.stringify(variantStock), isActive]
  );
  return id;
}

interface OrderFixtureOpts {
  id?: string;
  userId?: string | null;
  phone?: string;
  orderStatus: string;
  paymentStatus?: string;
  deliveryMethod?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
  deliveryPreference?: string;
}

async function insertOrderDirect(sb: SupabaseDb, opts: OrderFixtureOpts): Promise<string> {
  const id = opts.id ?? randomUUID();
  await sb.db.query(
    `INSERT INTO orders (
       id, user_id, customer_name, customer_email, customer_phone, delivery_address, items,
       total_amount, payment_method, order_status, payment_status, delivery_preference,
       delivery_method, courier_name, tracking_number
     )
     VALUES ($1, $2, 'Fixture Customer', 'fixture@example.com', $3, 'Fixture address, Chennai', '[]'::jsonb, 100, 'cod', $4, $5, $6, $7, $8, $9)`,
    [
      id,
      opts.userId ?? null,
      opts.phone ?? "9999900000",
      opts.orderStatus,
      opts.paymentStatus ?? "pending",
      opts.deliveryPreference ?? "delivery",
      opts.deliveryMethod ?? null,
      opts.courierName ?? null,
      opts.trackingNumber ?? null,
    ]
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
    deliveryPreference?: string;
  }
) {
  const customer: Record<string, unknown> = {
    name: args.name ?? "Jane Doe",
    phone: args.phone,
    address: args.address ?? "123 Main Street, Chennai",
  };
  if (args.deliveryPreference !== undefined) customer.delivery_preference = args.deliveryPreference;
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

async function callAdminSetDispatch(sb: SupabaseDb, who: Who, orderId: string, details: Record<string, unknown>) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_set_dispatch($1::uuid, $2::jsonb) AS result", [
    orderId,
    JSON.stringify(details),
  ]);
  return asJson<Record<string, unknown>>(rows[0].result);
}

describe("Phase 7 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  let admin: Who;
  let customerA: Who;
  let customerB: Who;

  const adminId = "72222222-7222-4222-8222-222222222222";
  const customerAId = "71111111-7111-4111-8111-111111111111";
  const customerBId = "73333333-7333-4333-8333-333333333333";

  beforeAll(async () => {
    sb = await createPhase07Db();

    await insertAuthUser(sb, adminId, "phase07-admin@example.com");
    await insertAuthUser(sb, customerAId, "phase07-customer-a@example.com");
    await insertAuthUser(sb, customerBId, "phase07-customer-b@example.com");
    await grantAdmin(sb, adminId);

    admin = { role: "authenticated", sub: adminId, email: "phase07-admin@example.com" };
    customerA = { role: "authenticated", sub: customerAId, email: "phase07-customer-a@example.com" };
    customerB = { role: "authenticated", sub: customerBId, email: "phase07-customer-b@example.com" };
  }, 180_000);

  it("applies Phase 2 + Phase 3 + Phase 7 a second time without errors (idempotent)", async () => {
    const fresh = await createPhase07Db();
    await expect(applyPhase07(fresh)).resolves.toBeUndefined();
  }, 180_000);

  // ----------------------------------------------------------------
  // orders_order_status_check: 10-value superset
  // ----------------------------------------------------------------
  describe("orders_order_status_check", () => {
    it("remains VALID after widening to 10 values", async () => {
      const row = await sb.db.query<{ convalidated: boolean }>(
        "SELECT convalidated FROM pg_constraint WHERE conname = 'orders_order_status_check'"
      );
      expect(row.rows[0].convalidated).toBe(true);
    });

    it("rejects a value outside the 10-value set at the column level", async () => {
      const id = randomUUID();
      await expect(
        sb.db.query(
          `INSERT INTO orders (id, customer_name, customer_phone, delivery_address, items, total_amount, payment_method, order_status)
           VALUES ($1, 'x', '9999900099', 'addr, long enough', '[]'::jsonb, 1, 'cod', 'teleported')`,
          [id]
        )
      ).rejects.toThrow();
    });
  });

  // ----------------------------------------------------------------
  // create_order: delivery_preference default + pickup address rule
  // ----------------------------------------------------------------
  describe("create_order: delivery_preference", () => {
    it("defaults to 'delivery' and keeps the address requirement", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone: "9700000001",
      });
      const row = await getOrder(sb, order.order_id);
      expect(row.delivery_preference).toBe("delivery");
      expect(row.delivery_address).toBeTruthy();
    });

    it("rejects an unrecognised delivery_preference with invalid_customer:delivery_preference", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        callCreateOrder(sb, { role: "anon" }, {
          items: [{ product_id: productId, quantity: 1 }],
          phone: "9700000002",
          deliveryPreference: "teleport",
        })
      );
      expect(msg).toContain("invalid_customer:delivery_preference");
    });

    it("allows an empty address for 'pickup'", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone: "9700000003",
        deliveryPreference: "pickup",
        address: "",
      });
      const row = await getOrder(sb, order.order_id);
      expect(row.delivery_preference).toBe("pickup");
      expect(row.delivery_address).toBe("");
    });

    it("still rejects a too-short non-empty address for 'pickup'", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        callCreateOrder(sb, { role: "anon" }, {
          items: [{ product_id: productId, quantity: 1 }],
          phone: "9700000004",
          deliveryPreference: "pickup",
          address: "short",
        })
      );
      expect(msg).toContain("invalid_customer:address");
    });

    it("rejects a missing address for 'delivery' (unchanged Phase 2/3 rule)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        callCreateOrder(sb, { role: "anon" }, {
          items: [{ product_id: productId, quantity: 1 }],
          phone: "9700000005",
          deliveryPreference: "delivery",
          address: "",
        })
      );
      expect(msg).toContain("invalid_customer:address");
    });
  });

  // ----------------------------------------------------------------
  // admin_set_dispatch
  // ----------------------------------------------------------------
  describe("admin_set_dispatch", () => {
    it("sets courier dispatch fields on a packed order", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const r = await callAdminSetDispatch(sb, admin, orderId, {
        method: "courier",
        courier_name: "BlueDart",
        tracking_number: "BD123456",
        tracking_url: "https://track.example.com/BD123456",
        delivery_person: null,
        note: "fragile",
      });
      expect(r.delivery_method).toBe("courier");
      const row = await getOrder(sb, orderId);
      expect(row.courier_name).toBe("BlueDart");
      expect(row.tracking_number).toBe("BD123456");
      expect(row.tracking_url).toBe("https://track.example.com/BD123456");
      expect(row.delivery_note).toBe("fragile");
    });

    it("writes a dispatch history row with from_value = to_value = current status", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      await callAdminSetDispatch(sb, admin, orderId, { method: "store_delivery", delivery_person: "Ravi" });
      const hist = await getHistory(sb, orderId);
      expect(hist).toHaveLength(1);
      expect(hist[0].from_value).toBe("packed");
      expect(hist[0].to_value).toBe("packed");
      expect(hist[0].actor_role).toBe("admin");
      expect(String(hist[0].note)).toContain("method=store_delivery");
    });

    it("rejects pickup method when the order's delivery_preference is not pickup", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed", deliveryPreference: "delivery" });
      const msg = await rpcErrorOf(callAdminSetDispatch(sb, admin, orderId, { method: "pickup" }));
      expect(msg).toContain("invalid_dispatch:method");
    });

    it("allows pickup method when the order's delivery_preference is pickup", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed", deliveryPreference: "pickup" });
      const r = await callAdminSetDispatch(sb, admin, orderId, { method: "pickup" });
      expect(r.delivery_method).toBe("pickup");
    });

    it("rejects a missing/invalid method with invalid_dispatch:method", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const msg1 = await rpcErrorOf(callAdminSetDispatch(sb, admin, orderId, {}));
      expect(msg1).toContain("invalid_dispatch:method");
      const msg2 = await rpcErrorOf(callAdminSetDispatch(sb, admin, orderId, { method: "drone" }));
      expect(msg2).toContain("invalid_dispatch:method");
    });

    it("rejects a tracking_url that does not start with https://", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const msg = await rpcErrorOf(
        callAdminSetDispatch(sb, admin, orderId, { method: "courier", tracking_url: "http://insecure.example.com" })
      );
      expect(msg).toContain("invalid_dispatch:tracking_url");
    });

    it("rejects dispatch on a status it is not allowed in (e.g. placed)", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callAdminSetDispatch(sb, admin, orderId, { method: "courier" }));
      expect(msg).toContain("dispatch_not_allowed:placed");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const msg = await rpcErrorOf(callAdminSetDispatch(sb, customerA, orderId, { method: "courier" }));
      expect(msg).toContain("not_authorized");
    });

    it("stamps dispatched_at once when editing dispatch while already shipped, and only once", async () => {
      const orderId = await insertOrderDirect(sb, {
        orderStatus: "shipped",
        deliveryMethod: "courier",
        courierName: "BlueDart",
        trackingNumber: "BD1",
      });
      await callAdminSetDispatch(sb, admin, orderId, { method: "courier", tracking_number: "BD2" });
      const after1 = await getOrder(sb, orderId);
      expect(after1.dispatched_at).not.toBeNull();
      const stamp = after1.dispatched_at;
      await callAdminSetDispatch(sb, admin, orderId, { method: "courier", tracking_number: "BD3" });
      const after2 = await getOrder(sb, orderId);
      expect(after2.dispatched_at).toEqual(stamp);
    });
  });

  // ----------------------------------------------------------------
  // admin_set_order_status: the full Phase 7 status table
  // ----------------------------------------------------------------
  describe("admin_set_order_status: allowed transitions", () => {
    it("placed -> confirmed -> packed -> shipped -> out_for_delivery -> delivered (courier happy path)", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      await callAdminSetOrderStatus(sb, admin, orderId, "confirmed");
      await callAdminSetOrderStatus(sb, admin, orderId, "packed");
      await callAdminSetDispatch(sb, admin, orderId, { method: "courier", courier_name: "BlueDart", tracking_number: "BD9" });

      let r = await callAdminSetOrderStatus(sb, admin, orderId, "shipped");
      expect(r.order_status).toBe("shipped");
      let row = await getOrder(sb, orderId);
      expect(row.dispatched_at).not.toBeNull();

      r = await callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery");
      expect(r.order_status).toBe("out_for_delivery");

      r = await callAdminSetOrderStatus(sb, admin, orderId, "delivered");
      expect(r.order_status).toBe("delivered");
      row = await getOrder(sb, orderId);
      expect(row.delivered_at).not.toBeNull();
    });

    it("packed -> out_for_delivery directly with method store_delivery", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      await callAdminSetDispatch(sb, admin, orderId, { method: "store_delivery", delivery_person: "Ravi" });
      const r = await callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery");
      expect(r.order_status).toBe("out_for_delivery");
    });

    it("packed -> ready_for_pickup with method pickup, then delivered", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed", deliveryPreference: "pickup" });
      await callAdminSetDispatch(sb, admin, orderId, { method: "pickup" });
      let r = await callAdminSetOrderStatus(sb, admin, orderId, "ready_for_pickup");
      expect(r.order_status).toBe("ready_for_pickup");
      r = await callAdminSetOrderStatus(sb, admin, orderId, "delivered");
      expect(r.order_status).toBe("delivered");
    });

    it("ready_for_pickup -> cancelled releases stock exactly once", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 2 }],
        phone: "9700000011",
        deliveryPreference: "pickup",
        address: "",
      });
      await callAdminSetOrderStatus(sb, admin, order.order_id, "confirmed");
      await callAdminSetOrderStatus(sb, admin, order.order_id, "packed");
      await callAdminSetDispatch(sb, admin, order.order_id, { method: "pickup" });
      await callAdminSetOrderStatus(sb, admin, order.order_id, "ready_for_pickup");

      const beforeCancel = await getProduct(sb, productId);
      expect(beforeCancel.stock_quantity).toBe(8);

      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled");
      const afterCancel = await getProduct(sb, productId);
      expect(afterCancel.stock_quantity).toBe(10);

      await sb.db.query("SELECT _release_order_stock($1)", [order.order_id]);
      const afterSecondRelease = await getProduct(sb, productId);
      expect(afterSecondRelease.stock_quantity).toBe(10);
    });

    it("shipped/out_for_delivery -> delivery_failed increments delivery_attempts, and can retry to out_for_delivery or shipped", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "shipped" });
      let r = await callAdminSetOrderStatus(sb, admin, orderId, "delivery_failed");
      expect(r.order_status).toBe("delivery_failed");
      let row = await getOrder(sb, orderId);
      expect(row.delivery_attempts).toBe(1);

      r = await callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery");
      expect(r.order_status).toBe("out_for_delivery");

      r = await callAdminSetOrderStatus(sb, admin, orderId, "delivery_failed");
      row = await getOrder(sb, orderId);
      expect(row.delivery_attempts).toBe(2);

      r = await callAdminSetOrderStatus(sb, admin, orderId, "shipped");
      expect(r.order_status).toBe("shipped");

      // `shipped` itself cannot go to `cancelled` (not in the contract's table) - go via
      // `delivery_failed` -> `cancelled`, which is.
      r = await callAdminSetOrderStatus(sb, admin, orderId, "delivery_failed");
      expect(r.order_status).toBe("delivery_failed");
      row = await getOrder(sb, orderId);
      expect(row.delivery_attempts).toBe(3);

      r = await callAdminSetOrderStatus(sb, admin, orderId, "cancelled");
      expect(r.order_status).toBe("cancelled");
    });

    it("delivered -> returned releases stock exactly once", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, variant_key: "M", quantity: 3 }],
        phone: "9700000012",
      });
      await callAdminSetOrderStatus(sb, admin, order.order_id, "confirmed");
      await callAdminSetOrderStatus(sb, admin, order.order_id, "packed");
      await callAdminSetDispatch(sb, admin, order.order_id, { method: "courier", courier_name: "BD", tracking_number: "T1" });
      await callAdminSetOrderStatus(sb, admin, order.order_id, "shipped");
      await callAdminSetOrderStatus(sb, admin, order.order_id, "delivered");

      const beforeReturn = await getProduct(sb, productId);
      expect(beforeReturn.stock_quantity).toBe(7);

      const r = await callAdminSetOrderStatus(sb, admin, order.order_id, "returned");
      expect(r.order_status).toBe("returned");
      const afterReturn = await getProduct(sb, productId);
      expect(afterReturn.stock_quantity).toBe(10);
      expect((afterReturn.variant_stock as Record<string, number>).M).toBe(4);

      // Exactly once: a direct second call to the internal release function is a no-op,
      // and a second RPC attempt is rejected by the (now terminal) state machine.
      await sb.db.query("SELECT _release_order_stock($1)", [order.order_id]);
      const afterSecondRelease = await getProduct(sb, productId);
      expect(afterSecondRelease.stock_quantity).toBe(10);
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, order.order_id, "returned"));
      expect(msg).toContain("invalid_transition:returned->returned");
    });
  });

  describe("admin_set_order_status: dispatch conditions out of packed", () => {
    it("blocks packed -> shipped without method=courier + courier_name + tracking_number", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, "shipped"));
      expect(msg).toContain("dispatch_details_required");
    });

    it("blocks packed -> shipped with method=store_delivery (wrong method for shipped)", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      await callAdminSetDispatch(sb, admin, orderId, { method: "store_delivery", delivery_person: "Ravi" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, "shipped"));
      expect(msg).toContain("dispatch_details_required");
    });

    it("blocks packed -> out_for_delivery with no method set at all", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, "out_for_delivery"));
      expect(msg).toContain("dispatch_details_required");
    });

    it("blocks packed -> ready_for_pickup when method is not pickup", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "packed", deliveryPreference: "pickup" });
      await callAdminSetDispatch(sb, admin, orderId, { method: "pickup" });
      // Switch the stored method away from pickup to simulate it never having been set to pickup.
      await sb.db.query("UPDATE orders SET delivery_method = 'courier' WHERE id = $1", [orderId]);
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, orderId, "ready_for_pickup"));
      expect(msg).toContain("dispatch_details_required");
    });
  });

  describe("admin_set_order_status: rejects at least 6 disallowed transitions", () => {
    it("rejects each disallowed transition with invalid_transition:<from>-><to>", async () => {
      const cases: Array<[string, string]> = [
        ["placed", "packed"],
        ["placed", "shipped"],
        ["confirmed", "shipped"],
        ["shipped", "cancelled"],
        ["out_for_delivery", "cancelled"],
        ["delivered", "confirmed"],
        ["cancelled", "placed"],
        ["returned", "placed"],
        ["ready_for_pickup", "shipped"],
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

    it("rejects a non-admin caller with not_authorized", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, customerA, orderId, "confirmed"));
      expect(msg).toContain("not_authorized");
    });
  });

  // ----------------------------------------------------------------
  // Phase 3 behaviours layered under Phase 7: proving no regression
  // ----------------------------------------------------------------
  describe("Phase 3 behaviours still hold with Phase 7 applied on top", () => {
    it("per-phone open-order limit: allows 2, rejects the 3rd, frees a slot on confirm", async () => {
      const phone = "9600000001";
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

    it("cancellation releases stock exactly once (admin cancel from placed)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, variant_key: "M", quantity: 3 }],
        phone: "9600000002",
      });

      const afterOrder = await getProduct(sb, productId);
      expect(afterOrder.stock_quantity).toBe(7);

      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled", "test");
      const afterCancel = await getProduct(sb, productId);
      expect(afterCancel.stock_quantity).toBe(10);

      await sb.db.query("SELECT _release_order_stock($1)", [order.order_id]);
      const afterSecondRelease = await getProduct(sb, productId);
      expect(afterSecondRelease.stock_quantity).toBe(10);

      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled"));
      expect(msg).toContain("invalid_transition:cancelled->cancelled");
    });

    it("orders_guard_status_payment still rejects a direct UPDATE of order_status", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed" });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE orders SET order_status = 'confirmed' WHERE id = $1", [orderId])
      );
      expect(msg).toContain("status_change_via_rpc_only");
      const order = await getOrder(sb, orderId);
      expect(order.order_status).toBe("placed");
    });

    it("customer_cancel_order still lets a customer cancel their own placed order", async () => {
      const orderId = await insertOrderDirect(sb, { orderStatus: "placed", userId: customerAId });
      const rows = await sb.as<{ result: unknown }>(
        customerA,
        "SELECT customer_cancel_order($1::uuid, $2) AS result",
        [orderId, "changed my mind"]
      );
      const r = asJson<{ order_id: string; order_status: string }>(rows[0].result);
      expect(r.order_status).toBe("cancelled");
    });
  });

  // ----------------------------------------------------------------
  // Dedicated: applies Phase 3 alone, re-runs its own assertions, then
  // layers Phase 7 on top and re-runs them again, on a fresh database.
  // ----------------------------------------------------------------
  describe("Phase 3 alone, then Phase 7 layered on top, re-checking Phase 3's own guarantees", () => {
    it("per-phone limit, exactly-once release and the guard all still hold after Phase 7 is applied", async () => {
      const fresh = await createSupabaseDb(PHASE_02);
      await applyPhase03(fresh);

      await insertAuthUser(fresh, adminId, "phase07-layered-admin@example.com");
      await grantAdmin(fresh, adminId);
      const layeredAdmin: Who = { role: "authenticated", sub: adminId, email: "phase07-layered-admin@example.com" };

      // ---- Phase 3 only: establish the baseline behaviours ----
      const phone = "9500000001";
      const productId = await insertProduct(fresh, { stockQuantity: 10 });
      const first = await callCreateOrder(fresh, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone,
      });
      const second = await callCreateOrder(fresh, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone,
      });
      expect(first.created).toBe(true);
      expect(second.created).toBe(true);
      let msg = await rpcErrorOf(
        callCreateOrder(fresh, { role: "anon" }, { items: [{ product_id: productId, quantity: 1 }], phone })
      );
      expect(msg).toContain("too_many_open_orders");

      await callAdminSetOrderStatus(fresh, layeredAdmin, first.order_id, "cancelled");
      const afterCancel = await getProduct(fresh, productId);
      expect(afterCancel.stock_quantity).toBe(9); // 10 - 1 (first) - 1 (second) + 1 (first released on cancel) = 9

      msg = await rpcErrorOf(
        attemptDirectStatusUpdate(fresh, layeredAdmin, second.order_id)
      );
      expect(msg).toContain("status_change_via_rpc_only");

      // ---- Now apply Phase 7 on top of the same database ----
      await applyPhase07(fresh);

      // Per-phone limit: still at most 2 'placed' orders per phone (second is still 'placed';
      // first is 'cancelled' and no longer counts, so one more should be accepted).
      const third = await callCreateOrder(fresh, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 1 }],
        phone,
      });
      expect(third.created).toBe(true);
      msg = await rpcErrorOf(
        callCreateOrder(fresh, { role: "anon" }, { items: [{ product_id: productId, quantity: 1 }], phone })
      );
      expect(msg).toContain("too_many_open_orders");

      // Exactly-once release still holds for the order already cancelled under Phase 3 alone.
      await fresh.db.query("SELECT _release_order_stock($1)", [first.order_id]);
      const afterLayeredRelease = await getProduct(fresh, productId);
      expect(afterLayeredRelease.stock_quantity).toBe(afterCancel.stock_quantity - 1); // 9 (afterCancel) - 1 (third's own decrement); the re-release of `first` is a no-op

      // The guard trigger still rejects a direct UPDATE after Phase 7 is layered in.
      msg = await rpcErrorOf(attemptDirectStatusUpdate(fresh, layeredAdmin, second.order_id));
      expect(msg).toContain("status_change_via_rpc_only");

      // And Phase 7's own new transition set is now live on the same database.
      const r = await callAdminSetOrderStatus(fresh, layeredAdmin, second.order_id, "confirmed");
      expect(r.order_status).toBe("confirmed");
    }, 120_000);
  });
});

/** Attempts the same direct UPDATE the guard-trigger tests use, scoped out so it reads cleanly above. */
async function attemptDirectStatusUpdate(sb: SupabaseDb, who: Who, orderId: string) {
  return sb.as(who, "UPDATE orders SET order_status = 'packed' WHERE id = $1", [orderId]);
}
