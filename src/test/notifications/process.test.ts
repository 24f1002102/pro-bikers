// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/process.ts by relative import - a pure, Deno-free module. The
 * `send`/`complete` dependencies are injected fakes; no network, no Supabase client, no Deno runtime. See
 * docs/orchestration/phase-05-contract.md "Edge Function" and "v2".
 */
import { describe, it, expect, vi } from "vitest";
import { processBatch, type SendResult } from "../../../supabase/functions/send-notifications/process";
import type { NotificationRow } from "../../../supabase/functions/send-notifications/templates";

function makeRow(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: overrides.id ?? "11111111-1111-1111-1111-111111111111",
    event: "order_placed",
    recipient: "customer@example.com",
    audience: "customer",
    subject_ref: "22222222-2222-2222-2222-222222222222",
    payload: { store_name: "Pro Bikers", order_number: "PB-1", customer_name: "Asha", items: [], total_amount: 100, has_account: true },
    dedupe_key: "order_placed:test:customer",
    status: "sending",
    attempts: 1,
    next_attempt_at: "2026-11-18T00:00:00Z",
    last_error: null,
    provider_id: null,
    created_at: "2026-11-18T00:00:00Z",
    sent_at: null,
    ...overrides,
  };
}

type Email = { subject: string; html: string; text: string; to: string };

describe("processBatch", () => {
  it("sends a successful row and completes it with ok=true and the provider id", async () => {
    const send = vi.fn(async (_row: NotificationRow, _email: Email): Promise<SendResult> => ({ ok: true, providerId: "resend-123" }));
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary).toEqual({ claimed: 1, sent: 1, failed: 0, deferred: 0, errors: [] });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(row);
    expect(send.mock.calls[0][1]).toMatchObject({ to: "customer@example.com" });
    expect(complete).toHaveBeenCalledWith(row.id, true, undefined, "resend-123", false);
  });

  it("passes renderOptions through to the templates (site links)", async () => {
    const send = vi.fn(async (_row: NotificationRow, _email: Email): Promise<SendResult> => ({ ok: true }));
    await processBatch([makeRow()], { send, complete: async () => {}, renderOptions: { siteUrl: "https://shop.example.com" } });
    expect(send.mock.calls[0][1].html).toContain("https://shop.example.com/dashboard");
  });

  it("a temporary provider error completes with permanent=false (will be retried)", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: "resend_error_429" }));
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1, deferred: 0, errors: [{ id: row.id, error: "resend_error_429", permanent: false }] });
    expect(complete).toHaveBeenCalledWith(row.id, false, "resend_error_429", undefined, false);
  });

  it("a permanent provider error completes with permanent=true (no retry)", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: "resend_error_422 validation_error", permanent: true }));
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary.errors).toEqual([{ id: row.id, error: "resend_error_422 validation_error", permanent: true }]);
    expect(complete).toHaveBeenCalledWith(row.id, false, "resend_error_422 validation_error", undefined, true);
  });

  it("a thrown exception from send() (network) is temporary", async () => {
    const send = vi.fn(async (): Promise<SendResult> => {
      throw new Error("network timeout");
    });
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary.failed).toBe(1);
    expect(summary.errors).toEqual([{ id: row.id, error: "network timeout", permanent: false }]);
    expect(complete).toHaveBeenCalledWith(row.id, false, "network timeout", undefined, false);
  });

  it("an unknown event is a permanent failure and send() is never called", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
    const complete = vi.fn(async () => {});
    const row = makeRow({ event: "not_a_real_event" });

    const summary = await processBatch([row], { send, complete });

    expect(send).not.toHaveBeenCalled();
    expect(summary.errors[0]).toMatchObject({ permanent: true });
    expect(summary.errors[0].error).toMatch(/unknown_event/);
    expect(complete).toHaveBeenCalledWith(row.id, false, expect.stringMatching(/unknown_event/), undefined, true);
  });

  it("a row with no recipient is a permanent failure and send() is never called", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
    const complete = vi.fn(async () => {});
    const row = makeRow({ recipient: null });

    await processBatch([row], { send, complete });

    expect(send).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith(row.id, false, "no_recipient", undefined, true);
  });

  it("never lets complete() throwing abort the batch", async () => {
    const send = vi.fn(async (): Promise<SendResult> => {
      throw new Error("boom");
    });
    const complete = vi.fn(async () => {
      throw new Error("db unreachable");
    });

    await expect(processBatch([makeRow({ id: "a" }), makeRow({ id: "b" })], { send, complete })).resolves.toMatchObject({ failed: 2 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("an email that was sent but could not be recorded still counts as sent (Idempotency-Key covers the reclaim)", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, providerId: "resend-x" }));
    const complete = vi.fn(async () => {
      throw new Error("db unreachable");
    });

    const summary = await processBatch([makeRow()], { send, complete });

    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(0);
    expect(summary.errors[0].error).toMatch(/^complete_failed:/);
  });

  it("processes a mixed batch independently", async () => {
    const rows = [
      makeRow({ id: "a" }),
      makeRow({ id: "b" }),
      makeRow({ id: "c", event: "not_a_real_event" }),
      makeRow({ id: "d" }),
    ];
    const send = vi.fn(async (r: NotificationRow): Promise<SendResult> => {
      if (r.id === "a") return { ok: true, providerId: "resend-a" };
      if (r.id === "b") return { ok: false, error: "resend_error_500" };
      if (r.id === "d") return { ok: false, error: "resend_error_400", permanent: true };
      throw new Error("should not reach send() for row c");
    });
    const complete = vi.fn(async () => {});

    const summary = await processBatch(rows, { send, complete });

    expect(summary).toMatchObject({ claimed: 4, sent: 1, failed: 3 });
    expect(complete).toHaveBeenCalledTimes(4);
    expect(complete).toHaveBeenCalledWith("a", true, undefined, "resend-a", false);
    expect(complete).toHaveBeenCalledWith("b", false, "resend_error_500", undefined, false);
    expect(complete).toHaveBeenCalledWith("c", false, expect.stringMatching(/unknown_event/), undefined, true);
    expect(complete).toHaveBeenCalledWith("d", false, "resend_error_400", undefined, true);
  });

  it("an empty batch returns a zeroed summary and calls neither send nor complete", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
    const complete = vi.fn(async () => {});

    expect(await processBatch([], { send, complete })).toEqual({ claimed: 0, sent: 0, failed: 0, deferred: 0, errors: [] });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});

describe("processBatch pacing", () => {
  it("waits paceMs between provider calls, but not before the first or for unsendable rows", async () => {
    const sleep = vi.fn(async (_ms: number) => {});
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, providerId: "p" }));
    const rows = [makeRow({ id: "a" }), makeRow({ id: "b", recipient: null }), makeRow({ id: "c" }), makeRow({ id: "d" })];
    await processBatch(rows, { send, complete: async () => {}, paceMs: 600, sleep });
    expect(send).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(600);
  });

  it("does not sleep when paceMs is unset", async () => {
    const sleep = vi.fn(async (_ms: number) => {});
    await processBatch([makeRow({ id: "a" }), makeRow({ id: "c" })], { send: async () => ({ ok: true }), complete: async () => {}, sleep });
    expect(sleep).not.toHaveBeenCalled();
  });

  describe("time budget (scheduler timeout compatibility)", () => {
    it("stops before the next provider call once the budget is spent, and defers the rest without failing them", async () => {
      let clock = 0;
      const rows = [makeRow({ id: "a" }), makeRow({ id: "b" }), makeRow({ id: "c" })];
      const send = vi.fn(async (): Promise<SendResult> => {
        clock += 30_000; // each send takes 30 s
        return { ok: true, providerId: "p" };
      });
      const complete = vi.fn(async () => {});
      const defer = vi.fn(async () => {});

      const summary = await processBatch(rows, { send, complete, defer, budgetMs: 50_000, now: () => clock });

      expect(send).toHaveBeenCalledTimes(2); // a at 0 s, b at 30 s; c would start at 60 s > 50 s
      expect(summary).toMatchObject({ claimed: 3, sent: 2, failed: 0, deferred: 1, halted: "time_budget_exhausted" });
      expect(defer).toHaveBeenCalledWith(["c"], 5, "time_budget_exhausted");
      expect(complete).not.toHaveBeenCalledWith("c", false, expect.anything(), undefined, expect.anything());
    });

    it("sent rows stay sent when the budget runs out: they are completed before the budget check of the next row", async () => {
      let clock = 0;
      const complete = vi.fn(async () => {});
      const send = vi.fn(async (): Promise<SendResult> => { clock += 100_000; return { ok: true, providerId: "p" }; });
      await processBatch([makeRow({ id: "a" }), makeRow({ id: "b" })], { send, complete, defer: async () => {}, budgetMs: 50_000, now: () => clock });
      expect(complete).toHaveBeenCalledWith("a", true, undefined, "p", false);
      expect(complete).toHaveBeenCalledTimes(1);
    });

    it("no budget configured: every row is attempted", async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
      const summary = await processBatch([makeRow({ id: "a" }), makeRow({ id: "b" })], { send, complete: async () => {} });
      expect(summary.sent).toBe(2);
      expect(summary.halted).toBeUndefined();
    });
  });
});
