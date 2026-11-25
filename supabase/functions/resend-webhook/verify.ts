/**
 * Resend webhook signature verification (Svix scheme). Pure, Deno-free, dependency-free: uses Web Crypto only
 * (available in Deno, Node 20+ and browsers). Tested by src/test/notifications/webhookVerify.test.ts.
 *
 * Signed content is `${svix-id}.${svix-timestamp}.${rawBody}`, HMAC-SHA256 with the base64-decoded secret
 * (the part after the `whsec_` prefix). The `svix-signature` header holds one or more space-separated
 * `v1,<base64>` entries (more than one during secret rotation); any match is valid.
 *
 * The RAW request body must be passed - re-serialised JSON will not verify.
 */

export const DEFAULT_TOLERANCE_SECONDS = 300;
/** svix ids look like "msg_2ZcJ...": short, URL-safe. Anything else is rejected before any crypto or DB work (L4). */
export const MAX_SVIX_ID_LENGTH = 100;
const SVIX_ID_RE = /^[A-Za-z0-9_.:-]+$/;

export function isValidSvixId(id: string | null | undefined): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= MAX_SVIX_ID_LENGTH && SVIX_ID_RE.test(id);
}

export interface VerifyInput {
  rawBody: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  /** The `whsec_...` signing secret from the Resend dashboard. */
  secret: string;
  /** Injected for tests. */
  nowMs?: number;
  toleranceSeconds?: number;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Computes the `v1` signature for a payload. Exported so tests can sign fixtures. */
export async function signPayload(secret: string, id: string, timestamp: string, rawBody: string): Promise<string> {
  const keyBytes = base64ToBytes(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`));
  return bytesToBase64(new Uint8Array(mac));
}

/** Returns true only for a fresh, correctly signed request. Never throws on malformed input. */
export async function verifyResendWebhook(input: VerifyInput): Promise<boolean> {
  const { rawBody, id, timestamp, signature, secret } = input;
  if (!isValidSvixId(id) || !timestamp || !signature || !secret) return false;

  const ts = Number(timestamp);
  if (!Number.isInteger(ts)) return false;
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - ts) > (input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS)) return false;

  let expected: string;
  try {
    expected = await signPayload(secret, id, timestamp, rawBody);
  } catch {
    return false; // malformed secret
  }

  let matched = false;
  for (const entry of signature.split(" ")) {
    const [version, value] = entry.split(",");
    if (version === "v1" && value && constantTimeEqual(value, expected)) matched = true; // no early exit
  }
  return matched;
}
