# Content-Security-Policy — origin audit (Phase 8, Slice A)

This records how each origin in `vercel.json`'s `Content-Security-Policy` header was found, so the
policy can be re-derived (or safely tightened) later instead of guessed at.

**Method:** grepped `src/` and `index.html` for every `http(s)://`/`wss://` literal, every `<iframe>`,
every `fetch`/SDK call, and the Google Fonts `@import` in `src/index.css`. The product catalogue's
images (`db_products.images`) are admin-entered URLs hotlinked from many different supplier/CDN
domains, not a fixed list, so `img-src` allows `https:` generically rather than an enumerated allowlist
(this mirrors the Shared rules in `docs/orchestration/phase-08-contract.md`).

## Directives and why each origin is there

| Directive | Value | Why |
|---|---|---|
| `default-src` | `'self'` | Baseline: only same-origin unless a more specific directive below opens it up. |
| `script-src` | `'self'` | The Vite production build only ever emits `<script type="module" src="/assets/...">` from this origin. No `unsafe-eval`, no `unsafe-inline` — nothing in the bundle needs either. |
| `style-src` | `'self' 'unsafe-inline' https://fonts.googleapis.com` | React/Framer Motion write inline `style="..."` attributes (e.g. `CheckoutModal`'s `AnimatePresence` transforms, `ApparelAccessoryPage`'s `style={{ mixBlendMode: ... }}`), which requires `'unsafe-inline'` for *styles only*, as the contract allows. `src/index.css:1` does `@import url('https://fonts.googleapis.com/css2?...')` for Kumbh Sans/Overpass/etc. |
| `font-src` | `'self' https://fonts.gstatic.com data:` | The Google Fonts stylesheet above serves the actual font files from `fonts.gstatic.com`. `data:` covers any inlined/base64 font. |
| `img-src` | `'self' https: data: blob:` | Product images (`db_products.images`, e.g. `src/components/DbProductCard.tsx`) are hotlinked from many supplier/CDN domains (Shopify, Unsplash, store CDNs, etc. — see `src/data/scraped-bikes.json` and `data/onboarding-research/*` for examples); there is no fixed allowlist. `data:`/`blob:` cover inline previews and object URLs (e.g. file upload previews in `src/lib/upload.ts`). |
| `connect-src` | `'self' https://*.supabase.co wss://*.supabase.co` | `src/lib/supabase.ts` calls `createClient(VITE_SUPABASE_URL, ...)` — every query/auth call and the realtime websocket go to the Supabase project. (`https://api.emailjs.com` was removed in feature/email-notifications: the browser no longer sends email; the `send-notifications` Edge Function does, server-side.) |
| `frame-src` | `'self' https://www.youtube.com https://*.supabase.co data: blob:` | `src/components/home/GCNSection.tsx` embeds a YouTube video (`<iframe src="https://www.youtube.com/embed/...">`). `src/components/admin/ServicesManagement.tsx` previews uploaded service documents in an `<iframe>`, whose `src` can be a Supabase Storage URL, a `data:application/pdf` URI, or (for pre-migration records) a legacy external URL — `https://*.supabase.co`/`data:`/`blob:` cover the first two; a stray legacy URL would be blocked (see the note below). |
| `object-src` | `'none'` | Not used anywhere; closed as a hardening default. |
| `base-uri` | `'self'` | Hardening default; nothing sets a custom `<base>`. |
| `form-action` | `'self'` | Every form (`Contact.tsx`, `CheckoutModal.tsx`, `ServiceRequestForm.tsx`, etc.) submits via a JS `onSubmit` handler to Supabase, never a native cross-origin form POST. |
| `frame-ancestors` | `'none'` | Complements the `X-Frame-Options: DENY` header below (kept for older browsers) — this site should never be framed by another site. |

Origins that appear in the code but need **no** CSP entry, because they are plain `<a href>` links
(top-level navigation is not governed by CSP, only active subresource loads are):
`https://wa.me` (WhatsApp links, now all via `src/lib/storeInfo.ts`'s `STORE.whatsappUrl()`),
`https://maps.google.com`, `https://mail.google.com`.

## Known gap — ask the owner to check

`ServicesManagement.tsx`'s file-preview modal can show a **legacy** (pre-Supabase-Storage) external
document URL unchanged. If any such record still exists live, its preview iframe will be blocked by
`frame-src` (the CSP only allows `'self'`, Supabase, YouTube, `data:` and `blob:`). This does not affect
the public storefront — it is an admin-only preview — but:

**The owner should open the browser console once after this deploys** (on the public pages and on
`/admin/dashboard`) and confirm there are no CSP violation reports. If one appears for a legitimate
document host, add that specific origin to `frame-src` in `vercel.json` rather than widening it to `https:`.
