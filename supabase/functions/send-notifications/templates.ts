/**
 * Pure, Deno-free TypeScript: renders one `notification_outbox` row into an email. No Supabase client, no
 * network, no Deno API of any kind - this file is imported unchanged by both `index.ts` (the Deno Edge
 * Function) and `src/test/notifications/templates.test.ts` (Vitest, plain Node).
 *
 * See docs/orchestration/phase-05-contract.md "Edge Function" and "SQL" -> "Events" for the event list and
 * the exact payload each trigger writes (supabase/sql/phase-05/001_outbox.sql).
 *
 * Every user-supplied string (customer name, item names, notes, ...) is HTML-escaped before it reaches the
 * `html` body - the payload comes from the database, but ultimately from a customer-entered field (their
 * name at checkout, a service's problem description via the item snapshot, etc.), so it is never trusted.
 */

/** A row of `notification_outbox`, as returned by `claim_notifications`. */
export interface NotificationRow {
  id: string;
  event: string;
  recipient: string | null;
  audience: "customer" | "store" | null;
  subject_ref: string | null;
  payload: Record<string, unknown>;
  dedupe_key: string;
  status: string;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  provider_id: string | null;
  created_at: string;
  sent_at: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCurrency(amount: unknown): string {
  const n = Number(amount);
  return `Rs. ${(Number.isFinite(n) ? n : 0).toFixed(2)}`;
}

function str(payload: Record<string, unknown>, key: string, fallback = ""): string {
  const v = payload[key];
  return typeof v === "string" ? v : v == null ? fallback : String(v);
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  placed: "Placed",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  ready_for_pickup: "Ready for pickup",
  delivery_failed: "Delivery attempt failed",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

const SERVICE_STATUS_LABELS: Record<string, string> = {
  "in-service": "In service",
  ready: "Ready for collection",
  delivered: "Delivered",
  denied: "Declined",
  cancelled: "Cancelled",
};

/** A friendly, generic support line. Never includes a specific email/phone (none of this payload's data is
 * a real, owner-configured contact address - that lives in the `NOTIFY_FROM` Function secret the project
 * owner sets, never in the repository), so the copy just invites a reply. */
const SUPPORT_LINE = "Questions about this? Just reply to this email and we'll help.";

interface OrderItemLine {
  name?: string;
  size?: string | null;
  color?: string | null;
  quantity?: number;
  line_total?: number;
}

function renderOrderItemsHtml(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  const rows = (items as OrderItemLine[])
    .map((item) => {
      const variant = [item.size, item.color].filter(Boolean).join(" / ");
      const label = `${escapeHtml(item.name ?? "Item")}${variant ? ` (${escapeHtml(variant)})` : ""}`;
      return `<tr><td style="padding:4px 8px;">${label}</td><td style="padding:4px 8px;">x${escapeHtml(item.quantity ?? 1)}</td><td style="padding:4px 8px;">${formatCurrency(item.line_total)}</td></tr>`;
    })
    .join("");
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${rows}</table>`;
}

function renderOrderItemsText(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  return (items as OrderItemLine[])
    .map((item) => {
      const variant = [item.size, item.color].filter(Boolean).join(" / ");
      return `  - ${item.name ?? "Item"}${variant ? ` (${variant})` : ""} x${item.quantity ?? 1} - ${formatCurrency(item.line_total)}`;
    })
    .join("\n");
}

interface EstimateItemLine {
  description?: string;
  amount?: number;
}

function renderEstimateItemsHtml(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  const rows = (items as EstimateItemLine[])
    .map(
      (item) =>
        `<tr><td style="padding:4px 8px;">${escapeHtml(item.description ?? "Item")}</td><td style="padding:4px 8px;">${formatCurrency(item.amount)}</td></tr>`
    )
    .join("");
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${rows}</table>`;
}

function renderEstimateItemsText(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  return (items as EstimateItemLine[]).map((item) => `  - ${item.description ?? "Item"} - ${formatCurrency(item.amount)}`).join("\n");
}

function wrap(storeName: string, bodyHtml: string, bodyText: string): RenderedEmail["html"] {
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5;">
    <p style="font-weight:bold;font-size:16px;margin-bottom:16px;">${escapeHtml(storeName)}</p>
    ${bodyHtml}
    <p style="color:#666;font-size:12px;margin-top:24px;">${escapeHtml(SUPPORT_LINE)}</p>
  </body></html>`;
}

function renderOrderPlaced(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const total = formatCurrency(p.total_amount);

  if (row.audience === "store") {
    const subject = `New order ${orderNumber} - ${total}`;
    const bodyHtml = `<p>A new order was placed.</p>
      <p><strong>Order:</strong> ${escapeHtml(orderNumber)}<br/><strong>Customer:</strong> ${escapeHtml(customerName)}<br/><strong>Total:</strong> ${total}</p>
      ${renderOrderItemsHtml(p.items)}`;
    const bodyText = `New order ${orderNumber}\nCustomer: ${customerName}\nTotal: ${total}\n\n${renderOrderItemsText(p.items)}`;
    return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
  }

  const subject = `Order confirmed - ${orderNumber}`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, thanks for your order!</p>
    <p><strong>Order:</strong> ${escapeHtml(orderNumber)}</p>
    ${renderOrderItemsHtml(p.items)}
    <p><strong>Total: ${total}</strong></p>`;
  const bodyText = `Hi ${customerName}, thanks for your order!\nOrder: ${orderNumber}\n\n${renderOrderItemsText(p.items)}\n\nTotal: ${total}`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

function renderOrderStatus(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const newStatus = str(p, "new_status");
  const label = ORDER_STATUS_LABELS[newStatus] ?? newStatus;

  const trackingLines: string[] = [];
  if (p.courier_name) trackingLines.push(`Courier: ${escapeHtml(String(p.courier_name))}`);
  if (p.tracking_number) trackingLines.push(`Tracking number: ${escapeHtml(String(p.tracking_number))}`);
  const trackingHtml = trackingLines.length ? `<p>${trackingLines.join("<br/>")}</p>` : "";
  let trackingUrlHtml = "";
  const trackingUrl = p.tracking_url;
  if (typeof trackingUrl === "string" && trackingUrl.startsWith("https://")) {
    trackingUrlHtml = `<p><a href="${escapeHtml(trackingUrl)}">Track your order</a></p>`;
  }

  const subject = `Order ${orderNumber} update: ${label}`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, your order <strong>${escapeHtml(orderNumber)}</strong> is now <strong>${escapeHtml(label)}</strong>.</p>${trackingHtml}${trackingUrlHtml}`;
  const bodyText = `Hi ${customerName}, your order ${orderNumber} is now ${label}.${trackingLines.length ? `\n${trackingLines.join("\n")}` : ""}`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

function renderServiceBooked(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const packageName = str(p, "package_name");
  const serviceDate = str(p, "service_date");
  const slot = str(p, "service_time_slot");

  if (row.audience === "store") {
    const subject = `New service booking - ${reference}`;
    const bodyHtml = `<p>A new service was booked.</p><p><strong>Reference:</strong> ${escapeHtml(reference)}<br/><strong>Customer:</strong> ${escapeHtml(customerName)}<br/><strong>Package:</strong> ${escapeHtml(packageName)}<br/><strong>When:</strong> ${escapeHtml(serviceDate)} (${escapeHtml(slot)})</p>`;
    const bodyText = `New service booking ${reference}\nCustomer: ${customerName}\nPackage: ${packageName}\nWhen: ${serviceDate} (${slot})`;
    return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
  }

  const subject = `Service booked - ${reference}`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, your service is booked.</p><p><strong>Reference:</strong> ${escapeHtml(reference)}<br/><strong>Package:</strong> ${escapeHtml(packageName)}<br/><strong>When:</strong> ${escapeHtml(serviceDate)} (${escapeHtml(slot)})</p>`;
  const bodyText = `Hi ${customerName}, your service is booked.\nReference: ${reference}\nPackage: ${packageName}\nWhen: ${serviceDate} (${slot})`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

function renderServiceStatus(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const newStatus = str(p, "new_status");
  const label = SERVICE_STATUS_LABELS[newStatus] ?? newStatus;

  const subject = `Your service ${reference} is now ${label}`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, your service request <strong>${escapeHtml(reference)}</strong> is now <strong>${escapeHtml(label)}</strong>.</p>`;
  const bodyText = `Hi ${customerName}, your service request ${reference} is now ${label}.`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

function renderEstimateReady(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const total = formatCurrency(p.total);

  const subject = `Estimate ready for your service ${reference}`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, we've prepared an estimate for service <strong>${escapeHtml(reference)}</strong>.</p>${renderEstimateItemsHtml(p.items)}<p><strong>Total: ${total}</strong></p><p>Please sign in to approve or decline it.</p>`;
  const bodyText = `Hi ${customerName}, we've prepared an estimate for service ${reference}.\n\n${renderEstimateItemsText(p.items)}\n\nTotal: ${total}\n\nPlease sign in to approve or decline it.`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

function renderServiceRescheduled(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const serviceDate = str(p, "service_date");
  const slot = str(p, "service_time_slot");

  const subject = `Your service appointment has been rescheduled`;
  const bodyHtml = `<p>Hi ${escapeHtml(customerName)}, your service <strong>${escapeHtml(reference)}</strong> has been rescheduled to <strong>${escapeHtml(serviceDate)}</strong> (${escapeHtml(slot)}).</p>`;
  const bodyText = `Hi ${customerName}, your service ${reference} has been rescheduled to ${serviceDate} (${slot}).`;
  return { subject, html: wrap(storeName, bodyHtml, bodyText), text: `${storeName}\n\n${bodyText}\n\n${SUPPORT_LINE}` };
}

/** Renders one outbox row into a subject/html/text email. Throws for an event this file doesn't know how
 * to render, so a bad/future row surfaces as a loud failure (caught by `process.ts`, recorded via
 * `complete_notification`) rather than silently sending a blank email. */
export function renderEmail(row: NotificationRow): RenderedEmail {
  switch (row.event) {
    case "order_placed":
      return renderOrderPlaced(row);
    case "order_status":
      return renderOrderStatus(row);
    case "service_booked":
      return renderServiceBooked(row);
    case "service_status":
      return renderServiceStatus(row);
    case "estimate_ready":
      return renderEstimateReady(row);
    case "service_rescheduled":
      return renderServiceRescheduled(row);
    default:
      throw new Error(`unknown_event:${row.event}`);
  }
}
