// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

// ------------------------------------------------------------------
// Apply order (see supabase/sql/phase-04/README.md "Apply order"):
// Phase 2 (001-005) -> Phase 3 (001-003) -> Phase 4 (001-003), each phase
// applied as its own single script, in this sequence. Phase 4 is additive
// on top of Phase 3 (it only CREATE OR REPLACEs `_release_order_stock`,
// which Phase 3 already created, and adds new objects), so there is no
// equivalent of Phase 3's "CHECK constraint before the fixed function"
// window here: every Phase 4 statement is either brand new or a safe
// superset of the function it replaces.
// ------------------------------------------------------------------
const PHASE_03_FILES = [
  "supabase/sql/phase-03/001_order_status.sql",
  "supabase/sql/phase-03/002_order_rpcs.sql",
  "supabase/sql/phase-03/003_create_order_v2.sql",
];
const PHASE_04_FILES = [
  "supabase/sql/phase-04/001_stock_movements.sql",
  "supabase/sql/phase-04/002_stock_triggers.sql",
  "supabase/sql/phase-04/003_admin_adjust_stock.sql",
];

const phase03Sql = () => PHASE_03_FILES.map(readSql).join("\n");
const phase04Sql = () => PHASE_04_FILES.map(readSql).join("\n");

async function applyPhase03(sb: SupabaseDb) {
  await sb.admin(phase03Sql());
}
async function applyPhase04(sb: SupabaseDb) {
  await sb.admin(phase04Sql());
}

/** A fresh db with Phase 2 + Phase 3 already applied, Phase 4 NOT yet applied. */
async function freshPrePhase4(): Promise<SupabaseDb> {
  const sb = await createSupabaseDb(PHASE_02);
  await applyPhase03(sb);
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
// Fixture helpers (run as the superuser, bypassing RLS - the same pattern
// as src/test/sql/phase03.test.ts).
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
     VALUES ($1, 'Phase04 Test Product', 'TestBrand', 'bike', 'bike', 1000, $2, $3, $4::jsonb, $5)`,
    [id, stockQuantity, stockStatus, JSON.stringify(variantStock), isActive]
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

async function getMovements(sb: SupabaseDb, productId: string) {
  const r = await sb.db.query<Record<string, unknown>>(
    "SELECT * FROM stock_movements WHERE product_id = $1 ORDER BY created_at, id",
    [productId]
  );
  return r.rows;
}

async function ledgerTotals(sb: SupabaseDb, productId: string) {
  const r = await sb.db.query<{ opening_delta: string | null; non_opening_sum: string | null }>(
    `SELECT
       (SELECT delta FROM stock_movements WHERE product_id = $1 AND variant_key IS NULL AND reason = 'opening') AS opening_delta,
       (SELECT sum(delta) FROM stock_movements WHERE product_id = $1 AND reason <> 'opening') AS non_opening_sum`,
    [productId]
  );
  const row = r.rows[0];
  return { openingDelta: Number(row.opening_delta ?? 0), nonOpeningSum: Number(row.non_opening_sum ?? 0) };
}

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
  return asJson<{ order_id: string; order_number: string; total_amount: number; created: boolean }>(rows[0].result);
}

async function callAdminSetOrderStatus(sb: SupabaseDb, who: Who, orderId: string, newStatus: string, note: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_set_order_status($1::uuid, $2, $3) AS result", [
    orderId,
    newStatus,
    note,
  ]);
  return asJson<{ order_id: string; previous_status: string; order_status: string }>(rows[0].result);
}

async function callAdminAdjustStock(
  sb: SupabaseDb,
  who: Who,
  args: { productId: string; variantKey?: string | null; delta: number; reason: string; note?: string | null }
) {
  const rows = await sb.as<{ result: unknown }>(
    who,
    "SELECT admin_adjust_stock($1::uuid, $2, $3::int, $4, $5) AS result",
    [args.productId, args.variantKey ?? null, args.delta, args.reason, args.note ?? null]
  );
  return asJson<{ product_id: string; stock_quantity: number; variant_stock: Record<string, number>; stock_status: string }>(
    rows[0].result
  );
}

describe("Phase 4 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  let admin: Who;
  let customerA: Who;

  const adminId = "42222222-2222-2222-2222-222222222222";
  const customerAId = "41111111-1111-1111-1111-111111111111";

  beforeAll(async () => {
    sb = await freshPrePhase4();
    await applyPhase04(sb);

    await insertAuthUser(sb, adminId, "phase04-admin@example.com");
    await insertAuthUser(sb, customerAId, "phase04-customer-a@example.com");
    await grantAdmin(sb, adminId);

    admin = { role: "authenticated", sub: adminId, email: "phase04-admin@example.com" };
    customerA = { role: "authenticated", sub: customerAId, email: "phase04-customer-a@example.com" };
  }, 120_000);

  it("applies Phase 2 + Phase 3 + Phase 4 a second time without errors (idempotent)", async () => {
    const fresh = await freshPrePhase4();
    await applyPhase04(fresh);
    await expect(applyPhase04(fresh)).resolves.toBeUndefined();
  }, 120_000);

  // ----------------------------------------------------------------
  // Opening backfill
  // ----------------------------------------------------------------
  describe("opening backfill", () => {
    it("writes one product-level row and one row per non-zero variant, and is idempotent", async () => {
      const legacy = await freshPrePhase4();
      const productId = await insertProduct(legacy, { stockQuantity: 7, variantStock: { M: 3, L: 4, S: 0 } });

      await applyPhase04(legacy);

      const movements = await getMovements(legacy, productId);
      expect(movements).toHaveLength(3); // product-level + M + L ('S: 0' is skipped)
      const productRow = movements.find((m) => m.variant_key === null);
      expect(productRow).toMatchObject({ delta: 7, reason: "opening", actor_role: "system" });
      expect(String(productRow!.note)).toContain("opening balance");
      const mRow = movements.find((m) => m.variant_key === "M");
      const lRow = movements.find((m) => m.variant_key === "L");
      expect(mRow).toMatchObject({ delta: 3, reason: "opening" });
      expect(lRow).toMatchObject({ delta: 4, reason: "opening" });

      // Re-applying Phase 4 must not create duplicate opening rows.
      await applyPhase04(legacy);
      const movementsAfter = await getMovements(legacy, productId);
      expect(movementsAfter).toHaveLength(3);
    }, 120_000);

    it("writes no opening row for a product with zero stock and no variants", async () => {
      const legacy = await freshPrePhase4();
      const productId = await insertProduct(legacy, { stockQuantity: 0, variantStock: {} });
      await applyPhase04(legacy);
      const movements = await getMovements(legacy, productId);
      expect(movements).toHaveLength(0);
    }, 120_000);
  });

  // ----------------------------------------------------------------
  // New product trigger
  // ----------------------------------------------------------------
  describe("db_products_opening trigger (new product)", () => {
    it("writes opening movements the moment an admin inserts a new product", async () => {
      const productId = randomUUID();
      await sb.as(
        admin,
        `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
         VALUES ($1, 'New Product', 'Brand', 'bike', 'bike', 500, 9, 'In Stock', $2::jsonb, true)`,
        [productId, JSON.stringify({ A: 2, B: 7 })]
      );

      const movements = await getMovements(sb, productId);
      expect(movements).toHaveLength(3);
      expect(movements.find((m) => m.variant_key === null)).toMatchObject({ delta: 9, reason: "opening" });
      expect(movements.find((m) => m.variant_key === "A")).toMatchObject({ delta: 2, reason: "opening" });
      expect(movements.find((m) => m.variant_key === "B")).toMatchObject({ delta: 7, reason: "opening" });
    });
  });

  // ----------------------------------------------------------------
  // Sale movements via create_order
  // ----------------------------------------------------------------
  describe("sale movements", () => {
    it("logs a sale movement for a normal (non-backorder) line", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 4 }],
        phone: "9400000001",
      });
      const movements = await getMovements(sb, productId);
      const sale = movements.find((m) => m.reason === "sale");
      expect(sale).toMatchObject({ delta: -4, order_id: order.order_id, actor_role: "guest" });
    });

    it("records actor_role 'customer' for a signed-in checkout", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const order = await callCreateOrder(sb, customerA, {
        items: [{ product_id: productId, quantity: 1 }],
        phone: "9400000002",
      });
      const movements = await getMovements(sb, productId);
      const sale = movements.find((m) => m.reason === "sale");
      expect(sale).toMatchObject({ actor_role: "customer", actor_id: customerAId, order_id: order.order_id });
    });

    it("does not log a sale movement for a backorder line", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 5, stockStatus: "Available on Order" });
      await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 2 }],
        phone: "9400000003",
      });
      const movements = await getMovements(sb, productId);
      expect(movements.some((m) => m.reason === "sale")).toBe(false);
    });
  });

  // ----------------------------------------------------------------
  // Cancellation release movements (exactly once)
  // ----------------------------------------------------------------
  describe("cancel_release movements", () => {
    it("logs cancel_release exactly once, matching the restocked quantity", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, variant_key: "M", quantity: 3 }],
        phone: "9400000004",
      });

      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled", "test");

      const movements = await getMovements(sb, productId);
      const releases = movements.filter((m) => m.reason === "cancel_release");
      expect(releases).toHaveLength(1);
      expect(releases[0]).toMatchObject({ delta: 3, variant_key: "M", order_id: order.order_id, actor_role: "system" });

      // A second cancel attempt is rejected by the Phase 3 state machine (already cancelled) and creates no
      // additional movement rows.
      const msg = await rpcErrorOf(callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled"));
      expect(msg).toContain("invalid_transition:cancelled->cancelled");
      const movementsAfter = await getMovements(sb, productId);
      expect(movementsAfter.filter((m) => m.reason === "cancel_release")).toHaveLength(1);

      // And a direct second call to the internal release function (bypassing the RPC's transition guard
      // entirely) is a true no-op, protected by _release_order_stock's own exactly-once guard.
      await sb.db.query("SELECT _release_order_stock($1)", [order.order_id]);
      const movementsAfterDirect = await getMovements(sb, productId);
      expect(movementsAfterDirect.filter((m) => m.reason === "cancel_release")).toHaveLength(1);
    });

    it("logs 'return' instead of 'cancel_release' when the order's status is already 'returned'", async () => {
      // Phase 7 (not present here) is what actually sets order_status = 'returned'; Phase 3's CHECK
      // constraint only allows its own 7 values, so this test drops that constraint on a disposable,
      // freshly created db (never touching the real Phase 3 file) purely to simulate the state Phase 7
      // will produce, per the contract's "simulate by setting the status via superuser with the Phase 3
      // GUC, then calling the function".
      const sim = await freshPrePhase4();
      await applyPhase04(sim);
      const productId = await insertProduct(sim, { stockQuantity: 10 });
      const order = await callCreateOrder(sim, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 2 }],
        phone: "9400000005",
      });

      await sim.admin(`
        ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
        SELECT set_config('probikers.allow_order_change', 'on', true);
        UPDATE orders SET order_status = 'returned' WHERE id = '${order.order_id}';
      `);

      await sim.db.query("SELECT _release_order_stock($1)", [order.order_id]);

      const movements = await getMovements(sim, productId);
      const release = movements.find((m) => m.reason === "return" || m.reason === "cancel_release");
      expect(release?.reason).toBe("return");
    }, 120_000);
  });

  // ----------------------------------------------------------------
  // admin_adjust_stock
  // ----------------------------------------------------------------
  describe("admin_adjust_stock", () => {
    it("receipt: increases stock_quantity and logs a 'receipt' movement", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, stockStatus: "In Stock" });
      const r = await callAdminAdjustStock(sb, admin, { productId, delta: 20, reason: "receipt", note: "new batch" });
      expect(r.stock_quantity).toBe(30);
      const movements = await getMovements(sb, productId);
      const receipt = movements.find((m) => m.reason === "receipt");
      expect(receipt).toMatchObject({ delta: 20, actor_role: "admin", note: "new batch" });
    });

    it("damage: decreases stock_quantity (negative delta only) and logs a 'damage' movement", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const r = await callAdminAdjustStock(sb, admin, { productId, delta: -3, reason: "damage" });
      expect(r.stock_quantity).toBe(7);
      const movements = await getMovements(sb, productId);
      expect(movements.find((m) => m.reason === "damage")).toMatchObject({ delta: -3 });
    });

    it("correction: allows either sign and logs a 'correction' movement", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const r = await callAdminAdjustStock(sb, admin, { productId, delta: -2, reason: "correction" });
      expect(r.stock_quantity).toBe(8);
      const r2 = await callAdminAdjustStock(sb, admin, { productId, delta: 5, reason: "correction" });
      expect(r2.stock_quantity).toBe(13);
    });

    it("adjusts both the variant value and the product total together", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const r = await callAdminAdjustStock(sb, admin, { productId, variantKey: "M", delta: 5, reason: "receipt" });
      expect(r.stock_quantity).toBe(15);
      expect(r.variant_stock.M).toBe(9);
      expect(r.variant_stock.L).toBe(6);
    });

    it("recomputes a managed stock_status (e.g. In Stock -> Out of Stock)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 3, stockStatus: "Limited Stock" });
      const r = await callAdminAdjustStock(sb, admin, { productId, delta: -3, reason: "damage" });
      expect(r.stock_quantity).toBe(0);
      expect(r.stock_status).toBe("Out of Stock");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        callAdminAdjustStock(sb, customerA, { productId, delta: 5, reason: "receipt" })
      );
      expect(msg).toContain("not_authorized");
    });

    it("rejects an unknown reason with invalid_reason", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        callAdminAdjustStock(sb, admin, { productId, delta: 5, reason: "bonus" })
      );
      expect(msg).toContain("invalid_reason");
    });

    it("rejects a zero delta and an out-of-range delta with invalid_delta", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      expect(await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: 0, reason: "adjustment" }))).toContain(
        "invalid_delta"
      );
      expect(
        await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: 10001, reason: "adjustment" }))
      ).toContain("invalid_delta");
      expect(
        await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: -10001, reason: "adjustment" }))
      ).toContain("invalid_delta");
    });

    it("rejects a positive delta for 'damage' with invalid_delta", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: 3, reason: "damage" }));
      expect(msg).toContain("invalid_delta");
    });

    it("requires a variant key when the product has variants (variant_required)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const msg = await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: 2, reason: "receipt" }));
      expect(msg).toContain("variant_required");
    });

    it("rejects an unknown variant key with invalid_variant", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4, L: 6 } });
      const msg = await rpcErrorOf(
        callAdminAdjustStock(sb, admin, { productId, variantKey: "XL", delta: 2, reason: "receipt" })
      );
      expect(msg).toContain("invalid_variant");
    });

    it("rejects a result below zero with negative_stock (product-level)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 3 });
      const msg = await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId, delta: -4, reason: "damage" }));
      expect(msg).toContain("negative_stock");
    });

    it("rejects a result below zero with negative_stock (variant-level)", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 2, L: 8 } });
      const msg = await rpcErrorOf(
        callAdminAdjustStock(sb, admin, { productId, variantKey: "M", delta: -3, reason: "damage" })
      );
      expect(msg).toContain("negative_stock");
    });

    it("rejects a missing product with product_not_found", async () => {
      const msg = await rpcErrorOf(callAdminAdjustStock(sb, admin, { productId: randomUUID(), delta: 1, reason: "receipt" }));
      expect(msg).toContain("product_not_found");
    });
  });

  // ----------------------------------------------------------------
  // Guard trigger
  // ----------------------------------------------------------------
  describe("db_products_guard_stock", () => {
    it("rejects a direct UPDATE of stock_quantity, even by an admin through RLS", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE db_products SET stock_quantity = 999 WHERE id = $1", [productId])
      );
      expect(msg).toContain("stock_change_via_rpc_only");
      const product = await getProduct(sb, productId);
      expect(product.stock_quantity).toBe(10);
    });

    it("rejects a direct UPDATE of variant_stock", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10, variantStock: { M: 4 } });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE db_products SET variant_stock = '{\"M\": 999}'::jsonb WHERE id = $1", [productId])
      );
      expect(msg).toContain("stock_change_via_rpc_only");
    });

    it("allows a price-only UPDATE through unaffected", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      await expect(
        sb.as(admin, "UPDATE db_products SET price = 1234 WHERE id = $1", [productId])
      ).resolves.toBeTruthy();
      const r = await sb.db.query<{ price: number }>("SELECT price FROM db_products WHERE id = $1", [productId]);
      expect(Number(r.rows[0].price)).toBe(1234);
    });
  });

  // ----------------------------------------------------------------
  // stock_movements RLS
  // ----------------------------------------------------------------
  describe("stock_movements RLS", () => {
    it("lets an admin read the ledger", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      await callAdminAdjustStock(sb, admin, { productId, delta: 5, reason: "receipt" });
      const rows = await sb.as(admin, "SELECT * FROM stock_movements WHERE product_id = $1", [productId]);
      expect(rows.length).toBeGreaterThan(0);
    });

    it("refuses a non-admin customer entirely", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      await callAdminAdjustStock(sb, admin, { productId, delta: 5, reason: "receipt" });
      const rows = await sb.as(customerA, "SELECT * FROM stock_movements WHERE product_id = $1", [productId]);
      expect(rows).toEqual([]);
    });

    it("refuses anon entirely", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      await callAdminAdjustStock(sb, admin, { productId, delta: 5, reason: "receipt" });
      const rows = await sb.as({ role: "anon" }, "SELECT * FROM stock_movements WHERE product_id = $1", [productId]);
      expect(rows).toEqual([]);
    });

    it("has no client write policy: a direct anon INSERT is rejected", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 10 });
      const msg = await rpcErrorOf(
        sb.as(
          { role: "anon" },
          "INSERT INTO stock_movements (product_id, delta, reason, actor_role) VALUES ($1, 5, 'adjustment', 'guest')",
          [productId]
        )
      );
      expect(msg).toMatch(/row-level security|permission denied/i);
    });
  });

  // ----------------------------------------------------------------
  // Ledger consistency (see supabase/sql/phase-04/README.md "Ledger consistency")
  // ----------------------------------------------------------------
  describe("ledger consistency", () => {
    it("holds for a non-variant product after a mix of sale, cancel and adjust operations", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 20 });
      const order1 = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 5 }],
        phone: "9400000006",
      });
      await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, quantity: 3 }],
        phone: "9400000007",
      });
      await callAdminSetOrderStatus(sb, admin, order1.order_id, "cancelled");
      await callAdminAdjustStock(sb, admin, { productId, delta: 10, reason: "receipt" });
      await callAdminAdjustStock(sb, admin, { productId, delta: -2, reason: "damage" });

      const product = await getProduct(sb, productId);
      const { openingDelta, nonOpeningSum } = await ledgerTotals(sb, productId);
      expect(openingDelta + nonOpeningSum).toBe(product.stock_quantity);
    });

    it("holds for a variant product after a mix of operations", async () => {
      const productId = await insertProduct(sb, { stockQuantity: 20, variantStock: { M: 8, L: 12 } });
      const order = await callCreateOrder(sb, { role: "anon" }, {
        items: [{ product_id: productId, variant_key: "M", quantity: 3 }],
        phone: "9400000008",
      });
      await callAdminAdjustStock(sb, admin, { productId, variantKey: "L", delta: 4, reason: "receipt" });
      await callAdminSetOrderStatus(sb, admin, order.order_id, "cancelled");

      const product = await getProduct(sb, productId);
      const { openingDelta, nonOpeningSum } = await ledgerTotals(sb, productId);
      expect(openingDelta + nonOpeningSum).toBe(product.stock_quantity);
    });
  });
});
