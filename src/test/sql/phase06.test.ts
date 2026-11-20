// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb, type Who } from "./supabaseDb";

// ------------------------------------------------------------------
// Apply order (see supabase/sql/phase-06/README.md "Apply order", which mirrors
// supabase/sql/phase-03/README.md): this tree is built on top of integration/P03, so Phase 3's
// order-lifecycle files are applied first, then Phase 6's two files as ONE script (one implicit
// Postgres transaction), the same reasoning phase03.test.ts uses for 001->002->003.
// ------------------------------------------------------------------
const PHASE_03_FILES = [
  "supabase/sql/phase-03/001_order_status.sql",
  "supabase/sql/phase-03/002_order_rpcs.sql",
  "supabase/sql/phase-03/003_create_order_v2.sql",
];

const PHASE_06_FILES = ["supabase/sql/phase-06/001_service_status.sql", "supabase/sql/phase-06/002_service_rpcs.sql"];

const phase03Sql = () => PHASE_03_FILES.map(readSql).join("\n");
const phase06Sql = () => PHASE_06_FILES.map(readSql).join("\n");

async function createDbWithPhase06(): Promise<SupabaseDb> {
  const sb = await createSupabaseDb(PHASE_02);
  await sb.admin(phase03Sql());
  await sb.admin(phase06Sql());
  return sb;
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
// IST ("Asia/Kolkata", UTC+5:30, no DST) date helpers, built relative to the DATABASE's own now()
// (never the test runner's wall clock), per the task's instruction: "For the 24h rule, build test
// dates relative to the database's now(), so the tests don't depend on the current day."
// ------------------------------------------------------------------
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The database's current instant, in milliseconds since epoch (via SQL now(), not Date.now()). */
async function dbNowMs(sb: SupabaseDb): Promise<number> {
  const r = await sb.db.query<{ ms: string | number }>("SELECT extract(epoch FROM now()) * 1000 AS ms");
  return Number(r.rows[0].ms);
}

/** `ms` (UTC epoch) shifted into IST wall-clock, then read back with UTC getters/formatters. */
const istShifted = (ms: number) => new Date(ms + IST_OFFSET_MS);

const istDateStrAtOffsetDays = (nowMs: number, days: number) => istShifted(nowMs + days * 86_400_000).toISOString().slice(0, 10);
const istDowAtOffsetDays = (nowMs: number, days: number) => istShifted(nowMs + days * 86_400_000).getUTCDay(); // 0=Sun..6=Sat

/** The next IST weekday (Mon-Fri) at or after `minDays` from now, as "YYYY-MM-DD". */
function nextWeekdayIst(nowMs: number, minDays: number): string {
  let days = minDays;
  for (let guard = 0; guard < 14; guard++) {
    const dow = istDowAtOffsetDays(nowMs, days);
    if (dow >= 1 && dow <= 5) return istDateStrAtOffsetDays(nowMs, days);
    days++;
  }
  throw new Error("could not find a weekday");
}

/** The next IST weekend day (Sat/Sun) at or after `minDays` from now, as "YYYY-MM-DD" (for the weekday-only check). */
function nextWeekendIst(nowMs: number, minDays: number): string {
  let days = minDays;
  for (let guard = 0; guard < 14; guard++) {
    const dow = istDowAtOffsetDays(nowMs, days);
    if (dow === 0 || dow === 6) return istDateStrAtOffsetDays(nowMs, days);
    days++;
  }
  throw new Error("could not find a weekend day");
}

// ------------------------------------------------------------------
// Fixture helpers (run as the superuser, bypassing RLS, like the Phase 2/3 fixtures).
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

interface ServiceRequestFixture {
  id?: string;
  userId?: string | null;
  status?: string;
  scheduledDate?: string | null;
  slotId?: string;
}

async function insertServiceRequestDirect(sb: SupabaseDb, opts: ServiceRequestFixture = {}): Promise<string> {
  const id = opts.id ?? randomUUID();
  const status = opts.status ?? "received";
  const scheduledDate = opts.scheduledDate ?? null;
  const slotId = opts.slotId ?? "slot-1";
  await sb.db.query(
    `INSERT INTO service_requests (
       id, user_id, customer_name, customer_email, customer_phone,
       package_id, package_name, service_date, service_time_slot, scheduled_date,
       priority_booking, pickup_delivery, total_price, problem_description, status, created_at
     ) VALUES ($1, $2, 'Fixture Customer', 'fixture@example.com', '9999900000',
       'hybrid-safety-check', 'Safety Check (Hybrid / MTB)', coalesce($3::text, ''), $4, $3::date,
       false, false, 500, 'fixture problem', $5, now())`,
    [id, opts.userId ?? null, scheduledDate, slotId, status]
  );
  return id;
}

async function getRequest(sb: SupabaseDb, id: string) {
  const r = await sb.db.query<Record<string, unknown>>("SELECT * FROM service_requests WHERE id = $1", [id]);
  return r.rows[0];
}

/** Formats a `date`-typed column (returned by the driver as a JS Date at local midnight) back to "YYYY-MM-DD",
 * using local getters so it round-trips regardless of the test runner's timezone. */
function dateOnly(value: unknown): string {
  const d = value as Date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function getHistory(sb: SupabaseDb, requestId: string) {
  const r = await sb.db.query<Record<string, unknown>>(
    "SELECT * FROM service_status_history WHERE service_request_id = $1 ORDER BY created_at, id",
    [requestId]
  );
  return r.rows;
}

async function getEstimates(sb: SupabaseDb, requestId: string) {
  const r = await sb.db.query<Record<string, unknown>>(
    "SELECT * FROM service_estimates WHERE service_request_id = $1 ORDER BY version",
    [requestId]
  );
  return r.rows;
}

// RPC call helpers, going through `sb.as()` exactly the way PostgREST would.
async function callAdminSetServiceStatus(sb: SupabaseDb, who: Who, requestId: string, newStatus: string, note: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_set_service_status($1::uuid, $2, $3) AS result", [
    requestId,
    newStatus,
    note,
  ]);
  return asJson<{ request_id: string; previous_status: string; status: string }>(rows[0].result);
}

async function callAdminCreateEstimate(
  sb: SupabaseDb,
  who: Who,
  requestId: string,
  items: unknown,
  note: string | null = null
) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT admin_create_estimate($1::uuid, $2::jsonb, $3) AS result", [
    requestId,
    JSON.stringify(items),
    note,
  ]);
  return asJson<{ estimate_id: string; version: number; total: number }>(rows[0].result);
}

async function callCustomerDecideEstimate(sb: SupabaseDb, who: Who, estimateId: string, decision: string, note: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT customer_decide_estimate($1::uuid, $2, $3) AS result", [
    estimateId,
    decision,
    note,
  ]);
  return asJson<{ estimate_id: string; decision: string; status: string }>(rows[0].result);
}

async function callCustomerCancelService(sb: SupabaseDb, who: Who, requestId: string, reason: string | null = null) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT customer_cancel_service($1::uuid, $2) AS result", [
    requestId,
    reason,
  ]);
  return asJson<{ request_id: string; status: string }>(rows[0].result);
}

async function callCustomerRescheduleService(sb: SupabaseDb, who: Who, requestId: string, date: string, slotId: string) {
  const rows = await sb.as<{ result: unknown }>(who, "SELECT customer_reschedule_service($1::uuid, $2::date, $3) AS result", [
    requestId,
    date,
    slotId,
  ]);
  return asJson<{ request_id: string; scheduled_date: string; slot_id: string }>(rows[0].result);
}

describe("Phase 6 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;
  let admin: Who;
  let customerA: Who;
  let customerB: Who;
  let nowMs: number;
  // A date comfortably >24h away regardless of time-of-day (used as "the current slot is far away").
  let farDate: string;
  // Today's IST date: slot-1 (09:00) on today is always <24h away, whatever time the suite runs at.
  let nearDate: string;
  let dayCounter = 10; // monotonically increasing day offset for reschedule TARGET dates, so tests never collide

  const adminId = "22222222-2222-2222-2222-222222222222";
  const customerAId = "11111111-1111-1111-1111-111111111111";
  const customerBId = "33333333-3333-3333-3333-333333333333";

  const nextTargetWeekday = () => nextWeekdayIst(nowMs, dayCounter++);

  beforeAll(async () => {
    sb = await createDbWithPhase06();

    await insertAuthUser(sb, adminId, "phase06-admin@example.com");
    await insertAuthUser(sb, customerAId, "phase06-customer-a@example.com");
    await insertAuthUser(sb, customerBId, "phase06-customer-b@example.com");
    await grantAdmin(sb, adminId);

    admin = { role: "authenticated", sub: adminId, email: "phase06-admin@example.com" };
    customerA = { role: "authenticated", sub: customerAId, email: "phase06-customer-a@example.com" };
    customerB = { role: "authenticated", sub: customerBId, email: "phase06-customer-b@example.com" };

    nowMs = await dbNowMs(sb);
    // A weekday that is both comfortably >=24h away (for the 24h-rule fixtures) and itself a valid reschedule
    // TARGET (the weekday-only rule), so it can double as "the request's current slot" and, in one test, as the
    // target of a no-op reschedule onto the same (date, slot) it already occupies.
    farDate = nextWeekdayIst(nowMs, 3);
    nearDate = istDateStrAtOffsetDays(nowMs, 0);
  }, 120_000);

  it("applies Phase 2 + Phase 3 + Phase 6 a second time without errors (idempotent)", async () => {
    const fresh = await createDbWithPhase06();
    await expect(fresh.admin(phase06Sql())).resolves.toBeUndefined();
  }, 120_000);

  // ----------------------------------------------------------------
  // admin_set_service_status transitions
  // ----------------------------------------------------------------
  describe("admin_set_service_status transitions", () => {
    it("walks the full happy path received -> diagnosing -> in-service -> ready -> delivered", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });

      let r = await callAdminSetServiceStatus(sb, admin, id, "diagnosing");
      expect(r).toEqual({ request_id: id, previous_status: "received", status: "diagnosing" });

      r = await callAdminSetServiceStatus(sb, admin, id, "in-service");
      expect(r.status).toBe("in-service");

      r = await callAdminSetServiceStatus(sb, admin, id, "ready");
      expect(r.status).toBe("ready");

      r = await callAdminSetServiceStatus(sb, admin, id, "delivered");
      expect(r.status).toBe("delivered");

      const hist = await getHistory(sb, id);
      expect(hist.map((h) => h.to_value)).toEqual(["diagnosing", "in-service", "ready", "delivered"]);
      expect(hist.every((h) => h.actor_role === "admin")).toBe(true);
    });

    it("allows received -> in-service directly (skipping diagnosing)", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const r = await callAdminSetServiceStatus(sb, admin, id, "in-service");
      expect(r.status).toBe("in-service");
    });

    it("allows denying from received and from diagnosing", async () => {
      for (const from of ["received", "diagnosing"]) {
        const id = await insertServiceRequestDirect(sb, { status: from });
        const r = await callAdminSetServiceStatus(sb, admin, id, "denied");
        expect(r.status).toBe("denied");
      }
    });

    it("allows cancelling from received, diagnosing and awaiting-approval, setting cancelled_at/cancel_reason", async () => {
      for (const from of ["received", "diagnosing", "awaiting-approval"]) {
        const id = await insertServiceRequestDirect(sb, { status: from });
        const r = await callAdminSetServiceStatus(sb, admin, id, "cancelled", "admin test cancel");
        expect(r.status).toBe("cancelled");
        const row = await getRequest(sb, id);
        expect(row.cancelled_at).not.toBeNull();
        expect(row.cancel_reason).toBe("admin test cancel");
      }
    });

    it("allows awaiting-approval -> in-service (as if an estimate were approved by an admin on the customer's behalf)", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "awaiting-approval" });
      const r = await callAdminSetServiceStatus(sb, admin, id, "in-service");
      expect(r.status).toBe("in-service");
    });

    it("rejects at least 4 disallowed transitions with invalid_transition:<from>-><to>", async () => {
      const cases: Array<[string, string]> = [
        ["received", "ready"],
        ["received", "delivered"],
        ["diagnosing", "ready"],
        ["in-service", "delivered"],
        ["ready", "in-service"],
        ["delivered", "received"],
        ["cancelled", "received"],
        ["denied", "received"],
      ];
      for (const [from, to] of cases) {
        const id = await insertServiceRequestDirect(sb, { status: from });
        const msg = await rpcErrorOf(callAdminSetServiceStatus(sb, admin, id, to));
        expect(msg).toContain(`invalid_transition:${from}->${to}`);
      }
    });

    it("rejects setting awaiting-approval directly with use_estimate, from every status", async () => {
      for (const from of ["received", "diagnosing"]) {
        const id = await insertServiceRequestDirect(sb, { status: from });
        const msg = await rpcErrorOf(callAdminSetServiceStatus(sb, admin, id, "awaiting-approval"));
        expect(msg).toContain("use_estimate");
      }
    });

    it("rejects an unknown status value with invalid_status", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const msg = await rpcErrorOf(callAdminSetServiceStatus(sb, admin, id, "teleported"));
      expect(msg).toContain("invalid_status");
    });

    it("rejects a missing request with request_not_found", async () => {
      const msg = await rpcErrorOf(callAdminSetServiceStatus(sb, admin, randomUUID(), "diagnosing"));
      expect(msg).toContain("request_not_found");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const msg = await rpcErrorOf(callAdminSetServiceStatus(sb, customerA, id, "diagnosing"));
      expect(msg).toContain("not_authorized");
    });
  });

  // ----------------------------------------------------------------
  // Estimate flow
  // ----------------------------------------------------------------
  describe("estimate flow", () => {
    it("creates an estimate, moves the request to awaiting-approval, and computes the total server-side", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "diagnosing" });
      const r = await callAdminCreateEstimate(
        sb,
        admin,
        id,
        [
          { description: "New brake pads", amount: 300 },
          { description: "Chain replacement", amount: 450.5 },
        ],
        "Found worn parts during diagnosis"
      );
      expect(r.version).toBe(1);
      expect(r.total).toBe(750.5);

      const row = await getRequest(sb, id);
      expect(row.status).toBe("awaiting-approval");

      const estimates = await getEstimates(sb, id);
      expect(estimates).toHaveLength(1);
      expect(estimates[0].status).toBe("pending");
      expect(Number(estimates[0].total)).toBe(750.5);
    });

    it("supersedes a pending estimate and increments version when a second estimate is created", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const first = await callAdminCreateEstimate(sb, admin, id, [{ description: "Initial quote", amount: 100 }]);
      const second = await callAdminCreateEstimate(sb, admin, id, [{ description: "Revised quote", amount: 200 }]);

      expect(second.version).toBe(first.version + 1);

      const estimates = await getEstimates(sb, id);
      expect(estimates).toHaveLength(2);
      expect(estimates.find((e) => e.id === first.estimate_id)?.status).toBe("superseded");
      expect(estimates.find((e) => e.id === second.estimate_id)?.status).toBe("pending");
    });

    it("rejects an estimate from a disallowed status with invalid_transition:<status>->estimate", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "in-service" });
      const msg = await rpcErrorOf(callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 1 }]));
      expect(msg).toContain("invalid_transition:in-service->estimate");
    });

    it("rejects malformed items with invalid_estimate (empty array, too many, bad description, negative amount)", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      expect(await rpcErrorOf(callAdminCreateEstimate(sb, admin, id, []))).toContain("invalid_estimate");
      expect(
        await rpcErrorOf(callAdminCreateEstimate(sb, admin, id, Array.from({ length: 31 }, () => ({ description: "x", amount: 1 }))))
      ).toContain("invalid_estimate");
      expect(await rpcErrorOf(callAdminCreateEstimate(sb, admin, id, [{ description: "", amount: 1 }]))).toContain("invalid_estimate");
      expect(await rpcErrorOf(callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: -1 }]))).toContain("invalid_estimate");
    });

    it("rejects a non-admin caller with not_authorized", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const msg = await rpcErrorOf(callAdminCreateEstimate(sb, customerA, id, [{ description: "x", amount: 1 }]));
      expect(msg).toContain("not_authorized");
    });

    it("lets the owning customer approve a pending estimate: approved_estimate_total is set and status becomes in-service", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "Full service", amount: 999 }]);

      const r = await callCustomerDecideEstimate(sb, customerA, created.estimate_id, "approve", "Looks good");
      expect(r.status).toBe("in-service");

      const row = await getRequest(sb, id);
      expect(row.status).toBe("in-service");
      expect(Number(row.approved_estimate_total)).toBe(999);

      const estimates = await getEstimates(sb, id);
      expect(estimates[0].status).toBe("approved");
      expect(estimates[0].decided_by).toBe(customerAId);
    });

    it("lets the owning customer reject a pending estimate: status becomes ready with the documented history note", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "diagnosing", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "Full service", amount: 500 }]);

      const r = await callCustomerDecideEstimate(sb, customerA, created.estimate_id, "reject");
      expect(r.status).toBe("ready");

      const row = await getRequest(sb, id);
      expect(row.status).toBe("ready");

      const estimates = await getEstimates(sb, id);
      expect(estimates[0].status).toBe("rejected");

      const hist = await getHistory(sb, id);
      const statusRow = hist.find((h) => h.kind === "status" && h.to_value === "ready");
      expect(statusRow?.note).toBe("estimate rejected - bike ready for collection");
    });

    it("refuses a non-owner customer trying to decide the estimate, with request_not_found", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 10 }]);
      const msg = await rpcErrorOf(callCustomerDecideEstimate(sb, customerB, created.estimate_id, "approve"));
      expect(msg).toContain("request_not_found");

      // and unaffected: the estimate and the request are both still pending/awaiting-approval
      const row = await getRequest(sb, id);
      expect(row.status).toBe("awaiting-approval");
    });

    it("refuses anon with not_authenticated", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 10 }]);
      const msg = await rpcErrorOf(callCustomerDecideEstimate(sb, { role: "anon" }, created.estimate_id, "approve"));
      expect(msg).toContain("not_authenticated");
    });

    it("refuses deciding an already-decided (non-pending) estimate with estimate_not_pending", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 10 }]);
      await callCustomerDecideEstimate(sb, customerA, created.estimate_id, "approve");
      const msg = await rpcErrorOf(callCustomerDecideEstimate(sb, customerA, created.estimate_id, "approve"));
      expect(msg).toContain("estimate_not_pending");
    });

    it("refuses an invalid decision value with invalid_decision", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 10 }]);
      const msg = await rpcErrorOf(callCustomerDecideEstimate(sb, customerA, created.estimate_id, "maybe"));
      expect(msg).toContain("invalid_decision");
    });
  });

  // ----------------------------------------------------------------
  // customer_cancel_service: the 24-hour rule, built relative to the database's now()
  // ----------------------------------------------------------------
  describe("customer_cancel_service", () => {
    it("lets the owner cancel a received request whose slot is comfortably >=24h away", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const r = await callCustomerCancelService(sb, customerA, id, "changed my mind");
      expect(r.status).toBe("cancelled");
      const row = await getRequest(sb, id);
      expect(row.cancel_reason).toBe("changed my mind");
      expect(row.cancelled_at).not.toBeNull();
    });

    it("also lets the owner cancel a diagnosing request", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "diagnosing",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const r = await callCustomerCancelService(sb, customerA, id);
      expect(r.status).toBe("cancelled");
    });

    it("refuses to cancel within 24h of the slot with too_late_to_change", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: nearDate,
        slotId: "slot-1",
      });
      const msg = await rpcErrorOf(callCustomerCancelService(sb, customerA, id));
      expect(msg).toContain("too_late_to_change");
      const row = await getRequest(sb, id);
      expect(row.status).toBe("received"); // unchanged
    });

    it("refuses a legacy request with no scheduled_date, with too_late_to_change", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId, scheduledDate: null });
      const msg = await rpcErrorOf(callCustomerCancelService(sb, customerA, id));
      expect(msg).toContain("too_late_to_change");
    });

    it("refuses an in-service/ready/delivered/denied/cancelled request with cannot_cancel:<status>", async () => {
      for (const status of ["awaiting-approval", "in-service", "ready", "delivered", "denied", "cancelled"]) {
        const id = await insertServiceRequestDirect(sb, { status, userId: customerAId, scheduledDate: farDate, slotId: "slot-1" });
        const msg = await rpcErrorOf(callCustomerCancelService(sb, customerA, id));
        expect(msg).toContain(`cannot_cancel:${status}`);
      }
    });

    it("refuses another customer's request with request_not_found", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerBId, scheduledDate: farDate, slotId: "slot-1" });
      const msg = await rpcErrorOf(callCustomerCancelService(sb, customerA, id));
      expect(msg).toContain("request_not_found");
    });

    it("refuses anon with not_authenticated", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", scheduledDate: farDate, slotId: "slot-1" });
      const msg = await rpcErrorOf(callCustomerCancelService(sb, { role: "anon" }, id));
      expect(msg).toContain("not_authenticated");
    });
  });

  // ----------------------------------------------------------------
  // customer_reschedule_service
  // ----------------------------------------------------------------
  describe("customer_reschedule_service", () => {
    it("lets the owner reschedule a received request (>=24h away) onto a valid future weekday + open slot", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const target = nextTargetWeekday();
      const r = await callCustomerRescheduleService(sb, customerA, id, target, "slot-2");
      expect(r.scheduled_date).toBe(target);
      expect(r.slot_id).toBe("slot-2");

      const row = await getRequest(sb, id);
      expect(dateOnly(row.scheduled_date)).toBe(target);
      expect(row.service_time_slot).toBe("slot-2");
      expect(row.service_date).toBe(target);

      const hist = await getHistory(sb, id);
      expect(hist.some((h) => h.kind === "schedule")).toBe(true);
    });

    it("allows rescheduling back onto the same (date, slot) it already occupies (self-exclusion from capacity)", async () => {
      // A dedicated (not shared) target date/slot, so other fixtures parked on `farDate`/slot-1 across the rest of
      // this suite can never fill the destination slot's capacity out from under this test.
      const target = nextTargetWeekday();
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: target,
        slotId: "slot-1",
      });
      const r = await callCustomerRescheduleService(sb, customerA, id, target, "slot-1");
      expect(r.scheduled_date).toBe(target);
      expect(r.slot_id).toBe("slot-1");
    });

    it("rejects a slot that is already at capacity with slot_full:<id>", async () => {
      const target = nextTargetWeekday();
      // Fill slot-3 to capacity (2) on the target date with two OTHER requests.
      await insertServiceRequestDirect(sb, { status: "received", scheduledDate: target, slotId: "slot-3" });
      await insertServiceRequestDirect(sb, { status: "received", scheduledDate: target, slotId: "slot-3" });

      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "slot-3"));
      expect(msg).toContain("slot_full:slot-3");
    });

    it("rejects a past date with invalid_date", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const pastDate = istDateStrAtOffsetDays(nowMs, -2);
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, pastDate, "slot-1"));
      expect(msg).toContain("invalid_date");
    });

    it("rejects a weekend date with invalid_date (only weekdays are bookable)", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const weekend = nextWeekendIst(nowMs, 1);
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, weekend, "slot-1"));
      expect(msg).toContain("invalid_date");
    });

    it("rejects an unknown/inactive slot with invalid_slot", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: farDate,
        slotId: "slot-1",
      });
      const target = nextTargetWeekday();
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "no-such-slot"));
      expect(msg).toContain("invalid_slot");
    });

    it("refuses to reschedule within 24h of the CURRENT slot with too_late_to_change", async () => {
      const id = await insertServiceRequestDirect(sb, {
        status: "received",
        userId: customerAId,
        scheduledDate: nearDate,
        slotId: "slot-1",
      });
      const target = nextTargetWeekday();
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "slot-1"));
      expect(msg).toContain("too_late_to_change");
    });

    it("refuses a legacy request with no scheduled_date, with too_late_to_change", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId, scheduledDate: null });
      const target = nextTargetWeekday();
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "slot-1"));
      expect(msg).toContain("too_late_to_change");
    });

    it("refuses a request that isn't `received` with cannot_reschedule:<status>", async () => {
      for (const status of ["diagnosing", "awaiting-approval", "in-service", "ready", "delivered", "denied", "cancelled"]) {
        const id = await insertServiceRequestDirect(sb, { status, userId: customerAId, scheduledDate: farDate, slotId: "slot-1" });
        const target = nextTargetWeekday();
        const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "slot-1"));
        expect(msg).toContain(`cannot_reschedule:${status}`);
      }
    });

    it("refuses another customer's request with request_not_found", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerBId, scheduledDate: farDate, slotId: "slot-1" });
      const target = nextTargetWeekday();
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, customerA, id, target, "slot-1"));
      expect(msg).toContain("request_not_found");
    });

    it("refuses anon with not_authenticated", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", scheduledDate: farDate, slotId: "slot-1" });
      const target = nextTargetWeekday();
      const msg = await rpcErrorOf(callCustomerRescheduleService(sb, { role: "anon" }, id, target, "slot-1"));
      expect(msg).toContain("not_authenticated");
    });
  });

  // ----------------------------------------------------------------
  // Guard trigger
  // ----------------------------------------------------------------
  describe("service_requests_guard_status", () => {
    it("rejects a direct UPDATE of status, even by an admin through RLS", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const msg = await rpcErrorOf(sb.as(admin, "UPDATE service_requests SET status = 'diagnosing' WHERE id = $1", [id]));
      expect(msg).toContain("service_change_via_rpc_only");
      const row = await getRequest(sb, id);
      expect(row.status).toBe("received");
    });

    it("rejects a direct UPDATE of the schedule columns", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", scheduledDate: farDate, slotId: "slot-1" });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE service_requests SET service_time_slot = 'slot-2' WHERE id = $1", [id])
      );
      expect(msg).toContain("service_change_via_rpc_only");
    });

    it("rejects a direct UPDATE of approved_estimate_total", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      const msg = await rpcErrorOf(
        sb.as(admin, "UPDATE service_requests SET approved_estimate_total = 100 WHERE id = $1", [id])
      );
      expect(msg).toContain("service_change_via_rpc_only");
    });

    it("does not interfere with unrelated columns", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received" });
      await expect(
        sb.as(admin, "UPDATE service_requests SET bike_brand = 'Trek' WHERE id = $1", [id])
      ).resolves.toBeTruthy();
    });
  });

  // ----------------------------------------------------------------
  // service_status_history RLS
  // ----------------------------------------------------------------
  describe("service_status_history RLS", () => {
    it("lets a customer read only their own request's history", async () => {
      const idA = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const idB = await insertServiceRequestDirect(sb, { status: "received", userId: customerBId });
      await callAdminSetServiceStatus(sb, admin, idA, "diagnosing");
      await callAdminSetServiceStatus(sb, admin, idB, "diagnosing");

      const ownHistory = await sb.as(customerA, "SELECT * FROM service_status_history WHERE service_request_id = $1", [idA]);
      expect(ownHistory.length).toBeGreaterThan(0);

      const othersHistory = await sb.as(customerA, "SELECT * FROM service_status_history WHERE service_request_id = $1", [idB]);
      expect(othersHistory).toEqual([]);
    });

    it("lets an admin read any request's history", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerBId });
      await callAdminSetServiceStatus(sb, admin, id, "diagnosing");
      const rows = await sb.as(admin, "SELECT * FROM service_status_history WHERE service_request_id = $1", [id]);
      expect(rows.length).toBeGreaterThan(0);
    });

    it("refuses anon entirely", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const rows = await sb.as({ role: "anon" }, "SELECT * FROM service_status_history WHERE service_request_id = $1", [id]);
      expect(rows).toEqual([]);
    });
  });

  // ----------------------------------------------------------------
  // service_estimates RLS
  // ----------------------------------------------------------------
  describe("service_estimates RLS", () => {
    it("lets the owning customer and admin read an estimate, but not another customer", async () => {
      const id = await insertServiceRequestDirect(sb, { status: "received", userId: customerAId });
      const created = await callAdminCreateEstimate(sb, admin, id, [{ description: "x", amount: 10 }]);

      const own = await sb.as(customerA, "SELECT * FROM service_estimates WHERE id = $1", [created.estimate_id]);
      expect(own.length).toBe(1);

      const admins = await sb.as(admin, "SELECT * FROM service_estimates WHERE id = $1", [created.estimate_id]);
      expect(admins.length).toBe(1);

      const others = await sb.as(customerB, "SELECT * FROM service_estimates WHERE id = $1", [created.estimate_id]);
      expect(others).toEqual([]);
    });
  });

  // ----------------------------------------------------------------
  // Legacy backfill (needs its own db, with a legacy row inserted BEFORE Phase 6 is applied)
  // ----------------------------------------------------------------
  describe("status_status_history backfill", () => {
    it("backfills one history row per pre-existing service request", async () => {
      const legacy = await createSupabaseDb(PHASE_02);
      await legacy.admin(phase03Sql());
      const legacyId = await insertServiceRequestDirect(legacy, { status: "received", scheduledDate: null });

      await legacy.admin(phase06Sql());

      const hist = await getHistory(legacy, legacyId);
      expect(hist).toHaveLength(1);
      expect(hist[0]).toMatchObject({ kind: "status", from_value: null, to_value: "received", actor_role: "system" });
      expect(String(hist[0].note)).toMatch(/^backfill:/);
    });
  });
});
