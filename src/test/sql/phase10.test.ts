// @vitest-environment node
/**
 * Proves supabase/sql/phase-10/001_razorpay_payments.sql against PGlite, on top of the same Phase 2-9 stack
 * functionGrants.test.ts builds: the new RPCs are service_role only, the payment state machine never
 * downgrades 'paid', the amount is re-checked in the database, webhook events are deduplicated, and the
 * expiry cron no longer cancels prepaid orders. The file is applied twice to prove it is idempotent.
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
];
const PHASE_10 = "supabase/sql/phase-10/001_razorpay_payments.sql";

const ANON: Who = { role: "anon" };
const CUSTOMER: Who = { role: "authenticated", sub: "10000000-0000-4000-8000-0000000000a1", email: "rzp-customer@example.com" };

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

describe("phase 10: Razorpay payments SQL", () => {
  let sb: SupabaseDb;
  let phoneSeq = 0;

  /** Runs `sql` as service_role (what the Edge Functions use), inside its own transaction. */
  async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  async function insertProduct(price = 1499.5, stock = 50): Promise<string> {
    const id = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Phase10 Test Product', 'TestBrand', 'bike', 'bike', $2, $3, 'In Stock', '{}'::jsonb, true)`,
      [id, price, stock]
    );
    return id;
  }

  async function createOrder(method: string, quantity = 2, price = 1499.5) {
    const productId = await insertProduct(price);
    phoneSeq += 1;
    const rows = await sb.as<{ result: unknown }>(
      CUSTOMER,
      "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result",
      [
        JSON.stringify([{ product_id: productId, quantity }]),
        JSON.stringify({
          name: "Phase10 Customer",
          phone: `90001${String(phoneSeq).padStart(5, "0")}`,
          email: CUSTOMER.role === "authenticated" ? CUSTOMER.email : undefined,
          address: "12 Test Street, Chennai 600001",
          delivery_preference: "delivery",
        }),
        method,
        randomUUID(),
      ]
    );
    return asJson<{ order_id: string; order_number: string; total_amount: number }>(rows[0].result);
  }

  async function orderRow(id: string) {
    const { rows } = await sb.db.query<{
      payment_method: string;
      payment_status: string;
      order_status: string;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      paid_at: string | null;
    }>(`SELECT payment_method, payment_status, order_status, razorpay_order_id, razorpay_payment_id, paid_at FROM orders WHERE id = $1`, [id]);
    return rows[0];
  }

  const attach = (orderId: string, rzpOrderId: string) =>
    asService<{ r: unknown }>(`SELECT razorpay_attach_order($1::uuid, $2) AS r`, [orderId, rzpOrderId]).then((r) =>
      asJson<{ razorpay_order_id: string; attached: boolean }>(r[0].r)
    );
  const markPaid = (rzpOrderId: string, paymentId: string, paise: number, source = "verify") =>
    asService<{ r: unknown }>(`SELECT razorpay_mark_paid($1, $2, $3::bigint, $4) AS r`, [rzpOrderId, paymentId, paise, source]).then((r) =>
      asJson<{ result: string; order_id?: string }>(r[0].r)
    );
  const markFailed = (rzpOrderId: string, paymentId: string, reason = "card declined") =>
    asService<{ r: unknown }>(`SELECT razorpay_mark_failed($1, $2, $3) AS r`, [rzpOrderId, paymentId, reason]).then((r) =>
      asJson<{ result: string }>(r[0].r)
    );

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(STACK_AFTER_03.map(readSql).join("\n;\n"));
    await sb.admin(readSql(PHASE_10));
    await sb.admin(readSql(PHASE_10)); // idempotent
    await sb.db.query(
      `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
         confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin)
       VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(), now(), now(),
         '', '', '', '', '{}'::jsonb, '{}'::jsonb, false) ON CONFLICT (id) DO NOTHING`,
      [CUSTOMER.role === "authenticated" ? CUSTOMER.sub : "", CUSTOMER.role === "authenticated" ? CUSTOMER.email : ""]
    );
  }, 240_000);

  it("create_order accepts 'razorpay' (and still 'cod'/'upi'), rejects anything else, and starts payment as pending", async () => {
    const order = await createOrder("razorpay");
    const row = await orderRow(order.order_id);
    expect(row).toMatchObject({ payment_method: "razorpay", payment_status: "pending", order_status: "placed", razorpay_order_id: null });
    await expect(createOrder("bitcoin")).rejects.toThrow(/invalid_payment_method/);
  });

  for (const who of [ANON, CUSTOMER]) {
    it(`${who.role} cannot execute any razorpay_* RPC or read the webhook log`, async () => {
      const id = randomUUID();
      for (const sql of [
        `SELECT razorpay_attach_order('${id}'::uuid, 'order_X1')`,
        `SELECT razorpay_mark_paid('order_X1', 'pay_X1', 100, 'verify')`,
        `SELECT razorpay_mark_failed('order_X1', 'pay_X1', 'x')`,
        `SELECT razorpay_record_webhook_event('evt_1', 'payment.captured', '{}'::jsonb)`,
        `SELECT * FROM razorpay_webhook_events`,
      ]) {
        await expect(sb.as(who, sql)).rejects.toThrow(/permission denied/);
      }
    });
  }

  it("a customer cannot set payment_status or razorpay ids on their own order directly", async () => {
    const order = await createOrder("razorpay");
    await sb.as(CUSTOMER, `UPDATE orders SET payment_status = 'paid', razorpay_payment_id = 'pay_FAKE' WHERE id = $1`, [order.order_id]).catch(() => {});
    const row = await orderRow(order.order_id);
    expect(row.payment_status).toBe("pending");
    expect(row.razorpay_payment_id).toBeNull();
  });

  it("attach is write-once: a second Razorpay order id is ignored and the first is returned", async () => {
    const order = await createOrder("razorpay");
    expect(await attach(order.order_id, "order_First1")).toEqual({ razorpay_order_id: "order_First1", attached: true });
    expect(await attach(order.order_id, "order_Second2")).toEqual({ razorpay_order_id: "order_First1", attached: false });
    await expect(attach(order.order_id, "not-an-order-id")).rejects.toThrow(/invalid_razorpay_order_id/);
    await expect(attach(randomUUID(), "order_Ghost")).rejects.toThrow(/order_not_found/);
  });

  it("mark_paid checks the amount in paise against the order total, then marks paid exactly once", async () => {
    const order = await createOrder("razorpay", 2, 1499.5); // 2 x 1499.50 = 2999.00 -> 299900 paise
    await attach(order.order_id, "order_Amt1");

    await expect(markPaid("order_Amt1", "pay_Amt1", 100)).rejects.toThrow(/amount_mismatch:299900:100/);
    expect((await orderRow(order.order_id)).payment_status).toBe("pending");

    expect(await markPaid("order_Amt1", "pay_Amt1", 299900, "verify")).toMatchObject({ result: "paid", order_id: order.order_id });
    // The webhook for the same payment arrives afterwards: no-op.
    expect(await markPaid("order_Amt1", "pay_Amt1", 299900, "webhook")).toMatchObject({ result: "already_paid" });

    const row = await orderRow(order.order_id);
    expect(row).toMatchObject({ payment_status: "paid", razorpay_payment_id: "pay_Amt1" });
    expect(row.paid_at).not.toBeNull();

    const { rows: history } = await sb.db.query<{ kind: string; from_value: string; to_value: string; actor_role: string }>(
      `SELECT kind, from_value, to_value, actor_role FROM order_status_history WHERE order_id = $1 AND kind = 'payment'`,
      [order.order_id]
    );
    expect(history).toEqual([{ kind: "payment", from_value: "pending", to_value: "paid", actor_role: "system" }]);
  });

  it("a second, different payment on an already-paid order is reported, not recorded over the first", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_Dup1");
    await markPaid("order_Dup1", "pay_DupA", Math.round(order.total_amount * 100));
    expect(await markPaid("order_Dup1", "pay_DupB", Math.round(order.total_amount * 100), "webhook")).toMatchObject({
      result: "duplicate_payment",
    });
    expect((await orderRow(order.order_id)).razorpay_payment_id).toBe("pay_DupA");
    const { rows } = await sb.db.query<{ note: string }>(
      `SELECT note FROM order_status_history WHERE order_id = $1 AND note LIKE '%refund it%'`,
      [order.order_id]
    );
    expect(rows).toHaveLength(1);
  });

  it("failed only moves pending -> failed, never downgrades paid, and a retry can still succeed", async () => {
    const order = await createOrder("razorpay");
    const paise = Math.round(order.total_amount * 100);
    await attach(order.order_id, "order_Fail1");

    expect(await markFailed("order_Fail1", "pay_Try1")).toMatchObject({ result: "failed" });
    expect((await orderRow(order.order_id)).payment_status).toBe("failed");
    expect(await markFailed("order_Fail1", "pay_Try1")).toMatchObject({ result: "ignored" });

    expect(await markPaid("order_Fail1", "pay_Try2", paise)).toMatchObject({ result: "paid" });
    // A late payment.failed webhook for the first attempt must not undo the success.
    expect(await markFailed("order_Fail1", "pay_Try1")).toMatchObject({ result: "ignored", payment_status: "paid" });
    expect((await orderRow(order.order_id)).payment_status).toBe("paid");
  });

  it("an unknown Razorpay order id is 'not_found' (another product on the same account), not an error", async () => {
    expect(await markPaid("order_NotOurs", "pay_NotOurs", 100, "webhook")).toEqual({ result: "not_found" });
    expect(await markFailed("order_NotOurs", "pay_NotOurs")).toEqual({ result: "not_found" });
  });

  it("webhook events are recorded once: a redelivery returns false", async () => {
    const first = await asService<{ r: boolean }>(`SELECT razorpay_record_webhook_event('evt_Abc', 'payment.captured', '{"a":1}'::jsonb) AS r`);
    const again = await asService<{ r: boolean }>(`SELECT razorpay_record_webhook_event('evt_Abc', 'payment.captured', '{"a":1}'::jsonb) AS r`);
    expect(first[0].r).toBe(true);
    expect(again[0].r).toBe(false);
  });

  it("expire_unconfirmed_orders() leaves a paid order alone but still cancels an unpaid stale one", async () => {
    const paid = await createOrder("razorpay");
    const unpaid = await createOrder("razorpay");
    await attach(paid.order_id, "order_Exp1");
    await markPaid("order_Exp1", "pay_Exp1", Math.round(paid.total_amount * 100));
    await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[])`, [[paid.order_id, unpaid.order_id]]);

    await sb.db.query(`SELECT expire_unconfirmed_orders()`);

    expect((await orderRow(paid.order_id)).order_status).toBe("placed");
    expect((await orderRow(unpaid.order_id)).order_status).toBe("cancelled");
  });

  it("money arriving for an already-cancelled order is still recorded as paid, with a refund note", async () => {
    const order = await createOrder("razorpay");
    await attach(order.order_id, "order_Late1");
    await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1`, [order.order_id]);
    await sb.db.query(`SELECT expire_unconfirmed_orders()`);
    expect(await markPaid("order_Late1", "pay_Late1", Math.round(order.total_amount * 100), "webhook")).toMatchObject({ result: "paid" });
    const { rows } = await sb.db.query<{ note: string }>(
      `SELECT note FROM order_status_history WHERE order_id = $1 AND kind = 'payment' ORDER BY created_at DESC LIMIT 1`,
      [order.order_id]
    );
    expect(rows[0].note).toMatch(/already cancelled - refund it/);
  });
});
