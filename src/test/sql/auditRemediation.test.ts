// @vitest-environment node
/**
 * supabase/sql/email-delivery/004_audit_remediation.sql on the complete stack (Phase 2-9 + email-delivery 001-003),
 * the same stack that is live. Covers H1 (sent_mode, test-send review/requeue), H2 (release review gate), M1 (defer),
 * M3 (held rows: retry refusal, admin hold/list/visibility), L1 (attempt-5 cap), L4 (svix id), and that the
 * pre-existing held rows stay untouched.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

const STACK = [
  ["supabase/sql/phase-03/001_order_status.sql", "supabase/sql/phase-03/002_order_rpcs.sql", "supabase/sql/phase-03/003_create_order_v2.sql"],
  ["supabase/sql/phase-04/001_stock_movements.sql", "supabase/sql/phase-04/002_stock_triggers.sql", "supabase/sql/phase-04/003_admin_adjust_stock.sql"],
  ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"],
  ["supabase/sql/phase-07/001_delivery_columns.sql", "supabase/sql/phase-07/002_dispatch_and_status.sql", "supabase/sql/phase-07/003_create_order_v3.sql"],
  ["supabase/sql/phase-05/001_outbox.sql", "supabase/sql/phase-05/002_notification_rpcs.sql", "supabase/sql/phase-05/004_notification_events_v2.sql"],
  ["supabase/sql/phase-08/001_event_registrations.sql", "supabase/sql/phase-08/002_accounting_export.sql"],
  [
    "supabase/sql/phase-09/001_helpers_and_settings.sql",
    "supabase/sql/phase-09/002_notification_relay.sql",
    "supabase/sql/phase-09/004_orders.sql",
    "supabase/sql/phase-09/005_service_requests.sql",
    "supabase/sql/phase-09/006_reviews_and_rls.sql",
    "supabase/sql/phase-09/007_trigger_grants.sql",
    "supabase/sql/phase-09/008_notification_claim.sql",
  ],
  ["supabase/sql/email-delivery/001_delivery_status.sql", "supabase/sql/email-delivery/002_welcome_email.sql"],
];
const HOLD = "supabase/sql/email-delivery/003_outbox_hold.sql";
const FILE = "supabase/sql/email-delivery/004_audit_remediation.sql";

const adminId = "aaaaaaaa-0000-4000-8000-000000000001";
const userId = "aaaaaaaa-0000-4000-8000-000000000002";
const admin: Who = { role: "authenticated", sub: adminId, email: "admin@example.com" };
const customer: Who = { role: "authenticated", sub: userId, email: "cust@example.com" };
const anon: Who = { role: "anon" };
const ORDER_LIVE = "bbbbbbbb-0000-4000-8000-000000000001";
const ORDER_GONE = "bbbbbbbb-0000-4000-8000-0000000000ff";

type Row = { id: string; status: string; attempts: number; sent_mode: string | null; next_attempt_at: string; last_error: string | null };

describe("email-delivery/004_audit_remediation.sql", () => {
  let sb: SupabaseDb;
  const errorOf = async (p: Promise<unknown>) => p.then(() => "no error", (e: Error) => e.message);
  const get = async (key: string) =>
    (await sb.db.query<Row>(`SELECT id, status, attempts, sent_mode, next_attempt_at::text, last_error FROM notification_outbox WHERE dedupe_key = $1`, [key])).rows[0];
  const idOf = async (key: string) => (await get(key)).id;
  const insert = (key: string, status: string, attempts = 1) =>
    sb.admin(`INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, attempts)
              VALUES ('order_placed', 'c@example.com', 'customer', '{}', '${key}', '${status}', ${attempts})`);
  // The columns that existed before 004 (004 only ADDS sent_mode), so "untouched" compares like with like.
  const HIST = `SELECT id, event, recipient, audience, subject_ref, payload, dedupe_key, status, attempts, next_attempt_at,
                       last_error, provider_id, created_at, sent_at, skip_reason, delivery_status, delivery_detail, delivery_updated_at
                FROM notification_outbox WHERE dedupe_key LIKE 'hist-%' ORDER BY dedupe_key`;
  let heldBefore: unknown[];

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    for (const files of STACK) await sb.admin(files.map(readSql).join("\n;\n"));
    await sb.admin(`
      INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${adminId}', 'admin@example.com', now()), ('${userId}', 'cust@example.com', now());
      INSERT INTO user_roles (user_id, role) VALUES ('${adminId}', 'admin');
      INSERT INTO orders (id, customer_name, customer_email, customer_phone, delivery_address, items, total_amount, payment_method, order_status)
      VALUES ('${ORDER_LIVE}', 'C', 'c@example.com', '0', 'a', '[]', 1, 'cod', 'placed');
      -- Historical rows exactly like live: stuck 'sending', expired lease, 4 days old; one about a deleted order.
      INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status, attempts, next_attempt_at, created_at)
      VALUES ('order_placed', 'h1@example.com', 'customer', '${ORDER_GONE}', '{}', 'hist-gone', 'sending', 1, now() - interval '1 day', now() - interval '4 days'),
             ('order_placed', 'h2@example.com', 'customer', '${ORDER_LIVE}', '{}', 'hist-live', 'sending', 1, now() - interval '1 day', now() - interval '4 days');
      -- Sent before 004: one in test mode today (backfilled), one from an earlier era (left NULL).
      INSERT INTO notification_outbox (event, recipient, audience, payload, dedupe_key, status, sent_at)
      VALUES ('order_placed', 'c@example.com', 'customer', '{}', 'sent-today', 'sent', now()),
             ('order_placed', 'c@example.com', 'customer', '{}', 'sent-old', 'sent', timestamptz '2026-11-01 00:00:00+00');
    `);
    await sb.admin(readSql(HOLD));
    heldBefore = (await sb.db.query(HIST)).rows;
    await sb.admin(readSql(FILE));
    await sb.admin(readSql(FILE)); // idempotent
  }, 240_000);

  it("leaves exactly one complete_notification, the 6-argument version", async () => {
    const { rows } = await sb.db.query<{ sig: string }>(
      `SELECT p.oid::regprocedure::text AS sig FROM pg_proc p WHERE p.proname = 'complete_notification'`);
    expect(rows.map((r) => r.sig)).toEqual(["complete_notification(uuid,boolean,text,text,boolean,text)"]);
  });

  it("backfills sent_mode='test' only for rows sent since test mode went live", async () => {
    expect((await get("sent-today")).sent_mode).toBe("test");
    expect((await get("sent-old")).sent_mode).toBeNull();
  });

  it("H1: complete_notification records the mode, and rejects an unknown one", async () => {
    await insert("c-test", "sending");
    await insert("c-prod", "sending");
    await sb.admin(`SELECT complete_notification('${await idOf("c-test")}', true, NULL, 'p1', false, 'test')`);
    await sb.admin(`SELECT complete_notification('${await idOf("c-prod")}', true, NULL, 'p2', false, 'production')`);
    expect((await get("c-test")).sent_mode).toBe("test");
    expect((await get("c-prod")).sent_mode).toBe("production");
    expect(await errorOf(sb.admin(`SELECT complete_notification(gen_random_uuid(), true, NULL, NULL, false, 'live')`))).toMatch(/invalid_mode/);
  });

  it("an old 5-argument named call (previous function build) still works", async () => {
    await insert("c-old", "sending");
    await sb.admin(`SELECT complete_notification(p_id => '${await idOf("c-old")}', p_ok => true, p_error => NULL, p_provider_id => 'p3', p_permanent => false)`);
    expect(await get("c-old")).toMatchObject({ status: "sent", sent_mode: null });
  });

  it("L1: attempt 5 failing is final; attempt 4 waits 60 minutes", async () => {
    await insert("a5", "sending", 5);
    await insert("a4", "sending", 4);
    await sb.admin(`SELECT complete_notification('${await idOf("a5")}', false, 'x')`);
    await sb.admin(`SELECT complete_notification('${await idOf("a4")}', false, 'x')`);
    expect((await get("a5")).status).toBe("failed");
    const a4 = await get("a4");
    expect(a4.status).toBe("pending");
    const { rows } = await sb.db.query<{ mins: number }>(
      `SELECT round(extract(epoch FROM next_attempt_at - now()) / 60) AS mins FROM notification_outbox WHERE dedupe_key = 'a4'`);
    expect(Number(rows[0].mins)).toBe(60);
  });

  it("M1: defer_notifications refunds the attempt, delays the row and ignores rows not in flight", async () => {
    await insert("d1", "sending", 3);
    await insert("d2", "failed");
    const ids = [await idOf("d1"), await idOf("d2")];
    const { rows } = await sb.db.query<{ n: number }>(`SELECT defer_notifications($1::uuid[], 900, 'resend_error_401') AS n`, [ids]);
    expect(rows[0].n).toBe(1);
    expect(await get("d1")).toMatchObject({ status: "pending", attempts: 2, last_error: "resend_error_401" });
    expect((await get("d2")).status).toBe("failed");
  });

  it("the historical held rows are untouched by applying 004 and are still never claimed", async () => {
    expect((await sb.db.query(HIST)).rows).toEqual(heldBefore);
    const { rows } = await sb.db.query<{ dedupe_key: string }>(`SELECT dedupe_key FROM claim_notifications(50)`);
    expect(rows.map((r) => r.dedupe_key).filter((k) => k.startsWith("hist-"))).toEqual([]);
  });

  it("M3: admins see the hold list; customers and anon see nothing", async () => {
    expect((await sb.as(admin, `SELECT outbox_id FROM notification_outbox_hold`)).length).toBe(2);
    expect(await sb.as(customer, `SELECT outbox_id FROM notification_outbox_hold`)).toEqual([]);
    expect(await errorOf(sb.as(anon, `SELECT outbox_id FROM notification_outbox_hold`))).toMatch(/permission denied/);
  });

  it("M3: admin_list_held_notifications gives the review facts, masked; non-admins are refused", async () => {
    const rows = await sb.as<{ recipient_masked: string; review: { stale_reasons: string[]; order_exists: boolean; order_status_now: string | null } }>(
      admin, `SELECT * FROM admin_list_held_notifications()`);
    expect(rows).toHaveLength(2);
    const gone = rows.find((r) => r.recipient_masked === "h***@example.com" && !r.review.order_exists)!;
    expect(gone.review.stale_reasons).toEqual(["older_than_72h", "order_missing"]);
    const live = rows.find((r) => r.review.order_exists)!;
    expect(live.review).toMatchObject({ order_status_now: "placed", stale_reasons: ["older_than_72h"] });
    expect(await errorOf(sb.as(customer, `SELECT * FROM admin_list_held_notifications()`))).toMatch(/not_authorized/);
  });

  it("M3: admin retry refuses a held row instead of reporting a false success", async () => {
    await insert("r-held", "failed");
    const id = await idOf("r-held");
    await sb.as(admin, `SELECT admin_hold_notification($1, 'checking order first')`, [id]);
    expect(await errorOf(sb.as(admin, `SELECT admin_retry_notification($1)`, [id]))).toMatch(/notification_held/);
    expect((await get("r-held")).status).toBe("failed");
    const log = (await sb.db.query<{ action: string; actor: string }>(`SELECT action, actor FROM notification_admin_log WHERE outbox_id = $1`, [id])).rows;
    expect(log).toEqual([{ action: "hold", actor: adminId }]);
  });

  it("M3: admin_hold_notification validates its input and its caller", async () => {
    await insert("h-sent", "sent");
    expect(await errorOf(sb.as(admin, `SELECT admin_hold_notification($1, 'x')`, [await idOf("h-sent")]))).toMatch(/invalid_transition/);
    expect(await errorOf(sb.as(admin, `SELECT admin_hold_notification($1, '  ')`, [await idOf("a5")]))).toMatch(/reason_required/);
    expect(await errorOf(sb.as(customer, `SELECT admin_hold_notification($1, 'x')`, [await idOf("a5")]))).toMatch(/not_authorized/);
  });

  it("H2: release is not callable by any client role", async () => {
    for (const who of [anon, customer, admin]) {
      expect(await errorOf(sb.as(who, `SELECT release_notification_hold(gen_random_uuid(), 'placed', 'x', true)`))).toMatch(/permission denied/);
    }
  });

  it("H2: release requires a note, the correct current order state, and acknowledgement of staleness", async () => {
    const gone = await idOf("hist-gone");
    const live = await idOf("hist-live");
    expect(await errorOf(sb.admin(`SELECT release_notification_hold('${live}', 'placed', '', true)`))).toMatch(/review_note_required/);
    expect(await errorOf(sb.admin(`SELECT release_notification_hold('${live}', 'shipped', 'looked', true)`))).toMatch(/order_review_mismatch/);
    expect(await errorOf(sb.admin(`SELECT release_notification_hold('${gone}', 'placed', 'looked', true)`))).toMatch(/order_review_mismatch/);
    expect(await errorOf(sb.admin(`SELECT release_notification_hold('${live}', 'placed', 'looked')`))).toMatch(/stale_notification:older_than_72h/);
    // Nothing above changed the rows.
    expect((await sb.db.query(HIST)).rows).toEqual(heldBefore);
  });

  it("H2: a fully reviewed release hands the row back to the queue and is logged", async () => {
    const live = await idOf("hist-live");
    await sb.admin(`SELECT release_notification_hold('${live}', 'placed', 'owner reviewed: order still placed', true)`);
    expect(await get("hist-live")).toMatchObject({ status: "pending", attempts: 1 });
    const log = (await sb.db.query<{ action: string; note: string }>(`SELECT action, note FROM notification_admin_log WHERE outbox_id = $1`, [live])).rows;
    expect(log).toEqual([{ action: "release", note: "owner reviewed: order still placed" }]);
    expect((await sb.db.query(`SELECT 1 FROM notification_outbox_hold WHERE outbox_id = $1`, [live])).rows).toEqual([]);
  });

  it("H1: the pre-production report lists customer rows that only reached the test inbox, masked", async () => {
    const rows = await sb.as<{ recipient_masked: string; is_synthetic_test: boolean }>(admin, `SELECT * FROM admin_test_mode_customer_sends()`);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every((r) => r.recipient_masked.includes("***@"))).toBe(true);
    expect(await errorOf(sb.as(customer, `SELECT * FROM admin_test_mode_customer_sends()`))).toMatch(/not_authorized/);
    expect(await errorOf(sb.as(anon, `SELECT * FROM admin_test_mode_customer_sends()`))).toMatch(/permission denied/);
  });

  it("H1: requeue_test_mode_send is service-role only, needs explicit confirmation, and resets delivery fields", async () => {
    const id = await idOf("c-test");
    expect(await errorOf(sb.as(admin, `SELECT requeue_test_mode_send($1, 'x', true)`, [id]))).toMatch(/permission denied/);
    expect(await errorOf(sb.admin(`SELECT requeue_test_mode_send('${id}', 'x', false)`))).toMatch(/production_mode_not_confirmed/);
    expect(await errorOf(sb.admin(`SELECT requeue_test_mode_send('${await idOf("c-prod")}', 'x', true)`))).toMatch(/not_a_test_mode_customer_send/);
    await sb.admin(`SELECT requeue_test_mode_send('${id}', 'customer never got it', true)`);
    expect(await get("c-test")).toMatchObject({ status: "pending", attempts: 0, sent_mode: null, last_error: "requeued_after_test_mode" });
  });

  it("L4: record_email_event rejects oversized or malformed svix ids", async () => {
    expect(await errorOf(sb.admin(`SELECT record_email_event('${"m".repeat(101)}', 'p', 'sent')`))).toMatch(/invalid_event/);
    expect(await errorOf(sb.admin(`SELECT record_email_event('msg 1', 'p', 'sent')`))).toMatch(/invalid_event/);
    await sb.admin(`SELECT record_email_event('msg_ok-1', 'p1', 'delivered')`);
  });

  it("service-role functions are closed to every client role", async () => {
    for (const who of [anon, customer, admin]) {
      expect(await errorOf(sb.as(who, `SELECT defer_notifications('{}'::uuid[], 1, 'x')`))).toMatch(/permission denied/);
      expect(await errorOf(sb.as(who, `SELECT complete_notification(gen_random_uuid(), true)`))).toMatch(/permission denied/);
      expect(await errorOf(sb.as(who, `SELECT _notification_release_review(gen_random_uuid())`))).toMatch(/permission denied/);
    }
  });
});
