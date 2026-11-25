/**
 * Maps a Resend webhook payload to a delivery-status update for `record_email_event`
 * (supabase/sql/email-delivery/001_delivery_status.sql). Pure and Deno-free; tested by
 * src/test/notifications/webhookEvents.test.ts.
 */

export type DeliveryStatus = "sent" | "delivered" | "delivery_delayed" | "bounced" | "complained" | "failed";

const STATUS_BY_EVENT: Record<string, DeliveryStatus> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

export interface DeliveryUpdate {
  providerId: string;
  status: DeliveryStatus;
  /** Short, bounded detail for failures (bounce type / reason). Never the recipient or message body. */
  detail: string | null;
}

/** Returns null for events we don't track (opens, clicks, domain/contact events) or malformed payloads. */
export function mapResendEvent(payload: unknown): DeliveryUpdate | null {
  if (!payload || typeof payload !== "object") return null;
  const { type, data } = payload as { type?: unknown; data?: unknown };
  if (typeof type !== "string") return null;
  const status = STATUS_BY_EVENT[type];
  if (!status || !data || typeof data !== "object") return null;

  const d = data as Record<string, unknown>;
  const providerId = d.email_id;
  if (typeof providerId !== "string" || providerId.length === 0 || providerId.length > 100) return null;

  let detail: string | null = null;
  if (status === "bounced" || status === "failed" || status === "delivery_delayed") {
    const source = (d.bounce ?? d.failed ?? d) as Record<string, unknown>;
    const parts = [source.type, source.subType, source.reason]
      .filter((v): v is string => typeof v === "string" && v.length > 0)
      .join(" / ");
    detail = parts ? parts.slice(0, 300) : null;
  }
  return { providerId, status, detail };
}
