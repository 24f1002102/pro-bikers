# ProBikers — Technical Handover Document

**Repository Migration Target:** `https://github.com/24f1002102/pro-bikers.git`  
**Previous Origin:** `https://github.com/Sudhir128/pro-bikers.git`  
**Base Commit Migrated From:** `9f18638` (`main`)

---

## 1. Project Purpose & Overview

ProBikers (also referenced in early docs as **Pro Riders Hub**) is a full-stack e-commerce, bike servicing, rental enquiry, and cycling community web application for Pro-Bikers (Chennai, India).

Core storefront capabilities:
- **Catalogue & Filtering:** Bicycles, components, apparel, accessories, pre-owned, and sale listings backed by Supabase (`db_products`), with search ranking, brand galleries (`/brand/:brandSlug`), and category filters.
- **Interactive 3D Bicycle Viewer:** Full-screen `<model-viewer>` 3D product view for all **22 catalogue bicycles** (`public/models/*.glb`, mapped in `src/lib/bikeModels.ts`). Non-bike categories (components, apparel, accessories) do not show 3D View.
- **Cart, Checkout & Payments:** Cart drawer, guest & authenticated checkout, Cash on Delivery (COD), and online payments via Razorpay Checkout + server-side Edge Function verification.
- **Customer Accounts:** Supabase Auth login/sign-up, password reset, and user dashboard (`/dashboard`) showing orders, enquiries, and service status.
- **Workshop Servicing & Community:** Service booking (`/servicing`, `/servicing/schedule`), service status tracking, community events/rides (`/community`), and about/story pages.
- **Admin Panel:** Protected admin dashboard (`/admin`, `/admin/dashboard`) for products, inventory, orders, servicing, reviews, enquiries, notifications, and accounting CSV exports.

---

## 2. Application Architecture & Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React `18.3.1`, TypeScript `5.8.3`, Vite `5.4.19` (`@vitejs/plugin-react-swc`) | SPA with lazy-loaded routes (`src/App.tsx`) |
| Styling & UI | Tailwind CSS `3.4.17`, shadcn/ui (Radix UI), Lucide icons | Tokens in `src/index.css` and `tailwind.config.ts` |
| Motion & Visuals | Framer Motion `12.34.2`, GSAP `3.15.0`, Recharts `2.15.4` | Scroll stories on Home & About |
| 3D Viewer | `@google/model-viewer` `4.4.0` | Dynamically imported in `src/components/product/CycleModelViewer.tsx` |
| Backend / DB | Supabase (`@supabase/supabase-js` `2.97.0`), PostgreSQL | RLS, RPCs, Storage, `pg_cron`, Vault |
| Edge Functions | Deno / Supabase Edge Functions (`supabase/functions/*`) | Razorpay (`razorpay-*`), Email (`send-notifications`, `resend-webhook`) |
| Hosting / CDN | Vercel (`vercel.json`) | SPA rewrite (`/(.*) -> /index.html`) and strict CSP headers |
| Testing | Vitest `3.2.4`, PGlite (`@electric-sql/pglite`), Puppeteer `24.43.1` | 90 unit/SQL/component test files in `src/test/`, E2E scripts in `tests/e2e/` |

---

## 3. Repository Structure & Branches

### Branches & Tags Preserved
- `main`: Active production/integration branch.
- `pre-sprint-2026-11-26`: Git tag preserved.
- Feature, fix, sprint, and audit branches (`feat/*`, `feature/*`, `fix/*`, `integration/*`, `sprint/*`, `agent*/*`, `ui-polish`, `email-automation`) are preserved in Git history without squashing or rewriting commits.

### Key Directories
- `src/`: React application (`pages/`, `components/`, `contexts/`, `lib/`, `data/`, `hooks/`, `test/`).
- `public/models/`: 22 `.glb` 3D bicycle models served at `/models/*.glb`.
- `supabase/functions/`: 8 Edge Functions + `_shared/` helpers.
- `supabase/sql/`: Incremental phase SQL scripts (`phase-02` through `phase-12`, `email-delivery/`, `hotfix/`) and all-in-one rollout bundles (`PHASE_*_ALL_IN_ONE.sql`).
- `docs/`: Architecture, audits, security reviews, deployment guides, and `PRODUCTION_GO_LIVE.md`.
- `tests/e2e/`: Puppeteer end-to-end verification scripts.
- `scripts/`: One-off data seeding, image harvesting, and verification utilities.

> **Note on excluded local-only folders:** Raw source exports/backups (`ProBikers-3D-bicycles/`, `ProBikers-catalogue-3D-models/`, `bike-images-export/`, `backups/email-006-pre-2026-11-24/`), `.env` files, and `node_modules/` are intentionally excluded from Git commits to avoid committing oversized intermediate assets or sensitive data. All 22 production `.glb` models required by the app are already committed in `public/models/`.

---

## 4. Setup & Installation Instructions

### Local Development
1. Clone the repository:
   ```sh
   git clone https://github.com/24f1002102/pro-bikers.git
   cd pro-bikers
   ```
2. Install dependencies:
   ```sh
   npm install
   ```
3. Configure `.env` in the project root (see Section 5).
4. Start the dev server:
   ```sh
   npm run dev
   ```
   Runs Vite on `http://localhost:8080` (falls back to `8081` if `8080` is occupied).

### Build & Verification Commands
```sh
npm test                                    # Vitest unit, component, and PGlite SQL tests
npx tsc -p tsconfig.app.json --noEmit       # TypeScript type-check
npm run lint                                # ESLint across repository
npm run build                               # Production bundle into dist/
npm run preview                             # Preview built dist/ locally
```

---

## 5. Required Environment Variables & Secrets

**Never commit real keys, passwords, or `.env` files.**

### Frontend / Vercel Environment Variables (`.env`)
| Variable | Required | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL (`https://<project-ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Yes* | Supabase public anon key |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes* | Alternative publishable key read by `src/lib/supabase.ts` (*one of anon or publishable key is required) |

> Legacy variables (`VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD`, `VITE_EMAILJS_*`) are deprecated for production and should **not** be set in Vercel Production (admin auth uses Supabase Auth + `user_roles`; emails use the server-side outbox).

### Supabase Edge Function Secrets
Configure in **Supabase Dashboard → Edge Functions → Secrets** (or `supabase secrets set`):

**Email (`send-notifications`, `resend-webhook`)** — see `supabase/functions/send-notifications/.env.example`:
- `RESEND_API_KEY`
- `CRON_SECRET` (also stored in Supabase Vault as `cron_secret` for `pg_cron` schedules)
- `EMAIL_MODE`: `"test"` (default; redirects all emails to `EMAIL_TEST_RECIPIENT`) or `"production"`
- `EMAIL_TEST_RECIPIENT` (required when `EMAIL_MODE=test`)
- `NOTIFY_FROM` (required when `EMAIL_MODE=production`, using a Resend-verified domain)
- `NOTIFY_REPLY_TO` (optional)
- `NOTIFY_SITE_URL` (optional; public HTTPS URL for order/estimate links)
- `RESEND_WEBHOOK_SECRET` (for `resend-webhook` signature verification)

**Razorpay (`razorpay-create-order`, `razorpay-verify-payment`, `razorpay-webhook`, `razorpay-reconcile`, `razorpay-refund`, `razorpay-payment-status`)**:
- `RAZORPAY_KEY_ID` (`rzp_test_*` or `rzp_live_*`)
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_MODE`: `"test"` (default when unset; rejects live keys) or `"live"` (rejects test keys)
- `RAZORPAY_WEBHOOK_SECRET` (must differ from `RAZORPAY_KEY_SECRET`)
- `CRON_SECRET` (shared internal probe/cron secret)

---

## 6. Database & External Service Dependencies

### Supabase (PostgreSQL, Auth, Storage, Cron/Vault)
- Schema & RLS upgrades live in `supabase/sql/` (`phase-02` through `phase-12`, `email-delivery/`, `hotfix/`).
- **Important:** `supabase/migrations/` is empty; SQL updates were designed to be run manually/idempotently in the Supabase SQL Editor following `docs/PRODUCTION_GO_LIVE.md`.
- **Admin Access:** Admin users must exist in `auth.users` (with email confirmed) and have a row in `public.user_roles` (`role = 'admin'`).
- **Auth Settings:** Email confirmation enabled, production Site URL and `/auth*` redirect URLs configured, and custom SMTP (e.g., Resend) recommended for production auth emails.

### Resend (Transactional Email)
- Requires a verified sending domain (SPF/DKIM) before switching `EMAIL_MODE` from `test` to `production`.
- Outbox rows in `notification_outbox` are processed by `send-notifications` (`--no-verify-jwt`, authenticated via `CRON_SECRET`).

### Razorpay (Payments)
- Implemented in **test-mode-safe by default** (`RAZORPAY_MODE` defaults to `"test"` in `supabase/functions/_shared/razorpay.ts`).
- Requires deploying all 6 `razorpay-*` Edge Functions, setting secrets, and configuring the Razorpay Dashboard webhook URL to `razorpay-webhook` (see `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`).

### Vercel (Hosting & CSP)
- `vercel.json` defines SPA rewrites and strict `Content-Security-Policy` headers.
- `connect-src` includes `blob: data:` alongside Supabase and Razorpay origins so `@google/model-viewer` can decode embedded `.glb` textures in production.

---

## 7. Current Status: Completed vs Partial vs Remaining

### Completed & Verified
- **Storefront & Catalogue UI:** Home, Shop, Category listings, Brand gallery, Product detail pages (`DBProductPage`, `ProductPage`, `ApparelAccessoryPage`), About, Contact, Community, Services, Servicing, and Rental pages build cleanly (`npm run build` passes).
- **3D Bicycle Viewer:** Implemented for all **22 catalogue cycles** in `public/models/` with a frameless full-viewport modal (`DBProductPage.tsx`, `ProductGallery.tsx`, `CycleModelViewer.tsx`). Verified on live Vercel deployment (`https://pro-bikers.vercel.app`) with 0 console/CSP errors after commit `9f18638`, and `src/test/bikeModels.test.ts` passes.
- **Security, Order Lifecycle, Stock Ledger, Email Outbox & Razorpay Codebases:** Implemented across `src/`, `supabase/functions/`, and `supabase/sql/`, with 90 test files under `src/test/` (including PGlite SQL tests and `noCommittedSecrets.test.ts`).

### Partially Completed / Environment-Dependent
- **Live Database & Edge Function Synchronization:** Because there is no separate staging environment and SQL scripts in `supabase/sql/` are applied manually by the project owner, the recipient must run the read-only preflight check (`supabase/sql/phase-02/000_preflight_readonly.sql` and `phase-11/000_preflight_readonly.sql`) on the target Supabase project to verify which phases are already applied.
- **Razorpay Live Payments:** Built and guarded behind `RAZORPAY_MODE=test|live`. Currently configured/defaulted for `test` mode until live KYC keys and webhook secrets are supplied by the business owner.
- **Email Sending:** Code and outbox schema are complete; live customer delivery requires `EMAIL_MODE=production` with a Resend-verified domain.

### Pending Development / Known Issues & Limitations
1. **`Trek Marlin 4 Gen 3` (Matte Red) 3D Model Finish:** In `ProBikers-catalogue-3D-models/ProBikers-22-row-model-map.csv`, row 18 (`Trek Marlin 4 Gen 3`, `Matte red`) is marked *"Reference needed"*. It currently uses `public/models/trek-marlin-4-gen-3.glb` (teal/black finish) until a matching Matte Red `.glb` is supplied.
2. **Custom Domain (`probikers.in`):** During checks on 2026-12-07, `https://pro-bikers.vercel.app` was live (`HTTP 200`), while `https://probikers.in` returned `HTTP 503 Service Unavailable`. DNS/domain routing for `probikers.in` needs to be verified by the domain owner.
3. **Rentals & Inventory Sync:** Bike rentals submit WhatsApp enquiries (no live rental inventory/booking calendar). Stock is managed via Admin Dashboard / scripts (no Zoho or Google Sheets sync).
4. **SKU Field:** `db_products` has no dedicated `sku` column.
5. **Historical Secrets Rotation:** Early Git history (`.env` in older commits before untracking) contained legacy development credentials; see `PROBIKERS_TECHNICAL_STATUS_AND_RELEASE_READINESS.md` and `docs/PRODUCTION_GO_LIVE.md` §10 for credential rotation guidance.

---

## 8. Credentials & Access the Recipient Must Supply Independently

To own and operate the project independently, the recipient will need:
1. **GitHub:** Access to `https://github.com/24f1002102/pro-bikers.git`.
2. **Vercel:** New Vercel project connected to the destination GitHub repo with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` configured.
3. **Supabase:** Ownership/access to the Supabase project (or creation of a new Supabase project and execution of `supabase/sql/` + Edge Function deployment + Vault/Cron setup).
4. **Resend:** Resend account, API key, verified domain DNS (SPF/DKIM), and webhook signing secret.
5. **Razorpay:** Merchant account (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) for test and live modes.
6. **Domain / DNS:** Control over `probikers.in` DNS records if pointing to Vercel.
