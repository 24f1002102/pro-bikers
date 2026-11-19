# Monitoring and error logging

**Date:** 2026-11-18 · **Commit:** `2f3cace`. Nothing was installed. Any new package needs owner/ORCH approval (CLAUDE.md §2).

## 1. Current state [Verified]

| Area | What exists | Evidence |
|---|---|---|
| Front-end error tracking | **None**. No Sentry/LogRocket/PostHog, no `window.onerror` / `unhandledrejection` handler, no React `ErrorBoundary` | `package.json`, `grep` of `src/` |
| Analytics / performance | **None** (no Vercel Analytics, Speed Insights or GA tag) | `package.json`, `index.html` |
| Console logging | 37 `console.error` / `console.warn` calls in `src/`; visible only in the user's own browser | `grep -c` |
| User-facing errors | `sonner` / shadcn toasts on failed Supabase calls | admin components, checkout |
| Admin audit trail | `src/lib/activityLogger.ts`: inserts into `admin_activity_logs`; on failure **falls back to the admin browser's `localStorage`** (`prh_admin_activity_logs`, max 200). Email comes from `VITE_ADMIN_EMAIL`, so every entry shows the same shared address; rows are forgeable/deletable under current RLS (audit §4) | `activityLogger.ts:11-46` |
| Database / API logs | Supabase dashboard *Logs* (API, Postgres, Auth, Storage) exist by default; retention is plan-dependent **[Pending Verification]** | B1 |
| Hosting logs | Vercel deployment and build logs; a static SPA has no runtime function logs | B2 |
| Uptime | **None** | |
| Email delivery | Admin → Notifications (outbox: pending/sent/failed/skipped with reasons), Edge Function logs for `send-notifications`, Resend dashboard **[Pending Verification]** | |

Phase 2 changes the audit trail: `admin_activity_logs` becomes admin-insert-only with `admin_email = auth.jwt()->>'email'` and
append-only (contract RLS matrix), and Agent2 owns `activityLogger.ts`. After that the trail is trustworthy but still only
covers admin actions the UI chooses to log; it is **not** error monitoring.

## 2. Gaps
1. A crash or failed checkout in a customer's browser is invisible to the business.
2. RPC errors (`insufficient_stock`, `price_changed`, `slot_full`, …) are not counted anywhere, so stock or pricing problems go unnoticed.
3. No alert if the site is down or Supabase is paused (free-plan projects pause after inactivity **[Pending Verification]** plan).
4. No `ErrorBoundary`: a render error shows a blank page with no recovery.
5. No release tagging, so errors cannot be tied to a deploy.

## 3. Options

| Option | What it covers | Cost | New dependency? | Effort | Notes |
|---|---|---|---|---|---|
| **A. React `ErrorBoundary` + global handlers** (no vendor) | Friendly fallback UI; catch render, `error`, `unhandledrejection` | Free | No | 0.5 d | Needed with every option below |
| **B. Sentry (`@sentry/react`)** | JS errors with stack traces, breadcrumbs, release tagging, source maps, alert emails | Free developer tier (limits apply) **[Pending Verification]** | **Yes** (+ optional Vite source-map plugin) | 0.5–1 d | DSN is public and safe as a `VITE_` var; must scrub PII (customer names/phones in breadcrumbs), set `sendDefaultPii: false`; source-map upload token is a **secret** (Vercel build env, not `VITE_`) |
| **C. Vercel Web Analytics + Speed Insights** | Page views, Core Web Vitals | Free tier on Hobby **[Pending Verification]** | Yes (`@vercel/analytics`, `@vercel/speed-insights`), or dashboard toggle + script | 0.25 d | No error tracking. Useful given the 1.4 MB bundle and 30 MB video |
| **D. Supabase-native logging** (`client_errors` table + RPC `log_client_error`) | Errors stored next to the data, visible in admin | Free | No | 1 d | Needs SQL (Agent2) + least-privilege insert-only RLS + rate limiting; anon-writable table is abuse-prone; no stack-trace grouping |
| **E. Supabase dashboard logs + log drains** | API/Postgres/Auth errors, slow queries | Included; drains are paid **[Pending Verification]** | No | 0 | Server side only; check after each SQL apply |
| **F. External uptime monitor** (e.g. UptimeRobot, Better Stack free tier) | HTTP ping of home page and a Supabase REST health query | Free tier | No (SaaS, no code) | 0.25 d | Owner account needed |

## 4. Recommendation
1. **Now / Phase 10 implementation (no new dependency):** option **A** (ErrorBoundary + global handlers showing a fallback and a
   WhatsApp/phone contact), and option **F** uptime monitoring on the production URL. Use option **E** as the routine check after
   each migration.
2. **Before go-live, with owner approval:** option **B** (Sentry) for client errors, configured with PII scrubbing, release =
   git SHA, environment = `production` / `staging`, sample rate 1.0 for errors and 0 for performance traces (stays in free tier).
3. **Optional:** option **C** for Core Web Vitals once Phase 8 asset work lands, to measure the gain.
4. Prefer B over D: D creates another anon-writable table, which contradicts the Phase 2 least-privilege direction.

Approval needed: **[Owner decision]** on B (new npm dependency + third-party data processor for customer browsing data) and on
who receives alerts.

## 5. What to watch daily/weekly (until tooling exists)
- Supabase → Logs → API: filter status ≥ 400 on `/rest/v1/rpc/create_order` and `create_service_request`.
- Supabase → Database → Reports: connections, slow queries.
- Admin dashboard → Orders/Services: anything stuck in the first status for > 24 h.
- Admin → Notifications: any `failed` rows, or `pending` rows older than ~10 minutes (sender not running); Resend dashboard for bounces and quota.
