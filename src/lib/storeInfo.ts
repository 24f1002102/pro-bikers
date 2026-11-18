/**
 * Single source of truth for the store's public-facing contact details (phase 8, Slice A).
 *
 * Every page used to hard-code its own WhatsApp number, phone number and address text, and two
 * different WhatsApp numbers (919876543210 and 919884057575) were scattered across the codebase.
 * Update this file to change any of those values everywhere at once.
 *
 * The address fields are taken from the Contact page's existing copy
 * ("Pro-Bikers Store, Chennai, Tamil Nadu, India").
 */
export const STORE = {
  name: "Pro-Bikers",
  addressLine: "Pro-Bikers Store",
  city: "Chennai",
  region: "Tamil Nadu",
  country: "India",
  phoneDisplay: "+91 98765 43210",
  // TODO(owner): confirm the real WhatsApp number
  whatsappNumber: "919876543210",
  whatsappUrl(text?: string): string {
    const base = `https://wa.me/${STORE.whatsappNumber}`;
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
  },
};
