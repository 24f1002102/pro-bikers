// @vitest-environment node
/**
 * Tests supabase/functions/resend-webhook/verify.ts (Svix signature scheme) and events.ts. No network; payloads
 * are signed in the test with a throwaway secret.
 */
import { describe, it, expect } from "vitest";
import { signPayload, verifyResendWebhook } from "../../../supabase/functions/resend-webhook/verify";
import { mapResendEvent } from "../../../supabase/functions/resend-webhook/events";

// Throwaway secret (base64 of "unit-test-secret-0123456789abcd"); not a real credential.
const SECRET = "whsec_" + Buffer.from("unit-test-secret-0123456789abcd").toString("base64");
const NOW = 1_800_000_000_000;
const TS = String(Math.floor(NOW / 1000));
const BODY = JSON.stringify({ type: "email.delivered", data: { email_id: "abc-123" } });

async function validRequest(overrides: Partial<Parameters<typeof verifyResendWebhook>[0]> = {}) {
  const sig = await signPayload(SECRET, "msg_1", TS, BODY);
  return { rawBody: BODY, id: "msg_1", timestamp: TS, signature: `v1,${sig}`, secret: SECRET, nowMs: NOW, ...overrides };
}

describe("verifyResendWebhook", () => {
  it("accepts a correctly signed, fresh request", async () => {
    expect(await verifyResendWebhook(await validRequest())).toBe(true);
  });

  it("rejects a tampered body", async () => {
    expect(await verifyResendWebhook(await validRequest({ rawBody: BODY.replace("abc-123", "evil-999") }))).toBe(false);
  });

  it("rejects a signature made with a different secret", async () => {
    const other = "whsec_" + Buffer.from("a-completely-different-secret!!!").toString("base64");
    const sig = await signPayload(other, "msg_1", TS, BODY);
    expect(await verifyResendWebhook(await validRequest({ signature: `v1,${sig}` }))).toBe(false);
  });

  it("rejects a mismatched svix-id or timestamp (signed content differs)", async () => {
    expect(await verifyResendWebhook(await validRequest({ id: "msg_2" }))).toBe(false);
  });

  it("rejects stale and future timestamps (replay protection)", async () => {
    const old = String(Math.floor(NOW / 1000) - 3600);
    const sig = await signPayload(SECRET, "msg_1", old, BODY);
    expect(await verifyResendWebhook(await validRequest({ timestamp: old, signature: `v1,${sig}` }))).toBe(false);
    const future = String(Math.floor(NOW / 1000) + 3600);
    const sig2 = await signPayload(SECRET, "msg_1", future, BODY);
    expect(await verifyResendWebhook(await validRequest({ timestamp: future, signature: `v1,${sig2}` }))).toBe(false);
  });

  it("accepts any matching entry during secret rotation", async () => {
    const good = await signPayload(SECRET, "msg_1", TS, BODY);
    expect(await verifyResendWebhook(await validRequest({ signature: `v1,AAAAbad= v1,${good}` }))).toBe(true);
  });

  it.each([
    ["missing signature", { signature: null }],
    ["missing id", { id: null }],
    ["missing timestamp", { timestamp: null }],
    ["empty secret", { secret: "" }],
    ["non-numeric timestamp", { timestamp: "yesterday" }],
    ["unsupported signature version", { signature: "v2,abcd" }],
    ["garbage signature", { signature: "not-a-signature" }],
  ])("rejects: %s", async (_label, override) => {
    expect(await verifyResendWebhook(await validRequest(override as never))).toBe(false);
  });

  it("does not throw on a malformed secret", async () => {
    expect(await verifyResendWebhook(await validRequest({ secret: "whsec_%%%not-base64%%%" }))).toBe(false);
  });
});

describe("mapResendEvent", () => {
  it("maps tracked delivery events", () => {
    expect(mapResendEvent({ type: "email.delivered", data: { email_id: "e1" } })).toEqual({ providerId: "e1", status: "delivered", detail: null });
    expect(mapResendEvent({ type: "email.sent", data: { email_id: "e1" } })?.status).toBe("sent");
    expect(mapResendEvent({ type: "email.complained", data: { email_id: "e1" } })?.status).toBe("complained");
  });

  it("captures bounce detail without the recipient", () => {
    const out = mapResendEvent({
      type: "email.bounced",
      data: { email_id: "e2", to: ["someone@example.com"], bounce: { type: "Permanent", subType: "General", message: "x" } },
    });
    expect(out).toEqual({ providerId: "e2", status: "bounced", detail: "Permanent / General" });
    expect(JSON.stringify(out)).not.toContain("someone@example.com");
  });

  it("ignores untracked events and malformed payloads", () => {
    expect(mapResendEvent({ type: "email.opened", data: { email_id: "e" } })).toBeNull();
    expect(mapResendEvent({ type: "domain.updated", data: {} })).toBeNull();
    expect(mapResendEvent({ type: "email.delivered", data: {} })).toBeNull();
    expect(mapResendEvent({ type: "email.delivered", data: { email_id: "x".repeat(101) } })).toBeNull();
    expect(mapResendEvent(null)).toBeNull();
    expect(mapResendEvent("nope")).toBeNull();
    expect(mapResendEvent({ data: { email_id: "e" } })).toBeNull();
  });
});
