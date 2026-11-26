// @vitest-environment node
/**
 * Proves supabase/sql/phase-10/006_refund_sync.sql (R-M2 / audit M-2) against PGlite on the LIVE chain (phase 2-9,
 * email-delivery 001-004, phase-10 001/002/004) plus 005, with 006 applied twice (idempotent).
 *
 *   - A refund made in the Razorpay Dashboard, synced with razorpay_sync_refunds, moves the order paid -> refunded and
 *     emails the customer once.
 *   - Partial refunds: "fully refunded" is decided from the SUM (Dashboard partial + app remainder, or two partials).
 *   - Idempotent: redelivered / re-scanned refunds change nothing; pending -> processed settles; a late 'pending' never
 *     downgrades a final status.
 *   - A refund that fails after it made the order 'refunded' moves it back to 'paid', notes "refund it" and emails the
 *     store once (refund_reason 'refund_failed'); the customer "refund issued" email still fires exactly once overall.
 *   - Extra payments (duplicates) stay ledger-only; unknown Razorpay orders and malformed entries are harmless.
 *   - 004 behaviour of razorpay_record_refund (app refund with an admin actor) is unchanged.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";

/** Copied from phase10Hardening.test.ts (the live apply chain), plus the live phase-10/004. */
const LIVE_CHAIN_AFTER_03 = [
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
  "supabase/sql/email-delivery/001_delivery_status.sql",
  "supabase/sql/email-delivery/002_welcome_email.sql",
  "supabase/sql/email-delivery/003_outbox_hold.sql",
  "supabase/sql/email-delivery/004_audit_remediation.sql",
  "supabase/sql/phase-10/001_razorpay_payments.sql",
  "supabase/sql/phase-10/002_payment_safeguards.sql",
  "supabase/sql/phase-10/004_payment_hardening.sql",
  "supabase/sql/phase-10/005_late_payment_guard.sql",
];
const FILE = "supabase/sql/phase-10/006_refund_sync.sql";

const ADMIN_ID = "10000000-0000-4000-8000-0000000006a1";
const CUSTOMER_ID = "10000000-0000-4000-8000-0000000006a2";
const ADMIN: Who = { role: "authenticated", sub: ADMIN_ID, email: "sync-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "sync-customer@example.com" };
const STORE_EMAIL = "store-sync@example.com";

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

type Refund = { id: string; payment_id: string; amount: number; status: string };

describe("phase 10/006: refund sync (Dashboard refunds, partial refunds)", () => {
  let sb: SupabaseDb;
  let seq = 0;

  async function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** A paid online order: Razorpay order attached and payment pay_<tag> captured for the full total. */
  async function paidOrder(tag: string) {
    const productId = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Sync Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    seq += 1;
    const rows = await sb.as<{ result: unknown }>(CUSTOMER, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({
        name: "Sync Customer",
        phone: `90006${String(seq).padStart(5, "0")}`,
        email: CUSTOMER.email,
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      "razorpay",
      randomUUID(),
    ]);
    const order = asJson<{ order_id: string; total_amount: number }>(rows[0].result);
    const rzp = `order_Sync${seq}`;
    const pay = `pay_${tag}`;
    const paise = Math.round(order.total_amount * 100);
    await asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [order.order_id, rzp]);
    await asService(`SELECT razorpay_mark_paid($1, $2, $3::bigint, 'webhook')`, [rzp, pay, paise]);
    return { id: order.order_id, rzp, pay, paise };
  }

  const sync = async (rzp: string, refunds: unknown) =>
    asJson<{ result: string; payment_status?: string; recorded?: number; unchanged?: number; skipped?: number }>(
      (await asService<{ r: unknown }>(`SELECT razorpay_sync_refunds($1, $2::jsonb) AS r`, [rzp, JSON.stringify(refunds)]))[0].r
    );
  const appRefund = async (orderId: string, pay: string, rfnd: string, paise: number, status = "processed") =>
    asJson<{ result: string; payment_status: string }>(
      (
        await asService<{ r: unknown }>(`SELECT razorpay_record_refund($1::uuid, $2, $3, $4::bigint, $5, $6::uuid, 'app') AS r`, [
          orderId,
          pay,
          rfnd,
          paise,
          status,
          ADMIN_ID,
        ])
      )[0].r
    );
  const paymentStatus = async (id: string) =>
    (await sb.db.query<{ s: string }>(`SELECT payment_status AS s FROM orders WHERE id = $1`, [id])).rows[0].s;
  const outbox = async (orderId: string, event: string) =>
    (
      await sb.db.query<{ audience: string; payload: Record<string, unknown> }>(
        `SELECT audience, payload FROM notification_outbox WHERE subject_ref = $1 AND event = $2 ORDER BY created_at`,
        [orderId, event]
      )
    ).rows;
  const ledger = async (orderId: string) =>
    (
      await sb.db.query<{ refund_id: string; status: string; source: string; amount_paise: string }>(
        `SELECT refund_id, status, source, amount_paise::text FROM razorpay_refunds WHERE order_id = $1 ORDER BY refund_id`,
        [orderId]
      )
    ).rows;
  const r = (id: string, payment_id: string, amount: number, status = "processed"): Refund => ({ id, payment_id, amount, status });

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(LIVE_CHAIN_AFTER_03.map(readSql).join("\n;\n"));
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
    await sb.db.query(`UPDATE app_settings SET value = 'live' WHERE key = 'online_payments'`);
  }, 240_000);

  it("a full refund made in the Razorpay Dashboard is synced: paid -> refunded, customer emailed once", async () => {
    const o = await paidOrder("Dash1");
    expect(await sync(o.rzp, [r("rfnd_Dash1", o.pay, o.paise)])).toMatchObject({ result: "synced", payment_status: "refunded", recorded: 1 });
    expect(await paymentStatus(o.id)).toBe("refunded");
    expect(await ledger(o.id)).toEqual([{ refund_id: "rfnd_Dash1", status: "processed", source: "razorpay", amount_paise: String(o.paise) }]);
    // Redelivered webhook / reconcile re-scan: nothing changes, no second email.
    for (let i = 0; i < 3; i++) expect(await sync(o.rzp, [r("rfnd_Dash1", o.pay, o.paise)])).toMatchObject({ recorded: 0, unchanged: 1 });
    expect((await outbox(o.id, "payment_refunded")).map((m) => m.audience)).toEqual(["customer"]);
    const { rows } = await sb.db.query<{ actor_role: string; note: string }>(
      `SELECT actor_role, note FROM order_status_history WHERE order_id = $1 AND to_value = 'refunded'`,
      [o.id]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_role: "system" });
    expect(rows[0].note).toMatch(/synced from Razorpay/);
  });

  it("partial Dashboard refund + remainder through the app = refunded (sum, not a single refund)", async () => {
    const o = await paidOrder("Part1");
    const first = Math.floor(o.paise / 3);
    expect(await sync(o.rzp, [r("rfnd_PartDash", o.pay, first)])).toMatchObject({ payment_status: "paid", recorded: 1 });
    expect(await paymentStatus(o.id)).toBe("paid");
    expect(await outbox(o.id, "payment_refunded")).toHaveLength(0);
    const { rows: partial } = await sb.db.query<{ note: string }>(
      `SELECT note FROM order_status_history WHERE order_id = $1 AND note LIKE 'razorpay partial refund%'`,
      [o.id]
    );
    expect(partial).toHaveLength(1);
    expect(partial[0].note).toContain(`refunded ${first} of ${o.paise} paise`);
    // The app refunds what is left (004's v_full would have treated this as an "extra payment").
    expect(await appRefund(o.id, o.pay, "rfnd_PartApp", o.paise - first)).toMatchObject({ result: "refunded", payment_status: "refunded" });
    expect((await outbox(o.id, "payment_refunded")).map((m) => m.audience)).toEqual(["customer"]);
  });

  it("two partial Dashboard refunds synced in one call add up to refunded", async () => {
    const o = await paidOrder("Part2");
    const half = Math.floor(o.paise / 2);
    expect(await sync(o.rzp, [r("rfnd_P2a", o.pay, half), r("rfnd_P2b", o.pay, o.paise - half)])).toMatchObject({
      payment_status: "refunded",
      recorded: 2,
    });
    expect(await outbox(o.id, "payment_refunded")).toHaveLength(1);
  });

  it("a pending refund settles to processed; a late 'pending' never downgrades it", async () => {
    const o = await paidOrder("Pend1");
    expect(await sync(o.rzp, [r("rfnd_Pend1", o.pay, o.paise, "pending")])).toMatchObject({ payment_status: "refunded" });
    expect(await sync(o.rzp, [r("rfnd_Pend1", o.pay, o.paise, "processed")])).toMatchObject({ recorded: 1 });
    expect(await sync(o.rzp, [r("rfnd_Pend1", o.pay, o.paise, "pending")])).toMatchObject({ recorded: 0, unchanged: 1 });
    expect((await ledger(o.id))[0].status).toBe("processed");
    expect(await outbox(o.id, "payment_refunded")).toHaveLength(1);
  });

  it("a refund that FAILS after making the order refunded moves it back to paid and tells the store once", async () => {
    const o = await paidOrder("Fail1");
    await sync(o.rzp, [r("rfnd_Fail1", o.pay, o.paise, "pending")]);
    expect(await paymentStatus(o.id)).toBe("refunded");
    expect(await sync(o.rzp, [r("rfnd_Fail1", o.pay, o.paise, "failed")])).toMatchObject({ payment_status: "paid", recorded: 1 });
    expect(await paymentStatus(o.id)).toBe("paid");
    await sync(o.rzp, [r("rfnd_Fail1", o.pay, o.paise, "failed")]); // redelivered refund.failed
    const store = await outbox(o.id, "payment_refund_required");
    const failed = store.filter((m) => m.payload.refund_reason === "refund_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0].payload).toMatchObject({ razorpay_payment_id: o.pay });
    // No second "payment received" email for the refunded -> paid move.
    expect(await outbox(o.id, "payment_received")).toHaveLength(2); // the original customer + store pair only
    // The admin re-issues the refund: refunded again, and the customer "refund issued" email still fired once.
    expect(await appRefund(o.id, o.pay, "rfnd_Fail1b", o.paise)).toMatchObject({ result: "refunded" });
    expect(await outbox(o.id, "payment_refunded")).toHaveLength(1);
  });

  it("a refund of an extra (duplicate) payment stays ledger-only and the order stays paid", async () => {
    const o = await paidOrder("Keep1");
    await asService(`SELECT razorpay_mark_paid($1, 'pay_Dup1', $2::bigint, 'webhook')`, [o.rzp, o.paise]);
    expect(await sync(o.rzp, [r("rfnd_Dup1", "pay_Dup1", o.paise)])).toMatchObject({ payment_status: "paid", recorded: 1 });
    expect(await paymentStatus(o.id)).toBe("paid");
    expect(await outbox(o.id, "payment_refunded")).toHaveLength(0);
  });

  it("004 behaviour is unchanged for an app refund (admin actor, source 'app')", async () => {
    const o = await paidOrder("App1");
    expect(await appRefund(o.id, o.pay, "rfnd_App1", o.paise)).toEqual(
      expect.objectContaining({ result: "refunded", payment_status: "refunded" })
    );
    expect(await appRefund(o.id, o.pay, "rfnd_App1", o.paise)).toMatchObject({ result: "already_recorded" });
    expect((await ledger(o.id))[0]).toMatchObject({ source: "app" });
    const { rows } = await sb.db.query<{ actor_role: string; actor_id: string }>(
      `SELECT actor_role, actor_id FROM order_status_history WHERE order_id = $1 AND to_value = 'refunded'`,
      [o.id]
    );
    expect(rows).toEqual([{ actor_role: "admin", actor_id: ADMIN_ID }]);
  });

  it("unknown Razorpay orders, malformed entries and a refund id reused for another payment are harmless", async () => {
    expect(await sync("order_NotOurs", [r("rfnd_X", "pay_X", 100)])).toEqual({ result: "not_found" });
    const o = await paidOrder("Bad1");
    expect(
      await sync(o.rzp, [{ id: "nope", payment_id: o.pay, amount: 100 }, { id: "rfnd_Ok", payment_id: "bad", amount: 100 }, { id: "rfnd_Ok", payment_id: o.pay, amount: -5 }, "x"])
    ).toMatchObject({ result: "synced", recorded: 0, skipped: 4, payment_status: "paid" });
    expect(await sync(o.rzp, { not: "an array" })).toMatchObject({ result: "synced", recorded: 0 });
    await sync(o.rzp, [r("rfnd_Bad1", o.pay, 100)]);
    await expect(sync(o.rzp, [r("rfnd_Bad1", "pay_Other", 100)])).rejects.toThrow(/refund_belongs_to_another_payment/);
    await expect(asService(`SELECT razorpay_sync_refunds('not-an-order', '[]'::jsonb)`)).rejects.toThrow(/invalid_razorpay_order_id/);
  });
});
