// @vitest-environment node
/**
 * Proves supabase/sql/phase-05/004_notification_events_v2.sql (docs/orchestration/phase-05-contract.md "v2")
 * against PGlite - a real, embedded Postgres; never a live or staging Supabase project.
 *
 * Applies Phase 2, then 3+4+6+7 (rollout order), then Phase 5 001 -> 002 -> 004, then everything again
 * (idempotency), then 002 -> 004 once more (the "002 re-run after 004" path the README describes).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

const STACK = [
  ["supabase/sql/phase-03/001_order_status.sql", "supabase/sql/phase-03/002_order_rpcs.sql", "supabase/sql/phase-03/003_create_order_v2.sql"],
  ["supabase/sql/phase-04/001_stock_movements.sql", "supabase/sql/phase-04/002_stock_triggers.sql", "supabase/sql/phase-04/003_admin_adjust_stock.sql"],
  ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"],
  ["supabase/sql/phase-07/001_delivery_columns.sql", "supabase/sql/phase-07/002_dispatch_and_status.sql", "supabase/sql/phase-07/003_create_order_v3.sql"],
  ["supabase/sql/phase-05/001_outbox.sql", "supabase/sql/phase-05/002_notification_rpcs.sql", "supabase/sql/phase-05/004_notification_events_v2.sql"],
];

async function applyStack(sb: SupabaseDb) {
  for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
}

async function rpcErrorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the call to raise, but it did not");
}

type OutboxRow = {
  id: string;
  event: string;
  audience: string;
  recipient: string | null;
  status: string;
  skip_reason: string | null;
  attempts: number;
  last_error: string | null;
  dedupe_key: string;
  payload: Record<string, unknown>;
};

describe("Phase 5 v2 (004) on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  const anon: Who = { role: "anon" };
  const adminId = "e0000000-0000-4000-8000-00000000000a";
  const customerId = "e0000000-0000-4000-8000-00000000000c";
  const admin: Who = { role: "authenticated", sub: adminId, email: "v2-admin@example.com" };
  const customer: Who = { role: "authenticated", sub: customerId, email: "v2-customer@example.com" };
  const PRODUCT = "e0000000-0000-4000-8000-0000000000e1";
  const STORE_EMAIL = "store-v2@example.com";

  const rows = async (where: string, params: unknown[] = []) =>
    (await sb.db.query<OutboxRow>(`SELECT * FROM notification_outbox WHERE ${where} ORDER BY created_at, audience`, params)).rows;

  const weekdayAtLeast = async (minDays: number) =>
    (
      await sb.db.query<{ d: string }>(
        `SELECT (current_date + i)::text AS d FROM generate_series($1, $1 + 20) i WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`,
        [minDays]
      )
    ).rows[0].d;

  let phoneSeq = 0;
  const placeOrder = async (who: Who, email: string | null) => {
    const phone = `92000${String(++phoneSeq).padStart(5, "0")}`;
    const [r] = await sb.as<{ r: { order_id: string } }>(who, `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`, [
      JSON.stringify([{ product_id: PRODUCT, quantity: 1 }]),
      JSON.stringify({ name: "V2 Customer", phone, address: "5 Outbox Road, Chennai 600002", email: email ?? undefined, delivery_preference: "delivery" }),
    ]);
    return r.r.order_id;
  };

  const bookService = async (email: string, date: string, slot = "slot-1") => {
    const phone = `93000${String(++phoneSeq).padStart(5, "0")}`;
    const [r] = await sb.as<{ r: { id: string } }>(customer, `SELECT create_service_request($1::jsonb, gen_random_uuid()) AS r`, [
      JSON.stringify({
        customer_name: "V2 Customer", customer_email: email, customer_phone: phone,
        package_id: "hybrid-safety-check", date, slot_id: slot, priority_booking: false, pickup_delivery: true,
        bike_brand: "Trek", bike_model: "FX 2", problem_description: "Brakes squeak",
      }),
    ]);
    return r.r.id;
  };

  const setSetting = (key: string, value: string) => sb.as(admin, `SELECT admin_set_setting($1, $2)`, [key, value]);

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyStack(sb);
    await applyStack(sb);
    // 002 re-run after 004 (restores the v1 RPC bodies), then 004 again: must leave exactly the v2 state.
    await sb.admin([readSql("supabase/sql/phase-05/002_notification_rpcs.sql"), readSql("supabase/sql/phase-05/004_notification_events_v2.sql")].join("\n;\n"));

    await sb.admin(`
      INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${adminId}', '${admin.email}', now()), ('${customerId}', '${customer.email}', now());
      INSERT INTO user_roles (user_id, role) VALUES ('${adminId}', 'admin');
      INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, is_active)
      VALUES ('${PRODUCT}', 'V2 Jersey', 'TestBrand', 'apparel', 'apparel', 1200, 500, 'In Stock', true);
    `);
    await setSetting("store_notify_email", STORE_EMAIL);
  }, 240_000);

  // ---------------------------------------------------------------- structure

  it("leaves exactly one complete_notification (the 5-argument v2 signature)", async () => {
    const { rows: fns } = await sb.db.query<{ sig: string }>(
      `SELECT p.oid::regprocedure::text AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'complete_notification'`
    );
    expect(fns.map((f) => f.sig)).toEqual(["complete_notification(uuid,boolean,text,text,boolean)"]);
  });

  it("anon and authenticated cannot run the service-role functions or any v2 helper", async () => {
    for (const who of [anon, customer, admin]) {
      expect(await rpcErrorOf(sb.as(who, `SELECT complete_notification(gen_random_uuid(), true)`))).toMatch(/permission denied/i);
      expect(await rpcErrorOf(sb.as(who, `SELECT purge_notification_outbox(30)`))).toMatch(/permission denied/i);
      expect(await rpcErrorOf(sb.as(who, `SELECT _notify_enqueue('x', 'customer', 'a@example.com', NULL, '{}'::jsonb, 'x')`))).toMatch(
        /permission denied/i
      );
      expect(await rpcErrorOf(sb.as(who, `SELECT _notify_store('x', NULL, '{}'::jsonb, 'x')`))).toMatch(/permission denied/i);
    }
  });

  // ---------------------------------------------------------------- orders

  it("order_placed: the store copy carries phone/address/payment; the customer copy does not", async () => {
    const id = await placeOrder(customer, "order-v2-1@example.com");
    const placed = await rows(`event = 'order_placed' AND subject_ref = $1`, [id]);
    expect(placed.map((r) => r.audience)).toEqual(["customer", "store"]);
    const [c, s] = placed;
    expect(c).toMatchObject({ recipient: "order-v2-1@example.com", status: "pending", skip_reason: null });
    expect(c.payload).toMatchObject({ payment_method: "cod", delivery_preference: "delivery", has_account: true });
    expect(c.payload.placed_at).toBeTruthy();
    expect(c.payload).not.toHaveProperty("customer_phone");
    expect(c.payload).not.toHaveProperty("delivery_address");
    expect(s).toMatchObject({ recipient: STORE_EMAIL, status: "pending" });
    expect(s.payload).toMatchObject({ customer_email: "order-v2-1@example.com", payment_status: "pending" });
    expect(String(s.payload.customer_phone)).toMatch(/^92000/);
    expect(s.payload.delivery_address).toBe("5 Outbox Road, Chennai 600002");
  });

  it("a guest order has has_account=false", async () => {
    const id = await placeOrder(anon, "guest-v2@example.com");
    const [c] = await rows(`event = 'order_placed' AND subject_ref = $1 AND audience = 'customer'`, [id]);
    expect(c.payload.has_account).toBe(false);
  });

  it("a CUSTOMER cancellation notifies the customer and the store; an ADMIN cancellation only the customer", async () => {
    const byCustomer = await placeOrder(customer, "order-v2-2@example.com");
    await sb.as(customer, `SELECT customer_cancel_order($1, 'Ordered twice')`, [byCustomer]);
    const c1 = await rows(`event = 'order_status' AND subject_ref = $1`, [byCustomer]);
    expect(c1.map((r) => r.audience)).toEqual(["customer", "store"]);
    expect(c1[1].payload).toMatchObject({ new_status: "cancelled", cancel_reason: "Ordered twice", actor_role: "customer" });
    expect(c1[1].dedupe_key).toMatch(/^order_status:.*:store$/);

    const byAdmin = await placeOrder(customer, "order-v2-3@example.com");
    await sb.as(admin, `SELECT admin_set_order_status($1, 'cancelled', 'Out of stock')`, [byAdmin]);
    const c2 = await rows(`event = 'order_status' AND subject_ref = $1`, [byAdmin]);
    expect(c2.map((r) => r.audience)).toEqual(["customer"]);
  });

  it("a missing email is skipped with skip_reason 'no_recipient'", async () => {
    const id = await placeOrder(anon, null);
    const [c] = await rows(`event = 'order_placed' AND subject_ref = $1 AND audience = 'customer'`, [id]);
    expect(c).toMatchObject({ status: "skipped", skip_reason: "no_recipient", recipient: null });
  });

  // ---------------------------------------------------------------- services

  it("service_booked: slot label in the payload; store copy has phone, bike and problem", async () => {
    const date = await weekdayAtLeast(5);
    const id = await bookService("svc-v2-1@example.com", date, "slot-2");
    const booked = await rows(`event = 'service_booked' AND subject_ref = $1`, [id]);
    expect(booked.map((r) => r.audience)).toEqual(["customer", "store"]);
    expect(booked[0].payload).toMatchObject({ service_time_slot: "slot-2", service_time_label: "11:00 AM", service_date: date, has_account: true });
    expect(booked[0].payload).not.toHaveProperty("customer_phone");
    expect(booked[1].payload).toMatchObject({ bike_brand: "Trek", bike_model: "FX 2", problem_description: "Brakes squeak", pickup_delivery: true });
  });

  it("customer service cancel and reschedule notify the store too", async () => {
    const date = await weekdayAtLeast(5);
    const cancelled = await bookService("svc-v2-2@example.com", date);
    await sb.as(customer, `SELECT customer_cancel_service($1, 'Travelling')`, [cancelled]);
    const statusRows = await rows(`event = 'service_status' AND subject_ref = $1`, [cancelled]);
    expect(statusRows.map((r) => r.audience)).toEqual(["customer", "store"]);
    expect(statusRows[1].payload).toMatchObject({ new_status: "cancelled", cancel_reason: "Travelling" });

    const moved = await bookService("svc-v2-3@example.com", date);
    const newDate = await weekdayAtLeast(10);
    await sb.as(customer, `SELECT customer_reschedule_service($1, $2::date, 'slot-3')`, [moved, newDate]);
    const resched = await rows(`event = 'service_rescheduled' AND subject_ref = $1`, [moved]);
    expect(resched.map((r) => r.audience)).toEqual(["customer", "store"]);
    expect(resched[0].payload).toMatchObject({ service_date: newDate, service_time_label: "1:00 PM" });
    expect(String(resched[1].payload.previous_schedule)).toContain("slot-1");
  });

  it("estimate_ready carries estimate details; customer approve/reject sends estimate_decided to the store", async () => {
    const date = await weekdayAtLeast(5);
    const approveReq = await bookService("svc-v2-4@example.com", date);
    const [e1] = await sb.as<{ r: { estimate_id: string } }>(admin, `SELECT admin_create_estimate($1, $2::jsonb, 'Pads worn') AS r`, [
      approveReq,
      JSON.stringify([{ description: "Brake pads", amount: 650 }]),
    ]);
    const [ready] = await rows(`event = 'estimate_ready' AND subject_ref = $1`, [approveReq]);
    expect(ready.payload).toMatchObject({ total: 650, note: "Pads worn", estimate_id: e1.r.estimate_id });

    await sb.as(customer, `SELECT customer_decide_estimate($1, 'approve', 'Go ahead')`, [e1.r.estimate_id]);
    const [decided] = await rows(`event = 'estimate_decided' AND subject_ref = $1`, [approveReq]);
    expect(decided).toMatchObject({ audience: "store", recipient: STORE_EMAIL });
    expect(decided.payload).toMatchObject({ decision: "approved", estimate_total: 650, decision_note: "Go ahead" });

    const rejectReq = await bookService("svc-v2-5@example.com", date);
    const [e2] = await sb.as<{ r: { estimate_id: string } }>(admin, `SELECT admin_create_estimate($1, $2::jsonb) AS r`, [
      rejectReq,
      JSON.stringify([{ description: "Chain", amount: 900 }]),
    ]);
    await sb.as(customer, `SELECT customer_decide_estimate($1, 'reject')`, [e2.r.estimate_id]);
    const [rejected] = await rows(`event = 'estimate_decided' AND subject_ref = $1`, [rejectReq]);
    expect(rejected.payload).toMatchObject({ decision: "rejected", estimate_total: 900 });
  });

  // ---------------------------------------------------------------- enquiries, queries, reviews

  it("an anonymous enquiry (Contact page / cart enquiry) creates a customer acknowledgement and a store copy", async () => {
    await sb.as(anon, `INSERT INTO enquiries (name, email, subject, message) VALUES ('Ravi', 'ravi-v2@example.com', 'Fitting', 'Hello')`);
    const enq = await rows(`event = 'enquiry_received' AND (recipient = 'ravi-v2@example.com' OR payload->>'customer_email' = 'ravi-v2@example.com')`);
    expect(enq.map((r) => r.audience)).toEqual(["customer", "store"]);
    expect(enq[0].payload).toMatchObject({ customer_name: "Ravi", subject: "Fitting", message: "Hello" });
    expect(enq[1].payload).toMatchObject({ customer_email: "ravi-v2@example.com" });
  });

  it("an invalid address is stored but skipped with 'invalid_recipient'", async () => {
    await sb.as(anon, `INSERT INTO enquiries (name, email, subject, message) VALUES ('X', 'not-an-email', 's', 'm')`);
    const [r] = await rows(`event = 'enquiry_received' AND audience = 'customer' AND recipient = 'not-an-email'`);
    expect(r).toMatchObject({ status: "skipped", skip_reason: "invalid_recipient" });
  });

  it("a product question notifies the store; each NEW admin reply emails the customer once", async () => {
    const [q] = await sb.db.query<{ id: string }>(`SELECT gen_random_uuid() AS id`).then((r) => r.rows);
    await sb.as(anon, `INSERT INTO product_queries (id, product_id, product_name, customer_name, customer_email, query_message)
                       VALUES ($1, 'p1', 'Aero Helmet', 'Kiran', 'kiran-v2@example.com', 'Size L?')`, [q.id]);
    const received = await rows(`event = 'product_query_received' AND subject_ref = $1`, [q.id]);
    expect(received.map((r) => r.audience)).toEqual(["store"]);
    expect(received[0].payload).toMatchObject({ product_name: "Aero Helmet", customer_email: "kiran-v2@example.com", query_message: "Size L?" });

    const reply = (text: string) => sb.as(admin, `UPDATE product_queries SET admin_reply = $2, status = 'replied' WHERE id = $1`, [q.id, text]);
    await reply("Yes, 3 left.");
    await reply("Yes, 3 left."); // same text: no change, no email
    expect(await rows(`event = 'query_reply' AND subject_ref = $1`, [q.id])).toHaveLength(1);
    await sb.as(admin, `UPDATE product_queries SET status = 'replied' WHERE id = $1`, [q.id]); // reply untouched
    expect(await rows(`event = 'query_reply' AND subject_ref = $1`, [q.id])).toHaveLength(1);
    await reply("Correction: 2 left.");
    const replies = await rows(`event = 'query_reply' AND subject_ref = $1`, [q.id]);
    expect(replies).toHaveLength(2);
    expect(replies[1]).toMatchObject({ audience: "customer", recipient: "kiran-v2@example.com" });
    expect(replies[1].payload).toMatchObject({ reply_message: "Correction: 2 left.", query_message: "Size L?" });

    // A non-admin cannot set a reply (RLS), so no email can be triggered that way.
    await sb.as(customer, `UPDATE product_queries SET admin_reply = 'spoof' WHERE id = $1`, [q.id]);
    expect(await rows(`event = 'query_reply' AND subject_ref = $1`, [q.id])).toHaveLength(2);
  });

  it("an admin reply to a review emails the reviewer", async () => {
    const [rv] = await sb.db.query<{ id: string }>(`SELECT gen_random_uuid() AS id`).then((r) => r.rows);
    await sb.as(anon, `INSERT INTO product_reviews (id, product_id, product_name, customer_name, customer_email, rating, review_text)
                       VALUES ($1, 'p1', 'Aero Helmet', 'Lata', 'lata-v2@example.com', 4, 'Comfy')`, [rv.id]);
    expect(await rows(`subject_ref = $1`, [rv.id])).toHaveLength(0); // a new review sends nothing
    await sb.as(admin, `UPDATE product_reviews SET admin_reply = 'Thank you!' WHERE id = $1`, [rv.id]);
    const [r] = await rows(`event = 'review_reply' AND subject_ref = $1`, [rv.id]);
    expect(r).toMatchObject({ audience: "customer", recipient: "lata-v2@example.com", status: "pending" });
    expect(r.payload).toMatchObject({ rating: 4, review_text: "Comfy", reply_message: "Thank you!" });
  });

  // ---------------------------------------------------------------- rate limit

  it("throttles customer emails per address per hour (case-insensitive), never store copies; admin can release a throttled row", async () => {
    await setSetting("customer_email_hourly_limit", "3");
    for (let i = 0; i < 5; i++) {
      await sb.as(anon, `INSERT INTO enquiries (name, email, subject, message) VALUES ('Spam', $1, 's', 'm')`, [
        i % 2 ? "Victim-V2@Example.com" : "victim-v2@example.com",
      ]);
    }
    const customerRows = await rows(`event = 'enquiry_received' AND audience = 'customer' AND lower(recipient) = 'victim-v2@example.com'`);
    expect(customerRows.map((r) => r.status)).toEqual(["pending", "pending", "pending", "skipped", "skipped"]);
    expect(customerRows.slice(3).every((r) => r.skip_reason === "throttled")).toBe(true);
    const storeRows = await rows(`event = 'enquiry_received' AND audience = 'store' AND payload->>'customer_email' ILIKE 'victim-v2@example.com'`);
    expect(storeRows).toHaveLength(5);
    expect(storeRows.every((r) => r.status === "pending")).toBe(true);

    const throttled = customerRows[3];
    const [res] = await sb.as<{ r: { status: string } }>(admin, `SELECT admin_retry_notification($1) AS r`, [throttled.id]);
    expect(res.r.status).toBe("pending");
    const [after] = await rows(`id = $1`, [throttled.id]);
    expect(after).toMatchObject({ status: "pending", skip_reason: null });

    await setSetting("customer_email_hourly_limit", "10");
  });

  it("admin_retry_notification refuses rows that can never be sent (no or invalid address)", async () => {
    const [noRecipient] = await rows(`status = 'skipped' AND skip_reason = 'no_recipient'`);
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_retry_notification($1)`, [noRecipient.id]))).toMatch(/invalid_transition:skipped->pending/);
    const [invalid] = await rows(`status = 'skipped' AND skip_reason = 'invalid_recipient'`);
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_retry_notification($1)`, [invalid.id]))).toMatch(/invalid_transition/);
    expect(await rpcErrorOf(sb.as(customer, `SELECT admin_retry_notification($1)`, [invalid.id]))).toMatch(/not_authorized/);
  });

  // ---------------------------------------------------------------- delivery state machine

  const freshPendingRow = async () => {
    const id = await placeOrder(customer, `state-${++phoneSeq}@example.com`);
    const [r] = await rows(`event = 'order_placed' AND subject_ref = $1 AND audience = 'customer'`, [id]);
    // Isolate this row from every other pending row so claims below only ever see it.
    await sb.db.query(`UPDATE notification_outbox SET status = 'sent' WHERE status IN ('pending', 'sending') AND id <> $1`, [r.id]);
    return r.id;
  };
  const claim = async () => (await sb.db.query<OutboxRow>(`SELECT * FROM claim_notifications(50)`)).rows;

  it("backoff: 1 initial attempt + 5 retries after 1, 5, 15, 60, 240 minutes; failed after the 6th failure", async () => {
    const id = await freshPendingRow();
    const waits = [1, 5, 15, 60, 240];
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect((await claim()).find((r) => r.id === id)).toMatchObject({ status: "sending", attempts: attempt });
      await sb.db.query(`SELECT complete_notification($1, false, 'temporary failure')`, [id]);
      const { rows: [a] } = await sb.db.query<{ status: string; wait: string }>(
        `SELECT status, extract(epoch FROM (next_attempt_at - now())) / 60 AS wait FROM notification_outbox WHERE id = $1`,
        [id]
      );
      expect(a.status).toBe("pending");
      expect(Number(a.wait)).toBeGreaterThan(waits[attempt - 1] - 0.5);
      expect(Number(a.wait)).toBeLessThan(waits[attempt - 1] + 0.5);
      await sb.db.query(`UPDATE notification_outbox SET next_attempt_at = now() WHERE id = $1`, [id]);
    }
    expect((await claim()).find((r) => r.id === id)).toMatchObject({ attempts: 6 });
    await sb.db.query(`SELECT complete_notification($1, false, 'final failure')`, [id]);
    const [final] = await rows(`id = $1`, [id]);
    expect(final).toMatchObject({ status: "failed", last_error: "final failure", attempts: 6 });
  });

  it("the v1 Edge Function's 4-argument named call still works after 004 (rollout-order safety)", async () => {
    const id = await freshPendingRow();
    await claim();
    await sb.db.query(`SELECT complete_notification(p_id => $1, p_ok => true, p_error => NULL, p_provider_id => 'resend-v1')`, [id]);
    expect((await rows(`id = $1`, [id]))[0]).toMatchObject({ status: "sent", provider_id: "resend-v1" });
  });

  it("a permanent failure is marked failed on the first attempt", async () => {
    const id = await freshPendingRow();
    await claim();
    await sb.db.query(`SELECT complete_notification($1, false, 'resend_error_422', NULL, true)`, [id]);
    expect((await rows(`id = $1`, [id]))[0]).toMatchObject({ status: "failed", attempts: 1, last_error: "resend_error_422" });
  });

  it("a completion for a row that is no longer 'sending' changes nothing (late duplicate)", async () => {
    const id = await freshPendingRow();
    await claim();
    await sb.db.query(`SELECT complete_notification($1, true, NULL, 'resend-1')`, [id]);
    await sb.db.query(`SELECT complete_notification($1, false, 'late failure', NULL, true)`, [id]);
    expect((await rows(`id = $1`, [id]))[0]).toMatchObject({ status: "sent", last_error: null });
  });

  // ---------------------------------------------------------------- settings

  it("admin_set_setting validates the v2 keys", async () => {
    expect(await rpcErrorOf(setSetting("customer_email_hourly_limit", "0"))).toMatch(/invalid_setting:customer_email_hourly_limit/);
    expect(await rpcErrorOf(setSetting("customer_email_hourly_limit", "abc"))).toMatch(/invalid_setting:customer_email_hourly_limit/);
    expect(await rpcErrorOf(setSetting("notification_retention_days", "3"))).toMatch(/invalid_setting:notification_retention_days/);
    expect(await rpcErrorOf(setSetting("store_name", "  "))).toMatch(/invalid_setting:store_name/);
    expect(await rpcErrorOf(setSetting("store_notify_email", "nope"))).toMatch(/invalid_setting:store_notify_email/);
    expect(await rpcErrorOf(setSetting("site_secret", "x"))).toMatch(/^invalid_setting$/);
    await setSetting("notification_retention_days", "30");
    await setSetting("store_name", "Pro Bikers Chennai");
    const { rows: s } = await sb.db.query<{ key: string; value: string }>(
      `SELECT key, value FROM app_settings WHERE key IN ('notification_retention_days', 'store_name') ORDER BY key`
    );
    expect(s).toEqual([
      { key: "notification_retention_days", value: "30" },
      { key: "store_name", value: "Pro Bikers Chennai" },
    ]);
    expect(await rpcErrorOf(sb.as(customer, `SELECT admin_set_setting('store_name', 'x')`))).toMatch(/not_authorized/);
  });

  it("a malformed limit value written by hand can never break the event that fires the trigger", async () => {
    await sb.db.query(`UPDATE app_settings SET value = 'oops' WHERE key = 'customer_email_hourly_limit'`);
    const id = await placeOrder(customer, "robust-v2@example.com");
    expect((await rows(`event = 'order_placed' AND subject_ref = $1 AND audience = 'customer'`, [id]))[0].status).toBe("pending");
    await sb.db.query(`UPDATE app_settings SET value = '10' WHERE key = 'customer_email_hourly_limit'`);
  });

  // ---------------------------------------------------------------- retention

  it("purge_notification_outbox deletes only finished rows older than the retention period", async () => {
    const id = await placeOrder(customer, "purge-v2@example.com");
    const both = await rows(`event = 'order_placed' AND subject_ref = $1`, [id]);
    const [oldSent, oldPending] = both;
    await sb.db.query(`UPDATE notification_outbox SET status = 'sent', created_at = now() - interval '40 days' WHERE id = $1`, [oldSent.id]);
    await sb.db.query(`UPDATE notification_outbox SET status = 'pending', created_at = now() - interval '40 days' WHERE id = $1`, [oldPending.id]);

    expect(await rpcErrorOf(sb.db.query(`SELECT purge_notification_outbox(3)`))).toMatch(/invalid_retention/);
    // Default: app_settings notification_retention_days (set to 30 above).
    const { rows: [p] } = await sb.db.query<{ n: number }>(`SELECT purge_notification_outbox() AS n`);
    expect(p.n).toBeGreaterThanOrEqual(1);
    expect(await rows(`id = $1`, [oldSent.id])).toHaveLength(0);
    expect(await rows(`id = $1`, [oldPending.id])).toHaveLength(1); // unfinished rows are never purged
  });

  it("the outbox and settings stay admin-only to read", async () => {
    expect(await sb.as(anon, `SELECT * FROM notification_outbox LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(customer, `SELECT * FROM notification_outbox LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(customer, `SELECT * FROM app_settings`)).toHaveLength(0);
    expect((await sb.as(admin, `SELECT * FROM app_settings`)).length).toBeGreaterThanOrEqual(4);
  });
});
