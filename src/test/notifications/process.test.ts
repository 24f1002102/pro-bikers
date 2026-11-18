// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/process.ts by relative import - a pure, Deno-free module. The
 * `send`/`complete` dependencies are injected fakes; no network, no Supabase client, no Deno runtime. See
 * docs/orchestration/phase-05-contract.md "Edge Function".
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
    payload: { store_name: "Pro Bikers", order_number: "PB-1", customer_name: "Asha", items: [], total_amount: 100 },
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

describe("processBatch", () => {
  it("sends a successful row and completes it with ok=true and the provider id", async () => {
    const send = vi.fn(async (_row: NotificationRow, _email: { subject: string; html: string; text: string; to: string }): Promise<SendResult> => ({
      ok: true,
      providerId: "resend-123",
    }));
    const complete = vi.fn(async (_id: string, _ok: boolean, _error?: string, _providerId?: string) => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary).toEqual({ claimed: 1, sent: 1, failed: 0, errors: [] });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(row);
    expect(send.mock.calls[0][1]).toMatchObject({ to: "customer@example.com" });
    expect(complete).toHaveBeenCalledWith(row.id, true, undefined, "resend-123");
  });

  it("records a provider error (send resolves with ok:false) and completes it with ok=false", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: "resend_error_429" }));
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary).toEqual({ claimed: 1, sent: 0, failed: 1, errors: [{ id: row.id, error: "resend_error_429" }] });
    expect(complete).toHaveBeenCalledWith(row.id, false, "resend_error_429");
  });

  it("catches a thrown exception from send() and still reports it via complete()", async () => {
    const send = vi.fn(async (): Promise<SendResult> => {
      throw new Error("network timeout");
    });
    const complete = vi.fn(async () => {});
    const row = makeRow();

    const summary = await processBatch([row], { send, complete });

    expect(summary.failed).toBe(1);
    expect(summary.errors).toEqual([{ id: row.id, error: "network timeout" }]);
    expect(complete).toHaveBeenCalledWith(row.id, false, "network timeout");
  });

  it("catches a thrown exception from renderEmail (unknown event) without ever calling send()", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
    const complete = vi.fn(async () => {});
    const row = makeRow({ event: "not_a_real_event" });

    const summary = await processBatch([row], { send, complete });

    expect(send).not.toHaveBeenCalled();
    expect(summary.failed).toBe(1);
    expect(summary.errors[0].error).toMatch(/unknown_event/);
    expect(complete).toHaveBeenCalledWith(row.id, false, expect.stringMatching(/unknown_event/));
  });

  it("never lets complete() itself throwing abort the batch", async () => {
    const send = vi.fn(async (): Promise<SendResult> => {
      throw new Error("boom");
    });
    const complete = vi.fn(async () => {
      throw new Error("db unreachable");
    });
    const row = makeRow();

    await expect(processBatch([row], { send, complete })).resolves.toMatchObject({ failed: 1 });
  });

  it("processes a mixed batch independently: one success, one provider failure, one thrown exception", async () => {
    const rows = [
      makeRow({ id: "a", event: "order_placed" }),
      makeRow({ id: "b", event: "order_placed" }),
      makeRow({ id: "c", event: "not_a_real_event" }),
    ];
    const send = vi.fn(async (row: NotificationRow): Promise<SendResult> => {
      if (row.id === "a") return { ok: true, providerId: "resend-a" };
      if (row.id === "b") return { ok: false, error: "resend_error_500" };
      throw new Error("should not reach send() for row c");
    });
    const completedCalls: unknown[] = [];
    const complete = vi.fn(async (...args: unknown[]) => {
      completedCalls.push(args);
    });

    const summary = await processBatch(rows, { send, complete });

    expect(summary.claimed).toBe(3);
    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(2);
    expect(summary.errors.map((e) => e.id).sort()).toEqual(["b", "c"]);
    expect(complete).toHaveBeenCalledTimes(3);
    expect(complete).toHaveBeenCalledWith("a", true, undefined, "resend-a");
    expect(complete).toHaveBeenCalledWith("b", false, "resend_error_500");
    expect(complete).toHaveBeenCalledWith("c", false, expect.stringMatching(/unknown_event/));
  });

  it("an empty batch returns a zeroed summary and calls neither send nor complete", async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true }));
    const complete = vi.fn(async () => {});

    const summary = await processBatch([], { send, complete });

    expect(summary).toEqual({ claimed: 0, sent: 0, failed: 0, errors: [] });
    expect(send).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});
