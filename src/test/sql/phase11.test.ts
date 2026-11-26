// @vitest-environment node
/**
 * Phase 11 (sprint 2026-11-26, S2) on the LIVE chain (phase-02..10/004, email-delivery/001-006) plus S1's
 * phase-10/005-007, i.e. the owner's apply order (orch-review-1 s6), in PGlite; each phase-11 file applied twice.
 *   001 E-G1  guest bookings stay open (OD-1), but no outsider can make the store email arbitrary text to an arbitrary
 *             address: fixed content for untrusted recipients, strict recipient validation, blocked role/disposable
 *             addresses, per-recipient / per-phone / per-source limits that run BEFORE the global backstop, follow-up
 *             suppression, store copy unchanged. P9-01 (enquiry relay) stays closed.
 *   002 E-L2  payment emails are order emails in the release review; admin retry refuses stale rows and can retry the
 *             new guest-limit skips.
 * Held historical rows are never touched.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb, type Who } from "./supabaseDb";

const ADMIN: Who = { role: "authenticated", sub: "11000000-0000-4000-8000-0000000000a1", email: "admin11@example.com" };
const ALICE: Who = { role: "authenticated", sub: "11000000-0000-4000-8000-0000000000a2", email: "alice11@example.com" };
const VICTIM_ACCOUNT = { id: "11000000-0000-4000-8000-0000000000a3", email: "victim-account11@example.com" };
const STORE = "store11@example.com";
const SPAM = "WIN-A-PRIZE http://evil.example/claim";

type OutboxRow = {
  id: string;
  event: string;
  audience: string;
  recipient: string | null;
  status: string;
  skip_reason: string | null;
  last_error: string | null;
  guest_limited: boolean;
  guest_phone_hash: string | null;
  guest_source_hash: string | null;
  payload: Record<string, unknown>;
  dedupe_key: string;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : (v as T));
const errorOf = (p: Promise<unknown>) => p.then(() => "no error", (e: Error) => e.message);
const anonFrom = (ip?: string): Who => (ip ? { role: "anon", headers: { "cf-connecting-ip": ip } } : { role: "anon" });

describe("phase 11: guest email hardening + release review", () => {
  let sb: SupabaseDb;
  let phoneSeq = 0;
  let dateIdx = 0;
  let dates: string[] = [];
  let heldBefore: unknown[];

  const nextPhone = () => `98${String(40000000 + ++phoneSeq).padStart(8, "0")}`;
  const nextDate = () => dates[dateIdx++ % dates.length];
  const setSetting = (key: string, value: string) =>
    sb.db.query(`INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value]);
  const rowsFor = async (subject: string) =>
    (await sb.db.query<OutboxRow>(`SELECT * FROM notification_outbox WHERE subject_ref = $1 ORDER BY audience, created_at`, [subject])).rows;
  const customerRow = async (subject: string, event = "service_booked") =>
    (await sb.db.query<OutboxRow>(`SELECT * FROM notification_outbox WHERE subject_ref = $1 AND audience = 'customer' AND event = $2`, [subject, event])).rows[0];
  /** Clears the guest windows between tests (only rows these tests created). */
  const resetGuestWindows = () => sb.db.query(`UPDATE notification_outbox SET created_at = created_at - interval '2 days' WHERE guest_limited OR audience = 'store'`);

  async function book(who: Who, over: Record<string, unknown> = {}) {
    const rows = await sb.as<{ result: unknown }>(who, "SELECT create_service_request($1::jsonb, $2::uuid) AS result", [
      JSON.stringify({
        customer_name: SPAM,
        customer_email: "guest11@example.com",
        customer_phone: nextPhone(),
        package_id: "hybrid-safety-check",
        date: nextDate(),
        slot_id: "slot-p11",
        priority_booking: false,
        pickup_delivery: false,
        bike_brand: SPAM.slice(0, 90),
        bike_model: SPAM.slice(0, 90),
        problem_description: `${SPAM} please call`,
        ...over,
      }),
      randomUUID(),
    ]);
    return asJson<{ id: string; reference: string; created: boolean }>(rows[0].result);
  }

  async function insertUser(id: string, email: string, confirmed = true) {
    await sb.db.query(
      `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
       VALUES ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', $3, '{}', '{"full_name":"Alice"}')
       ON CONFLICT (id) DO NOTHING`,
      [id, email, confirmed ? new Date().toISOString() : null]
    );
  }

  beforeAll(async () => {
    sb = await createLiveDb();
    // Two historical rows held BEFORE phase 11, like the 7 live ones. They must come out untouched.
    await sb.admin(`
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, attempts, created_at)
      VALUES ('order_placed', 'h1@example.com', 'customer', '{"customer_name":"H"}', 'hist11-1', 'pending', 0, now() - interval '5 days'),
             ('service_booked', 'h2@example.com', 'customer', '{"customer_name":"H"}', 'hist11-2', 'sending', 1, now() - interval '5 days');
      INSERT INTO notification_outbox_hold (outbox_id, reason) SELECT id, 'historical' FROM notification_outbox WHERE dedupe_key LIKE 'hist11-%';
    `);
    heldBefore = (await sb.db.query(`SELECT id, event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, attempts, next_attempt_at, last_error, created_at FROM notification_outbox WHERE dedupe_key LIKE 'hist11-%' ORDER BY dedupe_key`)).rows;

    for (const file of PHASE_10_SPRINT) await sb.script(readSql(file)); // owner order: S1's 005-007 first
    for (const file of PHASE_11) {
      await sb.script(readSql(file));
      await sb.script(readSql(file)); // idempotent
    }

    await insertUser(ADMIN.sub!, ADMIN.email!);
    await insertUser(ALICE.sub!, ALICE.email!);
    await insertUser(VICTIM_ACCOUNT.id, VICTIM_ACCOUNT.email);
    await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [ADMIN.sub]);
    await setSetting("store_notify_email", STORE);
    await setSetting("store_email_hourly_limit", "10000");
    await sb.db.query(`INSERT INTO service_slots (id, start_time, label, capacity, is_active) VALUES ('slot-p11', '07:00', '7:00 AM', 1000, true) ON CONFLICT (id) DO NOTHING`);
    dates = (
      await sb.db.query<{ d: string }>(
        `SELECT (((now() AT TIME ZONE 'Asia/Kolkata')::date) + i)::text AS d FROM generate_series(1, 50) i
          WHERE extract(isodow FROM ((now() AT TIME ZONE 'Asia/Kolkata')::date) + i) < 6`
      )
    ).rows.map((r) => r.d);
  }, 240_000);

  // ---------------------------------------------------------------- 001: content
  describe("001 fixed content (OD-1: guest booking still works)", () => {
    it("an anonymous guest booking succeeds; the customer copy carries only fixed, server-derived content", async () => {
      const r = await book(anonFrom("198.51.100.1"), { customer_email: "victim1@example.com" });
      expect(r.created).toBe(true);
      const c = await customerRow(r.id);
      expect(c.status).toBe("pending");
      expect(c.guest_limited).toBe(true);
      expect(c.payload.content_policy).toBe("fixed");
      expect(JSON.stringify(c.payload)).not.toContain("WIN-A-PRIZE");
      for (const k of ["customer_name", "bike_brand", "bike_model", "problem_description", "customer_phone", "customer_email"]) {
        expect(c.payload, k).not.toHaveProperty(k);
      }
      expect(c.payload.reference).toBe(r.reference);
      expect(c.payload.package_name).toBe("Safety Check (Hybrid / MTB)");
      expect(c.payload.service_time_label).toBe("7:00 AM");
      expect(Number(c.payload.total_price)).toBe(500);
      expect(c.guest_phone_hash).toMatch(/^[0-9a-f]{32}$/);
      expect(c.guest_source_hash).toMatch(/^[0-9a-f]{32}$/);
    });

    it("the store copy still has every detail and goes only to the store address", async () => {
      const r = await book(anonFrom("198.51.100.2"), { customer_email: "victim2@example.com" });
      const store = (await rowsFor(r.id)).filter((x) => x.audience === "store");
      expect(store).toHaveLength(1);
      expect(store[0].recipient).toBe(STORE);
      expect(store[0].status).toBe("pending");
      expect(store[0].payload.customer_name).toBe(SPAM);
      expect(String(store[0].payload.problem_description)).toContain("please call");
      expect(store[0].payload.customer_email).toBe("victim2@example.com");
    });

    it("a signed-in, confirmed customer booking for their own address gets the full payload and no guest limits", async () => {
      const r = await book(ALICE, { customer_email: ALICE.email, customer_name: "Alice Rao" });
      const c = await customerRow(r.id);
      expect(c.payload.content_policy).toBe("full");
      expect(c.payload.customer_name).toBe("Alice Rao");
      expect(c.guest_limited).toBe(false);
    });

    it("a signed-in customer who types someone else's address is untrusted", async () => {
      const r = await book(ALICE, { customer_email: "someone-else11@example.com" });
      const c = await customerRow(r.id);
      expect(c.payload.content_policy).toBe("fixed");
      expect(c.payload).not.toHaveProperty("customer_name");
      expect(c.guest_limited).toBe(true);
    });

    it("an anonymous booking for a real customer's confirmed address is still untrusted (owner mismatch)", async () => {
      const r = await book(anonFrom("198.51.100.3"), { customer_email: VICTIM_ACCOUNT.email });
      const c = await customerRow(r.id);
      expect(c.payload.content_policy).toBe("fixed");
      expect(JSON.stringify(c.payload)).not.toContain("WIN-A-PRIZE");
    });

    it("one guest confirmation per booking: the dedupe key holds and an idempotent replay adds nothing", async () => {
      const key = randomUUID();
      const phone = nextPhone();
      const body = JSON.stringify({
        customer_name: "Guest", customer_email: "replay11@example.com", customer_phone: phone, package_id: "hybrid-safety-check",
        date: nextDate(), slot_id: "slot-p11", problem_description: "x",
      });
      const first = asJson<{ id: string; created: boolean }>((await sb.as<{ r: unknown }>(anonFrom("198.51.100.4"), "SELECT create_service_request($1::jsonb, $2::uuid) AS r", [body, key]))[0].r);
      const again = asJson<{ id: string; created: boolean }>((await sb.as<{ r: unknown }>(anonFrom("198.51.100.4"), "SELECT create_service_request($1::jsonb, $2::uuid) AS r", [body, key]))[0].r);
      expect(again).toMatchObject({ id: first.id, created: false });
      await sb.db.query(`SELECT _notify_enqueue('service_booked', 'customer', 'replay11@example.com', $1, '{}'::jsonb, $2)`, [first.id, `service_booked:${first.id}:customer`]);
      const rows = (await rowsFor(first.id)).filter((x) => x.audience === "customer");
      expect(rows).toHaveLength(1);
    });

    it("a guest order: no customer_name, no typed size/colour; product names and totals stay; store copy has the address", async () => {
      const productId = randomUUID();
      await sb.db.query(
        `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
         VALUES ($1, 'P11 Helmet', 'B', 'bike', 'bike', 700, 50, 'In Stock', '{}'::jsonb, true)`, [productId]);
      const rows = await sb.as<{ result: unknown }>(anonFrom("198.51.100.5"), "SELECT create_order($1::jsonb, $2::jsonb, 'cod', $3::uuid) AS result", [
        JSON.stringify([{ product_id: productId, quantity: 1, size: "WIN-A-PRIZE", color: "evil.example" }]),
        JSON.stringify({ name: SPAM, phone: nextPhone(), email: "order-victim11@example.com", address: `${SPAM} street, Chennai 600001`, delivery_preference: "delivery" }),
        randomUUID(),
      ]);
      const order = asJson<{ order_id: string }>(rows[0].result);
      const c = await customerRow(order.order_id, "order_placed");
      expect(c.payload.content_policy).toBe("fixed");
      expect(JSON.stringify(c.payload)).not.toMatch(/WIN-A-PRIZE|evil\.example/);
      expect((c.payload.items as Array<Record<string, unknown>>)[0]).toEqual({ name: "P11 Helmet", quantity: 1, line_total: 700 });
      const store = (await rowsFor(order.order_id)).find((x) => x.audience === "store" && x.event === "order_placed")!;
      expect(store.payload.customer_name).toBe(SPAM);
      expect(String(store.payload.delivery_address)).toContain("street");
    });

    it("payment emails (S1's trigger, unchanged) are covered by the same central rule", async () => {
      const guestOrder = randomUUID();
      const ownOrder = randomUUID();
      await sb.db.query(
        `INSERT INTO orders (id, order_number, customer_name, customer_email, customer_phone, delivery_address, items, total_amount, payment_method, user_id)
         VALUES ($1, 'P11-G', $3, 'pay-guest11@example.com', '9800000001', 'x', '[]', 10, 'cod', NULL),
                ($2, 'P11-A', 'Alice', $4, '9800000002', 'x', '[]', 10, 'cod', $5)`,
        [guestOrder, ownOrder, SPAM, ALICE.email, ALICE.sub]
      );
      for (const [id, to] of [[guestOrder, "pay-guest11@example.com"], [ownOrder, ALICE.email!]]) {
        await sb.db.query(
          `SELECT _notify_enqueue('payment_received', 'customer', $2, $1::uuid,
             jsonb_build_object('customer_name', $3::text, 'order_number', 'N', 'total_amount', 10, 'razorpay_payment_id', 'pay_X'),
             'payment_received:' || $1 || ':customer')`,
          [id, to, SPAM]
        );
      }
      const g = await customerRow(guestOrder, "payment_received");
      const a = await customerRow(ownOrder, "payment_received");
      expect(g.payload.content_policy).toBe("fixed");
      expect(g.payload).not.toHaveProperty("customer_name");
      expect(g.payload.razorpay_payment_id).toBe("pay_X");
      expect(g.guest_limited).toBe(false); // superuser/service context: not a client request, never guest-limited
      expect(a.payload.content_policy).toBe("full");
    });

    it("a product-question reply sends the admin's reply and the catalogue name, never the typed question or name", async () => {
      const productId = randomUUID();
      await sb.db.query(
        `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
         VALUES ($1, 'Real Catalogue Name', 'B', 'bike', 'bike', 1, 1, 'In Stock', '{}'::jsonb, true)`, [productId]);
      await sb.as(anonFrom("198.51.100.6"),
        `INSERT INTO product_queries (product_id, product_name, customer_name, customer_email, query_message) VALUES ($1, $2, $2, 'q11@example.com', $2)`,
        [productId, SPAM]);
      const q = (await sb.db.query<{ id: string }>(`SELECT id FROM product_queries WHERE customer_email = 'q11@example.com'`)).rows[0];
      await sb.as(ADMIN, `UPDATE product_queries SET admin_reply = 'Yes, in stock.' WHERE id = $1`, [q.id]);
      const c = await customerRow(q.id, "query_reply");
      expect(c.status).toBe("pending");
      expect(c.payload).toEqual({ reply_message: "Yes, in stock.", product_name: "Real Catalogue Name", store_name: expect.any(String), content_policy: "fixed" });
    });

    it("the welcome email to the account's own confirmed address is trusted", async () => {
      const id = randomUUID();
      await insertUser(id, `welcome-${id.slice(0, 8)}@example.com`);
      const c = await customerRow(id, "welcome");
      expect(c.payload.content_policy).toBe("full");
      expect(c.payload.customer_name).toBe("Alice");
    });

    it("P9-01 stays closed: an anonymous enquiry creates no customer row; a confirmed user's own enquiry gets a 'full' ack without the message", async () => {
      await sb.as(anonFrom("198.51.100.7"), `INSERT INTO enquiries (name, email, subject, message) VALUES ($1, 'enq-victim11@example.com', $1, $1)`, [SPAM]);
      const anonId = (await sb.db.query<{ id: string }>(`SELECT id FROM enquiries WHERE email = 'enq-victim11@example.com'`)).rows[0].id;
      const anonRows = await rowsFor(anonId);
      expect(anonRows.map((r) => r.audience)).toEqual(["store"]);
      expect(anonRows[0].payload.message).toBe(SPAM);

      await sb.as(ALICE, `INSERT INTO enquiries (name, email, subject, message) VALUES ('Alice', $1, 'hi', 'my question')`, [ALICE.email]);
      const ownId = (await sb.db.query<{ id: string }>(`SELECT id FROM enquiries WHERE email = $1`, [ALICE.email])).rows[0].id;
      const ack = await customerRow(ownId, "enquiry_received");
      expect(ack.payload.content_policy).toBe("full");
      expect(ack.payload).not.toHaveProperty("message");
      expect(ack.payload).not.toHaveProperty("subject");
    });
  });

  // ---------------------------------------------------------------- 001: validation
  describe("001 recipient validation (booking always succeeds)", () => {
    const cases: Array<[string, string]> = [
      ["a..b@example.com", "invalid_recipient"],
      [".ab@example.com", "invalid_recipient"],
      ["ab@-example.com", "invalid_recipient"],
      [`${"x".repeat(65)}@example.com`, "invalid_recipient"],
      ["postmaster@example.com", "blocked_recipient"],
      ["No-Reply@example.com", "blocked_recipient"],
      ["someone@mailinator.com", "blocked_recipient"],
      ["someone@sub.yopmail.com", "blocked_recipient"],
    ];
    for (const [email, reason] of cases) {
      it(`${email.slice(0, 30)} -> ${reason}`, async () => {
        const r = await book(anonFrom(`203.0.113.${10 + cases.findIndex((c) => c[0] === email)}`), { customer_email: email });
        expect(r.created).toBe(true);
        const c = await customerRow(r.id);
        expect(c).toMatchObject({ status: "skipped", skip_reason: reason });
        expect((await rowsFor(r.id)).find((x) => x.audience === "store")!.status).toBe("pending");
      });
    }

    it("a normal address with plus-tag and subdomain is accepted", async () => {
      const r = await book(anonFrom("203.0.113.30"), { customer_email: "first.last+bike@mail.example.co.in" });
      expect((await customerRow(r.id)).status).toBe("pending");
    });
  });

  // ---------------------------------------------------------------- 001: limits
  describe("001 abuse limits", () => {
    it("per recipient: the 4th guest email to one address in 24 h is skipped (different phones and IPs)", async () => {
      await resetGuestWindows();
      const results: string[] = [];
      for (let i = 0; i < 4; i++) {
        const r = await book(anonFrom(`192.0.2.${100 + i}`), { customer_email: "same-target11@example.com" });
        expect(r.created).toBe(true);
        const c = await customerRow(r.id);
        results.push(c.skip_reason ?? c.status);
      }
      expect(results).toEqual(["pending", "pending", "pending", "guest_recipient_limit"]);
    });

    it("per phone: with the limit at 1, a second guest email for the same phone is skipped", async () => {
      await resetGuestWindows();
      await setSetting("guest_email_phone_daily_limit", "1");
      try {
        const phone = nextPhone();
        const a = await book(anonFrom("192.0.2.150"), { customer_email: "phone-a11@example.com", customer_phone: phone });
        const b = await book(anonFrom("192.0.2.151"), { customer_email: "phone-b11@example.com", customer_phone: phone });
        expect((await customerRow(a.id)).status).toBe("pending");
        expect((await customerRow(b.id)).skip_reason).toBe("guest_phone_limit");
      } finally {
        await setSetting("guest_email_phone_daily_limit", "3");
      }
    });

    it("per source: the 6th guest email from one IP in an hour is skipped; IPv6 is grouped by /48", async () => {
      await resetGuestWindows();
      const out: string[] = [];
      for (let i = 0; i < 6; i++) {
        const r = await book(anonFrom(`2001:db8:1:2::${i + 1}`), { customer_email: `src${i}-11@example.com` });
        const c = await customerRow(r.id);
        out.push(c.skip_reason ?? c.status);
      }
      expect(out).toEqual(["pending", "pending", "pending", "pending", "pending", "guest_source_limit"]);
    });

    it("one attacker cannot starve legitimate guests: the per-source limit runs before the global cap", async () => {
      await resetGuestWindows();
      await setSetting("guest_email_hourly_limit", "8");
      try {
        // The attacker floods from one address with 20 different victims and phones.
        for (let i = 0; i < 20; i++) await book(anonFrom("192.0.2.66"), { customer_email: `flood${i}-11@example.com` });
        const attackerSent = (await sb.db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM notification_outbox WHERE recipient LIKE 'flood%-11@example.com' AND status <> 'skipped'`)).rows[0].n;
        expect(attackerSent).toBe(5);
        // Three legitimate guests from other networks are still confirmed.
        for (const [n, ip] of ["192.0.2.201", "192.0.2.202", "192.0.2.203"].entries()) {
          const r = await book(anonFrom(ip), { customer_email: `legit${n}-11@example.com` });
          expect((await customerRow(r.id)).status).toBe("pending");
        }
      } finally {
        await setSetting("guest_email_hourly_limit", "30");
      }
    });

    it("the global cap still backstops a distributed flood (booking and store copy unaffected)", async () => {
      await resetGuestWindows();
      await setSetting("guest_email_hourly_limit", "4");
      try {
        const reasons: string[] = [];
        let last = "";
        for (let i = 0; i < 6; i++) {
          const r = await book(anonFrom(`198.18.0.${i + 1}`), { customer_email: `dist${i}-11@example.com` });
          expect(r.created).toBe(true);
          last = r.id;
          const c = await customerRow(r.id);
          reasons.push(c.skip_reason ?? c.status);
        }
        expect(reasons).toEqual(["pending", "pending", "pending", "pending", "guest_global_limit", "guest_global_limit"]);
        expect((await rowsFor(last)).find((x) => x.audience === "store")!.status).toBe("pending");
      } finally {
        await setSetting("guest_email_hourly_limit", "30");
      }
    });

    it("requests without any client IP header are still limited per recipient, phone and globally", async () => {
      await resetGuestWindows();
      const r = await book(anonFrom(), { customer_email: "noheader11@example.com" });
      const c = await customerRow(r.id);
      expect(c).toMatchObject({ status: "pending", guest_limited: true, guest_source_hash: null });
    });

    describe("D-5: only the proxy-set cf-connecting-ip identifies the source", () => {
      // The helper is internal (no anon EXECUTE); evaluate it with the given request headers in one transaction.
      const srcHash = (headers?: Record<string, unknown>) =>
        sb.db.transaction(async (tx) => {
          if (headers) await tx.query("SELECT set_config('request.headers', $1, true)", [JSON.stringify(headers)]);
          return (await tx.query<{ h: string | null }>("SELECT _notification_request_source_hash() AS h")).rows[0].h;
        });

      it("a spoofed x-forwarded-for (rotated per request) does not bypass the per-source limit", async () => {
        await resetGuestWindows();
        const out: string[] = [];
        for (let i = 0; i < 7; i++) {
          const who: Who = { role: "anon", headers: { "cf-connecting-ip": "192.0.2.77", "x-forwarded-for": `10.9.${i}.1, 192.0.2.77`, "x-real-ip": `10.8.${i}.1` } };
          const r = await book(who, { customer_email: `xff${i}-11@example.com` });
          const c = await customerRow(r.id);
          out.push(c.skip_reason ?? c.status);
        }
        expect(out).toEqual(["pending", "pending", "pending", "pending", "pending", "guest_source_limit", "guest_source_limit"]);
      });

      it("x-forwarded-for / x-real-ip alone are ignored (source NULL: layer inactive, other layers apply)", async () => {
        await resetGuestWindows();
        const r = await book({ role: "anon", headers: { "x-forwarded-for": "203.0.113.200", "x-real-ip": "203.0.113.200" } },
          { customer_email: "xffonly11@example.com" });
        expect(await customerRow(r.id)).toMatchObject({ status: "pending", guest_limited: true, guest_source_hash: null });
        expect(await srcHash({ "x-forwarded-for": "203.0.113.200" })).toBeNull();
        expect(await srcHash({ "x-real-ip": "203.0.113.200" })).toBeNull();
      });

      it("cf-connecting-ip present: hashed; same IP with different XFF gives the same hash", async () => {
        const a = await srcHash({ "cf-connecting-ip": "198.51.100.9" });
        const b = await srcHash({ "cf-connecting-ip": " 198.51.100.9 ", "x-forwarded-for": "1.2.3.4" });
        expect(a).toMatch(/^[0-9a-f]{32}$/);
        expect(b).toBe(a);
        expect(await srcHash({ "cf-connecting-ip": "198.51.100.10" })).not.toBe(a);
      });

      it("no headers, multi-valued, malformed or non-string cf-connecting-ip -> NULL", async () => {
        expect(await srcHash()).toBeNull();
        expect(await srcHash({})).toBeNull();
        expect(await srcHash({ "cf-connecting-ip": "" })).toBeNull();
        expect(await srcHash({ "cf-connecting-ip": "198.51.100.9, 10.0.0.1" })).toBeNull();
        expect(await srcHash({ "cf-connecting-ip": "not-an-ip" })).toBeNull();
        expect(await srcHash({ "cf-connecting-ip": "10.0.0.0/8" })).toBeNull();
        expect(await srcHash({ "cf-connecting-ip": ["198.51.100.9"] })).toBeNull();
      });
    });

    it("an enquiry flood fills only the inbound store window: the store copy of a real booking still goes out", async () => {
      await resetGuestWindows();
      await setSetting("store_email_hourly_limit", "3");
      try {
        for (let i = 0; i < 5; i++) {
          await sb.as(anonFrom("192.0.2.90"), `INSERT INTO enquiries (name, email, subject, message) VALUES ('x', $1, 's', 'flood')`, [`enqflood${i}-11@example.com`]);
        }
        const inbound = (await sb.db.query<{ status: string; last_error: string | null }>(
          `SELECT status, last_error FROM notification_outbox WHERE audience = 'store' AND event = 'enquiry_received' AND payload->>'customer_email' LIKE 'enqflood%' ORDER BY created_at`)).rows;
        expect(inbound.map((r) => r.status)).toEqual(["pending", "pending", "pending", "skipped", "skipped"]);
        expect(inbound[4].last_error).toBe("rate_limited");
        const r = await book(anonFrom("192.0.2.91"), { customer_email: "after-flood11@example.com" });
        expect((await rowsFor(r.id)).find((x) => x.audience === "store")!.status).toBe("pending");
      } finally {
        await setSetting("store_email_hourly_limit", "10000");
      }
    });

    it("admin-driven emails to a guest are never limited or suppressed, even after the first email was abuse-skipped (F2)", async () => {
      await resetGuestWindows();
      await setSetting("guest_email_recipient_daily_limit", "1");
      try {
        const ok = await book(anonFrom("192.0.2.170"), { customer_email: "followup11@example.com" });
        const blocked = await book(anonFrom("192.0.2.171"), { customer_email: "followup11@example.com" });
        expect((await customerRow(blocked.id)).skip_reason).toBe("guest_recipient_limit");

        await sb.as(ADMIN, `SELECT admin_set_service_status($1, 'in-service', NULL)`, [ok.id]);
        await sb.as(ADMIN, `SELECT admin_set_service_status($1, 'in-service', NULL)`, [blocked.id]);
        for (const id of [ok.id, blocked.id]) {
          const s = await customerRow(id, "service_status");
          expect(s).toMatchObject({ status: "pending", guest_limited: false, skip_reason: null });
          expect(s.payload.content_policy).toBe("fixed");
          expect(JSON.stringify(s.payload)).not.toContain("WIN-A-PRIZE");
        }
      } finally {
        await setSetting("guest_email_recipient_daily_limit", "3");
      }
    });

    it("a CLIENT-triggered follow-up about a subject whose first email was limited stays suppressed", async () => {
      await resetGuestWindows();
      await setSetting("guest_email_recipient_daily_limit", "1");
      try {
        // Alice (signed in) books for an address that is not hers: untrusted, client-limited.
        await book(anonFrom("192.0.2.180"), { customer_email: "alice-typed11@example.com" });
        const mine = await book({ ...ALICE, headers: { "cf-connecting-ip": "192.0.2.181" } }, { customer_email: "alice-typed11@example.com" });
        expect((await customerRow(mine.id)).skip_reason).toBe("guest_recipient_limit");
        await sb.as(ALICE, `SELECT customer_reschedule_service($1::uuid, $2::date, 'slot-p11')`, [mine.id, nextDate()]);
        expect(await customerRow(mine.id, "service_rescheduled")).toMatchObject({ status: "skipped", skip_reason: "guest_subject_suppressed" });
      } finally {
        await setSetting("guest_email_recipient_daily_limit", "3");
      }
    });
  });

  // ---------------------------------------------------------------- 002
  describe("002 release review + admin retry (E-L2)", () => {
    async function outboxRow(event: string, subject: string | null, extra: Record<string, unknown> = {}) {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, last_error, created_at)
         VALUES ($1, $2, 'r11@example.com', 'customer', $3, $4::jsonb, $5, $6, $7, $8, now() - make_interval(hours => $9::int))`,
        [id, event, subject, JSON.stringify(extra.payload ?? {}), `t11:${id}`, extra.status ?? "failed", extra.skip_reason ?? null,
         extra.last_error ?? null, extra.hours ?? 1]
      );
      return id;
    }
    async function order(paymentStatus: string, status = "placed") {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO orders (id, order_number, customer_name, customer_email, customer_phone, delivery_address, items, total_amount, payment_method, payment_status, order_status)
         VALUES ($1, $4, 'x', 'r11@example.com', '9811111111', 'x', '[]', 10, 'cod', $2, $3)`,
        [id, paymentStatus, status, `P11-${id.slice(0, 8)}`]
      );
      return id;
    }
    const review = async (id: string) => asJson<Record<string, unknown>>((await sb.db.query<{ r: unknown }>(`SELECT _notification_release_review($1) AS r`, [id])).rows[0].r);
    const retry = (id: string) => sb.as(ADMIN, `SELECT admin_retry_notification($1)`, [id]);

    it("payment emails are order emails; a changed payment_status is stale", async () => {
      const paid = await order("paid");
      const refunded = await order("refunded");
      const r1 = await review(await outboxRow("payment_received", paid));
      expect(r1).toMatchObject({ is_order: true, order_exists: true, payment_status_now: "paid", stale_reasons: [] });
      const r2 = await review(await outboxRow("payment_received", refunded));
      expect(r2.stale_reasons).toEqual(["payment_status_changed"]);
      const r3 = await review(await outboxRow("payment_refunded", paid));
      expect(r3.stale_reasons).toEqual(["payment_status_changed"]);
      const r4 = await review(await outboxRow("payment_refunded", randomUUID()));
      expect(r4.stale_reasons).toEqual(["order_missing"]);
    });

    it("admin retry refuses rows older than 72 h and rows whose order or payment moved on", async () => {
      expect(await errorOf(retry(await outboxRow("welcome", null, { hours: 73 })))).toMatch(/stale_notification:older_than_72h/);
      expect(await errorOf(retry(await outboxRow("payment_received", await order("refunded"))))).toMatch(/stale_notification:payment_status_changed/);
      expect(await errorOf(retry(await outboxRow("order_placed", await order("pending", "confirmed"))))).toMatch(/stale_notification:order_progressed/);
      const fresh = await outboxRow("payment_received", await order("paid"));
      expect(await errorOf(retry(fresh))).toBe("no error");
      const log = (await sb.db.query<{ action: string }>(`SELECT action FROM notification_admin_log WHERE outbox_id = $1`, [fresh])).rows;
      expect(log).toEqual([{ action: "retry" }]);
    });

    it("guest-limit skips are retriable; blocked / invalid recipients are not; non-admins are refused", async () => {
      for (const reason of ["guest_recipient_limit", "guest_phone_limit", "guest_source_limit", "guest_global_limit", "guest_subject_suppressed", "throttled"]) {
        const id = await outboxRow("service_booked", null, { status: "skipped", skip_reason: reason });
        expect(await errorOf(retry(id)), reason).toBe("no error");
        const row = (await sb.db.query<OutboxRow>(`SELECT * FROM notification_outbox WHERE id = $1`, [id])).rows[0];
        expect(row).toMatchObject({ status: "pending", skip_reason: null });
      }
      const legacy = await outboxRow("service_booked", null, { status: "skipped", last_error: "rate_limited" });
      expect(await errorOf(retry(legacy))).toBe("no error");
      for (const reason of ["blocked_recipient", "invalid_recipient"]) {
        expect(await errorOf(retry(await outboxRow("service_booked", null, { status: "skipped", skip_reason: reason })))).toMatch(/invalid_transition/);
      }
      expect(await errorOf(sb.as(ALICE, `SELECT admin_retry_notification($1)`, [await outboxRow("welcome", null)]))).toMatch(/not_authorized/);
      expect(await errorOf(sb.as({ role: "anon" }, `SELECT admin_retry_notification($1)`, [await outboxRow("welcome", null)]))).toMatch(/not_authorized/);
    });

    it("held rows are still refused by retry, and were not touched by phase 11", async () => {
      const held = (await sb.db.query<{ id: string }>(`SELECT id FROM notification_outbox WHERE dedupe_key = 'hist11-1'`)).rows[0].id;
      expect(await errorOf(retry(held))).toMatch(/notification_held/);
      const now = (await sb.db.query(`SELECT id, event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, attempts, next_attempt_at, last_error, created_at FROM notification_outbox WHERE dedupe_key LIKE 'hist11-%' ORDER BY dedupe_key`)).rows;
      expect(now).toEqual(heldBefore);
      expect((await sb.db.query(`SELECT 1 FROM notification_outbox_hold h JOIN notification_outbox o ON o.id = h.outbox_id WHERE o.dedupe_key LIKE 'hist11-%'`)).rows).toHaveLength(2);
    });
  });

  // ---------------------------------------------------------------- grants
  it("no new helper is callable by anon or authenticated", async () => {
    const helpers = [
      "_notification_email_valid(text)", "_notification_recipient_blocked(text)", "_notification_subject_owner(text,uuid)",
      "_notification_recipient_trusted(text,uuid,text)", "_notification_fixed_payload(text,uuid,jsonb)",
      "_notification_subject_phone_hash(text,uuid)", "_notification_request_source_hash()", "_notification_is_client_request()",
      "_notification_system_triggered(text,uuid)",
      "_notify_enqueue(text,text,text,uuid,jsonb,text)", "_notification_release_review(uuid)",
    ];
    for (const fn of helpers) {
      for (const role of ["anon", "authenticated"]) {
        const ok = (await sb.db.query<{ ok: boolean }>(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [role, fn])).rows[0].ok;
        expect(ok, `${role} ${fn}`).toBe(false);
      }
    }
    expect(await errorOf(sb.as({ role: "anon" }, `SELECT _notify_enqueue('x', 'customer', 'a@example.com', NULL, '{}', 'x')`))).toMatch(/permission denied/);
  });
});
