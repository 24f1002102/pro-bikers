/**
 * Phase 9, P9-04: open redirect after login.
 *
 * `Auth.tsx` reads a `?redirect=` query value and hands it to `navigate()` after a successful sign-in. A value
 * like `//evil.example/phish` is parsed by the browser as protocol-relative (same scheme, attacker host), and
 * `@remix-run/router` falls back to `window.location.assign(url)` when `history.pushState` rejects a
 * cross-origin URL -- a full navigation to the attacker's site straight after a real login.
 *
 * `safeRedirect` only allows a single-segment-rooted relative path: it must start with exactly one `/`, never
 * `//` (protocol-relative) or `/\` (browsers normalise a leading backslash to a second slash, so `/\evil`
 * becomes `//evil`), and it must carry no URL scheme (`javascript:`, `https:`, ...). Anything else -- including
 * a bare scheme with no leading slash at all -- falls back to `fallback`.
 */
export function safeRedirect(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/")) return fallback;
  if (raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  // Defence in depth: reject a scheme appearing before the next path separator (e.g. "/javascript:alert(1)").
  if (/^\/[^/\\]*:/i.test(raw)) return fallback;
  return raw;
}
