/**
 * Pure, Deno-free TypeScript: drives one batch of claimed `notification_outbox` rows through
 * `renderEmail()` and an injected `send`/`complete` pair. No Supabase client, no network, no Deno API - the
 * actual Resend call and the `complete_notification` RPC call live in `index.ts` (Deno) and are injected
 * here as plain async functions, which is what lets this file be unit-tested with Vitest
 * (src/test/notifications/process.test.ts) in plain Node.
 */
import { renderEmail, type NotificationRow } from "./templates.ts";

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

/** Sends one rendered email for `row` (via Resend, in `index.ts`). Never throws for an ordinary provider
 * failure - it returns `{ ok: false, error }` instead; `processBatch` also tolerates a thrown exception
 * (e.g. a network error) from this function, treating it the same as `{ ok: false }`. */
export type SendFn = (
  row: NotificationRow,
  email: { subject: string; html: string; text: string; to: string }
) => Promise<SendResult>;

/** Reports the outcome back (via `complete_notification`, in `index.ts`). */
export type CompleteFn = (id: string, ok: boolean, error?: string, providerId?: string) => Promise<void>;

export interface ProcessDeps {
  send: SendFn;
  complete: CompleteFn;
}

export interface ProcessSummary {
  claimed: number;
  sent: number;
  failed: number;
  errors: Array<{ id: string; error: string }>;
}

/**
 * Processes one claimed batch: render -> send -> complete, for each row in order. A row with no recipient
 * (`status: 'skipped'`, per the contract) is never claimed by `claim_notifications` in the first place
 * (claiming only ever selects 'pending'/'sending' rows), so every row passed in here is expected to have a
 * `recipient`; `send` is still responsible for checking that itself, since this function has no database
 * access to verify it.
 *
 * One row's rendering/sending/completing failure never stops the batch: each row is wrapped in its own
 * try/catch, so a thrown exception (malformed payload, a `renderEmail` bug, a network error from `send`)
 * is caught and reported through `complete(id, false, message)` exactly like an ordinary `{ ok: false }`
 * result, and processing continues with the next row.
 */
export async function processBatch(rows: NotificationRow[], deps: ProcessDeps): Promise<ProcessSummary> {
  const summary: ProcessSummary = { claimed: rows.length, sent: 0, failed: 0, errors: [] };

  for (const row of rows) {
    try {
      const email = renderEmail(row);
      const result = await deps.send(row, { ...email, to: row.recipient ?? "" });
      if (result.ok) {
        await deps.complete(row.id, true, undefined, result.providerId);
        summary.sent++;
      } else {
        const error = result.error ?? "send_failed";
        await deps.complete(row.id, false, error);
        summary.failed++;
        summary.errors.push({ id: row.id, error });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      summary.failed++;
      summary.errors.push({ id: row.id, error: message });
      // complete() reports the failure back to the outbox; if even THAT throws (e.g. the DB call itself
      // failed), swallow it rather than let one row's double failure abort the whole batch - the row simply
      // stays 'sending' until claim_notifications' 10-minute staleness window reclaims it.
      await deps.complete(row.id, false, message).catch(() => {});
    }
  }

  return summary;
}
