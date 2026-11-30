/**
 * WhatsApp integration helpers for 1-click customer communication.
 *
 * Formats Indian and international phone numbers into standard `wa.me/<number>`
 * links with pre-filled, professional templates for orders and workshop servicing.
 */

import { STORE } from "./storeInfo";

/**
 * Normalizes phone numbers for WhatsApp URL scheme.
 * - Strips all non-digit characters (+, -, spaces, parentheses).
 * - If 10 digits (standard Indian mobile), prefixes with country code '91'.
 */
export function normalizePhoneForWhatsApp(phone: string): string {
  if (!phone) return "";
  const cleaned = phone.replace(/\D/g, "");
  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }
  return cleaned;
}

/**
 * Builds a direct `wa.me` URL with an optional encoded message.
 */
export function buildWhatsAppUrl(phone: string, text?: string): string {
  const norm = normalizePhoneForWhatsApp(phone);
  if (!norm) return STORE.whatsappUrl(text);
  const base = `https://wa.me/${norm}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/**
 * Pre-filled template for order dispatch update.
 */
export function buildOrderDispatchWhatsApp(params: {
  customerName: string;
  orderNumber: string;
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
}): string {
  const { customerName, orderNumber, courierName, trackingNumber, trackingUrl } = params;
  let msg = `Hi ${customerName}, your Pro-Bikers order #${orderNumber} has been dispatched! 🚴`;

  if (courierName) {
    msg += `\nCourier: ${courierName}`;
  }
  if (trackingNumber) {
    msg += `\nTracking No: ${trackingNumber}`;
  }
  if (trackingUrl) {
    msg += `\nTrack Online: ${trackingUrl}`;
  }

  msg += `\n\nThank you for choosing Pro-Bikers. Let us know if you have any questions or need assembly guidance!`;
  return msg;
}

/**
 * Pre-filled template for general order updates.
 */
export function buildOrderUpdateWhatsApp(params: {
  customerName: string;
  orderNumber: string;
  statusLabel: string;
  totalAmount?: number;
}): string {
  const { customerName, orderNumber, statusLabel, totalAmount } = params;
  let msg = `Hi ${customerName}, here is an update on your Pro-Bikers order #${orderNumber}:`;
  msg += `\nStatus: ${statusLabel}`;
  if (totalAmount) {
    msg += `\nTotal: ₹${totalAmount.toLocaleString()}`;
  }
  msg += `\n\nPlease let us know if you have any questions. Best regards, Pro-Bikers Chennai.`;
  return msg;
}

/**
 * Pre-filled template for workshop service status updates.
 */
export function buildServiceStatusWhatsApp(params: {
  customerName: string;
  bikeDetails: string;
  statusLabel: string;
  readyForPickup?: boolean;
  totalEstimate?: number | null;
}): string {
  const { customerName, bikeDetails, statusLabel, readyForPickup, totalEstimate } = params;

  if (readyForPickup) {
    let msg = `Hi ${customerName}, your bike (${bikeDetails}) service is complete and READY FOR PICKUP! 🚴✨`;
    if (totalEstimate) {
      msg += `\nTotal Bill: ₹${totalEstimate.toLocaleString()}`;
    }
    msg += `\n\nStore: ${STORE.addressLine}, ${STORE.city}`;
    msg += `\nStore Hours: 10:00 AM – 8:00 PM`;
    msg += `\nSee you soon at Pro-Bikers!`;
    return msg;
  }

  let msg = `Hi ${customerName}, regarding your bike service for ${bikeDetails}:`;
  msg += `\nCurrent Status: ${statusLabel}`;
  if (totalEstimate) {
    msg += `\nCurrent Estimate: ₹${totalEstimate.toLocaleString()}`;
  }
  msg += `\n\nFeel free to reply here if you have any questions!`;
  return msg;
}
