/**
 * The actual sending step, as a pure, Deno-free factory so the whole pipeline (render -> recipient policy -> Resend
 * request -> response classification) is integration-tested with a fake fetch (src/test/notifications/pipeline.test.ts).
 * index.ts passes the real `fetch`.
 *
 * Guarantees enforced here, in this order, for EVERY email:
 *   1. applyRecipientPolicy(): in test mode the recipient is replaced by EMAIL_TEST_RECIPIENT (last step before sending).
 *   2. The sender is config.from (test mode: always onboarding@resend.dev).
 *   3. The request carries exactly one `to` address and no cc / bcc fields (buildResendRequest never adds them).
 *   4. A 10 s timeout (audit M4). A timed-out request is a TEMPORARY failure: Resend may have accepted it, and the retry
 *      reuses the same Idempotency-Key, so Resend returns the original result instead of sending twice (within 24 h).
 */
import { applyRecipientPolicy, idempotencyKeyFor, type EmailConfig } from "./config.ts";
import { buildResendRequest, classifyResendFailure } from "./resend.ts";
import type { SendFn, SendResult } from "./process.ts";

export const RESEND_API_URL = "https://api.resend.com/emails";
export const RESEND_TIMEOUT_MS = 10_000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface SenderDeps {
  config: EmailConfig;
  apiKey: string;
  fetchFn: FetchLike;
  timeoutMs?: number;
  /** Structured log sink. Receives ids and status codes only - never the key, recipient or content. */
  log?: (entry: Record<string, unknown>) => void;
}

export function createResendSender(deps: SenderDeps): SendFn {
  const timeoutMs = deps.timeoutMs ?? RESEND_TIMEOUT_MS;
  return async (row, email): Promise<SendResult> => {
    const outgoing = applyRecipientPolicy(deps.config, email);
    const request = buildResendRequest({
      from: deps.config.from,
      replyTo: deps.config.replyTo,
      email: outgoing,
      idempotencyKey: idempotencyKeyFor(deps.config, row.dedupe_key),
      apiKey: deps.apiKey,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp: Response;
    let body: Record<string, unknown>;
    try {
      resp = await deps.fetchFn(RESEND_API_URL, { ...request, signal: controller.signal });
      // The body read is inside the timeout too: a stalled body must not hang the batch.
      body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    } catch (e) {
      const timedOut = controller.signal.aborted;
      const error = timedOut ? "resend_timeout" : `network_error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
      deps.log?.({ evt: "email_send", outbox_id: row.id, event: row.event, mode: deps.config.mode, http: null, error: timedOut ? "timeout" : "network" });
      return { ok: false, error, permanent: false };
    } finally {
      clearTimeout(timer);
    }

    deps.log?.({ evt: "email_send", outbox_id: row.id, event: row.event, mode: deps.config.mode, http: resp.status, provider_id: body.id ?? null });
    if (!resp.ok) return classifyResendFailure(resp.status, body, resp.headers.get("retry-after"));
    const providerId = body.id;
    return { ok: true, providerId: typeof providerId === "string" ? providerId : undefined };
  };
}
