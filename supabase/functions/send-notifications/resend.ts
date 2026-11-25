/**
 * Pure, Deno-free helpers for the Resend REST API (POST https://api.resend.com/emails): building the request
 * and classifying a failed response. Imported by `index.ts` (Deno) and tested by
 * src/test/notifications/resend.test.ts (Vitest).
 */
import type { SendResult } from "./process.ts";

export interface ResendRequestInput {
  from: string;
  replyTo?: string;
  email: { to: string; subject: string; html: string; text: string };
  /** The outbox row's dedupe_key: Resend returns the original result for a repeated key instead of sending
   * a second email. */
  idempotencyKey: string;
  apiKey: string;
}

export function buildResendRequest(input: ResendRequestInput): RequestInit {
  const body: Record<string, unknown> = {
    from: input.from,
    to: [input.email.to],
    subject: input.email.subject,
    html: input.email.html,
    text: input.email.text,
  };
  const replyTo = input.replyTo?.trim();
  if (replyTo) body.reply_to = replyTo;
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.apiKey}`,
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify(body),
  };
}

/** Delay before retrying after a 401/403: an API key, account or sender problem needs an operator, so retrying
 * every minute only floods the logs. */
export const AUTH_FAILURE_DELAY_SECONDS = 15 * 60;
/** Used for a 429 without a usable Retry-After header. */
export const DEFAULT_RATE_LIMIT_DELAY_SECONDS = 60;
export const MAX_DELAY_SECONDS = 60 * 60;

/**
 * Parses a Retry-After header (delta-seconds or an HTTP date) into whole seconds, clamped to [1, MAX_DELAY_SECONDS].
 * Returns undefined when the header is missing or unparsable.
 */
export function parseRetryAfter(header: string | null | undefined, nowMs: number = Date.now()): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  let seconds: number;
  if (/^\d+$/.test(trimmed)) {
    seconds = Number(trimmed);
  } else {
    const at = Date.parse(trimmed);
    if (Number.isNaN(at)) return undefined;
    seconds = Math.ceil((at - nowMs) / 1000);
  }
  return Math.min(Math.max(seconds, 1), MAX_DELAY_SECONDS);
}

/**
 * Permanent: 400 (malformed request) and 422 (validation error, e.g. an invalid recipient or a from-address on an
 * unverified domain). Retrying the same request can never succeed; the row is marked 'failed' at once.
 *
 * Batch-halting (audit M1): 401/403 (API key, account or sender problem) and 429 (rate limit or daily quota). Every
 * other row in the batch would fail the same way, so the batch stops and the rows are deferred WITHOUT consuming an
 * attempt: 401/403 for 15 minutes, 429 for Retry-After (or 60 s; an hour for a daily-quota 429).
 *
 * Temporary (retried with backoff): 409 (idempotency conflict / concurrent request), 5xx, and anything unexpected.
 */
export function classifyResendFailure(status: number, body: Record<string, unknown>, retryAfterHeader?: string | null): SendResult {
  const name = typeof body.name === "string" ? body.name : "";
  const message = typeof body.message === "string" ? body.message : "";
  const detail = [name, message].filter(Boolean).join(": ");
  const error = `resend_error_${status}${detail ? ` ${detail}` : ""}`.slice(0, 1000);
  if (status === 401 || status === 403) {
    return { ok: false, error, permanent: false, haltBatch: true, retryAfterSeconds: AUTH_FAILURE_DELAY_SECONDS };
  }
  if (status === 429) {
    const quota = /quota/i.test(name) || /quota/i.test(message);
    const retryAfterSeconds = parseRetryAfter(retryAfterHeader) ?? (quota ? MAX_DELAY_SECONDS : DEFAULT_RATE_LIMIT_DELAY_SECONDS);
    return { ok: false, error, permanent: false, haltBatch: true, retryAfterSeconds };
  }
  return { ok: false, error, permanent: status === 400 || status === 422 };
}
