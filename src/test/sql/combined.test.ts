// @vitest-environment node
/**
 * ORCH integration test: Phases 2, 3, 4, 6 and 7 applied together, in rollout order, then applied again.
 * Phases 4, 6 and 7 were built in parallel and each tested only on top of Phase 3. This proves they compose:
 * Phase 7's create_order and admin_set_order_status call Phase 4's ledger-aware _release_order_stock,
 * and Phase 4's sale trigger fires on Phase 7's create_order.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb } from "./supabaseDb";

const PHASE_SCRIPTS = [
  ["supabase/sql/phase-03/001_order_status.sql", "supabase/sql/phase-03/002_order_rpcs.sql", "supabase/sql/phase-03/003_create_order_v2.sql"],
  ["supabase/sql/phase-04/001_stock_movements.sql", "supabase/sql/phase-04/002_stock_triggers.sql", "supabase/sql/phase-04/003_admin_adjust_stock.sql"],
  ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"],
  ["supabase/sql/phase-07/001_delivery_columns.sql", "supabase/sql/phase-07/002_dispatch_and_status.sql", "supabase/sql/phase-07/003_create_order_v3.sql"],
];

const ADMIN = { role: "authenticated" as const, sub: "c0000000-0000-4000-8000-00000000000a", email: "combined-admin@example.com" };
const CUSTOMER = { role: "authenticated" as const, sub: "c0000000-0000-4000-8000-00000000000c", email: "combined-customer@example.com" };
const PRODUCT = "c0000000-0000-4000-8000-0000000000b1";

async function applyAll(sb: SupabaseDb) {
  // Each phase is applied as one script, as its README requires.
  for (const files of PHASE_SCRIPTS) await sb.admin(files.map(readSql).join("\n;\n"));
}

describe("Phases 2+3+4+6+7 combined (rollout order, then re-applied)", () => {
  let sb: SupabaseDb;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyAll(sb);
    await applyAll(sb); // idempotency of the whole stack
    await sb.admin(`
      INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
        ('${ADMIN.sub}', '${ADMIN.email}', now()), ('${CUSTOMER.sub}', '${CUSTOMER.email}', now());
      INSERT INTO user_roles (user_id, role) VALUES ('${ADMIN.sub}', 'admin');
      INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
      VALUES ('${PRODUCT}', 'Combined Jersey', 'TestBrand', 'apparel', 'apparel', 1500, 10, 'In Stock',
              '{"M / Red": 6, "L / Red": 4}'::jsonb, true);
    `);
  }, 180_000);

  const stock = async () =>
    (await sb.db.query<{ stock_quantity: number; variant_stock: Record<string, number> }>(
      `SELECT stock_quantity, variant_stock FROM db_products WHERE id = $1`, [PRODUCT])).rows[0];
  const ledger = async (orderId: string) =>
    (await sb.db.query<{ reason: string; delta: number }>(
      `SELECT reason, delta FROM stock_movements WHERE order_id = $1 ORDER BY created_at, reason`, [orderId])).rows;
  const placeOrder = async (phone: string) => {
    const [row] = await sb.as<{ r: { order_id: string } }>(CUSTOMER,
      `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`,
      [JSON.stringify([{ product_id: PRODUCT, variant_key: "M / Red", size: "M", color: "Red", quantity: 2 }]),
       JSON.stringify({ name: "Combined Customer", phone, address: "12 Test Street, Chennai 600001", delivery_preference: "delivery" })]);
    return row.r.order_id;
  };
  const setStatus = (id: string, s: string) =>
    sb.as(ADMIN, `SELECT admin_set_order_status($1, $2, 'combined test')`, [id, s]);

  it("opening balance was written for the new product", async () => {
    const rows = (await sb.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM stock_movements WHERE product_id = $1 AND reason = 'opening'`, [PRODUCT])).rows;
    expect(rows[0].n).toBeGreaterThan(0);
  });

  it("courier order: sale -> dispatch -> ship -> deliver -> return restocks exactly once and logs 'return'", async () => {
    const id = await placeOrder("9000000001");
    expect(await stock()).toMatchObject({ stock_quantity: 8, variant_stock: { "M / Red": 4, "L / Red": 4 } });
    expect(await ledger(id)).toEqual([{ reason: "sale", delta: -2 }]);

    await setStatus(id, "confirmed");
    await setStatus(id, "packed");
    await expect(setStatus(id, "shipped")).rejects.toThrow(/dispatch_details_required/);
    await sb.as(ADMIN, `SELECT admin_set_dispatch($1, $2::jsonb)`,
      [id, JSON.stringify({ method: "courier", courier_name: "Test Courier", tracking_number: "AWB123", tracking_url: "https://track.example/AWB123" })]);
    await setStatus(id, "shipped");
    await setStatus(id, "delivered");
    await setStatus(id, "returned");

    expect(await stock()).toMatchObject({ stock_quantity: 10, variant_stock: { "M / Red": 6, "L / Red": 4 } });
    const rows = (await ledger(id)).sort((a, b) => a.reason.localeCompare(b.reason));
    expect(rows).toEqual([{ reason: "return", delta: 2 }, { reason: "sale", delta: -2 }]);
    await expect(setStatus(id, "cancelled")).rejects.toThrow(/invalid_transition/);
    expect((await stock()).stock_quantity).toBe(10);
  });

  it("customer cancel of a placed order restocks once and logs 'cancel_release'", async () => {
    const id = await placeOrder("9000000002");
    expect((await stock()).stock_quantity).toBe(8);
    await sb.as(CUSTOMER, `SELECT customer_cancel_order($1, 'changed my mind')`, [id]);
    expect(await stock()).toMatchObject({ stock_quantity: 10, variant_stock: { "M / Red": 6 } });
    expect((await ledger(id)).map((r) => r.reason).sort()).toEqual(["cancel_release", "sale"]);
  });

  it("admin stock adjustment works and direct stock edits by an admin are blocked", async () => {
    await sb.as(ADMIN, `SELECT admin_adjust_stock($1, 'L / Red', 3, 'receipt', 'delivery from supplier')`, [PRODUCT]);
    expect(await stock()).toMatchObject({ stock_quantity: 13, variant_stock: { "L / Red": 7 } });
    await expect(sb.as(ADMIN, `UPDATE db_products SET stock_quantity = 99 WHERE id = $1`, [PRODUCT]))
      .rejects.toThrow(/stock_change_via_rpc_only/);
  });

  it("ledger reconciles: opening + all later deltas = stock_quantity", async () => {
    const { rows } = await sb.db.query<{ total: number }>(
      `SELECT coalesce(sum(delta), 0)::int AS total FROM stock_movements WHERE product_id = $1 AND variant_key IS NULL AND reason = 'opening'`, [PRODUCT]);
    const { rows: later } = await sb.db.query<{ total: number }>(
      `SELECT coalesce(sum(delta), 0)::int AS total FROM stock_movements WHERE product_id = $1 AND reason <> 'opening'`, [PRODUCT]);
    expect(rows[0].total + later[0].total).toBe((await stock()).stock_quantity);
  });

  it("pickup order without an address is accepted and requires the pickup path", async () => {
    const [row] = await sb.as<{ r: { order_id: string } }>(CUSTOMER,
      `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`,
      [JSON.stringify([{ product_id: PRODUCT, variant_key: "L / Red", size: "L", color: "Red", quantity: 1 }]),
       JSON.stringify({ name: "Pickup Customer", phone: "9000000003", address: "", delivery_preference: "pickup" })]);
    const id = row.r.order_id;
    await setStatus(id, "confirmed");
    await setStatus(id, "packed");
    await sb.as(ADMIN, `SELECT admin_set_dispatch($1, $2::jsonb)`, [id, JSON.stringify({ method: "pickup" })]);
    await setStatus(id, "ready_for_pickup");
    await setStatus(id, "delivered");
    const { rows } = await sb.db.query<{ order_status: string; delivered_at: string | null }>(
      `SELECT order_status, delivered_at FROM orders WHERE id = $1`, [id]);
    expect(rows[0].order_status).toBe("delivered");
    expect(rows[0].delivered_at).not.toBeNull();
  });

  it("service flow still works on the full stack (book, estimate, approve)", async () => {
    const { rows: d } = await sb.db.query<{ d: string }>(
      `SELECT (current_date + i)::text AS d FROM generate_series(3, 10) i WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`);
    const [booked] = await sb.as<{ r: { id: string } }>(CUSTOMER, `SELECT create_service_request($1::jsonb, gen_random_uuid()) AS r`, [JSON.stringify({
      customer_name: "Combined Customer", customer_email: CUSTOMER.email, customer_phone: "9000000004",
      package_id: "hybrid-safety-check", date: d[0].d, slot_id: "slot-1", priority_booking: false, pickup_delivery: false,
      problem_description: "squeaky brakes" })]);
    const [est] = await sb.as<{ r: { estimate_id: string } }>(ADMIN, `SELECT admin_create_estimate($1, $2::jsonb) AS r`,
      [booked.r.id, JSON.stringify([{ description: "Brake pads", amount: 800 }])]);
    await sb.as(CUSTOMER, `SELECT customer_decide_estimate($1, 'approve')`, [est.r.estimate_id]);
    const { rows } = await sb.db.query<{ status: string; approved_estimate_total: string }>(
      `SELECT status, approved_estimate_total FROM service_requests WHERE id = $1`, [booked.r.id]);
    expect(rows[0].status).toBe("in-service");
    expect(Number(rows[0].approved_estimate_total)).toBe(800);
  });
});
