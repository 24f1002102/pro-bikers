/**
 * Pure, Deno-free TypeScript: renders one `notification_outbox` row into an email. No Supabase client, no
 * network, no Deno API of any kind - this file is imported unchanged by both `index.ts` (the Deno Edge
 * Function) and `src/test/notifications/templates.test.ts` (Vitest, plain Node).
 *
 * See docs/orchestration/phase-05-contract.md ("Edge Function" and "v2") for the event list, and
 * supabase/sql/phase-05/001_outbox.sql + 004_notification_events_v2.sql for the exact payload each trigger writes.
 *
 * Every user-supplied string (customer name, item names, messages, ...) is HTML-escaped before it reaches the
 * `html` body, and line breaks are stripped from subjects. Dates and times are shown in Indian format
 * (Asia/Kolkata), and amounts in rupees with Indian digit grouping.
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
  skip_reason?: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface RenderOptions {
  /** Public site origin, e.g. "https://www.example.com" (Function secret NOTIFY_SITE_URL). Links are only
   * added when this is a valid https URL; otherwise the emails simply omit them. */
  siteUrl?: string;
}

/** Thrown for a row that can never be rendered (unknown event). process.ts treats it as a permanent failure. */
export class PermanentRenderError extends Error {}

// ---------------------------------------------------------------- helpers

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escaped, with line breaks preserved as <br/>. */
function escapeMultiline(value: unknown): string {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, "<br/>");
}

/** Subjects are a single header line: collapse any whitespace (including CR/LF) and cap the length. */
function oneLine(value: string, max = 150): string {
  const s = value.replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatCurrency(amount: unknown): string {
  const n = Number(amount);
  return INR.format(Number.isFinite(n) ? n : 0);
}

const IST = "Asia/Kolkata";
const DATE_FMT = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: IST });
const DATE_TIME_FMT = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: IST,
});

/** "2026-11-20" -> "Fri, 20 Nov 2026". A value that is not a plain date is returned unchanged. */
export function formatDateIN(value: unknown): string {
  const s = typeof value === "string" ? value.trim() : "";
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? s : DATE_FMT.format(d);
}

/** An ISO timestamp -> "20 Nov 2026, 3:45 pm IST". Anything unparsable is returned unchanged. */
export function formatDateTimeIN(value: unknown): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : `${DATE_TIME_FMT.format(d)} IST`;
}

function str(payload: Record<string, unknown>, key: string, fallback = ""): string {
  const v = payload[key];
  return typeof v === "string" ? v : v == null ? fallback : String(v);
}

/** `${siteUrl}${path}`, or null when no valid https site URL is configured. */
export function siteLink(options: RenderOptions, path: string): string | null {
  const raw = (options.siteUrl ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s?#"'<>]*)?$/.test(raw)) return null;
  return `${raw}${path}`;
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
  received: "Received",
  diagnosing: "Diagnosing",
  "awaiting-approval": "Awaiting your approval",
  "in-service": "In service",
  ready: "Ready for collection",
  delivered: "Delivered",
  denied: "Declined",
  cancelled: "Cancelled",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = { cod: "Cash on delivery", upi: "UPI", razorpay: "Online payment (Razorpay)" };
const DELIVERY_PREFERENCE_LABELS: Record<string, string> = { delivery: "Delivery", pickup: "Store pickup" };

const SUPPORT_LINE = "Questions about this? Just reply to this email and we'll help.";

interface OrderItemLine {
  name?: string;
  size?: string | null;
  color?: string | null;
  quantity?: number;
  line_total?: number;
}

function itemLabel(item: OrderItemLine): string {
  const variant = [item.size, item.color].filter(Boolean).join(" / ");
  return `${item.name ?? "Item"}${variant ? ` (${variant})` : ""}`;
}

function renderOrderItemsHtml(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  const rows = (items as OrderItemLine[])
    .map(
      (item) =>
        `<tr><td style="padding:4px 8px;">${escapeHtml(itemLabel(item))}</td><td style="padding:4px 8px;">x${escapeHtml(item.quantity ?? 1)}</td><td style="padding:4px 8px;text-align:right;">${formatCurrency(item.line_total)}</td></tr>`
    )
    .join("");
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${rows}</table>`;
}

function renderOrderItemsText(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  return (items as OrderItemLine[]).map((item) => `  - ${itemLabel(item)} x${item.quantity ?? 1} - ${formatCurrency(item.line_total)}`).join("\n");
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
        `<tr><td style="padding:4px 8px;">${escapeHtml(item.description ?? "Item")}</td><td style="padding:4px 8px;text-align:right;">${formatCurrency(item.amount)}</td></tr>`
    )
    .join("");
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;">${rows}</table>`;
}

function renderEstimateItemsText(items: unknown): string {
  if (!Array.isArray(items) || items.length === 0) return "";
  return (items as EstimateItemLine[]).map((item) => `  - ${item.description ?? "Item"} - ${formatCurrency(item.amount)}`).join("\n");
}

type Details = Array<[string, string]>;

/** A label/value list. Values are escaped here; empty values are left out. */
function detailsHtml(rows: Details): string {
  const filled = rows.filter(([, v]) => v !== "");
  if (filled.length === 0) return "";
  return `<p>${filled.map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeMultiline(v)}`).join("<br/>")}</p>`;
}

function detailsText(rows: Details): string {
  return rows
    .filter(([, v]) => v !== "")
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function anchor(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

function linkHtml(href: string | null, label: string): string {
  return href ? `<p>${anchor(href, label)}</p>` : "";
}

function linkText(href: string | null, label: string): string {
  return href ? `\n\n${label}: ${href}` : "";
}

/** Builds the final email. Customer emails carry the support line; internal store emails do not. */
function build(row: NotificationRow, subject: string, bodyHtml: string, bodyText: string): RenderedEmail {
  const storeName = str(row.payload, "store_name", "Pro Bikers");
  const isStore = row.audience === "store";
  const footerHtml = isStore ? "" : `<p style="color:#666;font-size:12px;margin-top:24px;">${escapeHtml(SUPPORT_LINE)}</p>`;
  const footerText = isStore ? "" : `\n\n${SUPPORT_LINE}`;
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;line-height:1.5;">
    <p style="font-weight:bold;font-size:16px;margin-bottom:16px;">${escapeHtml(storeName)}</p>
    ${bodyHtml}
    ${footerHtml}
  </body></html>`;
  return { subject: oneLine(subject), html, text: `${storeName}\n\n${bodyText}${footerText}` };
}

// ---------------------------------------------------------------- orders

function orderStoreDetails(p: Record<string, unknown>): Details {
  return [
    ["Order", str(p, "order_number")],
    ["Placed", formatDateTimeIN(p.placed_at)],
    ["Customer", str(p, "customer_name")],
    ["Phone", str(p, "customer_phone")],
    ["Email", str(p, "customer_email")],
    ["Fulfilment", DELIVERY_PREFERENCE_LABELS[str(p, "delivery_preference")] ?? str(p, "delivery_preference")],
    ["Delivery address", str(p, "delivery_address")],
    ["Payment", PAYMENT_METHOD_LABELS[str(p, "payment_method")] ?? str(p, "payment_method")],
    ["Payment status", str(p, "payment_status")],
    ["Total", formatCurrency(p.total_amount)],
  ];
}

function renderOrderPlaced(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const total = formatCurrency(p.total_amount);

  if (row.audience === "store") {
    const details = orderStoreDetails(p);
    return build(
      row,
      `New order ${orderNumber} - ${total}`,
      `<p>A new order was placed.</p>${detailsHtml(details)}${renderOrderItemsHtml(p.items)}`,
      `A new order was placed.\n${detailsText(details)}\n\n${renderOrderItemsText(p.items)}`
    );
  }

  const details: Details = [
    ["Order", orderNumber],
    ["Placed", formatDateTimeIN(p.placed_at)],
    ["Payment", PAYMENT_METHOD_LABELS[str(p, "payment_method")] ?? str(p, "payment_method")],
    ["Fulfilment", DELIVERY_PREFERENCE_LABELS[str(p, "delivery_preference")] ?? str(p, "delivery_preference")],
  ];
  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  // Online orders are created before they are paid: don't tell the customer it is placed and paid yet.
  const intro =
    str(p, "payment_method") === "razorpay"
      ? "thanks for your order! We've reserved it for you. We'll email you again as soon as your online payment is confirmed. If you didn't finish paying, you can pay from My Orders."
      : "thanks for your order! We've received it and will let you know as soon as it's confirmed.";
  return build(
    row,
    `We've received your order ${orderNumber}`,
    `<p>Hi ${escapeHtml(customerName)}, ${intro}</p>${detailsHtml(details)}${renderOrderItemsHtml(p.items)}<p><strong>Total: ${total}</strong></p>${linkHtml(link, "View your order")}`,
    `Hi ${customerName}, ${intro}\n${detailsText(details)}\n\n${renderOrderItemsText(p.items)}\n\nTotal: ${total}${linkText(link, "View your order")}`
  );
}

function renderOrderStatus(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const newStatus = str(p, "new_status");
  const label = ORDER_STATUS_LABELS[newStatus] ?? newStatus;

  if (row.audience === "store") {
    const details: Details = [...orderStoreDetails(p), ["Reason", str(p, "cancel_reason")]];
    const intro = `The customer changed order ${orderNumber} to ${label}. Any reserved stock has been released.`;
    return build(
      row,
      `Order ${orderNumber} ${label.toLowerCase()} by the customer`,
      `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}${renderOrderItemsHtml(p.items)}`,
      `${intro}\n${detailsText(details)}\n\n${renderOrderItemsText(p.items)}`
    );
  }

  const tracking: Details = [
    ["Courier", str(p, "courier_name")],
    ["Tracking number", str(p, "tracking_number")],
  ];
  const trackingUrl = p.tracking_url;
  const trackLink = typeof trackingUrl === "string" && trackingUrl.startsWith("https://") ? trackingUrl : null;
  const dashboard = p.has_account === true ? siteLink(options, "/dashboard") : null;
  const trackingTextBlock = detailsText(tracking);
  return build(
    row,
    `Order ${orderNumber} update: ${label}`,
    `<p>Hi ${escapeHtml(customerName)}, your order <strong>${escapeHtml(orderNumber)}</strong> is now <strong>${escapeHtml(label)}</strong>.</p>${detailsHtml(tracking)}${linkHtml(trackLink, "Track your order")}${linkHtml(dashboard, "View your order")}`,
    `Hi ${customerName}, your order ${orderNumber} is now ${label}.${trackingTextBlock ? `\n${trackingTextBlock}` : ""}${linkText(trackLink, "Track your order")}${linkText(dashboard, "View your order")}`
  );
}

// ---------------------------------------------------------------- services

function serviceWhen(p: Record<string, unknown>): string {
  const date = formatDateIN(p.service_date);
  const slot = str(p, "service_time_label") || str(p, "service_time_slot");
  return [date, slot].filter(Boolean).join(", ");
}

function serviceStoreDetails(p: Record<string, unknown>): Details {
  return [
    ["Reference", str(p, "reference")],
    ["Customer", str(p, "customer_name")],
    ["Phone", str(p, "customer_phone")],
    ["Email", str(p, "customer_email")],
    ["Package", str(p, "package_name")],
    ["When", serviceWhen(p)],
    ["Bike", [str(p, "bike_brand"), str(p, "bike_model")].filter(Boolean).join(" ")],
    ["Problem", str(p, "problem_description")],
    ["Pickup & drop", p.pickup_delivery === true ? "Yes" : ""],
    ["Priority", p.priority_booking === true ? "Yes" : ""],
  ];
}

function renderServiceBooked(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");

  if (row.audience === "store") {
    const details = serviceStoreDetails(p);
    return build(
      row,
      `New service booking ${reference} - ${serviceWhen(p)}`,
      `<p>A new service was booked.</p>${detailsHtml(details)}`,
      `A new service was booked.\n${detailsText(details)}`
    );
  }

  const details: Details = [
    ["Reference", reference],
    ["Package", str(p, "package_name")],
    ["When", serviceWhen(p)],
  ];
  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  return build(
    row,
    `Service booked - ${reference}`,
    `<p>Hi ${escapeHtml(customerName)}, your service is booked.</p>${detailsHtml(details)}${linkHtml(link, "View your booking")}`,
    `Hi ${customerName}, your service is booked.\n${detailsText(details)}${linkText(link, "View your booking")}`
  );
}

function renderServiceStatus(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const newStatus = str(p, "new_status");
  const label = SERVICE_STATUS_LABELS[newStatus] ?? newStatus;

  if (row.audience === "store") {
    const details: Details = [...serviceStoreDetails(p), ["Reason", str(p, "cancel_reason")]];
    const intro = `The customer changed service request ${reference} to ${label}. The slot has been freed.`;
    return build(
      row,
      `Service ${reference} ${label.toLowerCase()} by the customer`,
      `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}`,
      `${intro}\n${detailsText(details)}`
    );
  }

  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  return build(
    row,
    `Your service ${reference} is now ${label}`,
    `<p>Hi ${escapeHtml(customerName)}, your service request <strong>${escapeHtml(reference)}</strong> is now <strong>${escapeHtml(label)}</strong>.</p>${linkHtml(link, "View your booking")}`,
    `Hi ${customerName}, your service request ${reference} is now ${label}.${linkText(link, "View your booking")}`
  );
}

function renderEstimateReady(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const total = formatCurrency(p.total);
  const note = str(p, "note");
  const link = siteLink(options, "/dashboard");

  let actionHtml: string;
  let actionText: string;
  if (p.has_account === true) {
    actionHtml = link
      ? `<p>Please review it and approve or decline it in your account.</p>${linkHtml(link, "Review your estimate")}`
      : "<p>Please sign in to your account to approve or decline it.</p>";
    actionText = link
      ? `Please review it and approve or decline it in your account: ${link}`
      : "Please sign in to your account to approve or decline it.";
  } else {
    // A guest booking has no account yet. Signing up with the booking's email links it automatically
    // (claim_guest_orders), after which the estimate appears in the dashboard.
    actionHtml = `<p>To approve or decline it online, create an account with this email address${link ? ` at ${anchor(link, "our website")}` : ""}. Or simply reply to this email.</p>`;
    actionText = `To approve or decline it online, create an account with this email address${link ? ` at ${link}` : ""}. Or simply reply to this email.`;
  }

  return build(
    row,
    `Estimate ready for your service ${reference}`,
    `<p>Hi ${escapeHtml(customerName)}, we've prepared an estimate for service <strong>${escapeHtml(reference)}</strong>.</p>${renderEstimateItemsHtml(p.items)}<p><strong>Total: ${total}</strong></p>${note ? `<p>${escapeMultiline(note)}</p>` : ""}${actionHtml}`,
    `Hi ${customerName}, we've prepared an estimate for service ${reference}.\n\n${renderEstimateItemsText(p.items)}\n\nTotal: ${total}${note ? `\n\n${note}` : ""}\n\n${actionText}`
  );
}

function renderEstimateDecided(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const reference = str(p, "reference");
  const decision = str(p, "decision") === "approved" ? "approved" : "rejected";
  const details: Details = [
    ...serviceStoreDetails(p),
    ["Estimate total", formatCurrency(p.estimate_total)],
    ["Customer note", str(p, "decision_note")],
  ];
  const next = decision === "approved" ? "The request has moved to In service." : "The request has moved to Ready for collection.";
  const intro = `The customer ${decision} the estimate for service request ${reference}. ${next}`;
  return build(
    row,
    `Estimate ${decision} for service ${reference}`,
    `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}${renderEstimateItemsHtml(p.estimate_items)}`,
    `${intro}\n${detailsText(details)}\n\n${renderEstimateItemsText(p.estimate_items)}`
  );
}

function renderServiceRescheduled(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const reference = str(p, "reference");
  const customerName = str(p, "customer_name", "there");
  const when = serviceWhen(p);

  if (row.audience === "store") {
    const details: Details = [...serviceStoreDetails(p), ["Previous slot", str(p, "previous_schedule")]];
    const intro = `The customer rescheduled service request ${reference} to ${when}.`;
    return build(
      row,
      `Service ${reference} rescheduled by the customer - ${when}`,
      `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}`,
      `${intro}\n${detailsText(details)}`
    );
  }

  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  return build(
    row,
    `Your service ${reference} has been rescheduled`,
    `<p>Hi ${escapeHtml(customerName)}, your service <strong>${escapeHtml(reference)}</strong> has been rescheduled to <strong>${escapeHtml(when)}</strong>.</p>${linkHtml(link, "View your booking")}`,
    `Hi ${customerName}, your service ${reference} has been rescheduled to ${when}.${linkText(link, "View your booking")}`
  );
}

// ---------------------------------------------------------------- enquiries, queries, reviews

function renderEnquiryReceived(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const customerName = str(p, "customer_name", "there");
  const subjectLine = str(p, "subject");
  const message = str(p, "message");

  if (row.audience === "store") {
    const details: Details = [
      ["From", customerName],
      ["Email", str(p, "customer_email")],
      ["Received", formatDateTimeIN(p.received_at)],
      ["Subject", subjectLine],
    ];
    return build(
      row,
      `New enquiry from ${customerName}${subjectLine ? `: ${subjectLine}` : ""}`,
      `<p>A new enquiry was received.</p>${detailsHtml(details)}<p>${escapeMultiline(message)}</p>`,
      `A new enquiry was received.\n${detailsText(details)}\n\n${message}`
    );
  }

  const intro = "thanks for getting in touch. We've received your message and will reply soon.";
  return build(
    row,
    "We've received your message",
    `<p>Hi ${escapeHtml(customerName)}, ${intro}</p>${subjectLine ? `<p><strong>Subject:</strong> ${escapeHtml(subjectLine)}</p>` : ""}<p style="color:#444;border-left:3px solid #ddd;padding-left:12px;">${escapeMultiline(message)}</p>`,
    `Hi ${customerName}, ${intro}${subjectLine ? `\nSubject: ${subjectLine}` : ""}\n\n${message}`
  );
}

function renderProductQueryReceived(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const productName = str(p, "product_name");
  const details: Details = [
    ["Product", productName],
    ["From", str(p, "customer_name")],
    ["Email", str(p, "customer_email")],
    ["Received", formatDateTimeIN(p.received_at)],
  ];
  return build(
    row,
    `New product question: ${productName}`,
    `<p>A customer asked a question about a product. Reply from Admin &rarr; Queries.</p>${detailsHtml(details)}<p>${escapeMultiline(str(p, "query_message"))}</p>`,
    `A customer asked a question about a product. Reply from Admin -> Queries.\n${detailsText(details)}\n\n${str(p, "query_message")}`
  );
}

function renderQueryReply(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const customerName = str(p, "customer_name", "there");
  const productName = str(p, "product_name");
  const question = str(p, "query_message");
  const about = productName ? ` about ${productName}` : "";
  const aboutHtml = productName ? ` about <strong>${escapeHtml(productName)}</strong>` : "";
  return build(
    row,
    `Re: your question${about}`,
    `<p>Hi ${escapeHtml(customerName)}, here's our reply to your question${aboutHtml}:</p><p>${escapeMultiline(str(p, "reply_message"))}</p>${question ? `<p style="color:#666;font-size:13px;">Your question: ${escapeMultiline(question)}</p>` : ""}`,
    `Hi ${customerName}, here's our reply to your question${about}:\n\n${str(p, "reply_message")}${question ? `\n\nYour question: ${question}` : ""}`
  );
}

function renderReviewReply(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const customerName = str(p, "customer_name", "there");
  const productName = str(p, "product_name");
  const review = str(p, "review_text");
  const thing = productName || "our product";
  return build(
    row,
    productName ? `We replied to your review of ${productName}` : "We replied to your review",
    `<p>Hi ${escapeHtml(customerName)}, thanks for reviewing <strong>${escapeHtml(thing)}</strong>. Here's our reply:</p><p>${escapeMultiline(str(p, "reply_message"))}</p>${review ? `<p style="color:#666;font-size:13px;">Your review: ${escapeMultiline(review)}</p>` : ""}`,
    `Hi ${customerName}, thanks for reviewing ${thing}. Here's our reply:\n\n${str(p, "reply_message")}${review ? `\n\nYour review: ${review}` : ""}`
  );
}


// ---------------------------------------------------------------- online payments (phase-10/002)

const REFUND_REASON_LABELS: Record<string, string> = {
  duplicate_payment: "Second payment captured for an order that was already paid",
  paid_after_cancellation: "Payment arrived after the order had been cancelled",
  paid_order_cancelled: "A paid order was cancelled",
  amount_mismatch: "Captured amount did not match the order total (order NOT marked paid)",
  refund_failed: "A refund failed - the customer has NOT been refunded; refund again",
};

/** Phase 10/004: payments made with Razorpay TEST keys are not real money; say so in the subject. */
const testTag = (p: Record<string, unknown>) => (p.payment_mode === "test" ? "[TEST - no real money] " : "");

function renderPaymentReceived(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const total = formatCurrency(p.total_amount);
  const cancelled = p.order_cancelled === true;

  if (row.audience === "store") {
    const details: Details = [...orderStoreDetails(p), ["Razorpay payment", str(p, "razorpay_payment_id")], ["Paid", formatDateTimeIN(p.paid_at)]];
    const intro = cancelled
      ? "An online payment arrived for an order that is already cancelled. Refund it with Refund via Razorpay in Admin > Orders."
      : "An online payment was received. The order is ready to be confirmed.";
    return build(
      row,
      `${testTag(p)}Payment received for order ${orderNumber} - ${total}`,
      `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}${renderOrderItemsHtml(p.items)}`,
      `${intro}
${detailsText(details)}

${renderOrderItemsText(p.items)}`
    );
  }

  const details: Details = [
    ["Order", orderNumber],
    ["Amount paid", total],
    ["Payment reference", str(p, "razorpay_payment_id")],
    ["Paid", formatDateTimeIN(p.paid_at)],
  ];
  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  const intro = cancelled
    ? "we've received your payment, but this order had already been cancelled. We'll refund the full amount to your original payment method."
    : "we've received your payment. Thank you! We'll let you know as soon as your order is confirmed.";
  return build(
    row,
    `${testTag(p)}${cancelled ? `Payment received for cancelled order ${orderNumber}` : `Payment received for order ${orderNumber}`}`,
    `<p>Hi ${escapeHtml(customerName)}, ${escapeHtml(intro)}</p>${detailsHtml(details)}${renderOrderItemsHtml(p.items)}${linkHtml(link, "View your order")}`,
    `Hi ${customerName}, ${intro}
${detailsText(details)}

${renderOrderItemsText(p.items)}${linkText(link, "View your order")}`
  );
}

function renderPaymentRefunded(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const orderNumber = str(p, "order_number");
  const customerName = str(p, "customer_name", "there");
  const details: Details = [
    ["Order", orderNumber],
    ["Amount", formatCurrency(p.total_amount)],
    ["Payment reference", str(p, "razorpay_payment_id")],
  ];
  const link = p.has_account === true ? siteLink(options, "/dashboard") : null;
  const intro =
    "we've refunded your online payment. It usually reaches your original payment method within 5-7 working days, depending on your bank.";
  return build(
    row,
    `Refund issued for order ${orderNumber}`,
    `<p>Hi ${escapeHtml(customerName)}, ${escapeHtml(intro)}</p>${detailsHtml(details)}${linkHtml(link, "View your order")}`,
    `Hi ${customerName}, ${intro}
${detailsText(details)}${linkText(link, "View your order")}`
  );
}

function renderPaymentRefundRequired(row: NotificationRow): RenderedEmail {
  const p = row.payload;
  const orderNumber = str(p, "order_number");
  const reason = REFUND_REASON_LABELS[str(p, "refund_reason")] ?? str(p, "refund_reason");
  const details: Details = [
    ["Reason", reason],
    ["Razorpay payment to refund", str(p, "razorpay_payment_id")],
    ...orderStoreDetails(p),
  ];
  const intro =
    "An online payment needs to be refunded. Open the order in Admin > Orders and use Refund via Razorpay with the payment id below.";
  return build(
    row,
    `${testTag(p)}Refund needed: order ${orderNumber}`,
    `<p>${escapeHtml(intro)}</p>${detailsHtml(details)}`,
    `${intro}
${detailsText(details)}`
  );
}

// ---------------------------------------------------------------- accounts

/** Sent once, after the customer confirms their email (supabase/sql/email-delivery/002_welcome_email.sql). It
 * only links to public pages, so it is safe even when no dashboard exists yet. */
function renderWelcome(row: NotificationRow, options: RenderOptions): RenderedEmail {
  const p = row.payload;
  const storeName = str(p, "store_name", "Pro Bikers");
  const customerName = str(p, "customer_name", "there") || "there";

  if (row.audience === "store") {
    return build(
      row,
      `New customer account confirmed: ${customerName}`,
      `<p>${escapeHtml(customerName)} confirmed a new customer account.</p>`,
      `${customerName} confirmed a new customer account.`
    );
  }

  const shop = siteLink(options, "/shop");
  const services = siteLink(options, "/services");
  const dashboard = siteLink(options, "/dashboard");
  const intro = `welcome to ${storeName}! Your email is confirmed and your account is ready.`;
  const points = [
    "Track your orders from your account",
    "Book a workshop service for your bike",
    "Browse bikes, components and accessories",
  ];
  const links = [
    shop ? `<a href="${escapeHtml(shop)}">Start shopping</a>` : "",
    services ? `<a href="${escapeHtml(services)}">Book a service</a>` : "",
    dashboard ? `<a href="${escapeHtml(dashboard)}">Your account</a>` : "",
  ].filter(Boolean);
  const textLinks = [
    shop ? `Start shopping: ${shop}` : "",
    services ? `Book a service: ${services}` : "",
    dashboard ? `Your account: ${dashboard}` : "",
  ].filter(Boolean);
  return build(
    row,
    `Welcome to ${storeName}`,
    `<p>Hi ${escapeHtml(customerName)}, ${escapeHtml(intro)}</p><ul>${points.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>${links.length ? `<p>${links.join(" &nbsp;|&nbsp; ")}</p>` : ""}`,
    `Hi ${customerName}, ${intro}\n\n${points.map((x) => `- ${x}`).join("\n")}${textLinks.length ? `\n\n${textLinks.join("\n")}` : ""}`
  );
}

// ---------------------------------------------------------------- fixed content (phase-11/001, E-G1)

/**
 * Keys a customer email may use when its recipient is NOT the confirmed email of the subject's owner (a guest
 * booking/order, someone else's address, a reply to a product question or review). Mirrors
 * `_notification_fixed_payload` in supabase/sql/phase-11/001_guest_email_hardening.sql: only server-derived values
 * (references, dates, slot labels, prices, statuses, product names from db_products, admin-written text). Nothing the
 * submitter typed - customer_name, bike details, problem description, notes, item size/colour, the original question
 * or review - is ever rendered for such a recipient.
 */
export const FIXED_CONTENT_KEYS: Record<string, readonly string[]> = {
  order_placed: ["order_number", "placed_at", "payment_method", "delivery_preference", "delivery_method", "total_amount", "has_account", "items"],
  order_status: ["order_number", "new_status", "payment_method", "delivery_method", "total_amount", "courier_name", "tracking_number", "tracking_url", "has_account"],
  payment_received: ["order_number", "total_amount", "payment_method", "razorpay_payment_id", "paid_at", "payment_mode", "order_cancelled", "has_account", "items"],
  payment_refunded: ["order_number", "total_amount", "razorpay_payment_id", "payment_mode", "has_account"],
  service_booked: ["reference", "package_name", "service_date", "service_time_slot", "service_time_label", "total_price", "new_status", "has_account"],
  service_status: ["reference", "package_name", "service_date", "service_time_slot", "service_time_label", "total_price", "new_status", "has_account"],
  service_rescheduled: ["reference", "package_name", "service_date", "service_time_slot", "service_time_label", "total_price", "new_status", "has_account"],
  estimate_ready: ["reference", "package_name", "service_date", "service_time_slot", "service_time_label", "estimate_id", "items", "total", "note", "has_account"],
  // product_name is kept only when the SQL marked the row 'fixed' (it then re-read the name from db_products).
  query_reply: ["reply_message", "product_name"],
  review_reply: ["reply_message", "product_name"],
  enquiry_received: ["received_at"],
  welcome: [],
};

/** True when a row may use its full payload: store rows, and customer rows the SQL proved trusted ('full'). */
export function isFullContent(row: Pick<NotificationRow, "audience" | "payload">): boolean {
  return row.audience !== "customer" || row.payload?.content_policy === "full";
}

/**
 * The payload a non-trusted customer row is rendered from. Default-deny: a customer row WITHOUT content_policy
 * 'full' (a guest row, or a row written before phase-11 was applied) gets this treatment too.
 */
export function fixedContentPayload(event: string, payload: Record<string, unknown>): Record<string, unknown> {
  const p = payload ?? {};
  const markedFixed = p.content_policy === "fixed";
  const allowed = (FIXED_CONTENT_KEYS[event] ?? []).filter((k) => k !== "product_name" || markedFixed);
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in p) out[key] = p[key];
  }
  if ((event === "order_placed" || event === "payment_received") && Array.isArray(p.items)) {
    out.items = (p.items as OrderItemLine[]).map((item) => ({ name: item?.name, quantity: item?.quantity, line_total: item?.line_total }));
  }
  if (typeof p.store_name === "string") out.store_name = p.store_name;
  out.content_policy = "fixed";
  return out;
}

// ---------------------------------------------------------------- entry point

/** Every event this module can render. Kept in sync with the triggers in 001_outbox.sql and 004. */
export const KNOWN_EVENTS = [
  "order_placed",
  "order_status",
  "service_booked",
  "service_status",
  "estimate_ready",
  "estimate_decided",
  "service_rescheduled",
  "enquiry_received",
  "product_query_received",
  "query_reply",
  "review_reply",
  "payment_received",
  "payment_refunded",
  "payment_refund_required",
  "welcome",
] as const;

/** Renders one outbox row into a subject/html/text email. Throws `PermanentRenderError` for an event this
 * file doesn't know how to render, so a bad/future row surfaces as a loud, permanent failure (recorded via
 * `complete_notification`) rather than silently sending a blank email. */
export function renderEmail(input: NotificationRow, options: RenderOptions = {}): RenderedEmail {
  // Defence in depth for phase-11/001: the SQL already writes fixed-content payloads for untrusted recipients; the
  // template enforces the same allowlist for every customer row it cannot prove is trusted.
  const row = isFullContent(input) ? input : { ...input, payload: fixedContentPayload(input.event, input.payload) };
  switch (row.event) {
    case "order_placed":
      return renderOrderPlaced(row, options);
    case "order_status":
      return renderOrderStatus(row, options);
    case "service_booked":
      return renderServiceBooked(row, options);
    case "service_status":
      return renderServiceStatus(row, options);
    case "estimate_ready":
      return renderEstimateReady(row, options);
    case "estimate_decided":
      return renderEstimateDecided(row);
    case "service_rescheduled":
      return renderServiceRescheduled(row, options);
    case "enquiry_received":
      return renderEnquiryReceived(row);
    case "product_query_received":
      return renderProductQueryReceived(row);
    case "query_reply":
      return renderQueryReply(row);
    case "review_reply":
      return renderReviewReply(row);
    case "payment_received":
      return renderPaymentReceived(row, options);
    case "payment_refunded":
      return renderPaymentRefunded(row, options);
    case "payment_refund_required":
      return renderPaymentRefundRequired(row);
    case "welcome":
      return renderWelcome(row, options);
    default:
      throw new PermanentRenderError(`unknown_event:${row.event}`);
  }
}
