/**
 * Pure helpers for the admin Notifications screen (src/components/admin/NotificationsManagement.tsx).
 * See supabase/sql/phase-05/004_notification_events_v2.sql for the events, skip reasons and retry rules.
 */
import type { NotificationOutboxRow } from "@/lib/supabase";

export const EVENT_LABELS: Record<string, string> = {
  order_placed: "Order placed",
  order_status: "Order status",
  service_booked: "Service booked",
  service_status: "Service status",
  estimate_ready: "Estimate ready",
  estimate_decided: "Estimate decision",
  service_rescheduled: "Service rescheduled",
  enquiry_received: "Enquiry",
  product_query_received: "Product question",
  query_reply: "Question reply",
  review_reply: "Review reply",
  payment_received: "Payment received",
  payment_refunded: "Payment refunded",
  payment_refund_required: "Refund needed",
  welcome: "Welcome email",
};

export const SKIP_REASON_LABELS: Record<string, string> = {
  no_recipient: "No email address on file",
  invalid_recipient: "Invalid email address",
  throttled: "Held back by the hourly limit",
  // phase-11/001 (guest email hardening)
  blocked_recipient: "Blocked address (system mailbox or disposable domain)",
  guest_recipient_limit: "Guest limit: too many emails to this address today",
  guest_phone_limit: "Guest limit: too many emails for this phone number today",
  guest_source_limit: "Guest limit: too many bookings from one network this hour",
  guest_global_limit: "Guest limit: hourly cap for all guest emails reached",
  guest_subject_suppressed: "Held back: the first email for this booking/order was limited",
};

/** Skip reasons an admin may retry (mirrors admin_retry_notification, phase-11/002). */
export const RETRIABLE_SKIP_REASONS = new Set([
  "throttled",
  "guest_recipient_limit",
  "guest_phone_limit",
  "guest_source_limit",
  "guest_global_limit",
  "guest_subject_suppressed",
]);

type RowLike = Pick<NotificationOutboxRow, "status" | "recipient" | "last_error"> & { skip_reason?: string | null };

/** Mirrors admin_retry_notification (phase-11/002): a failed send, or an email held back by a rate limit (the
 * per-address hourly limit, a phase-11 guest limit, or a Phase 9 cap recorded as last_error 'rate_limited'). A row
 * skipped for a missing, invalid or blocked address can never be sent, and a HELD row is refused (only the owner can
 * release it). The server additionally refuses stale rows (older than 72 h, or the order/payment moved on). */
export function isRetriable(row: RowLike, held = false): boolean {
  if (held) return false;
  return (
    row.status === "failed" ||
    (row.status === "skipped" &&
      !!row.recipient &&
      ((!!row.skip_reason && RETRIABLE_SKIP_REASONS.has(row.skip_reason)) || (!row.skip_reason && row.last_error === "rate_limited")))
  );
}

const STALE_REASON_LABELS: Record<string, string> = {
  older_than_72h: "it is more than 72 hours old",
  order_missing: "the order no longer exists",
  order_progressed: "the order has moved on since it was placed",
  order_status_changed: "the order's status has changed since",
  payment_status_changed: "the payment status has changed since",
};

/** Status text for the admin table. A 'sent' row from EMAIL_MODE=test went to the owner's test inbox, NOT to the
 * recipient shown, so it must never read as plain "sent" (audit H1). */
export function statusLabel(row: Pick<NotificationOutboxRow, "status"> & { sent_mode?: string | null }): string {
  if (row.status === "sent" && row.sent_mode === "test") return "sent (test inbox)";
  return row.status;
}

/** Admin-facing text for RPC errors specific to this screen. */
export function notificationErrorMessage(message: string | null | undefined): string | null {
  if (!message) return null;
  if (message.startsWith("notification_held")) return "This notification is held. Only the store owner can release it after reviewing the order.";
  const stale = message.match(/stale_notification:([a-z0-9_,]+)/);
  if (stale) {
    const why = stale[1].split(",").map((r) => STALE_REASON_LABELS[r] ?? r).join("; ");
    return `This email is out of date and was not resent (${why}).`;
  }
  return null;
}

/** The text for the "Reason / last error" column. Rows skipped before 004 have no skip_reason; they were only
 * ever skipped for a missing address. */
export function reasonFor(row: RowLike): string {
  if (row.status === "skipped") {
    if (row.skip_reason) return SKIP_REASON_LABELS[row.skip_reason] ?? row.skip_reason;
    return row.recipient ? "-" : SKIP_REASON_LABELS.no_recipient;
  }
  return row.last_error ?? "-";
}
