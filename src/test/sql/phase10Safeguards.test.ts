// @vitest-environment node
/**
 * Proves supabase/sql/phase-10/002_payment_safeguards.sql against PGlite on the full Phase 2-10/001 stack:
 *   - an unpaid online order cannot be confirmed (or moved anywhere but 'cancelled') by an admin;
 *   - COD orders are unaffected, a paid online order flows normally;
 *   - payment_received / payment_refunded / payment_refund_required are enqueued in the outbox exactly once;
 *   - a broken notification path never blocks recording a payment.
 * The file is applied twice to prove it is idempotent.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";

const STACK_AFTER_03 = [
  "supabase/sql/phase-04/001_stock_movements.sql",
  "supabase/sql/phase-04/002_stock_triggers.sql",
  "supabase/sql/phase-04/003_admin_adjust_stock.sql",
  "supabase/sql/phase-06/001_service_status.sql",
  "supabase/sql/phase-06/002_service_rpcs.sql",
  "supabase/sql/phase-07/001_delivery_columns.sql",
  "supabase/sql/phase-07/002_dispatch_and_status.sql",
  "supabase/sql/phase-07/003_create_order_v3.sql",
  "supabase/sql/phase-05/001_outbox.sql",
  "supabase/sql/phase-05/002_notification_rpcs.sql",
  "supabase/sql/phase-05/004_notification_events_v2.sql",
  "supabase/sql/phase-08/001_event_registrations.sql",
  "supabase/sql/phase-08/002_accounting_export.sql",
  "supabase/sql/phase-09/001_helpers_and_settings.sql",
  "supabase/sql/phase-09/002_notification_relay.sql",
  "supabase/sql/phase-09/004_orders.sql",
  "supabase/sql/phase-09/005_service_requests.sql",
  "supabase/sql/phase-09/006_reviews_and_rls.sql",
  "supabase/sql/phase-09/007_trigger_grants.sql",
  "supabase/sql/phase-09/008_notification_claim.sql",
  // Live since 2026-11-24 (email-automation), so phase-10 is proven on top of it (integration/razorpay-email).
  "supabase/sql/email-delivery/001_delivery_status.sql",
  "supabase/sql/email-delivery/002_welcome_email.sql",
  "supabase/sql/email-delivery/003_outbox_hold.sql",
  "supabase/sql/email-delivery/004_audit_remediation.sql",
  "supabase/sql/phase-10/001_razorpay_payments.sql",
];
const FILE = "supabase/sql/phase-10/002_payment_safeguards.sql";

const ADMIN_ID = "10000000-0000-4000-8000-0000000000b1";
const CUSTOMER_ID = "10000000-0000-4000-8000-0000000000b2";
const ADMIN: Who = { role: "authenticated", sub: ADMIN_ID, email: "safeguard-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "safeguard-customer@example.com" };
const STORE_EMAIL = "store-inbox@example.com";

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

describe("phase 10/002: Razorpay safeguards and payment emails", () => {
  let sb: SupabaseDb;
  let phoneSeq = 0;

  async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  async function createOrder(method: string) {
    const productId = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Safeguard Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    phoneSeq += 1;
    const rows = await sb.as<{ result: unknown }>(CUSTOMER, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({
        name: "Safeguard Customer",
        phone: `90002${String(phoneSeq).padStart(5, "0")}`,
        email: CUSTOMER.role === "authenticated" ? CUSTOMER.email : undefined,
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      method,
      randomUUID(),
    ]);
    return asJson<{ order_id: string; total_amount: number }>(rows[0].result);
  }

  const setStatus = (orderId: string, status: string) =>
    sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, $2, NULL)`, [orderId, status]);
  const setPayment = (orderId: string, status: string) =>
    sb.as(ADMIN, `SELECT admin_set_payment_status($1::uuid, $2, NULL)`, [orderId, status]);
  const attach = (orderId: string, rzpOrderId: string) =>
    asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [orderId, rzpOrderId]);
  const markPaid = async (rzpOrderId: string, paymentId: string, paise: number) =>
    asJson<{ result: string }>(
      (await asService<{ r: unknown }>(`SELECT razorpay_mark_paid($1, $2, $3::bigint, 'webhook') AS r`, [rzpOrderId, paymentId, paise]))[0].r
    );
  const outbox = async (orderId: string) =>
    (
      await sb.db.query<{ event: string; audience: string; recipient: string; payload: Record<string, unknown> }>(
        `SELECT event, audience, recipient, payload FROM notification_outbox
         WHERE subject_ref = $1 AND event LIKE 'payment%' ORDER BY event, audience`,
        [orderId]
      )
    ).rows;
  const orderStatus = async (id: string) =>
    (await sb.db.query<{ order_status: string; payment_status: string }>(`SELECT order_status, payment_status FROM orders WHERE id = $1`, [id])).rows[0];

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(STACK_AFTER_03.map(readSql).join("\n;\n"));
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent
    for (const who of [ADMIN, CUSTOMER]) {
      if (who.role !== "authenticated") continue;
      await sb.db.query(
        `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
           confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin)
         VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(), now(), now(),
           '', '', '', '', '{}'::jsonb, '{}'::jsonb, false) ON CONFLICT (id) DO NOTHING`,
        [who.sub, who.email]
      );
    }
    await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [ADMIN_ID]);
    await sb.as(ADMIN, `SELECT admin_set_setting('store_notify_email', $1)`, [STORE_EMAIL]);
  }, 240_000);

  it("refuses to confirm an unpaid online order, but still lets the admin cancel it", async () => {
    const order = await createOrder("razorpay");
    await expect(setStatus(order.order_id, "confirmed")).rejects.toThrow(/payment_required/);
    expect(await orderStatus(order.order_id)).toMatchObject({ order_status: "placed", payment_status: "pending" });
    await setStatus(order.order_id, "cancelled");
    expect((await orderStatus(order.order_id)).order_status).toBe("cancelled");
  });

  it("leaves COD orders alone", async () => {
    const order = await createOrder("cod");
    await setStatus(order.order_id, "confirmed");
    expect((await orderStatus(order.order_id)).order_status).toBe("confirmed");
  });

  it("a paid online order is confirmed normally, and payment_received is queued once for the customer and the store", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_SgPaid1");
    const paise = Math.round(order.total_amount * 100);
    expect(await markPaid("order_SgPaid1", "pay_SgPaid1", paise)).toMatchObject({ result: "paid" });
    expect(await markPaid("order_SgPaid1", "pay_SgPaid1", paise)).toMatchObject({ result: "already_paid" });

    await setStatus(order.order_id, "confirmed");
    expect((await orderStatus(order.order_id)).order_status).toBe("confirmed");

    const rows = await outbox(order.order_id);
    expect(rows.map((r) => [r.event, r.audience, r.recipient])).toEqual([
      ["payment_received", "customer", CUSTOMER.role === "authenticated" ? CUSTOMER.email : ""],
      ["payment_received", "store", STORE_EMAIL],
    ]);
    expect(rows[0].payload).toMatchObject({ razorpay_payment_id: "pay_SgPaid1", payment_method: "razorpay", order_cancelled: false });
  });

  it("a second payment on a paid order asks the store for a refund", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_SgDup1");
    const paise = Math.round(order.total_amount * 100);
    await markPaid("order_SgDup1", "pay_SgDupA", paise);
    expect(await markPaid("order_SgDup1", "pay_SgDupB", paise)).toMatchObject({ result: "duplicate_payment" });
    const refund = (await outbox(order.order_id)).filter((r) => r.event === "payment_refund_required");
    expect(refund).toHaveLength(1);
    expect(refund[0]).toMatchObject({ audience: "store", recipient: STORE_EMAIL });
    expect(refund[0].payload).toMatchObject({ refund_reason: "duplicate_payment", razorpay_payment_id: "pay_SgDupB" });
  });

  it("money arriving after cancellation: customer is told it will be refunded, store is asked to refund", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_SgLate1");
    await setStatus(order.order_id, "cancelled");
    await markPaid("order_SgLate1", "pay_SgLate1", Math.round(order.total_amount * 100));
    const rows = await outbox(order.order_id);
    const received = rows.find((r) => r.event === "payment_received" && r.audience === "customer");
    expect(received?.payload).toMatchObject({ order_cancelled: true });
    expect(rows.filter((r) => r.event === "payment_refund_required").map((r) => r.payload.refund_reason)).toEqual(["paid_after_cancellation"]);
  });

  it("cancelling a paid order asks the store for a refund; marking it refunded tells the customer", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_SgCancel1");
    await markPaid("order_SgCancel1", "pay_SgCancel1", Math.round(order.total_amount * 100));
    await setStatus(order.order_id, "cancelled");
    await setPayment(order.order_id, "refunded");
    const rows = await outbox(order.order_id);
    expect(rows.filter((r) => r.event === "payment_refund_required").map((r) => r.payload.refund_reason)).toEqual(["paid_order_cancelled"]);
    expect(rows.filter((r) => r.event === "payment_refunded").map((r) => r.audience)).toEqual(["customer"]);
  });

  it("COD payment changes send no online-payment email", async () => {
    const order = await createOrder("cod");
    await setPayment(order.order_id, "paid");
    expect(await outbox(order.order_id)).toEqual([]);
  });

  it("a failure in the notification path never blocks recording the payment", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_SgBroken1");
    // Simulate a broken outbox for this transaction only: the trigger must downgrade the error to a WARNING.
    await sb.db.query(`ALTER TABLE notification_outbox RENAME TO notification_outbox_tmp`);
    try {
      expect(await markPaid("order_SgBroken1", "pay_SgBroken1", Math.round(order.total_amount * 100))).toMatchObject({ result: "paid" });
    } finally {
      await sb.db.query(`ALTER TABLE notification_outbox_tmp RENAME TO notification_outbox`);
    }
    expect((await orderStatus(order.order_id)).payment_status).toBe("paid");
  });

  it("the trigger functions are not callable by clients", async () => {
    const { rows } = await sb.db.query<{ fn: string; anon: boolean; auth: boolean }>(
      `SELECT p.proname AS fn,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
       FROM pg_proc p WHERE p.proname IN ('notify_online_payment_fn', 'orders_require_online_payment_fn') ORDER BY 1`
    );
    expect(rows).toEqual([
      { fn: "notify_online_payment_fn", anon: false, auth: false },
      { fn: "orders_require_online_payment_fn", anon: false, auth: false },
    ]);
  });
});
