// @vitest-environment node
/**
 * Proves supabase/sql/phase-12/001_online_order_drafts.sql against PGlite on the LIVE chain (createLiveDb plus
 * phase-10/005-007 and phase-11/001-002, all live since 2026-11-26). The file is applied twice (idempotent).
 *
 *   - creating an online (razorpay) order sends NO 'order_placed' email; COD still does (customer + store);
 *   - paying it sends 'payment_received' to the customer and the store (the confirmation);
 *   - expire_online_checkout_drafts cancels an unpaid online order only after 30 min since creation AND since the
 *     last checkout window opened, releases its stock, and emails nobody; it never touches paid or COD orders
 *     (an unpaid online order cannot leave 'placed' at all: phase-10/002 payment_required);
 *   - the function is service_role only.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb, type Who } from "./supabaseDb";

const FILE_001 = "supabase/sql/phase-12/001_online_order_drafts.sql";

const CUSTOMER_ID = "10000000-0000-4000-8000-0000000012c1";
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "draft-customer@example.com" };

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

describe("phase 12/001 online orders are placed only once paid", () => {
  let sb: SupabaseDb;
  let seq = 0;

  async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  async function createOrder(method: "razorpay" | "cod") {
    const productId = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Draft Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    seq += 1;
    const rows = await sb.as<{ result: unknown }>(CUSTOMER, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({
        name: "Draft Customer",
        phone: `90012${String(seq).padStart(5, "0")}`,
        email: CUSTOMER.email,
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      method,
      randomUUID(),
    ]);
    return { id: asJson<{ order_id: string }>(rows[0].result).order_id, productId };
  }

  const backdate = (id: string, column: "created_at" | "razorpay_checkout_at", ago: string) =>
    sb.db.transaction(async (tx) => {
      await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
      await tx.query(`UPDATE orders SET ${column} = now() - $2::interval WHERE id = $1`, [id, ago]);
    });
  const attach = async (id: string) => {
    const rzp = `order_Draft${++seq}`;
    await asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [id, rzp]);
    return rzp;
  };
  const begin = (id: string) => asService(`SELECT razorpay_begin_checkout($1::uuid)`, [id]);
  const markPaid = async (id: string, rzp: string) => {
    const t = (await sb.db.query<{ t: string }>(`SELECT total_amount AS t FROM orders WHERE id = $1`, [id])).rows[0].t;
    await asService(`SELECT razorpay_mark_paid($1, $2, $3::bigint, 'webhook')`, [rzp, `pay_Draft${++seq}`, Math.round(Number(t) * 100)]);
  };
  const order = async (id: string) =>
    (
      await sb.db.query<{ order_status: string; payment_status: string; cancel_reason: string | null }>(
        `SELECT order_status, payment_status, cancel_reason FROM orders WHERE id = $1`,
        [id]
      )
    ).rows[0];
  const stock = async (productId: string) =>
    Number((await sb.db.query<{ s: number }>(`SELECT stock_quantity AS s FROM db_products WHERE id = $1`, [productId])).rows[0].s);
  const outbox = async (orderId: string, event: string) =>
    (
      await sb.db.query<{ audience: string }>(
        `SELECT audience FROM notification_outbox WHERE subject_ref = $1 AND event = $2 ORDER BY audience`,
        [orderId, event]
      )
    ).rows.map((r) => r.audience);
  const expireDrafts = async () => (await asService<{ n: number }>(`SELECT expire_online_checkout_drafts() AS n`))[0].n;

  beforeAll(async () => {
    sb = await createLiveDb();
    for (const f of [...PHASE_10_SPRINT, ...PHASE_11]) await sb.admin(readSql(f));
    await sb.admin(readSql(FILE_001));
    await sb.admin(readSql(FILE_001)); // idempotent
    await sb.db.query(
      `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
         confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin)
       VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(), now(), now(),
         '', '', '', '', '{}'::jsonb, '{}'::jsonb, false) ON CONFLICT (id) DO NOTHING`,
      [CUSTOMER_ID, CUSTOMER.email]
    );
    await sb.db.query(`UPDATE app_settings SET value = 'live' WHERE key = 'online_payments'`);
    // Store emails are only queued when a store address is configured (_notify_store); lift the hourly cap for the run.
    await sb.db.query(
      `INSERT INTO app_settings (key, value) VALUES ('store_notify_email', 'store@example.com'), ('store_email_hourly_limit', '10000')
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
    );
  }, 240_000);

  it("creating an online order sends no 'order placed' email; COD still emails customer and store", async () => {
    const online = await createOrder("razorpay");
    expect(await outbox(online.id, "order_placed")).toEqual([]);
    const cod = await createOrder("cod");
    expect(await outbox(cod.id, "order_placed")).toEqual(expect.arrayContaining(["customer", "store"]));
  });

  it("paying an online order sends 'payment received' to the customer and the store", async () => {
    const online = await createOrder("razorpay");
    const rzp = await attach(online.id);
    await markPaid(online.id, rzp);
    expect((await order(online.id)).payment_status).toBe("paid");
    expect(await outbox(online.id, "payment_received")).toEqual(expect.arrayContaining(["customer", "store"]));
    expect(await outbox(online.id, "order_placed")).toEqual([]);
  });

  it("cancels an abandoned online order after 30 min, releases its stock and emails nobody", async () => {
    const draft = await createOrder("razorpay");
    expect(await stock(draft.productId)).toBe(49);
    await attach(draft.id);
    await begin(draft.id);
    await backdate(draft.id, "created_at", "31 minutes");
    await backdate(draft.id, "razorpay_checkout_at", "31 minutes");
    expect(await expireDrafts()).toBeGreaterThanOrEqual(1);
    expect(await order(draft.id)).toMatchObject({ order_status: "cancelled", payment_status: "pending", cancel_reason: "payment not completed" });
    expect(await stock(draft.productId)).toBe(50);
    expect(await outbox(draft.id, "order_status")).toEqual([]);
    expect(await outbox(draft.id, "order_placed")).toEqual([]);
  });

  it("also cancels a draft whose payment failed and one where checkout never opened", async () => {
    const failed = await createOrder("razorpay");
    const rzp = await attach(failed.id);
    await asService(`SELECT razorpay_mark_failed($1, 'pay_DraftFail', 'declined')`, [rzp]);
    expect((await order(failed.id)).payment_status).toBe("failed");
    await backdate(failed.id, "created_at", "45 minutes");
    await backdate(failed.id, "razorpay_checkout_at", "45 minutes");
    const never = await createOrder("razorpay");
    await backdate(never.id, "created_at", "31 minutes");
    await expireDrafts();
    expect((await order(failed.id)).order_status).toBe("cancelled");
    expect((await order(never.id)).order_status).toBe("cancelled");
    expect(await outbox(failed.id, "order_status")).toEqual([]);
  });

  it("keeps a draft younger than 30 min, or whose checkout window opened in the last 30 min", async () => {
    const young = await createOrder("razorpay");
    await backdate(young.id, "created_at", "20 minutes");
    const retrying = await createOrder("razorpay");
    await attach(retrying.id);
    await backdate(retrying.id, "created_at", "50 minutes");
    await begin(retrying.id); // re-opened checkout just now
    await expireDrafts();
    expect((await order(young.id)).order_status).toBe("placed");
    expect((await order(retrying.id)).order_status).toBe("placed");
  });

  it("never touches paid online orders or COD orders", async () => {
    const paid = await createOrder("razorpay");
    const rzp = await attach(paid.id);
    await markPaid(paid.id, rzp);
    await backdate(paid.id, "created_at", "2 hours");
    const cod = await createOrder("cod");
    await backdate(cod.id, "created_at", "2 hours");
    await expireDrafts();
    expect((await order(paid.id)).order_status).toBe("placed");
    expect((await order(cod.id)).order_status).toBe("placed");
  });

  it("an unpaid online order cannot be moved past 'placed' (so a draft is only ever placed or cancelled)", async () => {
    const draft = await createOrder("razorpay");
    await expect(
      sb.db.transaction(async (tx) => {
        await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
        await tx.query(`UPDATE orders SET order_status = 'confirmed' WHERE id = $1`, [draft.id]);
      })
    ).rejects.toThrow(/payment_required/);
  });

  it("a COD cancellation still emails the customer (unchanged)", async () => {
    const cod = await createOrder("cod");
    await sb.as(CUSTOMER, `SELECT customer_cancel_order($1::uuid, 'changed my mind')`, [cod.id]);
    expect((await order(cod.id)).order_status).toBe("cancelled");
    expect(await outbox(cod.id, "order_status")).toContain("customer");
    expect(await outbox(cod.id, "order_status")).toContain("store");
  });

  it("expire_online_checkout_drafts is service_role only", async () => {
    await expect(sb.as(CUSTOMER, `SELECT expire_online_checkout_drafts()`)).rejects.toThrow(/permission denied/);
    await expect(sb.as({ role: "anon" }, `SELECT expire_online_checkout_drafts()`)).rejects.toThrow(/permission denied/);
  });
});
