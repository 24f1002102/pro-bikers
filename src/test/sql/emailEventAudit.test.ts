// @vitest-environment node
/**
 * Email integrity audit (sprint 2026-11-26, S2, owner directive after ORCH review 1). On the owner's full apply order
 * (today's LIVE chain + phase-10/005-007 + phase-11/001-002) it reads the FINAL body of every public function, finds
 * every _notify_enqueue / _notify_store call and proves, for each event the database can emit:
 *   1. send-notifications has a template for it (KNOWN_EVENTS) and renders it for every audience it is sent to,
 *      including the fixed-content form used for untrusted customer recipients (phase-11);
 *   2. its dedupe key is per subject (built with ||, never a constant), and the outbox enforces dedupe_key
 *      UNIQUE NOT NULL with ON CONFLICT DO NOTHING in _notify_enqueue;
 *   3. in EMAIL_MODE=test it is redirected to EMAIL_TEST_RECIPIENT (the policy is event-agnostic; proven per event).
 * It also lists templates no SQL emits (dead templates) so a future removal is deliberate.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createLiveDb, readSql, PHASE_10_SPRINT, PHASE_11 } from "./supabaseDb";
import { renderEmail, KNOWN_EVENTS, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";
import { applyRecipientPolicy, resolveEmailConfig } from "../../../supabase/functions/send-notifications/config";

type Call = { fn: string; caller: string; event: string; audience: "customer" | "store" | "dynamic"; dedupe: string };

/** Splits the argument list starting at `open` (index of "(") into top-level arguments; respects quotes/parens. */
function argsAt(src: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === "'") {
      const end = src.indexOf("'", i + 1);
      cur += src.slice(i, end + 1);
      i = end;
      continue;
    }
    if (ch === "(") {
      depth++;
      if (depth === 1) continue;
    } else if (ch === ")") {
      depth--;
      if (depth === 0) {
        args.push(cur.trim());
        return args;
      }
    } else if (ch === "," && depth === 1) {
      args.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  throw new Error("unbalanced call");
}

function callsIn(caller: string, src: string): Call[] {
  const out: Call[] = [];
  const re = /_notify_(enqueue|store)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const args = argsAt(src, m.index + m[0].length - 1);
    const event = args[0].match(/^'([a-z_]+)'$/)?.[1];
    if (!event) continue; // wrappers forwarding p_event (e.g. _notify_store itself)
    const audience = m[1] === "store" ? "store" : (args[1].match(/^'(customer|store)'$/)?.[1] as Call["audience"]) ?? "dynamic";
    out.push({ fn: m[1], caller, event, audience, dedupe: args[args.length - 1] });
  }
  return out;
}

const BASE: Omit<NotificationRow, "event" | "audience" | "payload"> = {
  id: "11111111-1111-1111-1111-111111111111",
  recipient: "someone@example.com",
  subject_ref: "22222222-2222-2222-2222-222222222222",
  dedupe_key: "audit",
  status: "sending",
  attempts: 1,
  next_attempt_at: "2026-11-26T00:00:00Z",
  last_error: null,
  provider_id: null,
  created_at: "2026-11-26T00:00:00Z",
  sent_at: null,
};

describe("email event audit (live + phase-10/005-007 + phase-11)", () => {
  let calls: Call[];
  let outboxDdl: { unique: boolean; notnull: boolean };
  let enqueueSrc: string;

  beforeAll(async () => {
    const sb = await createLiveDb();
    for (const f of [...PHASE_10_SPRINT, ...PHASE_11]) await sb.script(readSql(f));
    const fns = (await sb.db.query<{ proname: string; src: string }>(
      `SELECT p.proname, p.prosrc AS src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'`)).rows;
    calls = fns.flatMap((f) => callsIn(f.proname, f.src.replace(/--[^\n]*/g, "")));
    enqueueSrc = fns.find((f) => f.proname === "_notify_enqueue")!.src;
    const col = (await sb.db.query<{ notnull: boolean; unique: boolean }>(
      `SELECT a.attnotnull AS notnull,
              EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisunique AND i.indpred IS NULL AND i.indkey::text = a.attnum::text) AS unique
       FROM pg_attribute a WHERE a.attrelid = 'notification_outbox'::regclass AND a.attname = 'dedupe_key'`)).rows[0];
    outboxDdl = col;
    await sb.db.close();
  }, 240_000);

  it("finds the emitting calls (sanity)", () => {
    expect(calls.length).toBeGreaterThan(20);
  });

  it("every event the database can emit has a template (none missing)", () => {
    const emitted = [...new Set(calls.map((c) => c.event))].sort();
    const missing = emitted.filter((e) => !(KNOWN_EVENTS as readonly string[]).includes(e));
    expect(missing, "events with no template").toEqual([]);
    // Recorded for the handoff: the complete emitted set.
    expect(emitted).toEqual([
      "enquiry_received", "estimate_decided", "estimate_ready", "order_placed", "order_status", "payment_received",
      "payment_refund_required", "payment_refunded", "product_query_received", "query_reply", "review_reply",
      "service_booked", "service_rescheduled", "service_status", "welcome",
    ]);
  });

  it("no dead templates: every KNOWN_EVENT is emitted by some SQL function", () => {
    const emitted = new Set(calls.map((c) => c.event));
    expect(KNOWN_EVENTS.filter((e) => !emitted.has(e))).toEqual([]);
  });

  it("every call has a per-subject dedupe key (built with ||, never a constant or NULL)", () => {
    const bad = calls.filter((c) => !c.dedupe.includes("||") || /^null$/i.test(c.dedupe));
    expect(bad.map((c) => `${c.caller}: ${c.event} -> ${c.dedupe}`)).toEqual([]);
    expect(outboxDdl).toEqual({ unique: true, notnull: true });
    expect(enqueueSrc).toMatch(/ON CONFLICT \(dedupe_key\) DO NOTHING/);
  });

  it("customer and store copies of the same event never share a dedupe key", () => {
    const byKey = new Map<string, Set<string>>();
    for (const c of calls) {
      const prefix = c.dedupe.replace(/\s+/g, " ");
      if (!byKey.has(prefix)) byKey.set(prefix, new Set());
      byKey.get(prefix)!.add(c.audience);
    }
    const shared = [...byKey.entries()].filter(([, a]) => a.has("customer") && a.has("store")).map(([k]) => k);
    expect(shared).toEqual([]);
  });

  it("every (event, audience) renders, full and fixed-content, and is redirected in test mode", () => {
    const cfg = resolveEmailConfig((k) => ({ EMAIL_MODE: "test", EMAIL_TEST_RECIPIENT: "owner-test@example.com" } as Record<string, string>)[k]);
    if (!cfg.ok) throw new Error("test-mode config rejected");
    const pairs = [...new Set(calls.map((c) => `${c.event}|${c.audience}`))].sort();
    expect(pairs.some((p) => p.endsWith("|dynamic"))).toBe(false);
    const payload = {
      store_name: "Pro Bikers", order_number: "PB-261126-00001", reference: "SR-261126-0001", customer_name: "Asha",
      total_amount: 1000, items: [{ name: "Helmet", quantity: 1, line_total: 1000 }], payment_method: "razorpay",
      razorpay_payment_id: "pay_Audit1", refund_reason: "refund_failed", order_status: "confirmed", status: "confirmed",
      package_name: "Safety check", date: "2026-11-30", slot_label: "10:00", price: 499, product_name: "Helmet",
      reply: "Thanks", estimate_total: 800, decision: "approved",
    };
    for (const pair of pairs) {
      const [event, audience] = pair.split("|") as [string, "customer" | "store"];
      const variants = audience === "customer" ? ["full", "fixed"] : [undefined];
      for (const policy of variants) {
        const row = { ...BASE, event, audience, payload: policy ? { ...payload, content_policy: policy } : payload } as NotificationRow;
        const email = renderEmail(row, { siteUrl: "https://example.com" });
        expect(email.subject.length, pair).toBeGreaterThan(0);
        expect(email.text.length, pair).toBeGreaterThan(0);
        const sent = applyRecipientPolicy(cfg.config, { to: "real-customer@example.com", ...email });
        expect(sent.to, pair).toBe("owner-test@example.com");
        expect(sent.subject.startsWith("[TEST] "), pair).toBe(true);
        expect(sent.html, pair).toContain("TEST MODE - this email would have been sent to: r***@example.com");
      }
    }
  });
});
