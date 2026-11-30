// @vitest-environment node
/**
 * S-DR drift check (sprint 2026-11-26). supabase/sql/phase-11/000_preflight_readonly.sql is run against PGlite after
 * the repository's LIVE chain, and again after phase-11/001-002, to produce the EXPECTED md5 of every function, grant,
 * RLS flag, policy and trigger. The owner runs the same read-only file on the live project and diffs the two:
 *
 *   DRIFT_LIVE_FILE=C:\tmp\live-drift.csv npx vitest run src/test/sql/driftCheck.test.ts            (before phase 11)
 *   DRIFT_LIVE_FILE=... DRIFT_EXPECTED=phase10 npx vitest run src/test/sql/driftCheck.test.ts         (after phase-10/005-007)
 *   DRIFT_LIVE_FILE=... DRIFT_EXPECTED=after npx vitest run src/test/sql/driftCheck.test.ts           (after phase-11/001-002)
 *
 * The export may be the SQL editor's CSV (header section,object,md5,detail) or a JSON array of those objects.
 * Regenerate the committed expectations after changing any SQL in the chain:
 *   WRITE_DRIFT_EXPECTED=1 npx vitest run src/test/sql/driftCheck.test.ts
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11, type SupabaseDb } from "./supabaseDb";

export interface DriftRow {
  section: string;
  object: string;
  md5: string;
  detail: string;
}

const ROOT = path.resolve(__dirname, "../../..");
const PREFLIGHT = "supabase/sql/phase-11/000_preflight_readonly.sql";
const EXPECTED_DIR = path.join(ROOT, "supabase/sql/phase-11/expected");
/** Three states, one per owner diff (orch-review-1 s6 apply order; ORCH review 1, D-2):
 *  before = today's live chain; mid = + phase-10/005-007 (S1); after = + phase-11/001-002 (the full sprint apply). */
const EXPECTED = {
  before: path.join(EXPECTED_DIR, "live-chain.json"),
  mid: path.join(EXPECTED_DIR, "after-phase-10-005-007.json"),
  after: path.join(EXPECTED_DIR, "after-phase-11.json"),
};
/** Sections PGlite cannot reproduce faithfully (no pg_cron; storage buckets are seeded by phase-02 only). */
const NOT_COMPARED = new Set(["cron_job"]);

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

export function parseExport(text: string): DriftRow[] {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) return JSON.parse(trimmed) as DriftRow[];
  const [header, ...body] = parseCsv(trimmed);
  const idx = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
  const [s, o, m, d] = ["section", "object", "md5", "detail"].map(idx);
  if (s < 0 || o < 0 || m < 0) throw new Error("export must have section, object and md5 columns");
  return body.map((r) => ({ section: r[s], object: r[o], md5: r[m], detail: d >= 0 ? r[d] ?? "" : "" }));
}

const srcOf = (detail: string) => detail.match(/src=([0-9a-f]{32})/)?.[1] ?? null;

/** Differences between the live export and the expectation. A function whose pg_get_functiondef md5 differs only
 * because of Postgres-version formatting, but whose body (src=) is identical, is reported as 'format_only'. */
export function diffDrift(expected: DriftRow[], live: DriftRow[]) {
  const key = (r: DriftRow) => `${r.section}\u0000${r.object}`;
  const liveMap = new Map(live.map((r) => [key(r), r]));
  const expMap = new Map(expected.map((r) => [key(r), r]));
  const missing: DriftRow[] = [];
  const changed: Array<{ expected: DriftRow; live: DriftRow }> = [];
  const formatOnly: DriftRow[] = [];
  for (const e of expected) {
    if (NOT_COMPARED.has(e.section)) continue;
    const l = liveMap.get(key(e));
    if (!l) missing.push(e);
    else if (l.md5 !== e.md5) {
      if (e.section === "function" && srcOf(e.detail) && srcOf(e.detail) === srcOf(l.detail) && e.detail === l.detail) formatOnly.push(e);
      else changed.push({ expected: e, live: l });
    }
  }
  const onlyLive = live.filter((l) => !NOT_COMPARED.has(l.section) && !expMap.has(key(l)));
  return { missing, changed, formatOnly, onlyLive };
}

describe("S-DR drift check (000_preflight_readonly.sql)", () => {
  let sb: SupabaseDb;
  let before: DriftRow[];
  let mid: DriftRow[];
  let after: DriftRow[];

  const run = async () => (await sb.db.query<DriftRow>(readSql(PREFLIGHT))).rows;

  beforeAll(async () => {
    sb = await createLiveDb();
    before = await run();
    for (const f of PHASE_10_SPRINT) await sb.script(readSql(f));
    mid = await run();
    for (const f of PHASE_11) await sb.script(readSql(f));
    after = await run();
    if (process.env.WRITE_DRIFT_EXPECTED === "1") {
      if (!existsSync(EXPECTED_DIR)) mkdirSync(EXPECTED_DIR, { recursive: true });
      writeFileSync(EXPECTED.before, `${JSON.stringify(before, null, 1)}\n`);
      writeFileSync(EXPECTED.mid, `${JSON.stringify(mid, null, 1)}\n`);
      writeFileSync(EXPECTED.after, `${JSON.stringify(after, null, 1)}\n`);
    }
  }, 240_000);

  /** Strips comments and string literals, then checks: one statement, a WITH...SELECT, no write keyword. */
  const expectReadOnlySingleSelect = (sql: string) => {
    const code = sql
      .split(/\r?\n/) // tolerate CRLF even when the caller did not normalise (ORCH review 1, D-1)
      .map((l) => l.replace(/--.*$/, ""))
      .join("\n")
      .replace(/'(?:[^']|'')*'/g, "''"); // string literals ('UPDATE' privilege names) are data, not statements
    expect(code.trim().startsWith("WITH")).toBe(true);
    expect(code.split(";").filter((s) => s.trim()).length).toBe(1);
    expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE|COPY|SET\s+ROLE|DO\s+\$)/i);
  };

  it("the preflight file is a single read-only SELECT", () => {
    expectReadOnlySingleSelect(readSql(PREFLIGHT));
  });

  it("D-1: a CRLF copy (Windows checkout, core.autocrlf=true) passes too, raw and through readSql", () => {
    const lf = readFileSync(path.join(ROOT, PREFLIGHT), "utf8").replace(/\r\n/g, "\n");
    const tmpBase = path.join(ROOT, "node_modules", ".tmp");
    if (!existsSync(tmpBase)) mkdirSync(tmpBase, { recursive: true });
    const dir = mkdtempSync(path.join(tmpBase, "drift-crlf-"));
    try {
      const file = path.join(dir, "000_preflight_readonly.sql");
      writeFileSync(file, lf.replace(/\n/g, "\r\n"));
      const raw = readFileSync(file, "utf8");
      expect(raw).toContain("\r\n");
      expectReadOnlySingleSelect(raw);
      const viaReadSql = readSql(path.relative(ROOT, file));
      expect(viaReadSql).toBe(lf);
      expectReadOnlySingleSelect(viaReadSql);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("D-1: CRLF and LF text of the preflight return identical drift rows", async () => {
    const lf = readSql(PREFLIGHT);
    const crlfRows = (await sb.db.query<DriftRow>(lf.replace(/\n/g, "\r\n"))).rows;
    expect(crlfRows).toEqual((await sb.db.query<DriftRow>(lf)).rows);
  });

  it("covers every section and every repo function", () => {
    const sections = new Set(before.map((r) => r.section));
    for (const s of ["function", "function_grant", "table_rls", "table_grant", "policy", "trigger", "storage_bucket"]) expect(sections.has(s), s).toBe(true);
    const fns = before.filter((r) => r.section === "function").map((r) => r.object);
    for (const f of ["public._notify_enqueue(p_event text, p_audience text, p_recipient text, p_subject_ref uuid, p_payload jsonb, p_dedupe_key text)",
      "public.create_service_request(p_request jsonb, p_idempotency_key uuid)", "public.admin_retry_notification(p_id uuid)"]) {
      expect(fns, f).toContain(f);
    }
  });

  it("the committed expectations are current (regenerate with WRITE_DRIFT_EXPECTED=1)", () => {
    expect(JSON.parse(readFileSync(EXPECTED.before, "utf8"))).toEqual(before);
    expect(JSON.parse(readFileSync(EXPECTED.mid, "utf8"))).toEqual(mid);
    expect(JSON.parse(readFileSync(EXPECTED.after, "utf8"))).toEqual(after);
  });

  it("phase-10/005-007 changes exactly what S1's headers say (and none of S2's functions)", () => {
    const d = diffDrift(before, mid);
    const fnName = (o: string) => o.replace(/\(.*/, "");
    expect(d.changed.filter((c) => c.expected.section === "function").map((c) => fnName(c.expected.object)).sort()).toEqual([
      "public.expire_unconfirmed_orders", "public.notify_online_payment_fn", "public.orders_guard_payment_columns_fn",
      "public.razorpay_record_refund",
    ]);
    expect(d.onlyLive.filter((r) => r.section === "function").map((r) => fnName(r.object)).sort()).toEqual([
      "public.razorpay_begin_checkout", "public.razorpay_rate_limit_hit", "public.razorpay_sync_refunds",
    ]);
    expect(d.missing).toEqual([]);
    expect(d.changed.filter((c) => c.expected.section !== "function")).toEqual([]);
    // New: the razorpay_rate_limits table (RLS on, no client privileges, no policy); new functions are service_role only.
    expect(d.onlyLive.filter((r) => r.section === "table_rls").map((r) => `${r.object} ${r.detail}`)).toEqual([
      "public.razorpay_rate_limits kind=r,rls=true,force=false",
    ]);
    expect(d.onlyLive.filter((r) => r.section === "table_grant").map((r) => `${r.object} ${r.detail}`)).toEqual([
      "public.razorpay_rate_limits anon:,authenticated:",
    ]);
    expect(d.onlyLive.filter((r) => ["policy", "trigger"].includes(r.section))).toEqual([]);
    expect(d.onlyLive.filter((r) => r.section === "function_grant").every((r) => r.detail === "anon=false,authenticated=false,service_role=true")).toBe(true);
  });

  it("phase 11 (applied after phase-10/005-007) changes exactly the functions it says it changes", () => {
    const d = diffDrift(mid, after);
    const changedFns = d.changed.filter((c) => c.expected.section === "function").map((c) => c.expected.object.replace(/\(.*/, "")).sort();
    expect(changedFns).toEqual(["public._notification_release_review", "public._notify_enqueue", "public.admin_retry_notification", "public.claim_guest_orders"]);
    const newFns = d.onlyLive.filter((r) => r.section === "function").map((r) => r.object.replace(/\(.*/, "")).sort();
    expect(newFns).toEqual([
      "public._notification_email_valid", "public._notification_fixed_payload", "public._notification_is_client_request",
      "public._notification_recipient_blocked", "public._notification_recipient_trusted", "public._notification_request_source_hash",
      "public._notification_subject_owner", "public._notification_subject_phone_hash", "public._notification_system_triggered",
    ]);
    expect(d.missing).toEqual([]);
    // No grant, policy, RLS flag or trigger changes at all.
    expect(d.changed.filter((c) => c.expected.section !== "function")).toEqual([]);
    expect(d.onlyLive.filter((r) => r.section !== "function" && r.section !== "function_grant")).toEqual([]);
    expect(d.onlyLive.filter((r) => r.section === "function_grant").every((r) => r.detail === "anon=false,authenticated=false,service_role=true")).toBe(true);
  });

  it("diffDrift reads a CSV export and reports missing, changed and format-only rows", () => {
    const fn = before.find((r) => r.section === "function")!;
    const pol = before.find((r) => r.section === "policy")!;
    const csv = [
      "section,object,md5,detail",
      `function,"${fn.object}",${"0".repeat(32)},"${fn.detail}"`,
      `policy,"${pol.object}",${"f".repeat(32)},"${pol.detail}"`,
      `function,"public.supabase_managed()",${"1".repeat(32)},x`,
    ].join("\r\n");
    const d = diffDrift([fn, pol, before.find((r) => r.section === "trigger")!], parseExport(csv));
    expect(d.formatOnly.map((r) => r.object)).toEqual([fn.object]);
    expect(d.changed.map((c) => c.expected.object)).toEqual([pol.object]);
    expect(d.missing).toHaveLength(1);
    expect(d.onlyLive.map((r) => r.object)).toEqual(["public.supabase_managed()"]);
  });

  it.runIf(!!process.env.DRIFT_LIVE_FILE)("LIVE export matches the repository", () => {
    const live = parseExport(readFileSync(process.env.DRIFT_LIVE_FILE!, "utf8"));
    // DRIFT_EXPECTED: unset = today's live chain; "phase10" = after phase-10/005-007; "after" = full sprint apply.
    const which = process.env.DRIFT_EXPECTED === "after" ? after : process.env.DRIFT_EXPECTED === "phase10" ? mid : before;
    const d = diffDrift(which, live);
    const report = [
      `missing on live (${d.missing.length}):`, ...d.missing.map((r) => `  ${r.section} ${r.object}`),
      `different on live (${d.changed.length}):`, ...d.changed.map((c) => `  ${c.expected.section} ${c.expected.object}  expected ${c.expected.md5} [${c.expected.detail}] live ${c.live.md5} [${c.live.detail}]`),
      `format-only (same body, Postgres version formatting) (${d.formatOnly.length})`,
      `only on live, not in the repo (${d.onlyLive.length}):`, ...d.onlyLive.map((r) => `  ${r.section} ${r.object}`),
    ].join("\n");
    console.log(report);
    expect(d.missing.length + d.changed.length, report).toBe(0);
  });
});
