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
};

export const SKIP_REASON_LABELS: Record<string, string> = {
  no_recipient: "No email address on file",
  invalid_recipient: "Invalid email address",
  throttled: "Held back by the hourly limit",
};

type RowLike = Pick<NotificationOutboxRow, "status" | "recipient" | "last_error"> & { skip_reason?: string | null };

/** Mirrors admin_retry_notification (004): a failed send, or a customer email held back by the hourly limit.
 * A row skipped for a missing or invalid address can never be sent, so it is not retriable. */
export function isRetriable(row: RowLike): boolean {
  return row.status === "failed" || (row.status === "skipped" && row.skip_reason === "throttled" && !!row.recipient);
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
