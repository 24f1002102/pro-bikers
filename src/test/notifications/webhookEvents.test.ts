// @vitest-environment node
/** supabase/functions/resend-webhook/events.ts: maps Resend webhook payloads to delivery-status updates. */
import { describe, it, expect } from "vitest";
import { mapResendEvent } from "../../../supabase/functions/resend-webhook/events";

const ev = (type: string, data: Record<string, unknown>) => ({ type, data });

describe("mapResendEvent", () => {
  it.each([
    ["email.sent", "sent"],
    ["email.delivered", "delivered"],
    ["email.delivery_delayed", "delivery_delayed"],
    ["email.bounced", "bounced"],
    ["email.complained", "complained"],
    ["email.failed", "failed"],
  ])("maps %s to %s", (type, status) => {
    expect(mapResendEvent(ev(type, { email_id: "abc-123" }))).toMatchObject({ providerId: "abc-123", status });
  });

  it("ignores events we do not track (opens, clicks, contacts)", () => {
    for (const t of ["email.opened", "email.clicked", "contact.created", "domain.updated"]) {
      expect(mapResendEvent(ev(t, { email_id: "abc" }))).toBeNull();
    }
  });

  it("returns null for malformed payloads instead of throwing", () => {
    const bad: unknown[] = [
      null, undefined, "x", 5, {}, { type: 1 }, { type: "email.sent" }, { type: "email.sent", data: null },
      ev("email.sent", {}), ev("email.sent", { email_id: "" }), ev("email.sent", { email_id: 7 }), ev("email.sent", { email_id: "x".repeat(101) }),
    ];
    for (const b of bad) expect(mapResendEvent(b)).toBeNull();
  });

  it("captures a bounded bounce reason and never the recipient", () => {
    const r = mapResendEvent(
      ev("email.bounced", { email_id: "e1", to: ["secret@example.com"], bounce: { type: "Permanent", subType: "General", reason: "mailbox " + "x".repeat(500) } })
    )!;
    expect(r.detail!.startsWith("Permanent / General / mailbox")).toBe(true);
    expect(r.detail!.length).toBeLessThanOrEqual(300);
    expect(r.detail).not.toContain("secret@example.com");
  });

  it("has no detail for delivered", () => {
    expect(mapResendEvent(ev("email.delivered", { email_id: "e1", bounce: { reason: "x" } }))!.detail).toBeNull();
  });
});
