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
  addressLine: "No. 4/360, Old Mahabalipuram Road (OMR), Nehru Nagar, Perungudi",
  city: "Chennai",
  region: "Tamil Nadu",
  postalCode: "600041",
  country: "India",
  phoneDisplay: "+91 98840 57575",
  whatsappNumber: "919884057575",
  whatsappUrl(text?: string): string {
    const base = `https://wa.me/${STORE.whatsappNumber}`;
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
  },
};
