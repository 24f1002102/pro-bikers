// @vitest-environment node
/**
 * Proves supabase/sql/phase-10/004_payment_hardening.sql against PGlite on the full Phase 2-10/002 stack
 * (audit 2026-11-25):
 *   H1  online payments are off by default; 'test' admits only admins/payment_testers; 'live' admits every signed-in
 *       customer; guests never; every online order is stamped with its payment_mode.
 *   H2  admin_set_payment_status refuses online orders (no manual "paid", no flag-only "refunded").
 *   M1  razorpay_record_refund: full refund -> refunded (+ customer email), extra-payment refund -> ledger only,
 *       idempotent, service_role only; admins can read the ledger, customers cannot.
 *   M2  an amount mismatch is recorded (note + store email) instead of rolled back, once per payment.
 *   M3  a duplicate payment is noted once per payment id (reconcile can re-scan paid orders safely).
 *   M4  payment columns cannot be rewritten by a direct admin UPDATE.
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
  "supabase/sql/phase-10/002_payment_safeguards.sql",
];
const FILE = "supabase/sql/phase-10/004_payment_hardening.sql";

const ADMIN_ID = "10000000-0000-4000-8000-0000000000c1";
const CUSTOMER_ID = "10000000-0000-4000-8000-0000000000c2";
const TESTER_ID = "10000000-0000-4000-8000-0000000000c3";
const ANON: Who = { role: "anon" };
const ADMIN: Who = { role: "authenticated", sub: ADMIN_ID, email: "hard-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "hard-customer@example.com" };
const TESTER: Who = { role: "authenticated", sub: TESTER_ID, email: "hard-tester@example.com" };
const STORE_EMAIL = "store-inbox@example.com";

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

describe("phase 10/004: Razorpay hardening", () => {
  let sb: SupabaseDb;
  let phoneSeq = 0;
  let rzpSeq = 0;

  async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  const setMode = (mode: string) => sb.db.query(`UPDATE app_settings SET value = $1 WHERE key = 'online_payments'`, [mode]);

  async function createOrder(who: Who, method: string) {
    const productId = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Hardening Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    phoneSeq += 1;
    const rows = await sb.as<{ result: unknown }>(who, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({
        name: "Hardening Customer",
        phone: `90003${String(phoneSeq).padStart(5, "0")}`,
        email: who.role === "authenticated" ? who.email : "guest@example.com",
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      method,
      randomUUID(),
    ]);
    return asJson<{ order_id: string; total_amount: number }>(rows[0].result);
  }

  /** A live-mode online order for CUSTOMER with a Razorpay order attached. */
  async function onlineOrder() {
    await setMode("live");
    const order = await createOrder(CUSTOMER, "razorpay");
    rzpSeq += 1;
    const rzp = `order_Hard${rzpSeq}`;
    await asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [order.order_id, rzp]);
    return { ...order, rzp, paise: Math.round(order.total_amount * 100) };
  }

  const markPaid = async (rzp: string, pay: string, paise: number) =>
    asJson<{ result: string }>(
      (await asService<{ r: unknown }>(`SELECT razorpay_mark_paid($1, $2, $3::bigint, 'webhook') AS r`, [rzp, pay, paise]))[0].r
    );
  const recordRefund = async (orderId: string, pay: string, rfnd: string, paise: number) =>
    asJson<{ result: string; payment_status: string }>(
      (
        await asService<{ r: unknown }>(`SELECT razorpay_record_refund($1::uuid, $2, $3, $4::bigint, 'processed', $5::uuid, 'test') AS r`, [
          orderId,
          pay,
          rfnd,
          paise,
          ADMIN_ID,
        ])
      )[0].r
    );
  const row = async (id: string) =>
    (
      await sb.db.query<{ payment_status: string; payment_mode: string | null; total_amount: string; razorpay_payment_id: string | null }>(
        `SELECT payment_status, payment_mode, total_amount, razorpay_payment_id FROM orders WHERE id = $1`,
        [id]
      )
    ).rows[0];
  const outbox = async (orderId: string, event: string) =>
    (
      await sb.db.query<{ audience: string; payload: Record<string, unknown> }>(
        `SELECT audience, payload FROM notification_outbox WHERE subject_ref = $1 AND event = $2 ORDER BY audience`,
        [orderId, event]
      )
    ).rows;
  const status = async (who: Who) => asJson<{ available: boolean; mode: string }>((await sb.as<{ s: unknown }>(who, `SELECT online_payments_status() AS s`))[0].s);

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(STACK_AFTER_03.map(readSql).join("\n;\n"));
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent
    for (const who of [ADMIN, CUSTOMER, TESTER]) {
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
    await sb.db.query(`INSERT INTO payment_testers (user_id, note) VALUES ($1, 'qa') ON CONFLICT DO NOTHING`, [TESTER_ID]);
    await sb.as(ADMIN, `SELECT admin_set_setting('store_notify_email', $1)`, [STORE_EMAIL]);
  }, 240_000);

  it("H1: online payments are OFF by default - nobody may pay online, COD still works", async () => {
    const { rows } = await sb.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'online_payments'`);
    expect(rows[0].value).toBe("off");
    for (const who of [ANON, CUSTOMER, TESTER, ADMIN]) expect(await status(who)).toEqual({ available: false, mode: "off" });
    await expect(createOrder(ADMIN, "razorpay")).rejects.toThrow(/online_payments_unavailable/);
    const cod = await createOrder(CUSTOMER, "cod");
    expect(await row(cod.order_id)).toMatchObject({ payment_status: "pending", payment_mode: null });
  });

  it("H1: 'test' admits only admins and payment testers, and stamps the order as a test payment", async () => {
    await setMode("test");
    expect(await status(CUSTOMER)).toEqual({ available: false, mode: "off" });
    expect(await status(TESTER)).toEqual({ available: true, mode: "test" });
    expect(await status(ADMIN)).toEqual({ available: true, mode: "test" });
    await expect(createOrder(CUSTOMER, "razorpay")).rejects.toThrow(/online_payments_unavailable/);
    const tester = await createOrder(TESTER, "razorpay");
    expect((await row(tester.order_id)).payment_mode).toBe("test");
    const allowed = await asService<{ ok: boolean }>(`SELECT online_payments_allowed_for($1::uuid) AS ok`, [CUSTOMER_ID]);
    expect(allowed[0].ok).toBe(false);
  });

  it("H1: 'live' admits signed-in customers (mode live) but never guests", async () => {
    await setMode("live");
    expect(await status(CUSTOMER)).toEqual({ available: true, mode: "live" });
    expect(await status(ANON)).toEqual({ available: false, mode: "off" });
    const order = await createOrder(CUSTOMER, "razorpay");
    expect((await row(order.order_id)).payment_mode).toBe("live");
    await expect(createOrder(ANON, "razorpay")).rejects.toThrow(/online_payment_requires_login/);
  });

  it("H2: an admin cannot mark an online order paid or refunded by hand; COD is unchanged", async () => {
    const order = await onlineOrder();
    for (const s of ["paid", "failed", "refunded"]) {
      await expect(sb.as(ADMIN, `SELECT admin_set_payment_status($1::uuid, $2, NULL)`, [order.order_id, s])).rejects.toThrow(
        /online_payment_managed_by_razorpay/
      );
    }
    const cod = await createOrder(CUSTOMER, "cod");
    await sb.as(ADMIN, `SELECT admin_set_payment_status($1::uuid, 'paid', NULL)`, [cod.order_id]);
    expect((await row(cod.order_id)).payment_status).toBe("paid");
  });

  it("M4: a direct admin UPDATE cannot rewrite payment evidence, but other columns still update", async () => {
    const order = await onlineOrder();
    for (const set of ["total_amount = 1", "razorpay_payment_id = 'pay_FORGED'", "razorpay_order_id = NULL", "paid_at = now()", "payment_method = 'cod'", "payment_mode = 'test'"]) {
      await expect(sb.as(ADMIN, `UPDATE orders SET ${set} WHERE id = $1`, [order.order_id])).rejects.toThrow(/payment_fields_via_rpc_only/);
    }
    await sb.as(ADMIN, `UPDATE orders SET delivery_address = '99 Other Street, Chennai 600002' WHERE id = $1`, [order.order_id]);
    expect(await row(order.order_id)).toMatchObject({ total_amount: "1000", razorpay_payment_id: null });
    // attach (which writes razorpay_order_id) still works through its RPC, and refuses non-online orders.
    const cod = await createOrder(CUSTOMER, "cod");
    await expect(asService(`SELECT razorpay_attach_order($1::uuid, 'order_CodX')`, [cod.order_id])).rejects.toThrow(/not_an_online_order/);
  });

  it("M2: an amount mismatch is recorded once (note + one store email) and returned, never marked paid", async () => {
    const order = await onlineOrder();
    expect(await markPaid(order.rzp, "pay_Mis1", 100)).toMatchObject({ result: "amount_mismatch", expected_paise: order.paise, amount_paise: 100 });
    expect(await markPaid(order.rzp, "pay_Mis1", 100)).toMatchObject({ result: "amount_mismatch" });
    expect((await row(order.order_id)).payment_status).toBe("pending");
    const { rows } = await sb.db.query(`SELECT 1 FROM order_status_history WHERE order_id = $1 AND note LIKE '%amount mismatch%'`, [order.order_id]);
    expect(rows).toHaveLength(1);
    const mails = await outbox(order.order_id, "payment_refund_required");
    expect(mails).toHaveLength(1);
    expect(mails[0].payload).toMatchObject({ refund_reason: "amount_mismatch", razorpay_payment_id: "pay_Mis1" });
    // The correct amount afterwards still pays the order.
    expect(await markPaid(order.rzp, "pay_Mis2", order.paise)).toMatchObject({ result: "paid" });
  });

  it("M3: a duplicate payment reported again and again is noted and emailed once", async () => {
    const order = await onlineOrder();
    await markPaid(order.rzp, "pay_DupOk", order.paise);
    for (let i = 0; i < 3; i++) expect(await markPaid(order.rzp, "pay_DupExtra", order.paise)).toMatchObject({ result: "duplicate_payment" });
    const { rows } = await sb.db.query(`SELECT 1 FROM order_status_history WHERE order_id = $1 AND note LIKE '%second payment%'`, [order.order_id]);
    expect(rows).toHaveLength(1);
    expect(await outbox(order.order_id, "payment_refund_required")).toHaveLength(1);
  });

  it("M1: refunding the order's own payment marks it refunded and emails the customer, exactly once", async () => {
    const order = await onlineOrder();
    await markPaid(order.rzp, "pay_Ref1", order.paise);
    expect(await outbox(order.order_id, "payment_refunded")).toHaveLength(0);
    expect(await recordRefund(order.order_id, "pay_Ref1", "rfnd_Ref1", order.paise)).toEqual({ result: "refunded", payment_status: "refunded" });
    expect(await recordRefund(order.order_id, "pay_Ref1", "rfnd_Ref1", order.paise)).toMatchObject({ result: "already_recorded" });
    expect((await row(order.order_id)).payment_status).toBe("refunded");
    const mails = await outbox(order.order_id, "payment_refunded");
    expect(mails.map((m) => m.audience)).toEqual(["customer"]);
  });

  it("M1: refunding an extra payment goes to the ledger only; the order stays paid", async () => {
    const order = await onlineOrder();
    await markPaid(order.rzp, "pay_Keep", order.paise);
    await markPaid(order.rzp, "pay_Extra", order.paise);
    expect(await recordRefund(order.order_id, "pay_Extra", "rfnd_Extra", order.paise)).toEqual({ result: "recorded", payment_status: "paid" });
    expect((await row(order.order_id)).payment_status).toBe("paid");
    expect(await outbox(order.order_id, "payment_refunded")).toHaveLength(0);
    const admin = await sb.as<{ refund_id: string }>(ADMIN, `SELECT refund_id FROM razorpay_refunds WHERE order_id = $1`, [order.order_id]);
    expect(admin.map((r) => r.refund_id)).toEqual(["rfnd_Extra"]);
    const customer = await sb.as(CUSTOMER, `SELECT refund_id FROM razorpay_refunds WHERE order_id = $1`, [order.order_id]).catch((e: Error) => e);
    expect(customer instanceof Error ? /permission denied/.test(customer.message) : (customer as unknown[]).length === 0).toBe(true);
    await expect(recordRefund(order.order_id, "pay_Extra", "not-a-refund", order.paise)).rejects.toThrow(/invalid_refund_id/);
  });

  for (const who of [ANON, CUSTOMER, ADMIN]) {
    it(`${who.role}${who.role === "authenticated" && who.sub === ADMIN_ID ? " (admin)" : ""} cannot call the service-role payment RPCs or read the testers list`, async () => {
      const id = randomUUID();
      for (const sql of [
        `SELECT razorpay_record_refund('${id}'::uuid, 'pay_X', 'rfnd_X', 100, 'processed', NULL, NULL)`,
        `SELECT online_payments_allowed_for('${id}'::uuid)`,
        `SELECT * FROM payment_testers`,
      ]) {
        await expect(sb.as(who, sql)).rejects.toThrow(/permission denied/);
      }
    });
  }
});
