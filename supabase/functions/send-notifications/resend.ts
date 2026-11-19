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

/**
 * Permanent: 400 (malformed request) and 422 (validation error, e.g. an invalid recipient or a from-address
 * on an unverified domain). Retrying the same request can never succeed; the row is marked 'failed' at once
 * so an admin can see it and retry after fixing the cause.
 *
 * Temporary (retried with backoff): 401/403 (API key or account problem an operator can fix), 409
 * (idempotency conflict / concurrent request), 429 (rate limit), 5xx, and anything unexpected.
 */
export function classifyResendFailure(status: number, body: Record<string, unknown>): SendResult {
  const name = typeof body.name === "string" ? body.name : "";
  const message = typeof body.message === "string" ? body.message : "";
  const detail = [name, message].filter(Boolean).join(": ");
  const error = `resend_error_${status}${detail ? ` ${detail}` : ""}`.slice(0, 1000);
  return { ok: false, error, permanent: status === 400 || status === 422 };
}
