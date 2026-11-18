// @vitest-environment node
/**
 * Proves Slice C's SQL (docs/orchestration/phase-08-contract.md, "Slice C" items 1 and 2):
 *   - event_registrations + register_for_event / cancel_event_registration / admin_event_registrations;
 *   - admin_accounting_export(p_from, p_to).
 *
 * Apply order (see supabase/sql/phase-08/README.md "Apply order"):
 * Phase 2 -> Phase 3 (001->003) -> Phase 6 (001->002) -> Phase 7 (001->003) -> Phase 8 (001->002),
 * each phase's own files applied together as one script, exactly like phase07.test.ts does for
 * Phase 7. The whole stack is then re-applied a second time to prove idempotency.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, PHASE_03, type SupabaseDb, type Who } from "./supabaseDb";

const PHASE_06_FILES = ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"];
const PHASE_07_FILES = [
  "supabase/sql/phase-07/001_delivery_columns.sql",
  "supabase/sql/phase-07/002_dispatch_and_status.sql",
  "supabase/sql/phase-07/003_create_order_v3.sql",
];
const PHASE_08_FILES = ["supabase/sql/phase-08/001_event_registrations.sql", "supabase/sql/phase-08/002_accounting_export.sql"];

async function applyFullStack(sb: SupabaseDb) {
  await sb.admin(PHASE_03.map(readSql).join("\n"));
  await sb.admin(PHASE_06_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_07_FILES.map(readSql).join("\n"));
  await sb.admin(PHASE_08_FILES.map(readSql).join("\n"));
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
  await sb.db.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT (user_id) DO NOTHING`, [
    userId,
  ]);
}

async function insertProfile(sb: SupabaseDb, id: string, email: string, fullName: string) {
  await sb.db.query(
    `INSERT INTO profiles (id, email, full_name) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`,
    [id, email, fullName]
  );
}

async function insertEvent(sb: SupabaseDb, overrides: { id?: string; name?: string } = {}): Promise<string> {
  const id = overrides.id ?? randomUUID();
  await sb.db.query(
    `INSERT INTO community_events (id, name, description, banner_image, faqs, register_details, rules)
     VALUES ($1, $2, 'A test ride', 'banner.jpg', 'faqs', 'register here', 'wear a helmet')`,
    [id, overrides.name ?? "Phase 8 Test Ride"]
  );
  return id;
}

async function insertProduct(sb: SupabaseDb, price: number, stockQuantity = 50): Promise<string> {
  const id = randomUUID();
  await sb.db.query(
    `INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active)
     VALUES ($1, 'Phase08 Test Product', 'TestBrand', 'bike', 'bike', $2, $3, 'In Stock', '{}'::jsonb, true)`,
    [id, price, stockQuantity]
  );
  return id;
}

async function kolkataToday(sb: SupabaseDb): Promise<string> {
  const { rows } = await sb.db.query<{ d: string }>(`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS d`);
  return rows[0].d;
}

async function deliverOrderViaPickup(sb: SupabaseDb, admin: Who, orderId: string) {
  await sb.as(admin, `SELECT admin_set_order_status($1::uuid, 'confirmed', null)`, [orderId]);
  await sb.as(admin, `SELECT admin_set_order_status($1::uuid, 'packed', null)`, [orderId]);
  await sb.as(admin, `SELECT admin_set_dispatch($1::uuid, $2::jsonb)`, [orderId, JSON.stringify({ method: "pickup" })]);
  await sb.as(admin, `SELECT admin_set_order_status($1::uuid, 'ready_for_pickup', null)`, [orderId]);
  await sb.as(admin, `SELECT admin_set_order_status($1::uuid, 'delivered', null)`, [orderId]);
}

describe("Phase 8 SQL (Slice C) on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  const ADMIN: Who = { role: "authenticated", sub: "a0000000-0000-4000-8000-00000000a001", email: "admin08@example.com" };
  const CUSTOMER_A: Who = { role: "authenticated", sub: "a0000000-0000-4000-8000-00000000a002", email: "customerA08@example.com" };
  const CUSTOMER_B: Who = { role: "authenticated", sub: "a0000000-0000-4000-8000-00000000a003", email: "customerB08@example.com" };
  const ANON: Who = { role: "anon" };
  let eventId: string;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
    await applyFullStack(sb);
    await applyFullStack(sb); // idempotency of the whole stack

    await insertAuthUser(sb, ADMIN.sub!, ADMIN.email!);
    await insertAuthUser(sb, CUSTOMER_A.sub!, CUSTOMER_A.email!);
    await insertAuthUser(sb, CUSTOMER_B.sub!, CUSTOMER_B.email!);
    await grantAdmin(sb, ADMIN.sub!);
    await insertProfile(sb, CUSTOMER_A.sub!, CUSTOMER_A.email!, "Customer A");
    eventId = await insertEvent(sb);
  }, 180_000);

  describe("event_registrations + RPCs", () => {
    it("anon is refused on register_for_event and cancel_event_registration", async () => {
      expect(await rpcErrorOf(sb.as(ANON, `SELECT register_for_event($1::uuid)`, [eventId]))).toMatch(/not_authenticated/);
      expect(await rpcErrorOf(sb.as(ANON, `SELECT cancel_event_registration($1::uuid)`, [eventId]))).toMatch(/not_authenticated/);
    });

    it("register_for_event rejects an unknown event", async () => {
      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT register_for_event($1::uuid)`, [randomUUID()]))).toMatch(/event_not_found/);
    });

    it("register_for_event is idempotent (no duplicate row, always lands on 'registered')", async () => {
      const [r1] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT register_for_event($1::uuid) AS r`, [eventId]);
      expect(asJson(r1.r)).toEqual({ event_id: eventId, status: "registered" });

      const [r2] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT register_for_event($1::uuid) AS r`, [eventId]);
      expect(asJson(r2.r)).toEqual({ event_id: eventId, status: "registered" });

      const { rows } = await sb.db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM event_registrations WHERE event_id = $1 AND user_id = $2`,
        [eventId, CUSTOMER_A.sub]
      );
      expect(rows[0].n).toBe(1);
    });

    it("cancel_event_registration requires an existing (registered) registration", async () => {
      expect(await rpcErrorOf(sb.as(CUSTOMER_B, `SELECT cancel_event_registration($1::uuid)`, [eventId]))).toMatch(
        /registration_not_found/
      );
    });

    it("cancel then re-register round-trips status correctly", async () => {
      const [cancelled] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT cancel_event_registration($1::uuid) AS r`, [eventId]);
      expect(asJson(cancelled.r)).toEqual({ event_id: eventId, status: "cancelled" });

      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT cancel_event_registration($1::uuid)`, [eventId]))).toMatch(
        /registration_not_found/
      );

      const [reregistered] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT register_for_event($1::uuid) AS r`, [eventId]);
      expect(asJson(reregistered.r)).toEqual({ event_id: eventId, status: "registered" });
    });

    it("RLS: a customer sees only their own registration row; admin sees all", async () => {
      await sb.as(CUSTOMER_B, `SELECT register_for_event($1::uuid)`, [eventId]);

      const asA = await sb.as<{ user_id: string }>(CUSTOMER_A, `SELECT user_id FROM event_registrations WHERE event_id = $1`, [eventId]);
      expect(asA.every((r) => r.user_id === CUSTOMER_A.sub)).toBe(true);
      expect(asA.length).toBeGreaterThan(0);

      const asAdmin = await sb.as<{ user_id: string }>(ADMIN, `SELECT user_id FROM event_registrations WHERE event_id = $1`, [eventId]);
      const userIds = asAdmin.map((r) => r.user_id).sort();
      expect(userIds).toEqual([CUSTOMER_A.sub, CUSTOMER_B.sub].sort());
    });

    it("admin_event_registrations is admin-only and joins profiles for name/email", async () => {
      expect(await rpcErrorOf(sb.as(ANON, `SELECT * FROM admin_event_registrations($1::uuid)`, [eventId]))).toMatch(
        /not_authorized/
      );
      expect(await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT * FROM admin_event_registrations($1::uuid)`, [eventId]))).toMatch(
        /not_authorized/
      );

      const rows = await sb.as<{ user_id: string; full_name: string | null; email: string | null; status: string }>(
        ADMIN,
        `SELECT * FROM admin_event_registrations($1::uuid)`,
        [eventId]
      );
      const a = rows.find((r) => r.user_id === CUSTOMER_A.sub);
      expect(a).toMatchObject({ full_name: "Customer A", email: CUSTOMER_A.email, status: "registered" });
      const b = rows.find((r) => r.user_id === CUSTOMER_B.sub);
      expect(b).toMatchObject({ status: "registered" });
    });
  });

  describe("admin_accounting_export", () => {
    it("is admin-only", async () => {
      expect(await rpcErrorOf(sb.as(ANON, `SELECT * FROM admin_accounting_export(current_date, current_date)`))).toMatch(
        /not_authorized/
      );
      expect(
        await rpcErrorOf(sb.as(CUSTOMER_A, `SELECT * FROM admin_accounting_export(current_date, current_date)`))
      ).toMatch(/not_authorized/);
    });

    it("rejects an invalid range (from > to, or more than 366 days)", async () => {
      expect(
        await rpcErrorOf(sb.as(ADMIN, `SELECT * FROM admin_accounting_export(current_date, current_date - 1)`))
      ).toMatch(/invalid_range/);
      expect(
        await rpcErrorOf(sb.as(ADMIN, `SELECT * FROM admin_accounting_export(current_date - 400, current_date)`))
      ).toMatch(/invalid_range/);
    });

    it("includes one row per order_items line for an order delivered today, correctly priced", async () => {
      const productId = await insertProduct(sb, 750);
      const [created] = await sb.as<{ r: unknown }>(
        CUSTOMER_A,
        `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`,
        [
          JSON.stringify([{ product_id: productId, quantity: 2 }]),
          JSON.stringify({ name: "Export Customer", phone: "9000011111", address: "", delivery_preference: "pickup" }),
        ]
      );
      const { order_id: orderId, order_number: orderNumber } = asJson<{ order_id: string; order_number: string }>(created.r);
      await deliverOrderViaPickup(sb, ADMIN, orderId);

      const today = await kolkataToday(sb);
      const rows = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      const line = rows.find((r) => r.doc_number === orderNumber);
      expect(line).toMatchObject({
        kind: "order_line",
        customer_name: "Export Customer",
        customer_phone: "9000011111",
        payment_method: "cod",
        item_name: "Phase08 Test Product",
        quantity: 2,
      });
      expect(Number(line!.unit_price)).toBe(750);
      expect(Number(line!.line_total)).toBe(1500);
      expect(Number(line!.doc_total)).toBe(1500);

      // Out of range: a window that ends before today excludes this order entirely.
      const excluded = await sb.as<Record<string, unknown>>(
        ADMIN,
        `SELECT * FROM admin_accounting_export(($1::date - 10), ($1::date - 1))`,
        [today]
      );
      expect(excluded.some((r) => r.doc_number === orderNumber)).toBe(false);
    });

    it("excludes an order that has not been delivered", async () => {
      const productId = await insertProduct(sb, 500);
      const [created] = await sb.as<{ r: unknown }>(
        CUSTOMER_A,
        `SELECT create_order($1::jsonb, $2::jsonb, 'cod', gen_random_uuid()) AS r`,
        [
          JSON.stringify([{ product_id: productId, quantity: 1 }]),
          JSON.stringify({ name: "Not Delivered Customer", phone: "9000022222", address: "", delivery_preference: "pickup" }),
        ]
      );
      const { order_number: orderNumber } = asJson<{ order_number: string }>(created.r);

      const today = await kolkataToday(sb);
      const rows = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      expect(rows.some((r) => r.doc_number === orderNumber)).toBe(false);
    });

    it("includes a delivered service request, using total_price when no estimate was approved", async () => {
      const { rows: d } = await sb.db.query<{ d: string }>(
        `SELECT (current_date + i)::text AS d FROM generate_series(3, 12) i WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`
      );
      const [booked] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT create_service_request($1::jsonb, gen_random_uuid()) AS r`, [
        JSON.stringify({
          customer_name: "Service Export Customer",
          customer_email: CUSTOMER_A.email,
          customer_phone: "9000033333",
          package_id: "hybrid-safety-check",
          date: d[0].d,
          slot_id: "slot-2",
          priority_booking: false,
          pickup_delivery: false,
          problem_description: "annual check",
        }),
      ]);
      const { id: requestId, reference } = asJson<{ id: string; reference: string }>(booked.r);

      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'in-service', null)`, [requestId]);
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'ready', null)`, [requestId]);
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'delivered', null)`, [requestId]);

      const today = await kolkataToday(sb);
      const rows = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      const line = rows.find((r) => r.doc_number === reference);
      expect(line).toMatchObject({ kind: "service", customer_name: "Service Export Customer", item_name: "Safety Check (Hybrid / MTB)" });
      expect(Number(line!.doc_total)).toBe(500);
      expect(line!.variant).toBeNull();
    });

    it("uses the approved estimate total (not total_price) once an estimate is approved, and shows add-ons", async () => {
      const { rows: d } = await sb.db.query<{ d: string }>(
        `SELECT (current_date + i)::text AS d FROM generate_series(3, 12) i WHERE extract(isodow FROM current_date + i) < 6 LIMIT 1`
      );
      const [booked] = await sb.as<{ r: unknown }>(CUSTOMER_A, `SELECT create_service_request($1::jsonb, gen_random_uuid()) AS r`, [
        JSON.stringify({
          customer_name: "Estimate Export Customer",
          customer_email: CUSTOMER_A.email,
          customer_phone: "9000044444",
          package_id: "road-safety-check",
          date: d[0].d,
          slot_id: "slot-3",
          priority_booking: true,
          pickup_delivery: true,
          problem_description: "brakes squeak",
        }),
      ]);
      const { id: requestId, reference } = asJson<{ id: string; reference: string }>(booked.r);

      const [est] = await sb.as<{ r: unknown }>(ADMIN, `SELECT admin_create_estimate($1::uuid, $2::jsonb) AS r`, [
        requestId,
        JSON.stringify([{ description: "Brake pads", amount: 900 }]),
      ]);
      const { estimate_id: estimateId } = asJson<{ estimate_id: string }>(est.r);
      await sb.as(CUSTOMER_A, `SELECT customer_decide_estimate($1::uuid, 'approve')`, [estimateId]);
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'ready', null)`, [requestId]);
      await sb.as(ADMIN, `SELECT admin_set_service_status($1::uuid, 'delivered', null)`, [requestId]);

      const today = await kolkataToday(sb);
      const rows = await sb.as<Record<string, unknown>>(ADMIN, `SELECT * FROM admin_accounting_export($1::date, $1::date)`, [today]);
      const line = rows.find((r) => r.doc_number === reference);
      expect(line).toBeTruthy();
      expect(Number(line!.doc_total)).toBe(900); // the approved estimate, not the 500 + addons total_price
      expect(String(line!.variant)).toMatch(/Pickup & delivery/);
      expect(String(line!.variant)).toMatch(/Priority booking/);
    });
  });
});
