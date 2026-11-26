// @vitest-environment node
/**
 * Proves supabase/sql/phase-10/005_late_payment_guard.sql (R-M1 / audit M-1) and 007_status_rate_limit.sql (R-L6)
 * against PGlite on the LIVE chain (phase 2-9, email-delivery 001-004, phase-10 001/002/004 - the same list as
 * phase10Hardening.test.ts plus 004; the pg_cron-only files phase-10/003, email-delivery/005-006 cannot run in PGlite).
 * Each new file is applied twice to prove it is idempotent.
 *
 *   005  razorpay_begin_checkout refuses checkout in the last 30 min before expiry (live TTL setting), stamps
 *        razorpay_checkout_at otherwise; expire_unconfirmed_orders skips an online order whose checkout was opened in
 *        the last 30 min and still expires everything else exactly as before; the stamp is a guarded payment column;
 *        the new function is service_role only.
 *   007  razorpay_rate_limit_hit is a per-user fixed-window counter, service_role only.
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
];
const FILE_005 = "supabase/sql/phase-10/005_late_payment_guard.sql";
const FILE_006 = "supabase/sql/phase-10/006_refund_sync.sql";
const FILE_007 = "supabase/sql/phase-10/007_status_rate_limit.sql";

const ADMIN_ID = "10000000-0000-4000-8000-0000000005a1";
const CUSTOMER_ID = "10000000-0000-4000-8000-0000000005a2";
const ANON: Who = { role: "anon" };
const ADMIN: Who = { role: "authenticated", sub: ADMIN_ID, email: "late-admin@example.com" };
const CUSTOMER: Who = { role: "authenticated", sub: CUSTOMER_ID, email: "late-customer@example.com" };

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

describe("phase 10/005 late-payment guard and 10/007 status rate limit", () => {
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
       VALUES ($1, 'Late Product', 'TestBrand', 'bike', 'bike', 1000, 50, 'In Stock', '{}'::jsonb, true)`,
      [productId]
    );
    seq += 1;
    const rows = await sb.as<{ result: unknown }>(CUSTOMER, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS result", [
      JSON.stringify([{ product_id: productId, quantity: 1 }]),
      JSON.stringify({
        name: "Late Customer",
        phone: `90005${String(seq).padStart(5, "0")}`,
        email: CUSTOMER.email,
        address: "12 Test Street, Chennai 600001",
        delivery_preference: "delivery",
      }),
      method,
      randomUUID(),
    ]);
    return asJson<{ order_id: string; total_amount: number }>(rows[0].result).order_id;
  }

  /** Superuser backdating (created_at is not a guarded column; the checkout stamp is, so the flag is set). */
  const backdate = (id: string, column: "created_at" | "razorpay_checkout_at", ago: string) =>
    sb.db.transaction(async (tx) => {
      await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
      await tx.query(`UPDATE orders SET ${column} = now() - $2::interval WHERE id = $1`, [id, ago]);
    });
  const begin = async (id: string) =>
    asJson<{ ok: boolean; error?: string; checkout_timeout_seconds?: number; pay_by?: string; expires_at?: string }>(
      (await asService<{ r: unknown }>(`SELECT razorpay_begin_checkout($1::uuid) AS r`, [id]))[0].r
    );
  const attach = (id: string) => asService(`SELECT razorpay_attach_order($1::uuid, $2)`, [id, `order_Late${++seq}`]);
  const orderRow = async (id: string) =>
    (
      await sb.db.query<{ order_status: string; payment_status: string; razorpay_checkout_at: string | null }>(
        `SELECT order_status, payment_status, razorpay_checkout_at FROM orders WHERE id = $1`,
        [id]
      )
    ).rows[0];
  const expire = async () => (await asService<{ n: number }>(`SELECT expire_unconfirmed_orders() AS n`))[0].n;
  const setTtl = (hours: number) => sb.as(ADMIN, `SELECT admin_set_setting('unconfirmed_order_ttl_hours', $1)`, [String(hours)]);

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await sb.admin(PHASE_03.map(readSql).join("\n"));
    await sb.admin(LIVE_CHAIN_AFTER_03.map(readSql).join("\n;\n"));
    for (const f of [FILE_005, FILE_006, FILE_007]) {
      await sb.admin(readSql(f));
      await sb.admin(readSql(f)); // idempotent
    }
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
    await sb.db.query(`UPDATE app_settings SET value = 'live' WHERE key = 'online_payments'`);
  }, 240_000);

  it("005(a): a fresh order may open checkout; it is stamped and told to close the window after 900 s", async () => {
    await setTtl(24);
    const id = await createOrder("razorpay");
    const res = await begin(id);
    expect(res).toMatchObject({ ok: true, checkout_timeout_seconds: 900 });
    expect(new Date(res.expires_at!).getTime() - new Date(res.pay_by!).getTime()).toBe(30 * 60 * 1000);
    expect((await orderRow(id)).razorpay_checkout_at).not.toBeNull();
  });

  it("005(a): refuses checkout in the last 30 min before expiry (order_expiring) and does not stamp it", async () => {
    await setTtl(24);
    const id = await createOrder("razorpay");
    await backdate(id, "created_at", "23 hours 31 minutes");
    expect(await begin(id)).toMatchObject({ ok: false, error: "order_expiring" });
    expect((await orderRow(id)).razorpay_checkout_at).toBeNull();
    // 23 h 29 min old is still payable.
    const ok = await createOrder("razorpay");
    await backdate(ok, "created_at", "23 hours 29 minutes");
    expect(await begin(ok)).toMatchObject({ ok: true });
  });

  it("005(a): uses the LIVE TTL setting (an admin lowering it takes effect immediately)", async () => {
    await setTtl(24);
    const id = await createOrder("razorpay");
    await backdate(id, "created_at", "40 minutes");
    expect(await begin(id)).toMatchObject({ ok: true });
    await setTtl(1);
    expect(await begin(id)).toMatchObject({ ok: false, error: "order_expiring" });
    await setTtl(24);
  });

  it("005(a): refuses paid, cancelled, COD and unknown orders with a business code (never raises)", async () => {
    const cod = await createOrder("cod");
    expect(await begin(cod)).toMatchObject({ ok: false, error: "not_an_online_order" });
    expect(await begin(randomUUID())).toMatchObject({ ok: false, error: "order_not_found" });
    const paid = await createOrder("razorpay");
    await attach(paid);
    const rzp = (await sb.db.query<{ r: string }>(`SELECT razorpay_order_id AS r FROM orders WHERE id = $1`, [paid])).rows[0].r;
    const { rows } = await sb.db.query<{ t: string }>(`SELECT total_amount::text AS t FROM orders WHERE id = $1`, [paid]);
    await asService(`SELECT razorpay_mark_paid($1, 'pay_LatePaid', $2::bigint, 'webhook')`, [rzp, Math.round(Number(rows[0].t) * 100)]);
    expect(await begin(paid)).toMatchObject({ ok: false, error: "already_paid" });
    const cancelled = await createOrder("razorpay");
    await sb.as(CUSTOMER, `SELECT customer_cancel_order($1::uuid, NULL)`, [cancelled]);
    expect(await begin(cancelled)).toMatchObject({ ok: false, error: "order_not_payable" });
  });

  it("005(c): expiry skips an online order with an attached Razorpay order whose checkout opened < 30 min ago", async () => {
    await setTtl(1);
    const open = await createOrder("razorpay");
    await attach(open);
    await sb.db.transaction(async (tx) => {
      await tx.exec(`SELECT set_config('probikers.allow_order_change', 'on', true)`);
      await tx.query(`UPDATE orders SET created_at = now() - interval '2 hours', razorpay_checkout_at = now() - interval '5 minutes' WHERE id = $1`, [open]);
    });
    await expire();
    expect((await orderRow(open)).order_status).toBe("placed");
    // Once the checkout is older than 30 min the order expires as before.
    await backdate(open, "razorpay_checkout_at", "31 minutes");
    await expire();
    expect((await orderRow(open)).order_status).toBe("cancelled");
    await setTtl(24);
  });

  it("005(c): everything else expires exactly as before (no Razorpay order, COD, old checkout)", async () => {
    await setTtl(1);
    const noRzp = await createOrder("razorpay"); // checkout stamped but no Razorpay order attached
    await begin(noRzp);
    const cod = await createOrder("cod");
    const stale = await createOrder("razorpay");
    await attach(stale);
    for (const id of [noRzp, cod, stale]) await backdate(id, "created_at", "2 hours");
    await backdate(stale, "razorpay_checkout_at", "3 hours");
    await expire();
    for (const id of [noRzp, cod, stale]) expect((await orderRow(id)).order_status).toBe("cancelled");
    await setTtl(24);
  });

  it("005: razorpay_checkout_at is a guarded payment column (an admin cannot postpone expiry)", async () => {
    const id = await createOrder("razorpay");
    await expect(sb.as(ADMIN, `UPDATE orders SET razorpay_checkout_at = now() WHERE id = $1`, [id])).rejects.toThrow(/payment_fields_via_rpc_only/);
  });

  it("007: allows p_max hits per window per user and bucket, then refuses; other users are independent", async () => {
    const u1 = randomUUID();
    const u2 = randomUUID();
    const hit = async (u: string) =>
      (await asService<{ ok: boolean }>(`SELECT razorpay_rate_limit_hit($1::uuid, 'payment_status', 3, 300) AS ok`, [u]))[0].ok;
    expect([await hit(u1), await hit(u1), await hit(u1), await hit(u1)]).toEqual([true, true, true, false]);
    expect(await hit(u2)).toBe(true);
    // A new window starts after window_seconds.
    await sb.db.query(`UPDATE razorpay_rate_limits SET window_start = now() - interval '301 seconds' WHERE user_id = $1`, [u1]);
    expect(await hit(u1)).toBe(true);
    await expect(asService(`SELECT razorpay_rate_limit_hit($1::uuid, '', 3, 300)`, [u1])).rejects.toThrow(/invalid_rate_limit/);
  });

  for (const who of [ANON, CUSTOMER, ADMIN]) {
    it(`${who.role === "anon" ? "anon" : who.sub === ADMIN_ID ? "admin" : "customer"} cannot call the 005/006/007 service-role functions or read their tables`, async () => {
      const id = randomUUID();
      for (const sql of [
        `SELECT razorpay_begin_checkout('${id}'::uuid)`,
        `SELECT razorpay_sync_refunds('order_X', '[]'::jsonb)`,
        `SELECT razorpay_rate_limit_hit('${id}'::uuid, 'b', 1, 1)`,
        `SELECT * FROM razorpay_rate_limits`,
      ]) {
        await expect(sb.as(who, sql)).rejects.toThrow(/permission denied/);
      }
    });
  }
});
