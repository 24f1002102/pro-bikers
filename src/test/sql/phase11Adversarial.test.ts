// @vitest-environment node
/**
 * Phase-11/001 fixes for the S1 adversarial review of the OD-1 guest-email fix (relayed by ORCH, 2026-11-26).
 * Scenarios reproduce S1's proof tests (og1.test.ts) on the owner's apply order: live chain + phase-10/005-007 +
 * phase-11/001-002. Each test asserts the FIXED behaviour; before the fix every one of them failed.
 *
 *   F1   claim_guest_orders (auto, on every sign-in) made an attacker's guest order addressed to the victim
 *        'trusted', so later emails carried attacker text in full mode. Now claiming never confers trust.
 *   F1b  the same through the cron expiry cancellation (no admin, no client request).
 *   F2   3 orders to a guest's address made the guest's real order silent forever (subject suppression).
 *   F3   a distributed flood filling the global cap made every other guest's order silent forever.
 *   F4   a paying customer's payment_received / payment_refunded (service_role) were suppressed.
 * And OD-1 re-proven: no submitter text reaches an untrusted recipient; the confirmed owner who placed the order
 * signed in still gets full content; ordering / booking always succeeds.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb, type Who } from "./supabaseDb";
import { renderEmail, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";

const ADMIN: Who = { role: "authenticated", sub: "13000000-0000-4000-8000-00000000f0a1", email: "adv-admin@example.com" };
const VICTIM: Who = { role: "authenticated", sub: "13000000-0000-4000-8000-00000000f0a2", email: "victim-adv@example.com" };
const PAYER: Who = { role: "authenticated", sub: "13000000-0000-4000-8000-00000000f0a3", email: "payer-adv@example.com" };
const SPAM = "WIN A PRIZE http://evil.example/claim";
const SCAM = "CALL +1-900-SCAM";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : (v as T));
const anon = (ip: string): Who => ({ role: "anon", headers: { "cf-connecting-ip": ip } });

type Row = { recipient: string; status: string; skip_reason: string | null; payload: Record<string, unknown> };

describe("phase-11/001: S1 adversarial review F1-F4", () => {
  let sb: SupabaseDb;
  let seq = 0;

  async function order(who: Who, email: string, method = "cod", name = SPAM) {
    const pid = randomUUID();
    await sb.db.query(
      `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
       VALUES ($1, 'Real Product', 'B', 'bike', 'bike', 1000, 50, 'In Stock', '{"M / Red": 50}'::jsonb, true)`,
      [pid]
    );
    seq += 1;
    const rows = await sb.as<{ r: unknown }>(who, "SELECT create_order($1::jsonb, $2::jsonb, $3, $4::uuid) AS r", [
      JSON.stringify([{ product_id: pid, quantity: 1, variant_key: "M / Red", size: SPAM.slice(0, 40), color: SCAM }]),
      JSON.stringify({ name, phone: `96${String(10000000 + seq).padStart(8, "0")}`, email, address: `${SPAM} street, Chennai 600001`, delivery_preference: "delivery" }),
      method,
      randomUUID(),
    ]);
    return asJson<{ order_id: string }>(rows[0].r).order_id;
  }
  const rows = async (subject: string, event: string) =>
    (await sb.db.query<Row>(
      `SELECT recipient, status, skip_reason, payload FROM notification_outbox WHERE subject_ref = $1 AND audience = 'customer' AND event = $2 ORDER BY created_at`,
      [subject, event]
    )).rows;
  const resetWindows = () => sb.db.query(`UPDATE notification_outbox SET created_at = created_at - interval '2 days'`);
  const svc = (sql: string, p: unknown[] = []) =>
    sb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query(sql, p)).rows;
    });
  const user = (w: Who) =>
    sb.db.query(
      `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
       VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(), '{}', '{}') ON CONFLICT (id) DO NOTHING`,
      [w.sub, w.email]
    );
  /** No attacker-typed string anywhere in the stored payload or in the rendered email. */
  function expectNoSubmitterText(r: Row, event: string) {
    expect(r.payload.content_policy).toBe("fixed");
    const stored = JSON.stringify(r.payload);
    expect(stored).not.toContain("WIN A PRIZE");
    expect(stored).not.toContain(SCAM);
    const mail = renderEmail({ id: "x", event, audience: "customer", recipient: r.recipient, payload: r.payload } as unknown as NotificationRow);
    expect(mail.html + mail.text + mail.subject).not.toMatch(/WIN A PRIZE|evil\.example|900-SCAM/);
  }

  beforeAll(async () => {
    sb = await createLiveDb();
    for (const f of [...PHASE_10_SPRINT, ...PHASE_11]) await sb.script(readSql(f));
    for (const w of [ADMIN, VICTIM, PAYER]) await user(w);
    await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT DO NOTHING`, [ADMIN.sub]);
    await sb.as(ADMIN, `SELECT admin_set_setting('store_notify_email', 'store-adv@example.com')`);
    await sb.db.query(`UPDATE app_settings SET value = 'live' WHERE key = 'online_payments'`);
  }, 300_000);

  it("F1: claiming an attacker's guest order does not make later emails 'full'", async () => {
    await resetWindows();
    const id = await order(anon("203.0.113.10"), VICTIM.email!);
    expectNoSubmitterText((await rows(id, "order_placed"))[0], "order_placed");
    expect(asJson<number>((await sb.as<{ n: unknown }>(VICTIM, `SELECT claim_guest_orders() AS n`))[0].n)).toBeGreaterThanOrEqual(1);
    const claimed = (await sb.db.query<{ user_id: string; claimed_at: string | null }>(`SELECT user_id, claimed_at FROM orders WHERE id = $1`, [id])).rows[0];
    expect(claimed.user_id).toBe(VICTIM.sub);
    expect(claimed.claimed_at).not.toBeNull();
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'confirmed', NULL)`, [id]);
    const later = (await rows(id, "order_status")).at(-1)!;
    expect(later).toMatchObject({ recipient: VICTIM.email, status: "pending" });
    expectNoSubmitterText(later, "order_status");
  });

  it("F1 (bookings): a claimed guest booking also stays untrusted", async () => {
    await resetWindows();
    await sb.db.query(`INSERT INTO service_slots (id, start_time, label, capacity, is_active) VALUES ('slot-adv', '07:00', '7:00 AM', 100, true) ON CONFLICT (id) DO NOTHING`);
    const weekday = (await sb.db.query<{ d: string }>(
      `SELECT (((now() AT TIME ZONE 'Asia/Kolkata')::date) + i)::text AS d FROM generate_series(2, 20) i
        WHERE extract(isodow FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date) + i) < 6 LIMIT 1`)).rows[0].d;
    const r = asJson<{ id: string }>((await sb.as<{ r: unknown }>(anon("203.0.113.12"), "SELECT create_service_request($1::jsonb, $2::uuid) AS r", [
      JSON.stringify({ customer_name: SPAM, customer_email: VICTIM.email, customer_phone: "9612345678", package_id: "hybrid-safety-check",
        date: weekday, slot_id: "slot-adv", priority_booking: false, pickup_delivery: false,
        bike_brand: SPAM, bike_model: SPAM, problem_description: SPAM }),
      randomUUID(),
    ]))[0].r);
    await sb.as(VICTIM, `SELECT claim_guest_orders()`);
    expect((await sb.db.query<{ c: string | null }>(`SELECT claimed_at AS c FROM service_requests WHERE id = $1`, [r.id])).rows[0].c).not.toBeNull();
    await sb.as(ADMIN, `SELECT admin_set_service_status($1, 'in-service', NULL)`, [r.id]);
    expectNoSubmitterText((await rows(r.id, "service_status")).at(-1)!, "service_status");
  });

  it("F1b: the cron expiry cancellation of a claimed attacker order is fixed content", async () => {
    await resetWindows();
    const id = await order(anon("203.0.113.11"), VICTIM.email!);
    await sb.as(VICTIM, `SELECT claim_guest_orders()`);
    await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1`, [id]);
    await svc("SELECT expire_unconfirmed_orders()");
    const cancel = (await rows(id, "order_status")).at(-1)!;
    expect(cancel.status).toBe("pending");
    expectNoSubmitterText(cancel, "order_status");
  });

  it("claim_guest_orders v2 keeps its contract: confirmed only, own address only, unowned only, returns the count", async () => {
    await resetWindows();
    const a = await order(anon("203.0.113.20"), "claim-me-adv@example.com");
    const claimer: Who = { role: "authenticated", sub: "13000000-0000-4000-8000-00000000f0b1", email: "claim-me-adv@example.com" };
    await sb.db.query(
      `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
       VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', NULL, '{}', '{}')`, [claimer.sub, claimer.email]);
    expect(asJson<number>((await sb.as<{ n: unknown }>(claimer, `SELECT claim_guest_orders() AS n`))[0].n)).toBe(0); // unconfirmed
    await sb.db.query(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = $1`, [claimer.sub]);
    expect(asJson<number>((await sb.as<{ n: unknown }>(claimer, `SELECT claim_guest_orders() AS n`))[0].n)).toBe(1);
    expect(asJson<number>((await sb.as<{ n: unknown }>(claimer, `SELECT claim_guest_orders() AS n`))[0].n)).toBe(0); // already owned
    expect(asJson<number>((await sb.as<{ n: unknown }>({ role: "anon" }, `SELECT claim_guest_orders() AS n`))[0].n)).toBe(0);
    const o = (await sb.db.query<{ user_id: string; payment_status: string }>(`SELECT user_id, payment_status FROM orders WHERE id = $1`, [a])).rows[0];
    expect(o.user_id).toBe(claimer.sub);
  });

  it("claiming an ONLINE order (payment columns present) does not trip S1's payment-column guard", async () => {
    await resetWindows();
    const online: Who = { role: "authenticated", sub: "13000000-0000-4000-8000-00000000f0b2", email: "online-claim-adv@example.com" };
    await user(online);
    // An online order placed by someone else with this address, then attached to Razorpay (payment columns set).
    const id = await order(PAYER, online.email!, "razorpay", "Payer");
    await svc(`SELECT razorpay_attach_order($1::uuid, 'order_AdvClaim')`, [id]);
    await sb.db.query(`UPDATE orders SET user_id = NULL WHERE id = $1`, [id]); // as if placed as a guest
    expect(asJson<number>((await sb.as<{ n: unknown }>(online, `SELECT claim_guest_orders() AS n`))[0].n)).toBe(1);
  });

  it("F2: 3 attacker orders to a guest's address do not silence the store's later emails about the real order", async () => {
    await resetWindows();
    const target = "real-guest-adv@example.com";
    for (let i = 0; i < 3; i++) await order(anon(`198.51.100.${20 + i}`), target);
    const real = await order(anon("192.0.2.77"), target, "cod", "Real Guest");
    expect((await rows(real, "order_placed"))[0]).toMatchObject({ status: "skipped", skip_reason: "guest_recipient_limit" });
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'confirmed', NULL)`, [real]);
    const confirmed = (await rows(real, "order_status")).at(-1)!;
    expect(confirmed).toMatchObject({ status: "pending", skip_reason: null });
    expect(confirmed.payload.content_policy).toBe("fixed");
  });

  it("F3: a distributed flood filling the global cap never suppresses other guests' later emails", async () => {
    await resetWindows();
    for (let ip = 0; ip < 6; ip++) for (let i = 0; i < 5; i++) await order(anon(`198.18.${ip}.1`), `spam${ip}-${i}-adv@example.org`);
    const real = await order(anon("192.0.2.88"), "another-guest-adv@example.com", "cod", "Real Guest");
    expect((await rows(real, "order_placed"))[0]).toMatchObject({ status: "skipped", skip_reason: "guest_global_limit" });
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'confirmed', NULL)`, [real]);
    expect((await rows(real, "order_status")).at(-1)).toMatchObject({ status: "pending", skip_reason: null });
    // Expiry (cron) of another capped guest order also goes out.
    const other = await order(anon("192.0.2.89"), "third-guest-adv@example.com", "cod", "Real Guest");
    expect((await rows(other, "order_placed"))[0].skip_reason).toBe("guest_global_limit");
    await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1`, [other]);
    await svc("SELECT expire_unconfirmed_orders()");
    expect((await rows(other, "order_status")).at(-1)).toMatchObject({ status: "pending", skip_reason: null });
  });

  it("F4: a payer's payment_received / payment_refunded (service_role) are never suppressed", async () => {
    await resetWindows();
    const typed = "payer-work-adv@example.com";
    for (let i = 0; i < 3; i++) await order(anon(`198.51.100.${40 + i}`), typed);
    const id = await order(PAYER, typed, "razorpay", "Payer");
    expect((await rows(id, "order_placed"))[0]).toMatchObject({ skip_reason: "guest_recipient_limit" });
    const { rows: t } = await sb.db.query<{ t: number }>(`SELECT round(total_amount * 100)::int AS t FROM orders WHERE id = $1`, [id]);
    await svc(`SELECT razorpay_attach_order($1::uuid, 'order_AdvPay')`, [id]);
    await svc(`SELECT razorpay_mark_paid('order_AdvPay', 'pay_AdvPay', $1::bigint, 'webhook')`, [t[0].t]);
    const paid = (await rows(id, "payment_received"))[0];
    expect(paid).toMatchObject({ status: "pending", skip_reason: null });
    expect(paid.payload.content_policy).toBe("fixed");
    await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'cancelled', NULL)`, [id]);
    await svc(`SELECT razorpay_record_refund($1::uuid, 'pay_AdvPay', 'rfnd_AdvPay', $2::bigint, 'processed', $3::uuid, NULL)`, [id, t[0].t, ADMIN.sub]);
    expect((await rows(id, "payment_refunded"))[0]).toMatchObject({ status: "pending", skip_reason: null });
  });

  describe("S1 re-test on 77d6902: N1, N3", () => {
    it("N1: decoy orders to one address produce no cron expiry emails beyond the confirmations it accepted", async () => {
      await resetWindows();
      const target = "spam-target-adv@example.com";
      const ids: string[] = [];
      for (let i = 0; i < 8; i++) ids.push(await order(anon(`198.19.${i}.1`), target));
      const placed = (await Promise.all(ids.map((id) => rows(id, "order_placed")))).map((r) => r[0]);
      expect(placed.filter((r) => r.status === "pending")).toHaveLength(3); // per-recipient limit on first emails
      await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[])`, [ids]);
      await svc("SELECT expire_unconfirmed_orders()");
      const cancels = (await Promise.all(ids.map((id) => rows(id, "order_status")))).map((r) => r.at(-1)!);
      // Only the 3 orders that were confirmed to this address get a cancellation; the 5 decoys stay silent.
      expect(cancels.filter((r) => r.status === "pending")).toHaveLength(3);
      expect(cancels.filter((r) => r.skip_reason === "guest_subject_suppressed")).toHaveLength(5);
      for (const [i, c] of cancels.entries()) expect(c.status === "pending").toBe(placed[i].status === "pending");
      // Every order was still cancelled (stock released) - only the email is suppressed.
      const st = (await sb.db.query<{ s: string }>(`SELECT DISTINCT order_status AS s FROM orders WHERE id = ANY($1::uuid[])`, [ids])).rows;
      expect(st).toEqual([{ s: "cancelled" }]);
    });

    it("N1 keeps F2-F4: ADMIN cancellation and PAYMENT emails of a limited subject still go out; global-cap skips are never suppressed", async () => {
      await resetWindows();
      const target = "n1-admin-adv@example.com";
      for (let i = 0; i < 3; i++) await order(anon(`198.20.${i}.1`), target);
      const limited = await order(anon("198.20.9.1"), target);
      expect((await rows(limited, "order_placed"))[0].skip_reason).toBe("guest_recipient_limit");
      await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'cancelled', NULL)`, [limited]);
      expect((await rows(limited, "order_status")).at(-1)).toMatchObject({ status: "pending", skip_reason: null });

      // Global cap only: the cron expiry email is NOT suppressed.
      await resetWindows();
      await sb.db.query(`INSERT INTO app_settings (key, value) VALUES ('guest_email_hourly_limit', '2') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
      try {
        for (let i = 0; i < 2; i++) await order(anon(`198.21.${i}.1`), `cap${i}-adv@example.com`);
        const capped = await order(anon("198.21.9.1"), "capped-adv@example.com");
        expect((await rows(capped, "order_placed"))[0].skip_reason).toBe("guest_global_limit");
        await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1`, [capped]);
        await svc("SELECT expire_unconfirmed_orders()");
        expect((await rows(capped, "order_status")).at(-1)).toMatchObject({ status: "pending", skip_reason: null });
      } finally {
        await sb.db.query(`INSERT INTO app_settings (key, value) VALUES ('guest_email_hourly_limit', '30') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
      }
    });

    it("N3: IPv6 sources are grouped by /48 (rotating /64s inside one /48 is one source); different /48s differ; IPv4 stays /32", async () => {
      const hash = (ip: string) =>
        sb.db.transaction(async (tx) => {
          await tx.query("SELECT set_config('request.headers', $1, true)", [JSON.stringify({ "cf-connecting-ip": ip })]);
          return (await tx.query<{ h: string | null }>("SELECT _notification_request_source_hash() AS h")).rows[0].h;
        });
      const inside = new Set(await Promise.all(["2001:db8:1:0::1", "2001:db8:1:1::1", "2001:db8:1:ffff::abcd"].map(hash)));
      expect(inside.size).toBe(1);
      expect(await hash("2001:db8:2::1")).not.toBe([...inside][0]);
      expect(await hash("198.51.100.1")).not.toBe(await hash("198.51.100.2"));
      // And the limit itself: 6 orders from 6 different /64s of one /48 -> the 6th is source-limited.
      await resetWindows();
      const out: string[] = [];
      for (let i = 0; i < 6; i++) {
        const id = await order(anon(`2001:db8:7:${i}::1`), `v6-${i}-adv@example.com`);
        const r = (await rows(id, "order_placed"))[0];
        out.push(r.skip_reason ?? r.status);
      }
      expect(out).toEqual(["pending", "pending", "pending", "pending", "pending", "guest_source_limit"]);
    });
  });

  describe("OD-1 re-proven", () => {
    it("the confirmed owner who placed the order while signed in still gets full content, never limited", async () => {
      await resetWindows();
      for (let i = 0; i < 3; i++) await order(anon(`198.51.100.${60 + i}`), PAYER.email!);
      const id = await order(PAYER, PAYER.email!, "cod", "Payer Name");
      const placed = (await rows(id, "order_placed"))[0];
      expect(placed).toMatchObject({ status: "pending" });
      expect(placed.payload).toMatchObject({ content_policy: "full", customer_name: "Payer Name" });
      await sb.as(PAYER, `SELECT claim_guest_orders()`); // a later sign-in claims nothing of its own and changes nothing
      await sb.as(ADMIN, `SELECT admin_set_order_status($1::uuid, 'confirmed', NULL)`, [id]);
      expect((await rows(id, "order_status")).at(-1)!.payload).toMatchObject({ content_policy: "full", customer_name: "Payer Name" });
    });

    it("ordering always succeeds and no submitter text reaches any untrusted recipient, under every limit", async () => {
      await resetWindows();
      const ids: string[] = [];
      for (let i = 0; i < 12; i++) ids.push(await order(anon("192.0.2.150"), "flood-target-adv@example.com"));
      expect(ids).toHaveLength(12);
      const all = (await sb.db.query<Row & { event: string }>(
        `SELECT event, recipient, status, skip_reason, payload FROM notification_outbox
         WHERE audience = 'customer' AND event <> 'welcome' AND recipient NOT IN ($1, $2)`, [PAYER.email, ADMIN.email])).rows;
      expect(all.length).toBeGreaterThan(20);
      // Every customer email in this suite except the signed-in owner's own (excluded above) and account welcomes:
      // fixed content, no submitter text - including claimed, capped, limited and service_role-sent ones.
      expect(all.filter((r) => r.payload.content_policy !== "fixed").map((r) => `${r.event} ${r.recipient}`)).toEqual([]);
      for (const r of all) expect(JSON.stringify(r.payload)).not.toMatch(/WIN A PRIZE|900-SCAM/);
    });
  });
});
