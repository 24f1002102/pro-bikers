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
  /** Number for phone calls (tel: links). */
  phoneNumber: "919884057575",
  phoneDisplay: "+91 98840 57575",
  /** WhatsApp Business number, confirmed by the owner on 2026-11-19 (+91 91426 66663). */
  whatsappNumber: "919142666663",
  whatsappDisplay: "+91 91426 66663",
  email: "info@probikers.in",
  /**
   * Public social profiles. Leave a value empty to hide its icon: the footer used to show Instagram/Facebook/
   * YouTube icons that linked to "#". Fill these in with the real profile URLs to show them.
   */
  social: {
    instagram: "https://www.instagram.com/probikers.omr/",
    instagramHandle: "@probikers.omr",
    instagramFollowers: "15.3K+",
    instagramPosts: "1,468",
    facebook: "",
    youtube: "",
  },
  telUrl(): string {
    return `tel:+${STORE.phoneNumber}`;
  },
  whatsappUrl(text?: string): string {
    const base = `https://wa.me/${STORE.whatsappNumber}`;
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
  },
};
