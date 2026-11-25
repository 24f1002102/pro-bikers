/**
 * Centralised email configuration: the ONE place that decides who the sender is and who may actually receive mail.
 * Pure, Deno-free TypeScript (imported by `index.ts`, tested by src/test/notifications/config.test.ts).
 *
 * Modes (secret `EMAIL_MODE`):
 *   - "test" (the DEFAULT, also used when EMAIL_MODE is unset): every outgoing email - customer AND store - is
 *     redirected to the single `EMAIL_TEST_RECIPIENT` address, whatever the outbox row says. The sender defaults
 *     to Resend's shared `onboarding@resend.dev`. Nothing can reach a real customer in this mode.
 *   - "production": emails go to the outbox recipient. Requires `NOTIFY_FROM` on a domain verified in Resend;
 *     the shared `resend.dev` sender is rejected so a half-finished switch cannot ship.
 *
 * Any other EMAIL_MODE value is a configuration error (fail closed), never a silent fallback to production.
 *
 * To go live later: verify the domain in Resend, then set NOTIFY_FROM="ProBikers <orders@your-domain>" and
 * EMAIL_MODE=production. No workflow or template code changes.
 */

export type EmailMode = "test" | "production";

export interface EmailConfig {
  mode: EmailMode;
  from: string;
  replyTo?: string;
  /** Only set in test mode. */
  testRecipient?: string;
  siteUrl?: string;
}

export type ConfigResult = { ok: true; config: EmailConfig } | { ok: false; error: string };

export const DEFAULT_TEST_SENDER = "ProBikers <onboarding@resend.dev>";
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

/** True when `from` ("Name <a@b.c>" or "a@b.c") uses Resend's shared, unverified-domain test sender. */
export function usesSharedTestSender(from: string): boolean {
  return /@resend\.dev>?\s*$/i.test(from.trim());
}

/** Reads the configuration through an accessor so tests need no environment. Error codes carry no secret values. */
export function resolveEmailConfig(get: (key: string) => string | undefined): ConfigResult {
  const clean = (key: string): string | undefined => {
    const value = get(key)?.trim();
    return value ? value : undefined;
  };

  const rawMode = (clean("EMAIL_MODE") ?? "test").toLowerCase();
  if (rawMode !== "test" && rawMode !== "production") return { ok: false, error: "invalid_email_mode" };
  const mode: EmailMode = rawMode;

  const replyTo = clean("NOTIFY_REPLY_TO");
  if (replyTo && !isValidEmail(replyTo)) return { ok: false, error: "invalid_reply_to" };
  const siteUrl = clean("NOTIFY_SITE_URL");

  if (mode === "test") {
    const testRecipient = clean("EMAIL_TEST_RECIPIENT");
    if (!testRecipient) return { ok: false, error: "missing_test_recipient" };
    if (!isValidEmail(testRecipient)) return { ok: false, error: "invalid_test_recipient" };
    // NOTIFY_FROM is deliberately IGNORED in test mode: a production sender left set (e.g. on a domain not yet
    // verified) would make every test send fail with 422. Test mode always uses Resend's shared test sender,
    // which Resend only delivers to the account owner's own address.
    return { ok: true, config: { mode, from: DEFAULT_TEST_SENDER, replyTo, testRecipient, siteUrl } };
  }

  const from = clean("NOTIFY_FROM");
  if (!from) return { ok: false, error: "missing_sender" };
  if (usesSharedTestSender(from)) return { ok: false, error: "production_requires_verified_sender" };
  return { ok: true, config: { mode, from, replyTo, siteUrl } };
}

/**
 * Resend Idempotency-Key for an outbox row. Test-mode sends use a separate namespace so that a test send (to the
 * owner) can never be returned by Resend's 24 h idempotency cache in place of the real production send, and a
 * production retry never collides with a test request that had a different payload (409).
 */
export function idempotencyKeyFor(config: EmailConfig, dedupeKey: string): string {
  return config.mode === "test" ? `test:${dedupeKey}` : dedupeKey;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Masks an address for the test banner: first character, then "***", then the domain ("a***@gmail.com"). The owner
 * can tell which kind of recipient it was without the full customer address being copied into another inbox.
 */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "***";
  return `${address[0]}***${address.slice(at)}`;
}

/**
 * Applies the recipient policy right before sending. In production it is the identity function. In test mode the
 * recipient is replaced by the configured test address, the subject is prefixed "[TEST]" and a banner names the
 * MASKED intended recipient (visible only to the owner).
 */
export function applyRecipientPolicy(config: EmailConfig, email: OutgoingEmail): OutgoingEmail {
  if (config.mode === "production" || !config.testRecipient) return email;
  const intended = maskEmail(email.to);
  const note = `TEST MODE - this email would have been sent to: ${intended}`;
  const escaped = intended.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return {
    to: config.testRecipient,
    subject: `[TEST] ${email.subject}`,
    html: `<div style="background:#fff3cd;color:#664d03;padding:8px 12px;font:13px sans-serif">TEST MODE - this email would have been sent to: ${escaped}</div>${email.html}`,
    text: `${note}

${email.text}`,
  };
}
