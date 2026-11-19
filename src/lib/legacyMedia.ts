/**
 * Phase 9, P9-16: legacy `service_requests` rows written before Phase 2 (when anon could write the table
 * directly) may hold a `data:` URL instead of a `service-uploads` storage path. `ServicesManagement.tsx`'s
 * "open in new tab" action used to turn any such URL into a same-origin `blob:` URL carrying whatever MIME
 * type the attacker chose (e.g. `text/html`), then opened it -- phishing/HTML content under the admin origin.
 *
 * These are pure helpers: allow only the legacy media types the admin actually needs to view, and extract a
 * `data:` URL's declared MIME type and base64 payload without ever trusting the type for anything beyond that
 * allow-list check.
 */

export const ALLOWED_LEGACY_MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedLegacyMediaType = typeof ALLOWED_LEGACY_MEDIA_TYPES[number];

export function isAllowedLegacyMediaType(contentType: string | null | undefined): contentType is AllowedLegacyMediaType {
  if (!contentType) return false;
  return (ALLOWED_LEGACY_MEDIA_TYPES as readonly string[]).includes(contentType.toLowerCase());
}

export interface ParsedDataUrl {
  contentType: string;
  base64: string;
}

/** Parses a base64 `data:<type>;base64,<payload>` URL. Returns null for anything else (malformed, or not base64-encoded). */
export function parseDataUrl(dataUrl: string): ParsedDataUrl | null {
  const match = /^data:([^;,]+);base64,([\s\S]*)$/i.exec(dataUrl.trim());
  if (!match) return null;
  return { contentType: match[1].trim().toLowerCase(), base64: match[2] };
}
