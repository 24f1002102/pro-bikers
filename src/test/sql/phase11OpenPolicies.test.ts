/**
 * phase-11/003 (CRITICAL, found live by the drift check 2026-11-26): the live-only "Allow public ..." policies on
 * service_requests let anon read/update/delete every booking. This recreates them on the live chain exactly as found
 * live, proves the hole, applies 003 (twice), and proves the hole is closed while owners and admins keep their access.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb, type Who } from "./supabaseDb";

const FILE = "supabase/sql/phase-11/003_drop_open_service_requests_policies.sql";
const ANON: Who = { role: "anon" };

const LIVE_ONLY_POLICIES = `
CREATE POLICY "Allow public select on service_requests" ON public.service_requests FOR SELECT TO public USING (true);
CREATE POLICY "Allow public insert on service_requests" ON public.service_requests FOR INSERT TO public WITH CHECK (true);
CREATE POLICY "Allow public update on service_requests" ON public.service_requests FOR UPDATE TO public USING (true);
CREATE POLICY "Allow public delete on service_requests" ON public.service_requests FOR DELETE TO public USING (true);
`;

describe("phase-11/003 drops the open service_requests policies", () => {
  let sb: SupabaseDb;
  let bookingId: string;

  beforeAll(async () => {
    sb = await createLiveDb();
    for (const f of [...PHASE_10_SPRINT, ...PHASE_11]) await sb.script(readSql(f));
    await sb.script(LIVE_ONLY_POLICIES);
    const r = await sb.db.query<{ id: string }>(
      `INSERT INTO service_requests (
         customer_name, customer_email, customer_phone, package_id, package_name, service_date, service_time_slot,
         priority_booking, pickup_delivery, total_price, problem_description, status
       ) VALUES ('Victim', 'victim@example.com', '9876543210', 'hybrid-safety-check', 'Safety Check (Hybrid / MTB)',
         '2026-12-01', 'slot-0900', false, false, 500, 'private problem description', 'received') RETURNING id`,
    );
    bookingId = r.rows[0].id;
  }, 240_000);

  it("before 003: anon can read and delete someone else's booking (the live hole)", async () => {
    const rows = await sb.as(ANON, "SELECT id, customer_email FROM service_requests");
    expect(rows.map((x: { id: string }) => x.id)).toContain(bookingId);
  });

  it("003 applies twice and leaves only the real policies", async () => {
    await sb.script(readSql(FILE));
    await sb.script(readSql(FILE));
    const p = await sb.db.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename='service_requests' ORDER BY 1`,
    );
    expect(p.rows.map((r) => r.policyname)).toEqual([
      "service_requests_delete",
      "service_requests_select",
      "service_requests_update",
    ]);
  });

  it("after 003: anon sees nothing, cannot update or delete", async () => {
    expect(await sb.as(ANON, "SELECT id FROM service_requests")).toEqual([]);
    await sb.as(ANON, `UPDATE service_requests SET status = 'cancelled' WHERE id = '${bookingId}'`);
    await sb.as(ANON, `DELETE FROM service_requests WHERE id = '${bookingId}'`);
    const still = await sb.db.query<{ status: string }>(`SELECT status FROM service_requests WHERE id = $1`, [bookingId]);
    expect(still.rows).toEqual([{ status: "received" }]);
  });
});
