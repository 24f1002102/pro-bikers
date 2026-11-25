// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/config.ts: the test/production recipient policy. The headline
 * guarantee: in test mode (the default) no email can be addressed to anyone but the configured test recipient.
 */
import { describe, it, expect } from "vitest";
import {
  applyRecipientPolicy,
  DEFAULT_TEST_SENDER,
  idempotencyKeyFor,
  maskEmail,
  resolveEmailConfig,
  usesSharedTestSender,
  type EmailConfig,
} from "../../../supabase/functions/send-notifications/config";

const env = (values: Record<string, string>) => (key: string) => values[key];
const EMAIL = { to: "real.customer@example.com", subject: "Order confirmed", html: "<p>Thanks</p>", text: "Thanks" };

describe("resolveEmailConfig", () => {
  it("defaults to test mode with the shared sender when EMAIL_MODE is unset", () => {
    const r = resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "owner@example.com" }));
    expect(r).toEqual({ ok: true, config: { mode: "test", from: DEFAULT_TEST_SENDER, replyTo: undefined, testRecipient: "owner@example.com", siteUrl: undefined } });
  });

  it("ignores a production NOTIFY_FROM override in test mode", () => {
    const r = resolveEmailConfig(env({ EMAIL_MODE: "test", EMAIL_TEST_RECIPIENT: "owner@example.com", NOTIFY_FROM: "ProBikers <orders@unverified.example>" }));
    expect(r).toMatchObject({ ok: true, config: { mode: "test", from: DEFAULT_TEST_SENDER } });
  });

  it("namespaces the Resend idempotency key in test mode only", () => {
    const test = resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "owner@example.com" }));
    const prod = resolveEmailConfig(env({ EMAIL_MODE: "production", NOTIFY_FROM: "a@probikers.example" }));
    if (!test.ok || !prod.ok) throw new Error("config");
    expect(idempotencyKeyFor(test.config, "order_placed:1:customer")).toBe("test:order_placed:1:customer");
    expect(idempotencyKeyFor(prod.config, "order_placed:1:customer")).toBe("order_placed:1:customer");
  });

  it("requires a valid test recipient in test mode (fails closed)", () => {
    expect(resolveEmailConfig(env({}))).toEqual({ ok: false, error: "missing_test_recipient" });
    expect(resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "not-an-email" }))).toEqual({ ok: false, error: "invalid_test_recipient" });
  });

  it("rejects an unknown EMAIL_MODE instead of falling back to production", () => {
    expect(resolveEmailConfig(env({ EMAIL_MODE: "prod", EMAIL_TEST_RECIPIENT: "o@example.com" }))).toEqual({ ok: false, error: "invalid_email_mode" });
  });

  it("production needs a sender and refuses the shared resend.dev sender", () => {
    expect(resolveEmailConfig(env({ EMAIL_MODE: "production" }))).toEqual({ ok: false, error: "missing_sender" });
    expect(resolveEmailConfig(env({ EMAIL_MODE: "production", NOTIFY_FROM: "ProBikers <onboarding@resend.dev>" }))).toEqual({
      ok: false,
      error: "production_requires_verified_sender",
    });
    const ok = resolveEmailConfig(env({ EMAIL_MODE: "Production", NOTIFY_FROM: "ProBikers <orders@probikers.example>", NOTIFY_REPLY_TO: "help@probikers.example" }));
    expect(ok).toMatchObject({ ok: true, config: { mode: "production", from: "ProBikers <orders@probikers.example>", replyTo: "help@probikers.example" } });
  });

  it("production ignores any leftover test recipient", () => {
    const r = resolveEmailConfig(env({ EMAIL_MODE: "production", NOTIFY_FROM: "a@probikers.example", EMAIL_TEST_RECIPIENT: "owner@example.com" }));
    expect(r.ok && r.config.testRecipient).toBeUndefined();
  });

  it("rejects an invalid reply-to and trims blanks", () => {
    expect(resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "o@example.com", NOTIFY_REPLY_TO: "nope" }))).toEqual({ ok: false, error: "invalid_reply_to" });
    expect(resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "o@example.com", NOTIFY_REPLY_TO: "   " })).ok).toBe(true);
  });

  it("never puts configuration values in an error code", () => {
    const r = resolveEmailConfig(env({ EMAIL_TEST_RECIPIENT: "secret-looking@bad" }));
    expect(JSON.stringify(r)).not.toContain("secret-looking");
  });
});

describe("usesSharedTestSender", () => {
  it.each(["onboarding@resend.dev", "ProBikers <onboarding@resend.dev>", "X <a@RESEND.DEV>"])("%s is the shared sender", (from) => {
    expect(usesSharedTestSender(from)).toBe(true);
  });
  it("is false for a real domain", () => {
    expect(usesSharedTestSender("ProBikers <orders@probikers.example>")).toBe(false);
  });
});

describe("maskEmail", () => {
  it("keeps only the first character and the domain", () => {
    expect(maskEmail("real.customer@gmail.com")).toBe("r***@gmail.com");
    expect(maskEmail("@nodomain")).toBe("***");
    expect(maskEmail("no-at-sign")).toBe("***");
  });
});

describe("applyRecipientPolicy", () => {
  const test: EmailConfig = { mode: "test", from: DEFAULT_TEST_SENDER, testRecipient: "owner@example.com" };

  it("redirects every email to the test recipient and labels it, whoever it was addressed to", () => {
    for (const to of ["real.customer@example.com", "store@probikers.example", "attacker@evil.example"]) {
      const out = applyRecipientPolicy(test, { ...EMAIL, to });
      expect(out.to).toBe("owner@example.com");
      expect(out.subject).toBe("[TEST] Order confirmed");
      expect(out.text).toContain(`would have been sent to: ${maskEmail(to)}`);
      expect(out.text).not.toContain(to);
      expect(out.html).not.toContain(to);
      expect(out.html).toContain("TEST MODE");
      expect(out.html.endsWith("<p>Thanks</p>")).toBe(true);
    }
  });

  it("escapes the intended recipient inside the HTML banner", () => {
    const out = applyRecipientPolicy(test, { ...EMAIL, to: '"><script>x</script>@example.com' });
    expect(out.html).not.toContain("<script>");
  });

  it("is the identity in production", () => {
    const prod: EmailConfig = { mode: "production", from: "a@probikers.example" };
    expect(applyRecipientPolicy(prod, EMAIL)).toEqual(EMAIL);
  });

  it("fails closed: a test-mode config without a recipient is never treated as production by resolveEmailConfig", () => {
    expect(resolveEmailConfig(env({ EMAIL_MODE: "test" })).ok).toBe(false);
  });
});
