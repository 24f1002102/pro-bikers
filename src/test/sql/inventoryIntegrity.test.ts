// @vitest-environment node
/**
 * Inventory integrity audit (sprint 2026-11-26, S2, owner directive after ORCH review 1). Proven in PGlite on the
 * owner's apply order: today's LIVE chain + phase-10/005-007 (S1) + phase-11/001-002 (S2).
 *
 *   - create_order reserves stock (product and variant) and writes one 'sale' ledger row per line; an order that
 *     asks for more than is available is refused and changes nothing.
 *   - Every release path (customer cancel, admin cancel, expiry, admin return) releases EXACTLY once: a second
 *     cancel is refused, re-running expiry or _release_order_stock is a no-op, cancelled/returned are terminal.
 *   - Stock never goes negative (create_order, admin_adjust_stock, direct client writes are all refused).
 *   - S1's late-payment case: an online order cancelled (stock released and resold) and then paid is recorded as
 *     paid-after-cancellation with a refund-required store email; stock is NOT taken again and nothing is oversold.
 *   - admin_adjust_stock is admin-only and validates reason / delta / variant.
 *   - Ledger: for every product, the sum of stock_movements equals the stock on hand (per variant for variant
 *     products).
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb, type Who } from "./supabaseDb";

const ADMIN: Who = { role: "authenticated", sub: "12000000-0000-4000-8000-0000000000a1", email: "inv-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: "12000000-0000-4000-8000-0000000000a2", email: "inv-customer@example.com" };
const OTHER: Who = { role: "authenticated", sub: "12000000-0000-4000-8000-0000000000a3", email: "inv-other@example.com" };
const ANON: Who = { role: "anon" };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : (v as T));
const errorOf = (p: Promise<unknown>) => p.then(() => "no error", (e: Error) => e.message);

type Stock = { stock_quantity: number; variant_stock: Record<string, number>; stock_status: string };

describe("inventory integrity on live + phase-10/005-007 + phase-11", () => {
  let sb: SupabaseDb;
  let seq = 0;

  const asService = <T,>(sql: string, params: unknown[] = []) =>
    sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });

  async function product(stock: number, variants: Record<string, number> = {}, status = "In Stock") {
    const id = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Inventory Product', 'TestBrand', 'bike', 'bike', 1000, $2, $3, $4::jsonb, true)`,
      [id, stock, status, JSON.stringify(variants)]
    );
    return id;
  }

  const stockOf = async (id: string) =>
    (await sb.db.query<Stock>(`SELECT stock_quantity, coalesce(variant_stock, '{}'::jsonb) AS variant_stock, stock_status FROM db_products WHERE id = $1`, [id])).rows[0];

  async function order(who: Who, items: Array<Record<string, unknown>>, method: "cod" | "razorpay" = "cod") {
    seq += 1;
    const rows = await sb.as<{ result: unknown }>(who, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify(items),
      JSON.stringify({
        name: "Inventory Customer",
        phone: `90012${String(seq).padStart(5, "0")}`,
        email: who.email ?? `guest-inv${seq}@example.com`,
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      method,
      randomUUID(),
    ]);
    return asJson<{ order_id: string; total_amount: number }>(rows[0].result).order_id;
  }

  const orderRow = async (id: string) =>
    (await sb.db.query<{ order_status: string; payment_status: string; stock_released_at: string | null }>(
      `SELECT order_status, payment_status, stock_released_at FROM orders WHERE id = $1`, [id])).rows[0];
  const movements = async (productId: string) =>
    (await sb.db.query<{ reason: string; delta: number; variant_key: string | null; order_id: string | null }>(
      `SELECT reason, delta, variant_key, order_id FROM stock_movements WHERE product_id = $1 ORDER BY created_at, reason`, [productId])).rows;
  const releasesFor = async (orderId: string) =>
    (await sb.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM stock_movements WHERE order_id = $1 AND reason IN ('cancel_release', 'return')`, [orderId])).rows[0].n;
  const expire = async () => (await asService<{ n: number }>(`SELECT expire_unconfirmed_orders() AS n`))[0].n;
  const backdate = (id: string, ago: string) =>
    sb.db.transaction(async (tx) => {
      await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
      await tx.query(`UPDATE orders SET created_at = now() - $2::interval WHERE id = $1`, [id, ago]);
    });
  const setStatus = (id: string, status: string) => sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, $2, NULL)`, [id, status]);

  /** Sum of the ledger equals stock on hand: per product for plain products, per variant key for variant products. */
  async function expectLedgerBalanced(productId: string) {
    const s = await stockOf(productId);
    const rows = await movements(productId);
    if (Object.keys(s.variant_stock).length === 0) {
      expect(rows.reduce((a, r) => a + r.delta, 0), "product ledger").toBe(s.stock_quantity);
    } else {
      for (const [k, v] of Object.entries(s.variant_stock)) {
        expect(rows.filter((r) => r.variant_key === k).reduce((a, r) => a + r.delta, 0), `variant ${k} ledger`).toBe(v);
      }
    }
    expect(s.stock_quantity).toBeGreaterThanOrEqual(0);
    for (const v of Object.values(s.variant_stock)) expect(v).toBeGreaterThanOrEqual(0);
  }

  beforeAll(async () => {
    sb = await createLiveDb();
    for (const f of [...PHASE_10_SPRINT, ...PHASE_11]) await sb.script(readSql(f));
    for (const who of [ADMIN, CUSTOMER, OTHER]) {
      await sb.db.query(
        `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
         VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(), '{}', '{}')
         ON CONFLICT (id) DO NOTHING`,
        [who.sub, who.email]
      );
    }
    await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [ADMIN.sub]);
    await sb.db.query(`INSERT INTO app_settings (key, value) VALUES ('online_payments', 'live') ON CONFLICT (key) DO UPDATE SET value = 'live'`);
    await sb.db.query(`INSERT INTO app_settings (key, value) VALUES ('store_notify_email', 'store-inv@example.com') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
  }, 240_000);

  describe("reservation at create_order", () => {
    it("reserves product stock and writes one sale row per line", async () => {
      const p = await product(10);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 3 }]);
      expect((await stockOf(p)).stock_quantity).toBe(7);
      expect((await movements(p)).filter((m) => m.order_id === id)).toEqual([{ reason: "sale", delta: -3, variant_key: null, order_id: id }]);
      await expectLedgerBalanced(p);
    });

    it("reserves variant stock (and the product total) for the chosen variant only", async () => {
      const p = await product(6, { M: 4, L: 2 });
      await order(ANON, [{ product_id: p, quantity: 3, variant_key: "M" }]);
      expect(await stockOf(p)).toMatchObject({ stock_quantity: 3, variant_stock: { M: 1, L: 2 } });
      await expectLedgerBalanced(p);
    });

    it("an order for more than is available is refused and changes nothing (product and variant)", async () => {
      const p = await product(2);
      expect(await errorOf(order(CUSTOMER, [{ product_id: p, quantity: 3 }]))).toMatch(/insufficient_stock/);
      const v = await product(5, { M: 1, L: 4 });
      expect(await errorOf(order(CUSTOMER, [{ product_id: v, quantity: 2, variant_key: "M" }]))).toMatch(/insufficient_stock/);
      expect(await errorOf(order(CUSTOMER, [{ product_id: v, quantity: 1 }]))).toMatch(/variant_required/);
      expect(await errorOf(order(CUSTOMER, [{ product_id: v, quantity: 1, variant_key: "XXL" }]))).toMatch(/invalid_variant/);
      expect((await stockOf(p)).stock_quantity).toBe(2);
      expect(await stockOf(v)).toMatchObject({ stock_quantity: 5, variant_stock: { M: 1, L: 4 } });
      expect((await movements(p)).filter((m) => m.reason === "sale")).toEqual([]);
    });

    it("the same product twice in one cart is checked against the combined quantity", async () => {
      const p = await product(3);
      expect(await errorOf(order(CUSTOMER, [{ product_id: p, quantity: 2 }, { product_id: p, quantity: 2 }]))).toMatch(/insufficient_stock/);
      expect((await stockOf(p)).stock_quantity).toBe(3);
    });

    it("selling the last unit sets Out of Stock; the next order is refused", async () => {
      const p = await product(1);
      await order(CUSTOMER, [{ product_id: p, quantity: 1 }]);
      expect(await stockOf(p)).toMatchObject({ stock_quantity: 0, stock_status: "Out of Stock" });
      expect(await errorOf(order(OTHER, [{ product_id: p, quantity: 1 }]))).toMatch(/insufficient_stock/);
    });
  });

  describe("release exactly once", () => {
    it("customer cancel releases once; a second cancel is refused and releases nothing", async () => {
      const p = await product(5);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 2 }]);
      await sb.as(CUSTOMER, `SELECT customer_cancel_order($1::uuid, 'changed mind')`, [id]);
      expect((await stockOf(p)).stock_quantity).toBe(5);
      expect(await errorOf(sb.as(CUSTOMER, `SELECT customer_cancel_order($1::uuid, NULL)`, [id]))).toMatch(/cannot_cancel:cancelled/);
      expect(await errorOf(setStatus(id, "cancelled"))).toMatch(/invalid_transition:cancelled->cancelled/);
      expect((await stockOf(p)).stock_quantity).toBe(5);
      expect(await releasesFor(id)).toBe(1);
      await expectLedgerBalanced(p);
    });

    it("another customer cannot cancel someone else's order", async () => {
      const p = await product(5);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 1 }]);
      expect(await errorOf(sb.as(OTHER, `SELECT customer_cancel_order($1::uuid, NULL)`, [id]))).toMatch(/order_not_found|not_authorized/);
      expect(await errorOf(sb.as(ANON, `SELECT customer_cancel_order($1::uuid, NULL)`, [id]))).toMatch(/not_authenticated|permission denied/);
      expect((await stockOf(p)).stock_quantity).toBe(4);
    });

    it("admin cancel from confirmed / packed releases once; cancelled is terminal", async () => {
      const p = await product(9, { M: 5, L: 4 });
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 2, variant_key: "L" }]);
      await setStatus(id, "confirmed");
      await setStatus(id, "packed");
      await setStatus(id, "cancelled");
      expect(await stockOf(p)).toMatchObject({ stock_quantity: 9, variant_stock: { M: 5, L: 4 } });
      for (const s of ["placed", "confirmed", "cancelled"]) expect(await errorOf(setStatus(id, s))).toMatch(/invalid_transition/);
      expect(await releasesFor(id)).toBe(1);
      await expectLedgerBalanced(p);
    });

    it("expiry releases once; re-running expiry and calling _release_order_stock again are no-ops", async () => {
      const p = await product(4);
      const id = await order(ANON, [{ product_id: p, quantity: 4 }]);
      expect((await stockOf(p)).stock_quantity).toBe(0);
      await backdate(id, "25 hours");
      expect(await expire()).toBeGreaterThanOrEqual(1);
      expect(await orderRow(id)).toMatchObject({ order_status: "cancelled" });
      expect((await stockOf(p)).stock_quantity).toBe(4);
      await expire();
      await sb.db.query(`SELECT _release_order_stock($1::uuid)`, [id]);
      await sb.db.query(`SELECT _release_order_stock($1::uuid)`, [id]);
      expect((await stockOf(p)).stock_quantity).toBe(4);
      expect(await releasesFor(id)).toBe(1);
      await expectLedgerBalanced(p);
    });

    it("a paid order is never expired (its stock stays reserved)", async () => {
      const p = await product(3);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 1 }]);
      await sb.as(ADMIN, `SELECT admin_set_payment_status($1::uuid, 'paid', NULL)`, [id]);
      expect((await orderRow(id)).payment_status).toBe("paid");
      await backdate(id, "48 hours");
      await expire();
      expect((await orderRow(id)).order_status).toBe("placed");
      expect((await stockOf(p)).stock_quantity).toBe(2);
    });

    it("return after delivery releases once with reason 'return'; returned is terminal", async () => {
      const p = await product(5);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 2 }]);
      await setStatus(id, "confirmed");
      await sb.as(ADMIN, `SELECT admin_set_dispatch($1::uuid, '{"method":"store_delivery"}'::jsonb)`, [id]);
      await setStatus(id, "packed");
      await setStatus(id, "out_for_delivery");
      await setStatus(id, "delivered");
      expect((await stockOf(p)).stock_quantity).toBe(3);
      await setStatus(id, "returned");
      expect((await stockOf(p)).stock_quantity).toBe(5);
      expect(await errorOf(setStatus(id, "cancelled"))).toMatch(/invalid_transition/);
      expect((await movements(p)).filter((m) => m.order_id === id).map((m) => m.reason)).toEqual(["sale", "return"]);
      await expectLedgerBalanced(p);
    });
  });

  describe("S1 late payment: cancelled, released, resold, then paid", () => {
    it("records the payment for refund, does not take stock again, and nothing is oversold", async () => {
      const p = await product(1);
      const late = await order(CUSTOMER, [{ product_id: p, quantity: 1 }], "razorpay");
      const rzp = `order_Inv${++seq}`;
      await asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [late, rzp]);
      expect((await stockOf(p)).stock_quantity).toBe(0);

      // The order expires (no checkout opened recently): stock released.
      await backdate(late, "25 hours");
      await expire();
      expect(await orderRow(late)).toMatchObject({ order_status: "cancelled" });
      expect((await stockOf(p)).stock_quantity).toBe(1);

      // The released unit is sold to someone else.
      const resold = await order(OTHER, [{ product_id: p, quantity: 1 }]);
      expect((await stockOf(p)).stock_quantity).toBe(0);

      // The first customer's payment lands late.
      const total = (await sb.db.query<{ t: string }>(`SELECT total_amount::text AS t FROM orders WHERE id = $1`, [late])).rows[0].t;
      const res = asJson<{ result: string }>(
        (await asService<{ r: unknown }>(`SELECT razorpay_mark_paid($1, 'pay_InvLate1', $2::bigint, 'webhook') AS r`, [rzp, Math.round(Number(total) * 100)]))[0].r
      );
      expect(res.result).toBe("paid");
      expect(await orderRow(late)).toMatchObject({ order_status: "cancelled", payment_status: "paid" });
      expect((await stockOf(p)).stock_quantity).toBe(0); // not negative, not re-reserved
      expect(await orderRow(resold)).toMatchObject({ order_status: "placed" });
      expect(await releasesFor(late)).toBe(1);
      // The store is told to refund it.
      const refund = (await sb.db.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM notification_outbox WHERE subject_ref = $1 AND event = 'payment_refund_required' AND audience = 'store'`, [late])).rows;
      expect(refund).toHaveLength(1);
      expect(refund[0].payload.refund_reason).toBe("paid_after_cancellation");
      // A redelivered webhook changes nothing.
      await asService(`SELECT razorpay_mark_paid($1, 'pay_InvLate1', $2::bigint, 'webhook')`, [rzp, Math.round(Number(total) * 100)]);
      expect((await stockOf(p)).stock_quantity).toBe(0);
      expect(await releasesFor(late)).toBe(1);
      await expectLedgerBalanced(p);
    });

    it("an online order with a checkout opened in the last 30 min is not expired (005 grace), so it keeps its stock", async () => {
      const p = await product(2);
      const id = await order(CUSTOMER, [{ product_id: p, quantity: 1 }], "razorpay");
      await asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [id, `order_Inv${++seq}`]);
      await sb.db.transaction(async (tx) => {
        await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
        await tx.query(`UPDATE orders SET created_at = now() - interval '25 hours', razorpay_checkout_at = now() - interval '5 minutes' WHERE id = $1`, [id]);
      });
      await expire();
      expect((await orderRow(id)).order_status).toBe("placed");
      expect((await stockOf(p)).stock_quantity).toBe(1);
    });
  });

  describe("admin_adjust_stock and direct writes", () => {
    it("is admin-only: anon and a signed-in customer get not_authorized and nothing changes", async () => {
      const p = await product(5);
      for (const who of [ANON, CUSTOMER]) {
        expect(await errorOf(sb.as(who, `SELECT admin_adjust_stock($1::uuid, NULL, 10, 'receipt', NULL)`, [p]))).toMatch(/not_authorized/);
      }
      expect((await stockOf(p)).stock_quantity).toBe(5);
    });

    it("validates reason, delta and variant, and never goes negative", async () => {
      const p = await product(3);
      const adj = (variant: string | null, delta: number, reason: string) =>
        errorOf(sb.as(ADMIN, `SELECT admin_adjust_stock($1::uuid, $2, $3, $4, 'audit')`, [p, variant, delta, reason]));
      expect(await adj(null, 5, "gift")).toMatch(/invalid_reason/);
      expect(await adj(null, 0, "receipt")).toMatch(/invalid_delta/);
      expect(await adj(null, 10001, "receipt")).toMatch(/invalid_delta/);
      expect(await adj(null, 2, "damage")).toMatch(/invalid_delta/);
      expect(await adj(null, -4, "correction")).toMatch(/negative_stock/);
      expect(await adj(null, -3, "damage")).toBe("no error");
      expect(await stockOf(p)).toMatchObject({ stock_quantity: 0, stock_status: "Out of Stock" });
      expect(await adj(null, 7, "receipt")).toBe("no error");
      expect((await stockOf(p)).stock_quantity).toBe(7);
      await expectLedgerBalanced(p);

      const v = await product(3, { M: 1, L: 2 });
      const adjV = (variant: string | null, delta: number) =>
        errorOf(sb.as(ADMIN, `SELECT admin_adjust_stock($1::uuid, $2, $3, 'correction', NULL)`, [v, variant, delta]));
      expect(await adjV(null, 1)).toMatch(/variant_required/);
      expect(await adjV("XL", 1)).toMatch(/invalid_variant/);
      expect(await adjV("M", -2)).toMatch(/negative_stock/);
      expect(await adjV("L", 3)).toBe("no error");
      expect(await stockOf(v)).toMatchObject({ stock_quantity: 6, variant_stock: { M: 1, L: 5 } });
      await expectLedgerBalanced(v);
    });

    it("clients cannot change stock directly (RLS / guard trigger)", async () => {
      const p = await product(5);
      for (const who of [ANON, CUSTOMER]) {
        await sb.as(who, `UPDATE db_products SET stock_quantity = 999 WHERE id = $1`, [p]).catch(() => undefined);
        await sb.as(who, `INSERT INTO stock_movements (product_id, delta, reason, actor_role) VALUES ($1, 999, 'receipt', 'admin')`, [p]).catch(() => undefined);
      }
      expect((await stockOf(p)).stock_quantity).toBe(5);
      expect((await movements(p)).every((m) => m.reason === "opening")).toBe(true);
      // _release_order_stock is internal: no client may call it.
      for (const who of [ANON, CUSTOMER, ADMIN]) {
        expect(await errorOf(sb.as(who, `SELECT _release_order_stock($1::uuid)`, [randomUUID()]))).toMatch(/permission denied/);
      }
    });
  });

  it("every product touched by this suite has a balanced, non-negative ledger", async () => {
    const ids = (await sb.db.query<{ id: string }>(`SELECT id FROM db_products WHERE name = 'Inventory Product'`)).rows;
    expect(ids.length).toBeGreaterThan(10);
    for (const { id } of ids) await expectLedgerBalanced(id);
  });
});
