// @vitest-environment node
/**
 * Proves Slice S's SQL (docs/orchestration/phase-09-fix-contract.md, Slice S), fixing the findings
 * in docs/security/phase-09-security-review.md. Apply order (see supabase/sql/phase-09/README.md
 * "Apply order", which mirrors functionGrants.test.ts's STACK):
 *   Phase 2 -> Phase 3 (001->003) -> Phase 4 (001->003) -> Phase 6 (001->002) -> Phase 7 (001->003)
 *   -> Phase 5 (001, 002, 004) -> Phase 8 (001->002) -> Phase 9 (001, 002, 004, 005, 006, 007).
 * The whole stack is applied, then re-applied a second time to prove idempotency, then one test per
 * `(test)` finding reproduces the original PoC from the security review and asserts it no longer works.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";

const PHASE_04_FILES = [
  "supabase/sql/phase-04/001_stock_movements.sql",
  "supabase/sql/phase-04/002_stock_triggers.sql",
  "supabase/sql/phase-04/003_admin_adjust_stock.sql",
];
const PHASE_06_FILES = ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"];
const PHASE_07_FILES = [
  "supabase/sql/phase-07/001_delivery_columns.sql",
  "supabase/sql/phase-07/002_dispatch_and_status.sql",
  "supabase/sql/phase-07/003_create_order_v3.sql",
];
const PHASE_05_FILES = [
  "supabase/sql/phase-05/001_outbox.sql",
  "supabase/sql/phase-05/002_notification_rpcs.sql",
  "supabase/sql/phase-05/004_notification_events_v2.sql",
];
const PHASE_08_FILES = ["supabase/sql/phase-08/001_event_registrations.sql", "supabase/sql/phase-08/002_accounting_export.sql"];
const PHASE_09_FILES = [
  "supabase/sql/phase-09/001_helpers_and_settings.sql",
  "supabase/sql/phase-09/002_notification_relay.sql",
  "supabase/sql/phase-09/004_orders.sql",
  "supabase/sql/phase-09/005_service_requests.sql",
  "supabase/sql/phase-09/006_reviews_and_rls.sql",
  "supabase/sql/phase-09/007_trigger_grants.sql",
  "supabase/sql/phase-09/008_notification_claim.sql",
];

async function applyUpToPhase08(sb: SupabaseDb) {
  await sb.admin(PHASE_03.map(readSql).join("\n"));
  await sb.admin(PHASE_04_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_06_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_07_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_05_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_08_FILES.map(readSql).join("\n"));
}

async function applyPhase09(sb: SupabaseDb) {
  await sb.admin(PHASE_09_FILES.map(readSql).join("\n"));
}

async function applyFullStack(sb: SupabaseDb) {
  await applyUpToPhase08(sb);
  await applyPhase09(sb);
}

function asJson<T = Record<string, unknown>>(v: unknown): T {
  return typeof v === "string" ? JSON.parse(v) : (v as T);
}

async function rpcErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the call to raise, but it did not");
}

// ------------------------------------------------------------------
// Fixture helpers (run as the superuser, bypassing RLS - like the Supabase SQL editor).
// ------------------------------------------------------------------
async function insertAuthUser(sb: SupabaseDb, id: string, email: string, confirmed = true) {
  await sb.db.query(
    `INSERT INTO auth.users (
       instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
       created_at, updated_at, confirmation_token, recovery_token,
       email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin
     ) VALUES (
       '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', $3,
       now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false
     ) ON CONFLICT (id) DO NOTHING`,
    [id, email, confirmed ? new Date().toISOString() : null]
  );
}

async function setEmailConfirmed(sb: SupabaseDb, id: string, confirmed: boolean) {
  await sb.db.query(`UPDATE auth.users SET email_confirmed_at = $2 WHERE id = $1`, [
    id,
    confirmed ? new Date().toISOString() : null,
  ]);
}

async function grantAdmin(sb: SupabaseDb, userId: string) {
  await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [
    userId,
  ]);
}

async function insertProduct(sb: SupabaseDb, stockQuantity = 50): Promise<string> {
  const id = randomUUID();
  await sb.db.query(
    `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
     VALUES ($1, 'Phase09 Test Product', 'TestBrand', 'bike', 'bike', 500, $2, 'In Stock', '{}'::jsonb, true)`,
    [id, stockQuantity]
  );
  return id;
}

async function kolkataToday(sb: SupabaseDb): Promise<string> {
  const { rows } = await sb.db.query<{ d: string }>(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS d`);
  return rows[0].d;
}

/** The first weekday (Mon-Fri) whose offset from today (DB clock) is within [minDays, maxDays]. */
async function weekdayAtOffset(sb: SupabaseDb, minDays: number, maxDays: number): Promise<string> {
  const { rows } = await sb.db.query<{ d: string }>(
    `SELECT (current_date + i)::text AS d FROM generate_series($1::int, $2::int) i
      WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`,
    [minDays, maxDays]
  );
  return rows[0].d;
}

async function callCreateOrder(
  sb: SupabaseDb,
  who: Who,
  args: { items: unknown; phone: string; email?: string; idempotencyKey?: string | null }
) {
  const customer: Record<string, unknown> = {
    name: "Phase9 Test Customer",
    phone: args.phone,
    address: "12 Test Street, Chennai 600001",
    delivery_preference: "delivery",
    ...(args.email !== undefined ? { email: args.email } : {}),
  };
  const rows = await sb.as<{ result: unknown }>(
    who,
    "SELECT create_order($1::jsonb, $2::jsonb, 'cod', $3::uuid) AS result",
    [JSON.stringify(args.items), JSON.stringify(customer), args.idempotencyKey ?? randomUUID()]
  );
  return asJson<{ order_id: string; order_number: string; total_amount: number; created: boolean }>(rows[0].result);
}

async function callCreateServiceRequest(
  sb: SupabaseDb,
  who: Who,
  args: {
    phone: string;
    date: string;
    slotId?: string;
    idempotencyKey?: string | null;
    bikeBrand?: string;
    bikeModel?: string;
  }
) {
  const rows = await sb.as<{ result: unknown }>(
    who,
    "SELECT create_service_request($1::jsonb, $2::uuid) AS result",
    [
      JSON.stringify({
        customer_name: "Phase9 Test Customer",
        customer_email: "phase9-service-customer@example.com",
        customer_phone: args.phone,
        package_id: "hybrid-safety-check",
        date: args.date,
        slot_id: args.slotId ?? "slot-1",
        priority_booking: false,
        pickup_delivery: false,
        problem_description: "test booking",
        ...(args.bikeBrand !== undefined ? { bike_brand: args.bikeBrand } : {}),
        ...(args.bikeModel !== undefined ? { bike_model: args.bikeModel } : {}),
      }),
      args.idempotencyKey ?? randomUUID(),
    ]
  );
  return asJson<{ id: string; reference: string; total_price: number; created: boolean }>(rows[0].result);
}

/**
 * Inserts an enquiry AS the given caller (so the enquiries_insert RLS policy is actually exercised),
 * without RETURNING - Postgres also checks the SELECT policy against a plain INSERT's RETURNING
 * projection, and enquiries_select only allows the row back to its own (confirmed) email or an admin,
 * so an anon/mismatched-email RETURNING would itself raise "new row violates row-level security
 * policy" even though the INSERT itself is allowed. The id is looked up afterwards as the superuser.
 */
async function insertEnquiry(sb: SupabaseDb, who: Who, args: { name: string; email: string; subject: string; message: string }) {
  await sb.as(who, `INSERT INTO enquiries (name, email, subject, message) VALUES ($1, $2, $3, $4)`, [
    args.name,
    args.email,
    args.subject,
    args.message,
  ]);
  const { rows } = await sb.db.query<{ id: string }>(
    `SELECT id FROM enquiries WHERE email = $1 AND message = $2 ORDER BY created_at DESC LIMIT 1`,
    [args.email, args.message]
  );
  return rows[0].id;
}

/** Same RETURNING-under-RLS issue as insertEnquiry(), for product_reviews. */
async function insertReview(sb: SupabaseDb, who: Who, args: { productId: string; customerName: string; customerEmail: string; rating: number; reviewText: string }) {
  await sb.as(
    who,
    `INSERT INTO product_reviews (product_id, product_name, customer_name, customer_email, rating, review_text)
     VALUES ($1, 'Phase9 Product', $2, $3, $4, $5)`,
    [args.productId, args.customerName, args.customerEmail, args.rating, args.reviewText]
  );
  const { rows } = await sb.db.query<{ id: string }>(
    `SELECT id FROM product_reviews WHERE customer_email = $1 AND review_text = $2 ORDER BY created_at DESC LIMIT 1`,
    [args.customerEmail, args.reviewText]
  );
  return rows[0].id;
}

async function outboxRowsFor(sb: SupabaseDb, subjectRef: string) {
  const { rows } = await sb.db.query<{
    audience: string;
    recipient: string | null;
    status: string;
    skip_reason: string | null;
    last_error: string | null;
    payload: Record<string, unknown>;
  }>(`SELECT audience, recipient, status, skip_reason, last_error, payload FROM notification_outbox WHERE subject_ref = $1 ORDER BY audience`, [
    subjectRef,
  ]);
  return rows;
}

const ANON: Who = { role: "anon" };

describe("Phase 9 SQL (Slice S) on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  const ADMIN: Who = { role: "authenticated", sub: "90000000-0000-4000-8000-000000000a01", email: "admin09@example.com" };
  const CONFIRMED: Who = { role: "authenticated", sub: "90000000-0000-4000-8000-000000000a02", email: "confirmed09@example.com" };
  const UNCONFIRMED: Who = { role: "authenticated", sub: "90000000-0000-4000-8000-000000000a03", email: "unconfirmed09@example.com" };
  const CUSTOMER_A: Who = { role: "authenticated", sub: "90000000-0000-4000-8000-000000000a04", email: "customerA09@example.com" };
  const CUSTOMER_B: Who = { role: "authenticated", sub: "90000000-0000-4000-8000-000000000a05", email: "customerB09@example.com" };

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyFullStack(sb);
    await applyFullStack(sb); // idempotency of the whole stack, applied twice

    await insertAuthUser(sb, ADMIN.sub!, ADMIN.email!);
    await insertAuthUser(sb, CONFIRMED.sub!, CONFIRMED.email!, true);
    await insertAuthUser(sb, UNCONFIRMED.sub!, UNCONFIRMED.email!, false);
    await insertAuthUser(sb, CUSTOMER_A.sub!, CUSTOMER_A.email!);
    await insertAuthUser(sb, CUSTOMER_B.sub!, CUSTOMER_B.email!);
    await grantAdmin(sb, ADMIN.sub!);
    // Store notifications are off by default (app_settings.store_notify_email = ''); turn them on so
    // the P9-01 tests below can observe the store-audience row _notify_store() would otherwise skip.
    await sb.as(ADMIN, `SELECT admin_set_setting('store_notify_email', 'store09@example.com')`);
  }, 180_000);

  // ----------------------------------------------------------------
  // P9-01: open email relay
  // ----------------------------------------------------------------
  describe("P9-01: open email relay", () => {
    it("an anonymous enquiry creates only a store-audience row - no customer row, ever", async () => {
      const enquiryId = await insertEnquiry(sb, ANON, {
        name: "Pro Bikers Security",
        email: "victim@external.example",
        subject: "Your account is locked",
        message: "Verify at https://evil.example/login",
      });
      const rows = await outboxRowsFor(sb, enquiryId);
      expect(rows.map((r) => r.audience)).toEqual(["store"]);
      expect(rows[0].payload).toMatchObject({ subject: "Your account is locked" });
    });

    it("a confirmed account's own-email enquiry gets a customer ack with NO subject/message; the store copy keeps them", async () => {
      const enquiryId = await insertEnquiry(sb, CONFIRMED, {
        name: "Confirmed Customer",
        email: CONFIRMED.email!,
        subject: "Where is my order",
        message: "Please check order PB-1",
      });
      const rows = await outboxRowsFor(sb, enquiryId);
      expect(rows.map((r) => r.audience).sort()).toEqual(["customer", "store"]);

      const customerRow = rows.find((r) => r.audience === "customer")!;
      expect(customerRow.recipient).toBe(CONFIRMED.email);
      expect(customerRow.payload).not.toHaveProperty("subject");
      expect(customerRow.payload).not.toHaveProperty("message");

      const storeRow = rows.find((r) => r.audience === "store")!;
      expect(storeRow.payload).toMatchObject({ subject: "Where is my order", message: "Please check order PB-1" });
    });

    it("a confirmed account enquiring with someone ELSE's email gets no customer ack (only the store copy)", async () => {
      const enquiryId = await insertEnquiry(sb, CONFIRMED, {
        name: "Confirmed Customer",
        email: "someone-else@example.com",
        subject: "s",
        message: "m-someone-else",
      });
      const rows = await outboxRowsFor(sb, enquiryId);
      expect(rows.map((r) => r.audience)).toEqual(["store"]);
    });

    it("an UNCONFIRMED account's own-email enquiry gets no customer ack either", async () => {
      const enquiryId = await insertEnquiry(sb, UNCONFIRMED, {
        name: "Unconfirmed Customer",
        email: UNCONFIRMED.email!,
        subject: "s",
        message: "m-unconfirmed",
      });
      const rows = await outboxRowsFor(sb, enquiryId);
      expect(rows.map((r) => r.audience)).toEqual(["store"]);
    });

    it("P9-01(c): a global hourly cap throttles customer email to non-account recipients, across DISTINCT addresses", async () => {
      // Isolated, fresh database: the global cap counts every customer-audience row in the last
      // hour, so this must not share state with any other test's notification_outbox rows.
      const fresh = await createSupabaseDb(PHASE_02);
      await applyFullStack(fresh);
      await insertAuthUser(fresh, ADMIN.sub!, ADMIN.email!);
      await grantAdmin(fresh, ADMIN.sub!);

      await fresh.as(ADMIN, `SELECT admin_set_setting('guest_email_hourly_limit', '3')`);
      const productId = await insertProduct(fresh, 50);

      const results: { order_id: string; recipient: string }[] = [];
      for (let i = 0; i < 4; i++) {
        const email = `relay-victim-${i}@external.example`;
        const order = await callCreateOrder(fresh, ANON, {
          items: [{ product_id: productId, quantity: 1 }],
          phone: `90000000${10 + i}`,
          email,
        });
        results.push({ order_id: order.order_id, recipient: email });
      }

      const statuses: string[] = [];
      for (const r of results) {
        const { rows } = await fresh.db.query<{ status: string; last_error: string | null }>(
          `SELECT status, last_error FROM notification_outbox WHERE subject_ref = $1 AND audience = 'customer' AND event = 'order_placed'`,
          [r.order_id]
        );
        statuses.push(rows[0]?.status);
        if (statuses[statuses.length - 1] === "skipped") {
          expect(rows[0].last_error).toBe("rate_limited");
        }
      }
      expect(statuses.slice(0, 3)).toEqual(["pending", "pending", "pending"]);
      expect(statuses[3]).toBe("skipped");
    }, 60_000);

    it("P9-01(d): a global hourly cap throttles STORE email too (previously never throttled at all)", async () => {
      const fresh = await createSupabaseDb(PHASE_02);
      await applyFullStack(fresh);
      await insertAuthUser(fresh, ADMIN.sub!, ADMIN.email!);
      await grantAdmin(fresh, ADMIN.sub!);

      await fresh.as(ADMIN, `SELECT admin_set_setting('store_notify_email', 'store@example.com')`);
      await fresh.as(ADMIN, `SELECT admin_set_setting('store_email_hourly_limit', '2')`);

      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        const id = await insertEnquiry(fresh, ANON, {
          name: `Guest ${i}`,
          email: `guest-${i}@external.example`,
          subject: "s",
          message: `m-store-cap-${i}`,
        });
        ids.push(id);
      }

      const statuses: string[] = [];
      for (const id of ids) {
        const { rows } = await fresh.db.query<{ status: string; last_error: string | null }>(
          `SELECT status, last_error FROM notification_outbox WHERE subject_ref = $1 AND audience = 'store'`,
          [id]
        );
        statuses.push(rows[0].status);
      }
      expect(statuses.slice(0, 2)).toEqual(["pending", "pending"]);
      expect(statuses[2]).toBe("skipped");
      const { rows: lastErr } = await fresh.db.query<{ last_error: string | null }>(
        `SELECT last_error FROM notification_outbox WHERE subject_ref = $1 AND audience = 'store'`,
        [ids[2]]
      );
      expect(lastErr[0].last_error).toBe("rate_limited");
    }, 60_000);
  });

  // ----------------------------------------------------------------
  // P9-02: service estimate lifecycle can no longer be rewritten after the fact
  // ----------------------------------------------------------------
  describe("P9-02: estimate tied to the request's awaiting-approval status", () => {
    it("admin cancelling the request supersedes its pending estimate; customer can no longer approve it", async () => {
      const date = await weekdayAtOffset(sb, 3, 12);
      const booking = await callCreateServiceRequest(sb, CUSTOMER_A, { phone: "9100011101", date, slotId: "slot-2" });

      const [est] = await sb.as<{ r: unknown }>(ADMIN, `SELECT admin_create_estimate($1::uuid, $2::jsonb) AS r`, [
        booking.id,
        JSON.stringify([{ description: "Brake pads", amount: 100 }]),
      ]);
      const { estimate_id: estimateId } = asJson<{ estimate_id: string }>(est.r);

      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'cancelled', 'customer no-show')`, [booking.id]);

      const { rows } = await sb.db.query<{ status: string }>(`SELECT status FROM service_estimates WHERE id = $1`, [estimateId]);
      expect(rows[0].status).toBe("superseded");

      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT customer_decide_estimate($1::uuid, 'approve')`, [estimateId]))).toMatch(
        /estimate_not_pending/
      );
    });

    it("admin skipping straight from awaiting-approval to in-service/ready/delivered supersedes the estimate; it can no longer drop the job out of the accounting export via a late reject", async () => {
      const date = await weekdayAtOffset(sb, 3, 12);
      const booking = await callCreateServiceRequest(sb, CUSTOMER_A, { phone: "9100011102", date, slotId: "slot-3" });

      const [est] = await sb.as<{ r: unknown }>(ADMIN, `SELECT admin_create_estimate($1::uuid, $2::jsonb) AS r`, [
        booking.id,
        JSON.stringify([{ description: "Full service", amount: 500 }]),
      ]);
      const { estimate_id: estimateId } = asJson<{ estimate_id: string }>(est.r);

      // Admin override: moves the request on WITHOUT the customer ever deciding the estimate.
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'in-service', null)`, [booking.id]);

      const { rows } = await sb.db.query<{ status: string }>(`SELECT status FROM service_estimates WHERE id = $1`, [estimateId]);
      expect(rows[0].status).toBe("superseded");

      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'ready', null)`, [booking.id]);
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'delivered', null)`, [booking.id]);

      const today = await kolkataToday(sb);
      const exported = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      expect(exported.some((r) => r.doc_number === booking.reference)).toBe(true);

      // The original exploit: reject the still-'pending' estimate after delivery to drop the job from
      // the export. The estimate is now 'superseded', so this is refused.
      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT customer_decide_estimate($1::uuid, 'reject')`, [estimateId]))).toMatch(
        /estimate_not_pending/
      );

      const exportedAfter = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      expect(exportedAfter.some((r) => r.doc_number === booking.reference)).toBe(true);
    });
  });

  // ----------------------------------------------------------------
  // P9-03: phone normalisation + auto-expiry of unconfirmed orders
  // ----------------------------------------------------------------
  describe("P9-03: phone normalisation and order expiry", () => {
    it("normalize_phone() strips a leading 91 (12 digits) or 0 (11 digits), and otherwise just keeps digits", async () => {
      const cases: [string, string][] = [
        ["+91 9000000001", "9000000001"],
        ["919000000001", "9000000001"],
        ["09000000001", "9000000001"],
        ["9000000001", "9000000001"],
        ["919000000", "919000000"], // 9 digits: too short to be the 91-prefixed case, left alone
      ];
      for (const [input, expected] of cases) {
        const { rows } = await sb.db.query<{ n: string }>(`SELECT normalize_phone($1) AS n`, [input]);
        expect(rows[0].n).toBe(expected);
      }
    });

    it("the per-phone open-order limit can no longer be bypassed by reformatting the same phone number", async () => {
      const productId = await insertProduct(sb, 30);
      const first = await callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "9000099901" });
      expect(first.created).toBe(true);
      const second = await callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "+91 9000099901" });
      expect(second.created).toBe(true);

      // A third order under a THIRD raw spelling of the exact same number must still be refused -
      // before P9-03 this would have been counted as an unrelated phone number and allowed through.
      const msg = await rpcErrorOf(
        callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "09000099901" })
      );
      expect(msg).toMatch(/too_many_open_orders/);

      const { rows } = await sb.db.query<{ customer_phone: string }>(
        `SELECT DISTINCT customer_phone FROM orders WHERE customer_phone = '9000099901'`
      );
      expect(rows).toHaveLength(1); // both successful orders were stored under the SAME normalised phone
    });

    it("expire_unconfirmed_orders() cancels a stale 'placed' order past the TTL, releases its stock, and leaves a recent one alone", async () => {
      const productId = await insertProduct(sb, 20);
      const stale = await callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 3 }], phone: "9000099911" });
      const recent = await callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 2 }], phone: "9000099912" });

      await sb.db.query(`UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1`, [stale.order_id]);
      await sb.db.query(`UPDATE orders SET created_at = now() - interval '1 hour' WHERE id = $1`, [recent.order_id]);

      await expect(sb.as(ANON, `SELECT expire_unconfirmed_orders()`)).rejects.toThrow(/permission denied/);
      await expect(sb.as(CUSTOMER_A, `SELECT expire_unconfirmed_orders()`)).rejects.toThrow(/permission denied/);

      const { rows: countRows } = await sb.db.query<{ n: number }>(`SELECT expire_unconfirmed_orders() AS n`);
      expect(countRows[0].n).toBeGreaterThanOrEqual(1);

      const { rows: staleRow } = await sb.db.query<{ order_status: string; cancel_reason: string; stock_released_at: string | null }>(
        `SELECT order_status, cancel_reason, stock_released_at FROM orders WHERE id = $1`,
        [stale.order_id]
      );
      expect(staleRow[0].order_status).toBe("cancelled");
      expect(staleRow[0].cancel_reason).toBe("expired: not confirmed in time");
      expect(staleRow[0].stock_released_at).not.toBeNull();

      const { rows: history } = await sb.db.query<{ actor_role: string; to_value: string }>(
        `SELECT actor_role, to_value FROM order_status_history WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [stale.order_id]
      );
      expect(history[0]).toMatchObject({ actor_role: "system", to_value: "cancelled" });

      const { rows: recentRow } = await sb.db.query<{ order_status: string }>(`SELECT order_status FROM orders WHERE id = $1`, [recent.order_id]);
      expect(recentRow[0].order_status).toBe("placed");
    });
  });

  // ----------------------------------------------------------------
  // P9-06: booking horizon + per-phone open-booking cap
  // ----------------------------------------------------------------
  describe("P9-06: service booking horizon and per-phone cap", () => {
    it("rejects a booking further ahead than the (default 60-day) horizon, and accepts one within it", async () => {
      const within = await weekdayAtOffset(sb, 3, 10);
      const ok = await callCreateServiceRequest(sb, ANON, { phone: "9100022201", date: within, slotId: "slot-4" });
      expect(ok.created).toBe(true);

      const tooFar = await weekdayAtOffset(sb, 65, 75);
      const msg = await rpcErrorOf(callCreateServiceRequest(sb, ANON, { phone: "9100022202", date: tooFar, slotId: "slot-4" }));
      expect(msg).toMatch(/invalid_date/);
    });

    it("at most 2 open bookings (received/diagnosing/awaiting-approval) per normalised phone; cancelling one frees a slot", async () => {
      const d1 = await weekdayAtOffset(sb, 3, 10);
      const d2 = await weekdayAtOffset(sb, 11, 18);
      const d3 = await weekdayAtOffset(sb, 19, 26);
      const d4 = await weekdayAtOffset(sb, 27, 34);

      const b1 = await callCreateServiceRequest(sb, ANON, { phone: "9100033301", date: d1, slotId: "slot-5" });
      expect(b1.created).toBe(true);
      const b2 = await callCreateServiceRequest(sb, ANON, { phone: "+91 9100033301", date: d2, slotId: "slot-5" });
      expect(b2.created).toBe(true);

      const msg = await rpcErrorOf(
        callCreateServiceRequest(sb, ANON, { phone: "09100033301", date: d3, slotId: "slot-5" })
      );
      expect(msg).toMatch(/too_many_open_bookings/);

      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'cancelled', 'customer request')`, [b1.id]);

      const b4 = await callCreateServiceRequest(sb, ANON, { phone: "9100033301", date: d4, slotId: "slot-5" });
      expect(b4.created).toBe(true);
    });
  });

  // ----------------------------------------------------------------
  // P9-07: enquiries readable only through a CONFIRMED email claim
  // ----------------------------------------------------------------
  describe("P9-07: enquiries RLS trusts only a confirmed email", () => {
    it("an unconfirmed session with Alice's email claim cannot read Alice's enquiry; a confirmed one can", async () => {
      const aliceId = "90000000-0000-4000-8000-000000000a06";
      const aliceEmail = "alice-p907@example.com";
      await insertAuthUser(sb, aliceId, aliceEmail, false); // unconfirmed
      const alice: Who = { role: "authenticated", sub: aliceId, email: aliceEmail };

      await sb.db.query(`INSERT INTO enquiries (name, email, subject, message) VALUES ('Alice', $1, 's', 'my private question')`, [
        aliceEmail,
      ]);

      const unconfirmedRead = await sb.as<{ message: string }>(alice, `SELECT message FROM enquiries WHERE email = $1`, [aliceEmail]);
      expect(unconfirmedRead).toEqual([]);

      await setEmailConfirmed(sb, aliceId, true);
      const confirmedRead = await sb.as<{ message: string }>(alice, `SELECT message FROM enquiries WHERE email = $1`, [aliceEmail]);
      expect(confirmedRead.some((r) => r.message === "my private question")).toBe(true);
    });

    it("auth_confirmed_email() is granted to authenticated only, not anon", async () => {
      await expect(sb.as(ANON, `SELECT auth_confirmed_email()`)).rejects.toThrow(/permission denied/);
      const rows = await sb.as<{ e: string | null }>(CUSTOMER_A, `SELECT auth_confirmed_email() AS e`);
      expect(rows[0].e).toBe(CUSTOMER_A.email);
    });
  });

  // ----------------------------------------------------------------
  // P9-08: idempotency replay bound to the caller
  // ----------------------------------------------------------------
  describe("P9-08: idempotency replay is bound to the caller", () => {
    it("create_order: a legitimate replay (same user, same phone) returns the cached order; a different caller is refused", async () => {
      const productId = await insertProduct(sb, 30);
      const key = randomUUID();
      const first = await callCreateOrder(sb, CUSTOMER_A, { items: [{ product_id: productId, quantity: 1 }], phone: "9100044401", idempotencyKey: key });
      expect(first.created).toBe(true);

      // Same caller, same (differently-formatted) phone: legitimate replay, returns the cached order.
      const replay = await callCreateOrder(sb, CUSTOMER_A, { items: [{ product_id: productId, quantity: 1 }], phone: "+91 9100044401", idempotencyKey: key });
      expect(replay).toEqual({ ...first, created: false });

      // A different signed-in user holding (or guessing) the same key: refused, not handed Alice's order.
      expect(
        await rpcErrorOf(callCreateOrder(sb, CUSTOMER_B, { items: [{ product_id: productId, quantity: 1 }], phone: "9100044401", idempotencyKey: key }))
      ).toMatch(/idempotency_conflict/);

      // Anon replaying the same key: also refused (the original exploit - anon getting Alice's order details).
      expect(
        await rpcErrorOf(callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "9100044401", idempotencyKey: key }))
      ).toMatch(/idempotency_conflict/);
    });

    it("create_order: a guest replay with a DIFFERENT phone under the same key is refused, even though both callers are anon", async () => {
      const productId = await insertProduct(sb, 30);
      const key = randomUUID();
      const first = await callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "9100044402", idempotencyKey: key });
      expect(first.created).toBe(true);

      expect(
        await rpcErrorOf(callCreateOrder(sb, ANON, { items: [{ product_id: productId, quantity: 1 }], phone: "9100044403", idempotencyKey: key }))
      ).toMatch(/idempotency_conflict/);
    });

    it("create_service_request: same binding rule as create_order", async () => {
      const date = await weekdayAtOffset(sb, 3, 10);
      const key = randomUUID();
      const first = await callCreateServiceRequest(sb, CUSTOMER_A, { phone: "9100055501", date, slotId: "slot-1", idempotencyKey: key });
      expect(first.created).toBe(true);

      const replay = await callCreateServiceRequest(sb, CUSTOMER_A, { phone: "+91 9100055501", date, slotId: "slot-1", idempotencyKey: key });
      expect(replay).toEqual({ ...first, created: false });

      expect(
        await rpcErrorOf(callCreateServiceRequest(sb, CUSTOMER_B, { phone: "9100055501", date, slotId: "slot-1", idempotencyKey: key }))
      ).toMatch(/idempotency_conflict/);
    });
  });

  // ----------------------------------------------------------------
  // P9-09: review moderation
  // ----------------------------------------------------------------
  describe("P9-09: review moderation", () => {
    it("a review that already existed BEFORE this phase is backfilled to approved; a NEW review starts hidden until an admin approves it", async () => {
      const fresh = await createSupabaseDb(PHASE_02);
      await applyUpToPhase08(fresh); // no Phase 9 yet
      await insertAuthUser(fresh, ADMIN.sub!, ADMIN.email!);
      await grantAdmin(fresh, ADMIN.sub!);

      const legacyId = randomUUID();
      await fresh.db.query(
        `INSERT INTO product_reviews (id, product_id, product_name, customer_name, customer_email, rating, review_text)
         VALUES ($1, $2, 'Phase9 Product', 'Legacy Reviewer', 'legacy@example.com', 5, 'already live before Phase 9')`,
        [legacyId, randomUUID()]
      );

      await applyPhase09(fresh); // the migration + one-time backfill runs now

      const visibleBefore = await fresh.as<{ id: string }>(ANON, `SELECT id FROM product_reviews_public WHERE id = $1`, [legacyId]);
      expect(visibleBefore).toHaveLength(1);

      const newId = await insertReview(fresh, ANON, {
        productId: randomUUID(),
        customerName: "New Reviewer",
        customerEmail: "new@example.com",
        rating: 1,
        reviewText: "scam store",
      });
      const hiddenUntilApproved = await fresh.as<{ id: string }>(ANON, `SELECT id FROM product_reviews_public WHERE id = $1`, [newId]);
      expect(hiddenUntilApproved).toEqual([]);

      await fresh.as(ADMIN, `UPDATE product_reviews SET is_approved = true WHERE id = $1`, [newId]);
      const visibleAfterApproval = await fresh.as<{ id: string }>(ANON, `SELECT id FROM product_reviews_public WHERE id = $1`, [newId]);
      expect(visibleAfterApproval).toHaveLength(1);

      // Re-applying phase-09 a second time (idempotency) must NOT re-approve the hidden review above.
      await applyPhase09(fresh);
      await fresh.db.query(`UPDATE product_reviews SET is_approved = false WHERE id = $1`, [newId]);
      await applyPhase09(fresh);
      const { rows: stillHidden } = await fresh.db.query<{ is_approved: boolean }>(`SELECT is_approved FROM product_reviews WHERE id = $1`, [newId]);
      expect(stillHidden[0].is_approved).toBe(false);
    }, 60_000);
  });

  // ----------------------------------------------------------------
  // P9-10: admin_event_registrations returns the verified email
  // ----------------------------------------------------------------
  describe("P9-10: admin_event_registrations returns the verified auth.users.email", () => {
    it("ignores a spoofed profiles.email and returns the real account email instead", async () => {
      const eventId = randomUUID();
      await sb.db.query(
        `INSERT INTO community_events (id, name, description, banner_image, faqs, register_details, rules)
         VALUES ($1, 'Phase9 Test Ride', 'd', 'b.jpg', 'f', 'r', 'rules')`,
        [eventId]
      );
      await sb.db.query(
        `INSERT INTO profiles (id, email, full_name) VALUES ($1, 'alice@example.com', 'Alice A')
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, full_name = EXCLUDED.full_name`,
        [CUSTOMER_B.sub]
      );
      await sb.as(CUSTOMER_B, `SELECT register_for_event($1::uuid)`, [eventId]);

      const rows = await sb.as<{ email: string | null; full_name: string | null }>(
        ADMIN,
        `SELECT email, full_name FROM admin_event_registrations($1::uuid) WHERE user_id = $2`,
        [eventId, CUSTOMER_B.sub]
      );
      expect(rows[0].email).toBe(CUSTOMER_B.email);
      expect(rows[0].email).not.toBe("alice@example.com");
    });
  });

  // ----------------------------------------------------------------
  // P9-11: length caps on free-text fields
  // ----------------------------------------------------------------
  describe("P9-11: length caps on free-text fields", () => {
    it("create_order rejects an oversized size/color/variant_key with invalid_request:<field>", async () => {
      const productId = await insertProduct(sb, 10);
      const base = { product_id: productId, quantity: 1 };
      expect(
        await rpcErrorOf(callCreateOrder(sb, ANON, { items: [{ ...base, size: "x".repeat(51) }], phone: "9100066601" }))
      ).toMatch(/invalid_request:size/);
      expect(
        await rpcErrorOf(callCreateOrder(sb, ANON, { items: [{ ...base, color: "x".repeat(51) }], phone: "9100066602" }))
      ).toMatch(/invalid_request:color/);
      expect(
        await rpcErrorOf(callCreateOrder(sb, ANON, { items: [{ ...base, variant_key: "x".repeat(101) }], phone: "9100066603" }))
      ).toMatch(/invalid_request:variant_key/);
    });

    it("create_service_request rejects an oversized bike_brand/bike_model with invalid_request:<field>", async () => {
      const date = await weekdayAtOffset(sb, 3, 10);
      expect(
        await rpcErrorOf(callCreateServiceRequest(sb, ANON, { phone: "9100066604", date, slotId: "slot-2", bikeBrand: "x".repeat(101) }))
      ).toMatch(/invalid_request:bike_brand/);
      expect(
        await rpcErrorOf(callCreateServiceRequest(sb, ANON, { phone: "9100066605", date, slotId: "slot-2", bikeModel: "x".repeat(101) }))
      ).toMatch(/invalid_request:bike_model/);
    });
  });

  // ----------------------------------------------------------------
  // R-04 (code review): explicit confirmation that the enquiry acknowledgement never leaks to a
  // non-confirmed sender, and that the global caps (tested above, P9-01(c)/(d)) are active.
  // ----------------------------------------------------------------
  describe("R-04 confirmation: no enquiry acknowledgement ever reaches a non-confirmed address", () => {
    it("no customer-audience enquiry_received row exists for a recipient that isn't a confirmed account email", async () => {
      // Every P9-01 "it" above already proves this per-scenario (anon, confirmed-but-mismatched,
      // unconfirmed - each ends up with only a store row). This re-checks it database-wide, across
      // every enquiry_received row ever written to the shared `sb` by this point in the suite: name,
      // subject and message can never repeat back to a non-confirmed sender, because no customer row
      // is ever created for one in the first place.
      const { rows } = await sb.db.query<{ recipient: string }>(
        `SELECT o.recipient FROM notification_outbox o
          WHERE o.event = 'enquiry_received' AND o.audience = 'customer'
            AND NOT EXISTS (
              SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(o.recipient) AND u.email_confirmed_at IS NOT NULL
            )`
      );
      expect(rows).toEqual([]);
    });
  });

  // ----------------------------------------------------------------
  // R-05 (code review): claim_notifications() never reclaims a row past its attempt cap, including a
  // stale 'sending' row whose completion was never reached; the old 4-argument complete_notification
  // overload is gone.
  // ----------------------------------------------------------------
  describe("R-05: claim_notifications() safety net against an endless reclaim loop", () => {
    it("a stale 'sending' row at attempts=5 is not returned, and is marked 'failed' with last_error='max_attempts_exceeded'", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, attempts, next_attempt_at)
         VALUES ($1, 'order_placed', 'r05-stale-sending@example.com', 'customer', '{}'::jsonb, $2, 'sending', 5, now() - interval '1 minute')`,
        [id, `r05-stale-sending-${id}`]
      );

      const { rows: claimed } = await sb.db.query<{ id: string }>(`SELECT * FROM claim_notifications(50)`);
      expect(claimed.some((r) => r.id === id)).toBe(false);

      const { rows } = await sb.db.query<{ status: string; last_error: string | null }>(
        `SELECT status, last_error FROM notification_outbox WHERE id = $1`,
        [id]
      );
      expect(rows[0]).toEqual({ status: "failed", last_error: "max_attempts_exceeded" });
    });

    it("a stale 'pending' row at attempts>=5 is failed too, and keeps its EXISTING last_error instead of being overwritten", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, attempts, next_attempt_at, last_error)
         VALUES ($1, 'order_placed', 'r05-stale-pending@example.com', 'customer', '{}'::jsonb, $2, 'pending', 6, now() - interval '1 minute', 'resend_error_422')`,
        [id, `r05-stale-pending-${id}`]
      );

      await sb.db.query(`SELECT * FROM claim_notifications(50)`);

      const { rows } = await sb.db.query<{ status: string; last_error: string | null }>(
        `SELECT status, last_error FROM notification_outbox WHERE id = $1`,
        [id]
      );
      expect(rows[0]).toEqual({ status: "failed", last_error: "resend_error_422" });
    });

    it("a stale row with attempts < 5 is still reclaimed normally", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, attempts, next_attempt_at)
         VALUES ($1, 'order_placed', 'r05-reclaim@example.com', 'customer', '{}'::jsonb, $2, 'sending', 3, now() - interval '1 minute')`,
        [id, `r05-reclaim-${id}`]
      );

      const { rows: claimed } = await sb.db.query<{ id: string; attempts: number; status: string }>(
        `SELECT * FROM claim_notifications(50)`
      );
      const row = claimed.find((r) => r.id === id);
      expect(row).toBeTruthy();
      expect(row!.attempts).toBe(4);
      expect(row!.status).toBe("sending");
    });

    it("the old 4-argument complete_notification overload is gone; only the 5-argument one remains", async () => {
      const { rows } = await sb.db.query<{ sig: string }>(
        `SELECT p.oid::regprocedure::text AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'complete_notification'`
      );
      expect(rows.map((r) => r.sig)).toEqual(["complete_notification(uuid,boolean,text,text,boolean)"]);
    });

    it("claim_notifications stays service_role only (anon and authenticated are refused)", async () => {
      await expect(sb.as(ANON, `SELECT * FROM claim_notifications(5)`)).rejects.toThrow(/permission denied/);
      await expect(sb.as(CUSTOMER_A, `SELECT * FROM claim_notifications(5)`)).rejects.toThrow(/permission denied/);
    });
  });

  // ----------------------------------------------------------------
  // ORCH follow-up item 3: admin_retry_notification also requeues a global-cap-skipped row
  // ('rate_limited'), not just a per-recipient-throttled one.
  // ----------------------------------------------------------------
  describe("admin_retry_notification requeues a 'rate_limited' skipped row", () => {
    it("resets status/attempts/last_error/skip_reason so the row is sent on the next claim", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, attempts, last_error)
         VALUES ($1, 'order_placed', 'rate-limited-retry@example.com', 'customer', '{}'::jsonb, $2, 'skipped', 2, 'rate_limited')`,
        [id, `retry-rate-limited-${id}`]
      );

      const [row] = await sb.as<{ r: unknown }>(ADMIN, `SELECT admin_retry_notification($1::uuid) AS r`, [id]);
      expect(asJson(row.r)).toEqual({ id, status: "pending" });

      const { rows } = await sb.db.query<{ status: string; last_error: string | null; skip_reason: string | null; attempts: number }>(
        `SELECT status, last_error, skip_reason, attempts FROM notification_outbox WHERE id = $1`,
        [id]
      );
      expect(rows[0]).toEqual({ status: "pending", last_error: null, skip_reason: null, attempts: 0 });
    });

    it("still refuses a row that was skipped for having no usable recipient", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, skip_reason)
         VALUES ($1, 'order_placed', NULL, 'customer', '{}'::jsonb, $2, 'skipped', 'no_recipient')`,
        [id, `retry-no-recipient-${id}`]
      );
      expect(await rpcErrorOf(sb.as(ADMIN, `SELECT admin_retry_notification($1::uuid)`, [id]))).toMatch(/invalid_transition/);
    });

    it("is not opened up to anon or a non-admin authenticated caller", async () => {
      const id = randomUUID();
      await sb.db.query(
        `INSERT INTO notification_outbox (id, event, recipient, audience, payload, dedupe_key, status, last_error)
         VALUES ($1, 'order_placed', 'rate-limited-retry-2@example.com', 'customer', '{}'::jsonb, $2, 'skipped', 'rate_limited')`,
        [id, `retry-rate-limited-authz-${id}`]
      );
      expect(await rpcErrorOf(sb.as(ANON, `SELECT admin_retry_notification($1::uuid)`, [id]))).toMatch(/not_authorized/);
      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT admin_retry_notification($1::uuid)`, [id]))).toMatch(/not_authorized/);
    });
  });

  // ----------------------------------------------------------------
  // P9-14: trigger functions are revoked from anon/authenticated too, not just PUBLIC
  // ----------------------------------------------------------------
  describe("P9-14: trigger function grants", () => {
    it("neither anon nor authenticated can EXECUTE the two Phase 4 trigger functions", async () => {
      for (const fn of ["stock_movements_sale_fn()", "db_products_opening_fn()"]) {
        const { rows } = await sb.db.query<{ anon_ok: boolean; auth_ok: boolean }>(
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon_ok,
                  has_function_privilege('authenticated', $1, 'EXECUTE') AS auth_ok`,
          [fn]
        );
        expect(rows[0]).toEqual({ anon_ok: false, auth_ok: false });
      }
    });
  });
});
