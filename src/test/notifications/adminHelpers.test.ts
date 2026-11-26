/**
 * Tests src/lib/notifications.ts: the retry rule and reason text used by the admin Notifications screen. The
 * retry rule must mirror admin_retry_notification in supabase/sql/phase-05/004_notification_events_v2.sql.
 */
import { describe, it, expect } from "vitest";
import { EVENT_LABELS, isRetriable, notificationErrorMessage, reasonFor, statusLabel } from "@/lib/notifications";
import { KNOWN_EVENTS } from "../../../supabase/functions/send-notifications/templates";

const base = { recipient: "a@example.com", last_error: null as string | null, skip_reason: null as string | null };

describe("admin notification helpers", () => {
  it("has a label for every event the Edge Function can render", () => {
    expect(Object.keys(EVENT_LABELS).sort()).toEqual([...KNOWN_EVENTS].sort());
  });

  it("isRetriable mirrors admin_retry_notification", () => {
    expect(isRetriable({ ...base, status: "failed" })).toBe(true);
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "throttled" })).toBe(true);
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "throttled", recipient: null })).toBe(false);
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "no_recipient", recipient: null })).toBe(false);
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "invalid_recipient" })).toBe(false);
    for (const status of ["pending", "sending", "sent"] as const) expect(isRetriable({ ...base, status })).toBe(false);
    // Phase 9 global caps
    expect(isRetriable({ ...base, status: "skipped", last_error: "rate_limited" })).toBe(true);
  });

  it("a held row is never offered for retry (admin_retry_notification refuses it)", () => {
    expect(isRetriable({ ...base, status: "failed" }, true)).toBe(false);
    expect(notificationErrorMessage("notification_held")).toMatch(/held/);
    expect(notificationErrorMessage("something_else")).toBeNull();
  });

  it("phase-11: guest-limit skips are retriable; blocked addresses are not; stale refusals are explained", () => {
    for (const reason of ["guest_recipient_limit", "guest_phone_limit", "guest_source_limit", "guest_global_limit", "guest_subject_suppressed"]) {
      expect(isRetriable({ ...base, status: "skipped", skip_reason: reason }), reason).toBe(true);
      expect(reasonFor({ ...base, status: "skipped", skip_reason: reason })).not.toBe(reason);
    }
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "blocked_recipient" })).toBe(false);
    expect(isRetriable({ ...base, status: "skipped", skip_reason: "blocked_recipient", last_error: "rate_limited" })).toBe(false);
    expect(reasonFor({ ...base, status: "skipped", skip_reason: "blocked_recipient" })).toMatch(/Blocked address/);
    expect(notificationErrorMessage("stale_notification:older_than_72h,payment_status_changed")).toBe(
      "This email is out of date and was not resent (it is more than 72 hours old; the payment status has changed since)."
    );
  });

  it("a test-mode send never reads as delivered to the customer", () => {
    expect(statusLabel({ status: "sent", sent_mode: "test" })).toBe("sent (test inbox)");
    expect(statusLabel({ status: "sent", sent_mode: "production" })).toBe("sent");
    expect(statusLabel({ status: "failed" })).toBe("failed");
  });

  it("reasonFor explains skipped rows (including pre-004 rows) and shows the last error otherwise", () => {
    expect(reasonFor({ ...base, status: "skipped", skip_reason: "throttled" })).toBe("Held back by the hourly limit");
    expect(reasonFor({ ...base, status: "skipped", skip_reason: "invalid_recipient" })).toBe("Invalid email address");
    expect(reasonFor({ ...base, status: "skipped", recipient: null })).toBe("No email address on file");
    expect(reasonFor({ ...base, status: "failed", last_error: "resend_error_422" })).toBe("resend_error_422");
    expect(reasonFor({ ...base, status: "sent" })).toBe("-");
  });
});
