# Environment checklist (Phase 10 prep)

**Date:** 2026-11-18 · **Commit:** `2f3cace`. Variable **names only**. No `.env` file was read; sources are `.env.example`
and `grep import.meta.env. / process.env.` over `src/`, `scripts/`, `tests/`, `scratch/`.

> **Rule:** every `VITE_*` variable is inlined by Vite into the public JavaScript bundle. A `VITE_*` variable must never hold a
> secret. Anything secret must live server-side (Supabase function / Edge Function secrets), never in the SPA.

## 1. Application variables (browser bundle) [Verified]

| Variable | Used in | In `.env.example` | Client-exposed | Secret? | Dev | Staging | Prod | Notes |
|---|---|---|---|---|---|---|---|---|
| `VITE_SUPABASE_URL` | `src/lib/supabase.ts:3` | yes | yes | no (public) | req | req (staging project) | req (live project) | Must point to the **matching** project per environment |
| `VITE_SUPABASE_ANON_KEY` | `src/lib/supabase.ts:4` | yes | yes | no, *by design public*; safe **only** once RLS is locked down (Phase 2 `005_rls_lockdown.sql`) | req | req | req | Today's open RLS (A2) makes it effectively a write key. Rotate (see §4) |
| `VITE_EMAILJS_*` (5 variables) | — | removed | — | — | — | — | — | **Removed** in feature/email-notifications: EmailJS is no longer used. Delete these from Vercel once that branch is deployed |
| `RESEND_API_KEY`, `NOTIFY_FROM`, `CRON_SECRET` | `supabase/functions/send-notifications/index.ts` | `supabase/functions/send-notifications/.env.example` | **no** (Edge Function secrets) | **YES** (`RESEND_API_KEY`, `CRON_SECRET`) | — | req | req | Set with `supabase secrets set`; `CRON_SECRET` also stored in Vault as `cron_secret`. Never a `VITE_` variable |
| `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` | `supabase/functions/send-notifications/index.ts` | same | no | no | — | opt | recommended | Reply inbox for customer replies; public https URL for email links |
| `VITE_ADMIN_EMAIL` | `src/pages/AdminLogin.tsx:7`, `src/lib/activityLogger.ts:12` | yes | **yes** | **YES – problem** | — | **must not be set** after Phase 2 | **must not be set** after Phase 2 | P0 A1. Phase 2 replaces with Supabase Auth + `user_roles`. Remove from Vercel once Phase 2 is live |
| `VITE_ADMIN_PASSWORD` | `src/pages/AdminLogin.tsx:8` | yes | **yes** | **YES – problem** | — | **must not be set** | **must not be set** | P0 A1. A password in a `VITE_` var is public to anyone who opens DevTools |

Missing variables do **not** fail the build: `supabase.ts` falls back to `''` (see build finding F6). Check the Vercel
variable list manually before every deploy.

## 2. Script / test variables (Node, never bundled) [Verified]

| Variable | Used in | Notes |
|---|---|---|
| `TEST_BASE_URL` | `tests/e2e/lib/harness.mjs`, `scripts/admin-*.mjs` | Defaults to `http://localhost:8080` |
| `PB_ADMIN_EMAIL`, `PB_ADMIN_PASSWORD` | `scripts/admin-create-products.mjs`, `scripts/admin-add-images.mjs` | Fall back to `VITE_ADMIN_*` read from `.env`. Out-of-scope catalogue scripts (CLAUDE.md §6) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY` | read **directly from the `.env` file** by `scripts/verify-onboarded-products.mjs`, `scripts/add-kb30833.mjs`, `scripts/admin-*.mjs` | Scripts parse `.env` themselves; they will hit whatever project `.env` names (live today) |

**Hardcoded credentials in tracked files [Verified]:** 18 tracked files (17 in `scripts/`, 1 in `scratch/`) contain a
`*.supabase.co` URL and an anon JWT literal. Two different project refs appear (audit §2). After key rotation these
files will stop working, which is acceptable (they are out-of-scope seeding scripts); they should be scrubbed or deleted in
a hygiene task. `scripts/seed-accessories.mjs` and `seed-helmets.mjs` contain comments advising pasting a **service_role**
key into the file: never do this.

## 3. Vercel settings [Verified from `vercel.json`; rest Pending]

- `vercel.json` contains **only** an SPA rewrite: `/(.*)` → `/index.html`. Effect: deep links work; unknown paths return
  `index.html` with HTTP 200 (the app's `NotFound` route renders client-side).
- **Not configured:** security headers (CSP, `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy`, HSTS), cache headers for `/assets/*`, redirects, regions. Headers are a Phase 8 item.
- Framework preset / build command / output dir: Vite defaults (`npm run build` → `dist`) are assumed **[Pending Verification]**.
- Production branch, project owner, team, Node version, custom domain: **[Pending Verification]** (blocker B2).
- Environment scopes to set in Vercel: *Production* → live Supabase; *Preview* → **staging** Supabase (so PR previews never
  write to live); *Development* → staging or local. **[Owner decision]** whether previews are enabled for all branches.

### Per-environment checklist
- [ ] Staging Supabase project exists (owner decision 2026-11-18: owner creates it) and Phase 2 SQL applied there first
- [ ] Vercel *Preview* env vars point at staging; *Production* at live; values differ per scope
- [ ] `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PASSWORD` deleted from every Vercel scope after Phase 2 ships
- [ ] Supabase Auth → URL configuration: Site URL and Redirect URLs include the prod domain and the Vercel preview pattern **[Pending Verification]**
- [ ] Supabase Auth email confirmation enabled (required by `claim_guest_orders()`) **[Pending Verification]**
- [ ] Resend sending domain verified (SPF/DKIM) and `send-notifications` deployed with `--no-verify-jwt` and its secrets **[Pending Verification]**
- [ ] After feature/email-notifications is deployed: delete the `VITE_EMAILJS_*` variables from Vercel and close or disable the EmailJS account

## 4. Credential rotation (P0, finding A5) [Approved plan, not done]

`.env` with credentials is in Git history (commits `1228531`, `976d305`). Owner ruling (audit §9 decision 6): rotate **after**
Phase 2 RLS is live, because rotating while RLS is open gives no protection.

Order of operations:
1. Phase 2 SQL applied to live and verified (`migration-validation-checklist.md`).
2. Supabase: rotate the JWT secret / anon key (Dashboard → Project Settings → API). This also invalidates the service_role
   key and signs out sessions; plan a quiet window. Exact UI flow depends on the project's key model (legacy JWT vs
   publishable/secret keys) **[Pending Verification]**.
3. Update `VITE_SUPABASE_ANON_KEY` in Vercel (all scopes) → redeploy → smoke test.
4. EmailJS: no longer used after feature/email-notifications; disable the EmailJS service (its public key was in the browser bundle) rather than rotating it.
5. Change the admin password that was in `.env`, in every place it was reused.
6. Confirm repository visibility (private?) **[Pending Verification]**; history rewrite is optional once keys are dead.
7. Record date, who, what was rotated (not the values) in a rotation log.
