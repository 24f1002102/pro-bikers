// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/resend.ts (pure, Deno-free): the Resend request shape and the
 * permanent/temporary classification of failed responses. No network.
 */
import { describe, it, expect } from "vitest";
import { AUTH_FAILURE_DELAY_SECONDS, buildResendRequest, classifyResendFailure, parseRetryAfter } from "../../../supabase/functions/send-notifications/resend";

const EMAIL = { to: "customer@example.com", subject: "Hello", html: "<p>Hi</p>", text: "Hi" };

describe("buildResendRequest", () => {
  it("posts JSON with the API key, the Idempotency-Key and both bodies", () => {
    const req = buildResendRequest({ from: "Store <orders@example.com>", email: EMAIL, idempotencyKey: "order_placed:1:customer", apiKey: "test-key" });
    const headers = req.headers as Record<string, string>;
    expect(req.method).toBe("POST");
    expect(headers.Authorization).toBe("Bearer test-key");
    expect(headers["Idempotency-Key"]).toBe("order_placed:1:customer");
    const body = JSON.parse(req.body as string);
    expect(body).toEqual({ from: "Store <orders@example.com>", to: ["customer@example.com"], subject: "Hello", html: "<p>Hi</p>", text: "Hi" });
    expect(body).not.toHaveProperty("reply_to");
  });

  it("adds reply_to only when configured", () => {
    const req = buildResendRequest({ from: "a@example.com", replyTo: " help@example.com ", email: EMAIL, idempotencyKey: "k", apiKey: "x" });
    expect(JSON.parse(req.body as string).reply_to).toBe("help@example.com");
    const blank = buildResendRequest({ from: "a@example.com", replyTo: "  ", email: EMAIL, idempotencyKey: "k", apiKey: "x" });
    expect(JSON.parse(blank.body as string)).not.toHaveProperty("reply_to");
  });
});

describe("classifyResendFailure", () => {
  it.each([400, 422])("%i is permanent", (status) => {
    expect(classifyResendFailure(status, { name: "validation_error", message: "Invalid `to` field" })).toEqual({
      ok: false,
      permanent: true,
      error: `resend_error_${status} validation_error: Invalid \`to\` field`,
    });
  });

  it.each([409, 500, 502, 503])("%i is temporary and does not halt the batch", (status) => {
    expect(classifyResendFailure(status, {})).toEqual({ ok: false, permanent: false, error: `resend_error_${status}` });
  });

  it.each([401, 403])("%i halts the batch and defers for 15 minutes (configuration problem)", (status) => {
    expect(classifyResendFailure(status, {})).toEqual({
      ok: false, permanent: false, error: `resend_error_${status}`, haltBatch: true, retryAfterSeconds: AUTH_FAILURE_DELAY_SECONDS,
    });
  });

  it("429 halts the batch and respects Retry-After, with sane defaults", () => {
    expect(classifyResendFailure(429, {}, "7")).toMatchObject({ haltBatch: true, retryAfterSeconds: 7, permanent: false });
    expect(classifyResendFailure(429, {})).toMatchObject({ haltBatch: true, retryAfterSeconds: 60 });
    expect(classifyResendFailure(429, { name: "daily_quota_exceeded" })).toMatchObject({ retryAfterSeconds: 3600 });
    expect(classifyResendFailure(429, {}, "999999")).toMatchObject({ retryAfterSeconds: 3600 });
  });
});

describe("parseRetryAfter", () => {
  const now = Date.parse("2026-11-24T10:00:00Z");
  it("parses seconds and HTTP dates, clamps, and ignores junk", () => {
    expect(parseRetryAfter("30", now)).toBe(30);
    expect(parseRetryAfter("0", now)).toBe(1);
    expect(parseRetryAfter("Tue, 24 Nov 2026 10:02:00 GMT", now)).toBe(120);
    expect(parseRetryAfter("Tue, 24 Nov 2026 09:00:00 GMT", now)).toBe(1);
    expect(parseRetryAfter("soon", now)).toBeUndefined();
    expect(parseRetryAfter(null, now)).toBeUndefined();
  });

  it("caps the stored error length", () => {
    expect(classifyResendFailure(500, { message: "x".repeat(5000) }).error!.length).toBeLessThanOrEqual(1000);
  });
});
