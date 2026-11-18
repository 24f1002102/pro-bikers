// @vitest-environment node
/**
 * Proves docs/orchestration/phase-05-contract.md against PGlite, a real (if embedded)
 * Postgres engine, never a live or staging Supabase project. Applies Phase 2, then Phases
 * 3+4+6+7 (as src/test/sql/combined.test.ts does), then Phase 5's 001 -> 002 as one script,
 * then re-applies everything a second time to prove idempotency.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

const COMBINED_PHASE_SCRIPTS = [
  ["supabase/sql/phase-03/001_order_status.sql", "supabase/sql/phase-03/002_order_rpcs.sql", "supabase/sql/phase-03/003_create_order_v2.sql"],
  ["supabase/sql/phase-04/001_stock_movements.sql", "supabase/sql/phase-04/002_stock_triggers.sql", "supabase/sql/phase-04/003_admin_adjust_stock.sql"],
  ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"],
  ["supabase/sql/phase-07/001_delivery_columns.sql", "supabase/sql/phase-07/002_dispatch_and_status.sql", "supabase/sql/phase-07/003_create_order_v3.sql"],
];

const PHASE_05_FILES = ["supabase/sql/phase-05/001_outbox.sql", "supabase/sql/phase-05/002_notification_rpcs.sql"];

async function applyEverything(sb: SupabaseDb) {
  for (const files of COMBINED_PHASE_SCRIPTS) await sb.admin(files.map(readSql).join("\n;\n"));
  await sb.admin(PHASE_05_FILES.map(readSql).join("\n;\n"));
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

async function insertAuthUser(sb: SupabaseDb, id: string, email: string) {
  await sb.db.query(
    `INSERT INTO auth.users (
       instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
       created_at, updated_at, confirmation_token, recovery_token,
       email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, is_super_admin
     ) VALUES (
       '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, 'x', now(),
       now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false
     ) ON CONFLICT (id) DO NOTHING`,
    [id, email]
  );
}

async function grantAdmin(sb: SupabaseDb, userId: string) {
  await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [userId]);
}

/** A weekday (Mon-Fri) at least `minDays` from the database's current date, as "YYYY-MM-DD". */
async function weekdayAtLeast(sb: SupabaseDb, minDays: number): Promise<string> {
  const r = await sb.db.query<{ d: string }>(
    `SELECT (current_date + i)::text AS d FROM generate_series($1, $1 + 20) i WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`,
    [minDays]
  );
  return r.rows[0].d;
}

async function outboxRows(sb: SupabaseDb, event: string, subjectRef: string) {
  const r = await sb.db.query<Record<string, unknown>>(
    `SELECT * FROM notification_outbox WHERE event = $1 AND subject_ref = $2 ORDER BY audience`,
    [event, subjectRef]
  );
  return r.rows;
}

async function setStoreNotifyEmail(sb: SupabaseDb, admin: Who, email: string) {
  await sb.as(admin, `SELECT admin_set_setting('store_notify_email', $1)`, [email]);
}

describe("Phase 5 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  let admin: Who;
  let customer: Who;
  let other: Who;
  const anon: Who = { role: "anon" };
  const PRODUCT = "d0000000-0000-4000-8000-0000000000e1";

  const adminId = "d0000000-0000-4000-8000-00000000000a";
  const customerId = "d0000000-0000-4000-8000-00000000000c";
  const otherId = "d0000000-0000-4000-8000-00000000000d";

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyEverything(sb);
    await applyEverything(sb); // idempotency of the whole stack, applied twice

    await insertAuthUser(sb, adminId, "phase05-admin@example.com");
    await insertAuthUser(sb, customerId, "phase05-customer@example.com");
    await insertAuthUser(sb, otherId, "phase05-other@example.com");
    await grantAdmin(sb, adminId);

    admin = { role: "authenticated", sub: adminId, email: "phase05-admin@example.com" };
    customer = { role: "authenticated", sub: customerId, email: "phase05-customer@example.com" };
    other = { role: "authenticated", sub: otherId, email: "phase05-other@example.com" };

    await sb.admin(`
      INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, is_active)
      VALUES ('${PRODUCT}', 'Notification Jersey', 'TestBrand', 'apparel', 'apparel', 1000, 50, 'In Stock', true);
    `);
    // store_notify_email starts empty (the seeded default) - reset explicitly so test order is irrelevant.
    await setStoreNotifyEmail(sb, admin, "");
  }, 180_000);

  const placeOrder = async (phone: string, email: string | null, who: Who = customer) => {
    const [row] = await sb.as<{ r: { order_id: string } }>(who,
      `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`,
      [JSON.stringify([{ product_id: PRODUCT, quantity: 1 }]),
       JSON.stringify({ name: "Notify Customer", phone, address: "1 Notify Street, Chennai 600001", email: email ?? undefined })]);
    return row.r.order_id;
  };

  const bookService = async (phone: string, email: string | null, date: string) => {
    const [row] = await sb.as<{ r: { id: string } }>(customer, `SELECT create_service_request($1::jsonb, gen_random_uuid()) AS r`, [
      JSON.stringify({
        customer_name: "Notify Customer", customer_email: email, customer_phone: phone,
        package_id: "hybrid-safety-check", date, slot_id: "slot-1", priority_booking: false, pickup_delivery: false,
        problem_description: "test",
      }),
    ]);
    return row.r.id;
  };

  // ---- order_placed ----

  it("order_placed creates 1 row (customer only) when store_notify_email is empty", async () => {
    const id = await placeOrder("9100000001", "notify-customer-1@example.com");
    const rows = await outboxRows(sb, "order_placed", id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ audience: "customer", recipient: "notify-customer-1@example.com", status: "pending" });
    expect(rows[0].dedupe_key).toBe(`order_placed:${id}:customer`);
    const payload = rows[0].payload as Record<string, unknown>;
    expect(payload).toMatchObject({ store_name: "Pro Bikers", total_amount: 1000 });
    expect(Array.isArray(payload.items)).toBe(true);
  });

  it("order_placed creates 2 rows (customer and store) once store_notify_email is set", async () => {
    await setStoreNotifyEmail(sb, admin, "store@example.com");
    const id = await placeOrder("9100000002", "notify-customer-2@example.com");
    const rows = await outboxRows(sb, "order_placed", id);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.audience).sort()).toEqual(["customer", "store"]);
    const storeRow = rows.find((r) => r.audience === "store")!;
    expect(storeRow).toMatchObject({ recipient: "store@example.com", status: "pending", dedupe_key: `order_placed:${id}:store` });
    await setStoreNotifyEmail(sb, admin, ""); // reset for later tests
  });

  it("a NULL/empty customer email gives a 'skipped' order_placed row with a NULL recipient", async () => {
    // Placed as a guest (anon): create_order() falls back to the signed-in session's own email when the
    // customer omits one, so a genuinely NULL email only happens for a guest checkout.
    const id = await placeOrder("9100000003", null, anon);
    const rows = await outboxRows(sb, "order_placed", id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ audience: "customer", recipient: null, status: "skipped" });
  });

  // ---- order_status ----

  it("each notifying order status change creates exactly one order_status row, and 'packed' (not in the notify list) creates none", async () => {
    const id = await placeOrder("9100000004", "notify-customer-4@example.com");
    await sb.as(admin, `SELECT admin_set_order_status($1, 'confirmed', 'test')`, [id]);
    await sb.as(admin, `SELECT admin_set_order_status($1, 'packed', 'test')`, [id]);

    const rows = await outboxRows(sb, "order_status", id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ audience: "customer", status: "pending" });
    const payload = rows[0].payload as Record<string, unknown>;
    expect(payload.new_status).toBe("confirmed");

    // admin_set_dispatch writes its own order_status_history row with from_value = to_value
    // (no real status change) and must not create a second order_status notification.
    await sb.as(admin, `SELECT admin_set_dispatch($1, $2::jsonb)`,
      [id, JSON.stringify({ method: "courier", courier_name: "Test Courier", tracking_number: "AWB999" })]);
    expect(await outboxRows(sb, "order_status", id)).toHaveLength(1);

    await sb.as(admin, `SELECT admin_set_order_status($1, 'shipped', 'test')`, [id]);
    const afterShip = await outboxRows(sb, "order_status", id);
    expect(afterShip).toHaveLength(2);
    expect((afterShip[1].payload as Record<string, unknown>).new_status).toBe("shipped");
  });

  it("a duplicate trigger fire is deduplicated (ON CONFLICT (dedupe_key) DO NOTHING)", async () => {
    const id = await placeOrder("9100000005", "notify-customer-5@example.com");
    const history = await sb.db.query<{ id: string }>(
      `SELECT id FROM order_status_history WHERE order_id = $1 AND from_value IS NULL AND to_value = 'placed'`,
      [id]
    );
    const historyId = history.rows[0].id;
    // Re-insert the exact same logical event by hand: same order, same history row content, forcing the
    // trigger to fire again with an identical dedupe_key.
    await sb.db.query(
      `INSERT INTO order_status_history (id, order_id, kind, from_value, to_value, actor_role, note)
       SELECT gen_random_uuid(), order_id, kind, from_value, to_value, actor_role, note
       FROM order_status_history WHERE id = $1`,
      [historyId]
    );
    expect(await outboxRows(sb, "order_placed", id)).toHaveLength(1);
  });

  it("a backfilled history row (actor_role 'system', note starting with 'backfill') creates nothing", async () => {
    const id = await placeOrder("9100000006", "notify-customer-6@example.com");
    await sb.db.query(
      `INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, note)
       VALUES ($1, 'status', 'confirmed', 'shipped', 'system', 'backfill: synthetic test row')`,
      [id]
    );
    expect(await outboxRows(sb, "order_status", id)).toHaveLength(0);
  });

  // ---- service_booked, estimate_ready, service_status, service_rescheduled ----

  it("service_booked, estimate_ready, service_status and service_rescheduled all create the right rows", async () => {
    await setStoreNotifyEmail(sb, admin, "store2@example.com");
    const bookDate = await weekdayAtLeast(sb, 5);
    const reqId = await bookService("9100000007", "notify-service-customer@example.com", bookDate);

    const booked = await outboxRows(sb, "service_booked", reqId);
    expect(booked).toHaveLength(2);
    expect(booked.map((r) => r.audience).sort()).toEqual(["customer", "store"]);
    await setStoreNotifyEmail(sb, admin, "");

    const estimate = await sb.as<{ r: { estimate_id: string } }>(admin, `SELECT admin_create_estimate($1, $2::jsonb) AS r`, [
      reqId,
      JSON.stringify([{ description: "Brake pads", amount: 500 }]),
    ]);
    const estimateRows = await outboxRows(sb, "estimate_ready", reqId);
    expect(estimateRows).toHaveLength(1);
    expect(estimateRows[0]).toMatchObject({ audience: "customer", status: "pending" });
    expect((estimateRows[0].payload as Record<string, unknown>).total).toBe(500);

    await sb.as(customer, `SELECT customer_decide_estimate($1, 'approve')`, [estimate[0].r.estimate_id]);
    const statusRows = await outboxRows(sb, "service_status", reqId);
    expect(statusRows).toHaveLength(1);
    expect((statusRows[0].payload as Record<string, unknown>).new_status).toBe("in-service");

    // Reschedule is only allowed from 'received'; use a fresh request for it.
    const reqId2 = await bookService("9100000008", "notify-service-customer-2@example.com", bookDate);
    const newDate = await weekdayAtLeast(sb, 10);
    await sb.as(customer, `SELECT customer_reschedule_service($1, $2::date, 'slot-2')`, [reqId2, newDate]);
    const rescheduled = await outboxRows(sb, "service_rescheduled", reqId2);
    expect(rescheduled).toHaveLength(1);
    expect(rescheduled[0]).toMatchObject({ audience: "customer", status: "pending" });
    expect((rescheduled[0].payload as Record<string, unknown>).service_time_slot).toBe("slot-2");
  });

  // ---- claim_notifications / complete_notification (service-role-only) ----

  it("anon and authenticated cannot call claim_notifications or complete_notification (service_role only)", async () => {
    expect(await rpcErrorOf(sb.as(anon, `SELECT claim_notifications(5)`))).toMatch(/permission denied/i);
    expect(await rpcErrorOf(sb.as(customer, `SELECT claim_notifications(5)`))).toMatch(/permission denied/i);
    expect(await rpcErrorOf(sb.as(admin, `SELECT claim_notifications(5)`))).toMatch(/permission denied/i);
    expect(await rpcErrorOf(sb.as(anon, `SELECT complete_notification(gen_random_uuid(), true)`))).toMatch(/permission denied/i);
  });

  it("claim_notifications claims pending rows (as the superuser, simulating service_role) and complete_notification marks them sent", async () => {
    const id = await placeOrder("9100000009", "notify-customer-9@example.com");
    const before = (await outboxRows(sb, "order_placed", id))[0];
    expect(before.status).toBe("pending");

    const claimed = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    const row = claimed.rows.find((r) => r.id === before.id);
    expect(row).toMatchObject({ status: "sending", attempts: 1 });

    // A claimed row is not claimed again immediately.
    const claimedAgain = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    expect(claimedAgain.rows.some((r) => r.id === before.id)).toBe(false);

    await sb.db.query(`SELECT complete_notification($1, true, NULL, 'resend-test-id')`, [before.id]);
    const after = await sb.db.query<Record<string, unknown>>(`SELECT * FROM notification_outbox WHERE id = $1`, [before.id]);
    expect(after.rows[0]).toMatchObject({ status: "sent", provider_id: "resend-test-id" });
    expect(after.rows[0].sent_at).not.toBeNull();
  });

  it("failure backoff runs pending -> ... -> failed after 5 attempts, and a stale 'sending' row is reclaimed", async () => {
    const id = await placeOrder("9100000010", "notify-customer-10@example.com");
    const outboxId = (await outboxRows(sb, "order_placed", id))[0].id as string;

    const backoffMinutes = [1, 5, 15, 60];
    for (let attempt = 1; attempt <= 4; attempt++) {
      const claimed = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
      const row = claimed.rows.find((r) => r.id === outboxId);
      expect(row).toMatchObject({ status: "sending", attempts: attempt });
      await sb.db.query(`SELECT complete_notification($1, false, 'simulated failure')`, [outboxId]);
      const after = await sb.db.query<{ status: string; attempts: number; wait_minutes: string | number }>(
        `SELECT status, attempts, extract(epoch FROM (next_attempt_at - now())) / 60 AS wait_minutes
         FROM notification_outbox WHERE id = $1`,
        [outboxId]
      );
      expect(after.rows[0]).toMatchObject({ status: "pending", attempts: attempt });
      // The backoff schedule (1, 5, 15, 60 minutes - see supabase/sql/phase-05/README.md "Assumptions"):
      // give it a wide tolerance band since this only needs to prove the right bucket was used, not the
      // exact second.
      const waitMinutes = Number(after.rows[0].wait_minutes);
      expect(waitMinutes).toBeGreaterThan(backoffMinutes[attempt - 1] - 0.5);
      expect(waitMinutes).toBeLessThan(backoffMinutes[attempt - 1] + 0.5);
      // Fast-forward: simulate the backoff window having elapsed, so the next loop iteration (or the
      // 5th claim below) can claim it again right away instead of the test actually waiting.
      await sb.db.query(`UPDATE notification_outbox SET next_attempt_at = now() WHERE id = $1`, [outboxId]);
    }

    const fifthClaim = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    expect(fifthClaim.rows.find((r) => r.id === outboxId)).toMatchObject({ status: "sending", attempts: 5 });
    await sb.db.query(`SELECT complete_notification($1, false, 'final failure')`, [outboxId]);
    const final = await sb.db.query<Record<string, unknown>>(`SELECT status, last_error FROM notification_outbox WHERE id = $1`, [outboxId]);
    expect(final.rows[0]).toMatchObject({ status: "failed", last_error: "final failure" });

    // A second claim attempt never picks up a 'failed' row.
    const noClaim = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    expect(noClaim.rows.some((r) => r.id === outboxId)).toBe(false);

    // ---- stale 'sending' row reclaimed ----
    const id2 = await placeOrder("9100000011", "notify-customer-11@example.com");
    const outboxId2 = (await outboxRows(sb, "order_placed", id2))[0].id as string;
    const firstClaim = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    expect(firstClaim.rows.find((r) => r.id === outboxId2)).toMatchObject({ status: "sending", attempts: 1 });
    // The worker "crashed": never called complete_notification. Simulate the 10-minute staleness window elapsing.
    await sb.db.query(`UPDATE notification_outbox SET next_attempt_at = now() - interval '1 second' WHERE id = $1`, [outboxId2]);
    const reclaim = await sb.db.query<Record<string, unknown>>(`SELECT * FROM claim_notifications(50)`);
    expect(reclaim.rows.find((r) => r.id === outboxId2)).toMatchObject({ status: "sending", attempts: 2 });
  });

  // ---- admin_retry_notification ----

  it("admin_retry_notification resets a failed row to pending, and non-admins are rejected", async () => {
    const id = await placeOrder("9100000012", "notify-customer-12@example.com");
    const outboxId = (await outboxRows(sb, "order_placed", id))[0].id as string;
    await sb.db.query(`UPDATE notification_outbox SET status = 'failed', attempts = 5, last_error = 'x' WHERE id = $1`, [outboxId]);

    expect(await rpcErrorOf(sb.as(customer, `SELECT admin_retry_notification($1)`, [outboxId]))).toMatch(/not_authorized/);
    expect(await rpcErrorOf(sb.as(anon, `SELECT admin_retry_notification($1)`, [outboxId]))).toMatch(/not_authorized/);

    const [row] = await sb.as<{ r: { id: string; status: string } }>(admin, `SELECT admin_retry_notification($1) AS r`, [outboxId]);
    expect(asJson(row.r)).toMatchObject({ id: outboxId, status: "pending" });
    const after = await sb.db.query<Record<string, unknown>>(`SELECT status, attempts, last_error FROM notification_outbox WHERE id = $1`, [outboxId]);
    expect(after.rows[0]).toMatchObject({ status: "pending", attempts: 0, last_error: null });

    // Retrying something that is not 'failed' is rejected.
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_retry_notification($1)`, [outboxId]))).toMatch(/invalid_transition:pending->pending/);
  });

  it("admin_retry_notification on a missing row raises notification_not_found", async () => {
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_retry_notification(gen_random_uuid())`))).toMatch(/notification_not_found/);
  });

  // ---- admin_set_setting ----

  it("admin_set_setting whitelists keys and validates store_notify_email, and non-admins are rejected", async () => {
    expect(await rpcErrorOf(sb.as(customer, `SELECT admin_set_setting('store_name', 'x')`))).toMatch(/not_authorized/);
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_set_setting('not_a_key', 'x')`))).toMatch(/^invalid_setting$/);
    expect(await rpcErrorOf(sb.as(admin, `SELECT admin_set_setting('store_notify_email', 'not-an-email')`))).toMatch(
      /invalid_setting:store_notify_email/
    );

    await sb.as(admin, `SELECT admin_set_setting('store_notify_email', 'ok@example.com')`);
    const row = await sb.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'store_notify_email'`);
    expect(row.rows[0].value).toBe("ok@example.com");

    // Empty string is explicitly allowed (it means "no store notifications").
    await sb.as(admin, `SELECT admin_set_setting('store_notify_email', '')`);
    const cleared = await sb.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'store_notify_email'`);
    expect(cleared.rows[0].value).toBe("");
  });

  // ---- RLS: outbox and settings are admin-only to read ----

  it("anon and a non-admin customer cannot read notification_outbox or app_settings", async () => {
    expect(await sb.as(anon, `SELECT * FROM notification_outbox LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(customer, `SELECT * FROM notification_outbox LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(other, `SELECT * FROM notification_outbox LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(anon, `SELECT * FROM app_settings LIMIT 1`)).toHaveLength(0);
    expect(await sb.as(customer, `SELECT * FROM app_settings LIMIT 1`)).toHaveLength(0);

    const adminRows = await sb.as(admin, `SELECT * FROM notification_outbox LIMIT 1`);
    expect(adminRows.length).toBeGreaterThan(0);
    const adminSettings = await sb.as(admin, `SELECT * FROM app_settings`);
    expect(adminSettings.length).toBeGreaterThanOrEqual(2);
  });

  it("customers only ever see their own history rows (order_status_history / service_status_history RLS is unchanged by Phase 5)", async () => {
    const id = await placeOrder("9100000013", "notify-customer-13@example.com");
    const own = await sb.as(customer, `SELECT * FROM order_status_history WHERE order_id = $1`, [id]);
    expect(own.length).toBeGreaterThan(0);
    const notOwn = await sb.as(other, `SELECT * FROM order_status_history WHERE order_id = $1`, [id]);
    expect(notOwn).toHaveLength(0);
  });
});

describe("ORCH integration: app_settings has no direct client write path", () => {
  it("an admin's direct UPDATE changes nothing; admin_set_setting is the only writer", async () => {
    const sb = await createSupabaseDb(PHASE_02);
    const scripts = [
      ["phase-03/001_order_status.sql", "phase-03/002_order_rpcs.sql", "phase-03/003_create_order_v2.sql"],
      ["phase-04/001_stock_movements.sql", "phase-04/002_stock_triggers.sql", "phase-04/003_admin_adjust_stock.sql"],
      ["phase-06/001_service_status.sql", "phase-06/002_service_rpcs.sql"],
      ["phase-07/001_delivery_columns.sql", "phase-07/002_dispatch_and_status.sql", "phase-07/003_create_order_v3.sql"],
      ["phase-05/001_outbox.sql", "phase-05/002_notification_rpcs.sql"],
    ];
    for (const s of scripts) await sb.admin(s.map((f) => readSql(`supabase/sql/${f}`)).join("\n;\n"));
    const admin = { role: "authenticated" as const, sub: "d0000000-0000-4000-8000-00000000000a", email: "settings-admin@example.com" };
    await sb.admin(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${admin.sub}', '${admin.email}', now());
                    INSERT INTO user_roles (user_id, role) VALUES ('${admin.sub}', 'admin');`);
    const updated = await sb.as(admin, `UPDATE app_settings SET value = 'not-an-email' WHERE key = 'store_notify_email' RETURNING key`);
    expect(updated).toEqual([]);
    await sb.as(admin, `SELECT admin_set_setting('store_notify_email', 'orders@example.com')`);
    const { rows } = await sb.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'store_notify_email'`);
    expect(rows[0].value).toBe("orders@example.com");
  }, 120_000);
});
