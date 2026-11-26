// @vitest-environment node
/**
 * ORCH review 1 (2026-11-26), owner directive "payment failures, cancellations, verification": every scenario below runs
 * END TO END through the real handlers in supabase/functions/_shared/razorpay.ts against a real PGlite database (live
 * chain + phase-10/005-007). Only the Razorpay REST API is faked (an in-memory account); signatures are computed with
 * node:crypto. Nothing leaves the process.
 *
 *   1  checkout dismissed by the user        -> order stays pending, checkout stamped, nothing paid
 *   2  payment.failed, then a retry succeeds  -> failed -> paid; a late failure never downgrades paid
 *   3  tampered checkout signature           -> 400, nothing marked paid, no history
 *   4  payment_id of a different order       -> 400 payment_order_mismatch, neither order touched
 *   5  amount mismatch                       -> recorded for a refund, NOT paid
 *   6  duplicate verify call                 -> paid once: one history row, one payment_received pair
 *   7  verify and webhook, in either order   -> paid once
 *   8  reconcile finds a payment the browser never reported -> paid (source verify)
 *   9  refund on a non-cancelled order       -> 409 cancel_before_refund, nothing refunded or ledgered
 *  10  refund by a non-admin                 -> 403, Razorpay never called
 */
import { createHmac, randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";
import {
  handleCreateOrder,
  handleRefund,
  handleVerifyPayment,
  handleWebhook,
  makeReconciler,
  rpcBeginCheckout,
  rpcMarkFailed,
  rpcMarkPaid,
  rpcSyncRefunds,
  toPaise,
  type PayableOrder,
  type RazorpayPayment,
  type RazorpayRefund,
  type RecordRefundResult,
  type RefundableOrder,
  type RpcCall,
} from "../../../supabase/functions/_shared/razorpay";

/** Copied from phase10Hardening.test.ts (the live apply chain) + phase-10/004..007. D-6 moves this to createLiveDb(). */
const CHAIN_AFTER_03 = [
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
  "supabase/sql/phase-10/006_refund_sync.sql",
  "supabase/sql/phase-10/007_status_rate_limit.sql",
];

const KEY_SECRET = ["scenario", "key", "secret", "0123456789"].join("-");
const HOOK_SECRET = ["scenario", "hook", "secret"].join("-");
const ADMIN_ID = "10000000-0000-4000-8000-0000000007a1";
const CUSTOMER_ID = "10000000-0000-4000-8000-0000000007a2";
const ADMIN: Who = { role: "authenticated", sub: ADMIN_ID, email: "scn-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "scn-customer@example.com" };

const sign = (orderId: string, paymentId: string) => createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
const hookSign = (raw: string) => createHmac("sha256", HOOK_SECRET).update(raw).digest("hex");

/** Razorpay ids are unique across the whole file (orders.razorpay_order_id is UNIQUE). */
let rzpSeq = 0;

/** An in-memory Razorpay account: payments and refunds, nothing else. */
function fakeRazorpay() {
  const payments = new Map<string, RazorpayPayment>();
  const refunds: RazorpayRefund[] = [];
  const calls: string[] = [];
  return {
    payments,
    calls,
    add: (p: Partial<RazorpayPayment> & { id: string; order_id: string; amount: number }) =>
      payments.set(p.id, { currency: "INR", status: "captured", amount_refunded: 0, ...p } as RazorpayPayment),
    createOrder: async (input: { amount: number }) => {
      calls.push("createOrder");
      return { id: `order_Scn${++rzpSeq}x`, amount: input.amount, currency: "INR" };
    },
    fetchPayment: async (id: string) => {
      calls.push(`fetchPayment ${id}`);
      const p = payments.get(id);
      if (!p) throw new Error("razorpay_http_404");
      return { ...p };
    },
    capturePayment: async (id: string) => {
      const p = payments.get(id)!;
      p.status = "captured";
      return { ...p };
    },
    fetchOrderPayments: async (orderId: string) => [...payments.values()].filter((p) => p.order_id === orderId).map((p) => ({ ...p })),
    refundPayment: async (id: string, amount: number) => {
      calls.push(`refundPayment ${id}`);
      const r = { id: `rfnd_Scn${++rzpSeq}`, payment_id: id, amount, status: "processed" };
      refunds.push(r);
      payments.get(id)!.amount_refunded = (payments.get(id)!.amount_refunded ?? 0) + amount;
      return r;
    },
    fetchPaymentRefunds: async (id: string) => refunds.filter((r) => r.payment_id === id),
  };
}

describe("phase 10 payment scenarios, end to end (handlers + PGlite)", () => {
  let sb: SupabaseDb;
  let seq = 0;

  /** service_role RPC with named parameters - the same call shape as supabase.rpc(fn, args). */
  const rpc: RpcCall = async (fn, args) =>
    sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      const names = Object.keys(args);
      const sql = `SELECT ${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) AS r`;
      const params = names.map((n) => (args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
      const r = (await tx.query<{ r: unknown }>(sql, params)).rows[0].r;
      return typeof r === "string" && /^[[{]/.test(r) ? JSON.parse(r) : r;
    });

  async function newOrder() {
    const productId = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Scenario Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    seq += 1;
    const rows = await sb.as<{ result: unknown }>(CUSTOMER, "SELECT create_order($1::jsonb, $2::jsonb, 'razorpay', $3::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({ name: "Scenario Customer", phone: `90007${String(seq).padStart(5, "0")}`, email: CUSTOMER.email, address: "12 Test Street, Chennai 600001", delivery_preference: "delivery" }),
      randomUUID(),
    ]);
    const r = typeof rows[0].result === "string" ? JSON.parse(rows[0].result as string) : (rows[0].result as { order_id: string });
    return r.order_id as string;
  }

  const loadOrder = async (id: string) =>
    ((await sb.db.query(`SELECT *, total_amount::float8 AS total_amount FROM orders WHERE id = $1`, [id])).rows[0] ?? null) as (PayableOrder & RefundableOrder) | null;

  /** A customer's order with a Razorpay order attached through the real create-order handler. */
  async function checkoutOpened(api: ReturnType<typeof fakeRazorpay>) {
    const id = await newOrder();
    const res = await handleCreateOrder({ order_id: id }, CUSTOMER_ID, {
      keyId: "rzp_" + "test_SCENARIO1",
      mode: "live", // the database is in 'live' mode for this suite; this matches the order's payment_mode
      api,
      isAllowed: async (u) => (await rpc("online_payments_allowed_for", { p_user: u })) === true,
      reconcile: makeReconciler(api, rpc),
      loadOrder: (oid) => loadOrder(oid),
      attach: async (oid, r) => ((await rpc("razorpay_attach_order", { p_order_id: oid, p_razorpay_order_id: r })) as { razorpay_order_id: string }).razorpay_order_id,
      beginCheckout: rpcBeginCheckout(rpc),
    });
    expect(res.status).toBe(200);
    return { id, rzp: res.body.razorpay_order_id as string, paise: res.body.amount as number };
  }

  const verifyDeps = (api: ReturnType<typeof fakeRazorpay>) => ({
    keySecret: KEY_SECRET,
    api,
    expectedPaise: async (rzp: string) => {
      const { rows } = await sb.db.query<{ t: number }>(`SELECT total_amount::float8 AS t FROM orders WHERE razorpay_order_id = $1`, [rzp]);
      return rows[0] ? toPaise(rows[0].t) : null;
    },
    markPaid: rpcMarkPaid(rpc),
  });
  const webhookDeps = () => ({
    webhookSecret: HOOK_SECRET,
    markPaid: rpcMarkPaid(rpc),
    markFailed: rpcMarkFailed(rpc),
    syncRefunds: rpcSyncRefunds(rpc),
    recordEvent: async (id: string, type: string, payload: unknown) =>
      (await rpc("razorpay_record_webhook_event", { p_event_id: id, p_event_type: type, p_payload: payload })) === true,
  });
  const webhook = async (event: string, payment: Partial<RazorpayPayment>) => {
    const raw = JSON.stringify({ event, payload: { payment: { entity: payment } } });
    return handleWebhook(raw, hookSign(raw), `evt_${randomUUID()}`, webhookDeps());
  };
  const verify = (api: ReturnType<typeof fakeRazorpay>, rzp: string, pay: string, signature = sign(rzp, pay)) =>
    handleVerifyPayment({ razorpay_order_id: rzp, razorpay_payment_id: pay, razorpay_signature: signature }, verifyDeps(api));

  const state = async (id: string) =>
    (await sb.db.query<{ payment_status: string; razorpay_payment_id: string | null; order_status: string }>(
      `SELECT payment_status, razorpay_payment_id, order_status FROM orders WHERE id = $1`,
      [id]
    )).rows[0];
  const paidHistory = async (id: string) =>
    Number((await sb.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM order_status_history WHERE order_id = $1 AND kind = 'payment' AND to_value = 'paid'`, [id])).rows[0].n);
  const outboxCount = async (id: string, event: string) =>
    Number((await sb.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM notification_outbox WHERE subject_ref = $1 AND event = $2`, [id, event])).rows[0].n);
  const refundDeps = (api: ReturnType<typeof fakeRazorpay>) => ({
    isAdmin: async (u: string) => (await sb.db.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'admin'`, [u])).rows.length > 0,
    loadOrder: (id: string) => loadOrder(id),
    api,
    syncRefunds: rpcSyncRefunds(rpc),
    recordRefund: async (r: { orderId: string; paymentId: string; refundId: string; amountPaise: number; status: string; actor: string; reason: string | null }) =>
      (await rpc("razorpay_record_refund", {
        p_order_id: r.orderId, p_payment_id: r.paymentId, p_refund_id: r.refundId, p_amount_paise: r.amountPaise,
        p_status: r.status, p_actor: r.actor, p_reason: r.reason,
      })) as RecordRefundResult,
  });

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(CHAIN_AFTER_03.map(readSql).join("\n;\n"));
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
    await sb.as(ADMIN, `SELECT admin_set_setting('store_notify_email', 'store-scn@example.com')`);
    await sb.db.query(`UPDATE app_settings SET value = 'live' WHERE key = 'online_payments'`);
  }, 240_000);

  it("1. checkout dismissed by the user: the order stays pending (checkout stamped), nothing is paid", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    // The customer closes the window: the browser sends nothing (razorpayClient.test.ts "resolves dismissed").
    expect(await state(o.id)).toMatchObject({ payment_status: "pending", order_status: "placed", razorpay_payment_id: null });
    const { rows } = await sb.db.query<{ at: string | null }>(`SELECT razorpay_checkout_at AS at FROM orders WHERE id = $1`, [o.id]);
    expect(rows[0].at).not.toBeNull();
    expect(await paidHistory(o.id)).toBe(0);
  });

  it("2. payment.failed, then a retry on the same Razorpay order succeeds; a late failure never downgrades paid", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnFail1", order_id: o.rzp, amount: o.paise, status: "failed", error_description: "Card declined" });
    expect((await webhook("payment.failed", api.payments.get("pay_ScnFail1")!)).body).toMatchObject({ result: "failed" });
    expect((await state(o.id)).payment_status).toBe("failed");
    // Retry (create-order reuses the Razorpay order) and pay.
    api.add({ id: "pay_ScnOk2", order_id: o.rzp, amount: o.paise });
    expect((await verify(api, o.rzp, "pay_ScnOk2")).body).toMatchObject({ status: "paid" });
    expect(await state(o.id)).toMatchObject({ payment_status: "paid", razorpay_payment_id: "pay_ScnOk2" });
    // A redelivered / late failure of the first attempt changes nothing.
    await webhook("payment.failed", api.payments.get("pay_ScnFail1")!);
    expect((await state(o.id)).payment_status).toBe("paid");
  });

  it("3. a tampered checkout signature is rejected and nothing is marked paid", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnTamper", order_id: o.rzp, amount: o.paise });
    const forged = sign(o.rzp, "pay_ScnTamper").replace(/^./, (c) => (c === "0" ? "1" : "0"));
    expect(await verify(api, o.rzp, "pay_ScnTamper", forged)).toEqual({ status: 400, body: { error: "invalid_signature" } });
    expect(await verify(api, o.rzp, "pay_ScnTamper", "")).toEqual({ status: 400, body: { error: "invalid_signature" } });
    expect(api.calls).not.toContain("fetchPayment pay_ScnTamper"); // rejected before asking Razorpay
    expect((await state(o.id)).payment_status).toBe("pending");
    expect(await paidHistory(o.id)).toBe(0);
  });

  it("4. a payment_id that belongs to a different order is rejected; neither order is touched", async () => {
    const api = fakeRazorpay();
    const a = await checkoutOpened(api);
    const b = await checkoutOpened(api);
    api.add({ id: "pay_ScnOfB", order_id: b.rzp, amount: b.paise });
    // Even a correctly signed (order A | B's payment) pair is refused: Razorpay says the payment is B's.
    expect(await verify(api, a.rzp, "pay_ScnOfB")).toEqual({ status: 400, body: { error: "payment_order_mismatch" } });
    expect((await state(a.id)).payment_status).toBe("pending");
    expect((await state(b.id)).payment_status).toBe("pending");
  });

  it("5. an amount mismatch is recorded for a refund (store email) and the order is NOT paid", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnShort", order_id: o.rzp, amount: o.paise - 100 });
    expect(await verify(api, o.rzp, "pay_ScnShort")).toEqual({ status: 409, body: { error: "amount_mismatch" } });
    expect((await webhook("payment.captured", api.payments.get("pay_ScnShort")!)).body).toMatchObject({ result: "amount_mismatch" });
    expect((await state(o.id)).payment_status).toBe("pending");
    expect(await outboxCount(o.id, "payment_refund_required")).toBe(1);
  });

  it("6. a duplicate verify call records the payment once (one history row, one email pair)", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnDup", order_id: o.rzp, amount: o.paise });
    for (let i = 0; i < 3; i++) expect((await verify(api, o.rzp, "pay_ScnDup")).body).toMatchObject({ status: "paid", duplicate: false });
    expect(await paidHistory(o.id)).toBe(1);
    expect(await outboxCount(o.id, "payment_received")).toBe(2); // customer + store, once
  });

  it.each(["verify-then-webhook", "webhook-then-verify"])("7. %s: paid exactly once", async (orderOfArrival) => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    const pay = `pay_Scn${orderOfArrival === "verify-then-webhook" ? "VW" : "WV"}`;
    api.add({ id: pay, order_id: o.rzp, amount: o.paise });
    const steps = [() => verify(api, o.rzp, pay), () => webhook("payment.captured", api.payments.get(pay)!)];
    if (orderOfArrival === "webhook-then-verify") steps.reverse();
    const [first, second] = [await steps[0](), await steps[1]()];
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(await state(o.id)).toMatchObject({ payment_status: "paid", razorpay_payment_id: pay });
    expect(await paidHistory(o.id)).toBe(1);
    expect(await outboxCount(o.id, "payment_received")).toBe(2);
  });

  it("8. reconcile finds a payment the browser never reported and records it as paid", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnSilent", order_id: o.rzp, amount: o.paise }); // tab closed: no verify, no webhook
    expect(await makeReconciler(api, rpc)(o.rzp, o.paise)).toBe("paid");
    expect(await state(o.id)).toMatchObject({ payment_status: "paid", razorpay_payment_id: "pay_ScnSilent" });
    const { rows } = await sb.db.query<{ note: string }>(`SELECT note FROM order_status_history WHERE order_id = $1 AND to_value = 'paid'`, [o.id]);
    expect(rows[0].note).toBe("razorpay verify: pay_ScnSilent");
    expect(await makeReconciler(api, rpc)(o.rzp, o.paise)).toBe("already_paid"); // the next run is a no-op
  });

  it("9. refunding the payment of a non-cancelled order is refused; nothing is refunded or ledgered", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnActive", order_id: o.rzp, amount: o.paise });
    await verify(api, o.rzp, "pay_ScnActive");
    expect(await handleRefund({ order_id: o.id }, ADMIN_ID, refundDeps(api))).toEqual({ status: 409, body: { error: "cancel_before_refund" } });
    expect(api.calls.some((c) => c.startsWith("refundPayment"))).toBe(false);
    expect((await sb.db.query(`SELECT 1 FROM razorpay_refunds WHERE order_id = $1`, [o.id])).rows).toHaveLength(0);
    expect((await state(o.id)).payment_status).toBe("paid");
    // After cancelling, the same admin refund goes through (control case).
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'cancelled', 'scenario 9')`, [o.id]);
    expect((await handleRefund({ order_id: o.id }, ADMIN_ID, refundDeps(api))).body).toMatchObject({ status: "refunded" });
    expect((await state(o.id)).payment_status).toBe("refunded");
  });

  it("10. a refund by a non-admin (the order's own customer) is refused before Razorpay is called", async () => {
    const api = fakeRazorpay();
    const o = await checkoutOpened(api);
    api.add({ id: "pay_ScnNotAdmin", order_id: o.rzp, amount: o.paise });
    await verify(api, o.rzp, "pay_ScnNotAdmin");
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'cancelled', 'scenario 10')`, [o.id]);
    api.calls.length = 0;
    expect(await handleRefund({ order_id: o.id }, CUSTOMER_ID, refundDeps(api))).toEqual({ status: 403, body: { error: "not_authorized" } });
    expect(await handleRefund({ order_id: o.id }, null, refundDeps(api))).toEqual({ status: 401, body: { error: "not_signed_in" } });
    expect(api.calls).toEqual([]);
    expect((await state(o.id)).payment_status).toBe("paid");
  });
});
