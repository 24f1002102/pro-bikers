/**
 * Pure, Deno-free TypeScript: drives one batch of claimed `notification_outbox` rows through
 * `renderEmail()` and an injected `send`/`complete` pair. No Supabase client, no network, no Deno API - the
 * actual Resend call and the `complete_notification` RPC call live in `index.ts` (Deno) and are injected
 * here as plain async functions, which is what lets this file be unit-tested with Vitest
 * (src/test/notifications/process.test.ts) in plain Node.
 *
 * Failure classes (v2, see supabase/sql/phase-05/004_notification_events_v2.sql):
 *   - permanent: retrying cannot help (unknown event, no recipient, the provider rejected the request as
 *     invalid). The row is marked 'failed' at once; an admin can retry it after fixing the cause.
 *   - temporary: anything else (network error, provider 5xx, rate limit, auth/config problems that an
 *     operator can fix). The row is retried on the backoff schedule.
 */
import { renderEmail, PermanentRenderError, type NotificationRow, type RenderOptions } from "./templates.ts";

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
  /** True when retrying the same request can never succeed. */
  permanent?: boolean;
  /** True when every remaining row would fail the same way (provider 401/403/429): stop the batch and defer. */
  haltBatch?: boolean;
  /** With haltBatch: how long to wait before these rows are tried again. */
  retryAfterSeconds?: number;
}

/** Sends one rendered email for `row` (via Resend, in `index.ts`). Returns `{ ok: false, error, permanent }`
 * for a provider failure; a thrown exception (e.g. a network error) is treated as a temporary failure. */
export type SendFn = (
  row: NotificationRow,
  email: { subject: string; html: string; text: string; to: string }
) => Promise<SendResult>;

/** Reports the outcome back (via `complete_notification`, in `index.ts`). */
export type CompleteFn = (id: string, ok: boolean, error?: string, providerId?: string, permanent?: boolean) => Promise<void>;

/** Puts claimed rows back to 'pending' after `delaySeconds` WITHOUT consuming an attempt (defer_notifications). */
export type DeferFn = (ids: string[], delaySeconds: number, error: string) => Promise<void>;

export interface ProcessDeps {
  send: SendFn;
  complete: CompleteFn;
  /** Optional: without it a batch-halting failure falls back to a normal temporary failure for that row, and the
   * rest of the batch is left 'sending' for claim_notifications to reclaim when the lease expires. */
  defer?: DeferFn;
  renderOptions?: RenderOptions;
  /** Pause (ms) between two provider calls. Resend's default limit is 2 requests/second; without pacing a
   * 20-row batch trips 429 and burns retry attempts. Default 0 (tests); index.ts passes the real value. */
  paceMs?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Time budget (ms) for the whole batch. Before each provider call, if the budget is spent, the row and every row
   * not yet attempted are handed back via `defer` (attempt refunded) instead of being sent. This keeps a run inside
   * the scheduler's 60 s HTTP timeout and the Edge Function wall clock. Default: no budget (tests). */
  budgetMs?: number;
  /** Injected for tests. */
  now?: () => number;
}

export interface ProcessSummary {
  claimed: number;
  sent: number;
  failed: number;
  /** Rows handed back to the queue without consuming an attempt (after a batch-halting provider response). */
  deferred: number;
  /** Set when the batch stopped early, e.g. "resend_error_429" or "time_budget_exhausted". */
  halted?: string;
  errors: Array<{ id: string; error: string; permanent: boolean }>;
}

/**
 * Processes one claimed batch: render -> send -> complete, for each row in order. One row's failure never
 * stops the batch. If `complete()` itself throws, the row stays 'sending' until claim_notifications'
 * 10-minute staleness window reclaims it (Resend's Idempotency-Key, equal to the row's dedupe_key, prevents
 * a duplicate email in that case).
 */
export async function processBatch(rows: NotificationRow[], deps: ProcessDeps): Promise<ProcessSummary> {
  const summary: ProcessSummary = { claimed: rows.length, sent: 0, failed: 0, deferred: 0, errors: [] };

  const fail = async (row: NotificationRow, error: string, permanent: boolean) => {
    summary.failed++;
    summary.errors.push({ id: row.id, error, permanent });
    await deps.complete(row.id, false, error, undefined, permanent).catch(() => {});
  };

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  let sentToProvider = 0;

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    let email;
    try {
      email = renderEmail(row, deps.renderOptions ?? {});
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // An unknown event is permanent; any other render error means a malformed payload, which a retry with
      // the same payload cannot fix either.
      await fail(row, message, true);
      continue;
    }

    if (!row.recipient) {
      await fail(row, "no_recipient", true);
      continue;
    }

    if (sentToProvider > 0 && (deps.paceMs ?? 0) > 0) await sleep(deps.paceMs!);

    // Time budget: never START a provider call once the budget is spent. The unsent rows go back to the queue with
    // their attempt refunded; the next tick picks them up. Nothing is marked failed.
    if (deps.budgetMs !== undefined && now() - startedAt >= deps.budgetMs) {
      summary.halted = "time_budget_exhausted";
      if (deps.defer) {
        const ids = rows.slice(index).map((r) => r.id);
        try {
          await deps.defer(ids, 5, "time_budget_exhausted");
          summary.deferred += ids.length;
        } catch (e) {
          summary.errors.push({ id: row.id, error: `defer_failed:${e instanceof Error ? e.message : String(e)}`, permanent: false });
        }
      }
      break;
    }
    sentToProvider++;

    let result: SendResult;
    try {
      result = await deps.send(row, { ...email, to: row.recipient });
    } catch (e) {
      await fail(row, e instanceof Error ? e.message : String(e), false);
      continue;
    }

    if (result.ok) {
      try {
        await deps.complete(row.id, true, undefined, result.providerId, false);
        summary.sent++;
      } catch (e) {
        // The email went out but could not be recorded. Count it as sent: a reclaim resends with the same
        // Idempotency-Key, which Resend de-duplicates.
        summary.sent++;
        summary.errors.push({ id: row.id, error: `complete_failed:${e instanceof Error ? e.message : String(e)}`, permanent: false });
      }
    } else if (result.haltBatch) {
      const error = result.error ?? "send_failed";
      summary.halted = error;
      if (deps.defer) {
        // This row and every row not yet attempted go back to the queue with their attempt refunded.
        const ids = rows.slice(index).map((r) => r.id);
        try {
          await deps.defer(ids, result.retryAfterSeconds ?? 60, error);
          summary.deferred += ids.length;
        } catch (e) {
          summary.errors.push({ id: row.id, error: `defer_failed:${e instanceof Error ? e.message : String(e)}`, permanent: false });
        }
      } else {
        await fail(row, error, false);
      }
      break;
    } else {
      await fail(row, result.error ?? "send_failed", result.permanent === true);
    }
  }

  return summary;
}

export { PermanentRenderError };
