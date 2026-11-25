// @vitest-environment node
/**
 * Integration test of the real sending pipeline (audit M5): processBatch -> renderEmail -> applyRecipientPolicy ->
 * buildResendRequest -> fetch -> classifyResendFailure -> complete/defer, with only `fetch` and the database calls
 * faked. Asserts what actually leaves the function: recipient redirection, sender enforcement, no cc/bcc, the
 * idempotency key, the 10 s timeout and the batch-level handling of 401/403/429.
 */
import { describe, it, expect, vi } from "vitest";
import { processBatch } from "../../../supabase/functions/send-notifications/process";
import { createResendSender, RESEND_API_URL, type FetchLike } from "../../../supabase/functions/send-notifications/pipeline";
import { resolveEmailConfig, DEFAULT_TEST_SENDER, type EmailConfig } from "../../../supabase/functions/send-notifications/config";
import type { NotificationRow } from "../../../supabase/functions/send-notifications/templates";

const OWNER = "owner@example.com";

function config(env: Record<string, string>): EmailConfig {
  const r = resolveEmailConfig((k) => env[k]);
  if (!r.ok) throw new Error("bad test config");
  return r.config;
}
const TEST = config({ EMAIL_TEST_RECIPIENT: OWNER, NOTIFY_FROM: "ProBikers <orders@unverified.example>" });
const PROD = config({ EMAIL_MODE: "production", NOTIFY_FROM: "ProBikers <orders@probikers.example>" });

function row(id: string, overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id,
    event: "order_placed",
    recipient: `customer-${id}@gmail.com`,
    audience: "customer",
    subject_ref: null,
    payload: { store_name: "Pro Bikers", order_number: `PB-${id}`, customer_name: "Asha", items: [], total_amount: 100, has_account: false },
    dedupe_key: `order_placed:${id}:customer`,
    status: "sending",
    attempts: 1,
    next_attempt_at: "2026-11-24T00:00:00Z",
    last_error: null,
    provider_id: null,
    created_at: "2026-11-24T00:00:00Z",
    sent_at: null,
    ...overrides,
  };
}

type Captured = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function fakeFetch(responder: (n: number) => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return responder(calls.length);
  };
  return { fn, calls };
}

const ok = (n: number) => new Response(JSON.stringify({ id: `prov-${n}` }), { status: 200 });

async function run(rows: NotificationRow[], cfg: EmailConfig, fetchFn: FetchLike, timeoutMs?: number) {
  const complete = vi.fn(async () => {});
  const defer = vi.fn(async () => {});
  const summary = await processBatch(rows, {
    send: createResendSender({ config: cfg, apiKey: "re_test_key", fetchFn, timeoutMs }),
    complete,
    defer,
  });
  return { summary, complete, defer };
}

describe("sending pipeline: test mode", () => {
  it("redirects every customer and store email to the test inbox only, from the shared sender, with no cc/bcc", async () => {
    const { fn, calls } = fakeFetch(ok);
    const rows = [
      row("a"),
      row("b", { audience: "store", recipient: "store@probikers.example", event: "enquiry_received",
        payload: { store_name: "Pro Bikers", customer_name: "Ravi", subject: "Hi", message: "x", received_at: "2026-11-24T00:00:00Z" } }),
      row("c", { event: "welcome", payload: { store_name: "Pro Bikers", customer_name: "Asha" } }),
    ];
    const { summary, complete } = await run(rows, TEST, fn);

    expect(summary).toMatchObject({ claimed: 3, sent: 3, failed: 0, deferred: 0 });
    expect(calls).toHaveLength(3);
    for (const [i, call] of calls.entries()) {
      expect(call.url).toBe(RESEND_API_URL);
      expect(call.body.to).toEqual([OWNER]);
      expect(call.body.from).toBe(DEFAULT_TEST_SENDER); // NOTIFY_FROM ignored in test mode
      for (const field of ["cc", "bcc", "reply_to"]) expect(call.body).not.toHaveProperty(field);
      expect(Object.keys(call.body).sort()).toEqual(["from", "html", "subject", "text", "to"]);
      expect(String(call.body.subject)).toMatch(/^\[TEST\] /);
      // The real address never appears anywhere in what is sent; only its masked form.
      const raw = JSON.stringify(call.body);
      expect(raw).not.toContain(rows[i].recipient!);
      expect(raw).toContain(`${rows[i].recipient![0]}***@`);
      expect(call.headers["Idempotency-Key"]).toBe(`test:${rows[i].dedupe_key}`);
    }
    expect(complete).toHaveBeenCalledWith("a", true, undefined, "prov-1", false);
  });

  it("production mode sends to the real recipient from the verified sender", async () => {
    const { fn, calls } = fakeFetch(ok);
    await run([row("p")], PROD, fn);
    expect(calls[0].body.to).toEqual(["customer-p@gmail.com"]);
    expect(calls[0].body.from).toBe("ProBikers <orders@probikers.example>");
    expect(calls[0].headers["Idempotency-Key"]).toBe("order_placed:p:customer");
    expect(String(calls[0].body.subject)).not.toMatch(/TEST/);
  });
});

describe("sending pipeline: provider failures", () => {
  it.each([401, 403])("%i stops the batch and defers every remaining row for 15 minutes without failing any", async (status) => {
    const { fn, calls } = fakeFetch((n) => (n === 1 ? ok(n) : new Response(JSON.stringify({ name: "restricted_api_key" }), { status })));
    const { summary, complete, defer } = await run([row("1"), row("2"), row("3"), row("4")], TEST, fn);
    expect(calls).toHaveLength(2); // row 3 and 4 never reach the provider
    expect(summary).toMatchObject({ sent: 1, failed: 0, deferred: 3, halted: expect.stringContaining(`resend_error_${status}`) });
    expect(defer).toHaveBeenCalledWith(["2", "3", "4"], 900, expect.stringContaining(`resend_error_${status}`));
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("429 respects Retry-After", async () => {
    const { fn } = fakeFetch(() => new Response("{}", { status: 429, headers: { "retry-after": "42" } }));
    const { defer, summary } = await run([row("1"), row("2")], TEST, fn);
    expect(defer).toHaveBeenCalledWith(["1", "2"], 42, "resend_error_429");
    expect(summary.failed).toBe(0);
  });

  it("422 is a permanent failure for that row only; the batch continues", async () => {
    const { fn } = fakeFetch((n) => (n === 1 ? new Response(JSON.stringify({ name: "validation_error" }), { status: 422 }) : ok(n)));
    const { summary, complete } = await run([row("1"), row("2")], TEST, fn);
    expect(summary).toMatchObject({ sent: 1, failed: 1, deferred: 0 });
    expect(complete).toHaveBeenCalledWith("1", false, "resend_error_422 validation_error", undefined, true);
  });

  it("times out after the configured limit and records a temporary failure (M4)", async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const { summary, complete } = await run([row("1")], TEST, hanging, 20);
    expect(summary).toMatchObject({ sent: 0, failed: 1 });
    expect(complete).toHaveBeenCalledWith("1", false, "resend_timeout", undefined, false);
  });

  it("a network error is temporary and does not leak the API key", async () => {
    const { summary, complete } = await run([row("1")], TEST, async () => { throw new TypeError("fetch failed"); });
    expect(summary.failed).toBe(1);
    expect(complete).toHaveBeenCalledWith("1", false, "network_error: fetch failed", undefined, false);
    expect(JSON.stringify(summary)).not.toContain("re_test_key");
  });
});
