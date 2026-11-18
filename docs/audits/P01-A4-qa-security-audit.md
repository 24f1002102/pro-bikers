# P01-A4-T01: QA baseline and security audit

- Author: Agent4 (QA, testing and security). Date: 2026-11-18.
- Base: commit `616f52d` (branch `agent4/base`), worktree `agent4`, branch `agent4/P01-A4-T01-qa-security-audit`.
- Method: read-only. No `.env` present or created. No live Supabase access. No script in `scripts/` was run. `npm audit` was run without `--fix`.
- Secrets handling: this report contains variable NAMES, SHAs and paths only. No secret value, not even partially, was written to disk or printed. Where a token's claim was needed, only the non-secret `role` claim was decoded and a project index (P1, P2) was assigned instead of the project reference.

---

## 1. Baseline at 616f52d

All commands were run from the repository root after `npm ci` (lockfile unchanged: `git status` showed no change to `package-lock.json`). `npm ci` printed "install-scripts" warnings for `esbuild` and `puppeteer` post-install scripts; Chrome launched for the e2e suites (see 1.5).

| # | Command | Result |
|---|---|---|
| 1.1 | `npm test` (Vitest 3.2.4) | PASS. 4 files, 43 tests, 0 failures, 7.4 s |
| 1.2 | `npx tsc -p tsconfig.app.json --noEmit` | PASS. exit 0, no output |
| 1.3 | `npx eslint .` | FAIL. **71 problems: 63 errors, 8 warnings** (exit 1) |
| 1.4 | `npm run build` | PASS in about 16 s, with warnings (below) |
| 1.5 | e2e (two suites) | PARTIAL. `unpublished-visibility`: 10 passed, 8 failed (exit 1). `search-and-filters`: did not complete (see 1.5) |

The release-readiness report (2026-10-23, commit `75e9375`) recorded 9 unit tests and 44 lint errors. Since then 34 tests were added (`search.catalogue.test.ts` 31, `servicing.test.ts` 3). The lint total is 63 here because `eslint .` also lints the `backups/` directory (19 errors in `backups/code-before-publish-switch-2026-11-16/**`). **Excluding `backups/`, errors = 44 and warnings = 8, which equals the documented baseline.** `backups/` is not part of the build and should be added to the ESLint `ignores` (needs an ORCH decision because `eslint.config.js` is a shared config).

### 1.1 Unit tests (`npm test`)

| File | Tests |
|---|---|
| `src/test/example.test.ts` | 1 (placeholder `expect(true).toBe(true)`, no value) |
| `src/test/servicing.test.ts` | 3 (static data of `servicePackages`) |
| `src/test/search.test.ts` | 8 (`stringSimilarity`, `computeSearchRelevance`) |
| `src/test/search.catalogue.test.ts` | 31 (search over the frozen 80-product fixture) |

Total 43 passed. Effective logic coverage: only `src/lib/search.ts` plus one static-data check.

### 1.3 Lint

Total: 63 errors and 8 warnings (71 problems).

By rule (errors):

| Rule | Errors |
|---|---|
| `@typescript-eslint/no-explicit-any` | 53 |
| `no-empty` | 10 |

By rule (warnings): `react-hooks/exhaustive-deps` 8.

By owner area (errors / warnings; mapping as given in the task):

| Owner area | Errors | Warnings | Main files |
|---|---|---|---|
| Agent1 (UI: components except admin/services, presentational pages) | 26 | 3 | `pages/ProductPage.tsx` 9, `pages/SalesPage.tsx` 6, `pages/Shop.tsx` 4, `pages/DBProductPage.tsx` 3, `components/motion/ArrowCta.tsx` 2, `pages/CategoryListingPage.tsx` 1, `components/DbProductCard.tsx` 1 |
| Agent2 (Auth, AdminLogin, upload, activityLogger, `scripts/*.sql`) | 1 | 0 | `lib/upload.ts` 1 |
| Agent3 (cart, checkout, admin, services, dashboards, emailjs) | 14 | 1 | `components/admin/EventsManagement.tsx` 6, `components/admin/ServicesManagement.tsx` 3, `components/admin/ProductsManagement.tsx` 2, `pages/ScheduleAppointment.tsx` 2, `components/admin/OrdersManagement.tsx` 1 |
| Agent4 (`src/test`, `tests`) | 0 | 0 | none |
| ORCH/other | 22 | 4 | `backups/**` 19, `lib/search.ts` 1, `lib/motion.ts` 1, `lib/utils.ts` 1 |

Without `backups/`: ORCH/other = 3 errors, total = 44 errors.

Reproduce the grouping: `npx eslint . -f json -o scratch/eslint.json` and aggregate `messages[].ruleId` and `filePath`.

### 1.4 Build

- `npm run build` (vite 5.4.19, 2352 modules): PASS in about 16 s.
- **One JS chunk only**: `dist/assets/index-*.js` is 1,443.97 kB (419.95 kB gzip). Vite warns "Some chunks are larger than 500 kB after minification" (no code splitting; every route is eagerly imported in `src/App.tsx`).
- CSS: 174.66 kB (28.69 kB gzip). `dist/` total about 58 MB.
- Heavy assets copied into `dist/assets`: `sudhir_video-*.mp4` 30.1 MB, `cool-bicycle-outdoors.jpg-*.jpeg` 5.9 MB, 15+ images between 0.8 and 1.1 MB.
- Tailwind warnings (3): ambiguous classes `duration-[240ms]`, `ease-[cubic-bezier(0.16,1,0.3,1)]`, `ease-[cubic-bezier(0.4,0,0.2,1)]`. Also a Browserslist "caniuse-lite is 17 months old" notice.

### 1.5 End-to-end suites

Both run with `TEST_BASE_URL=http://localhost:8084` so port 8080 was never touched. The harness (`tests/e2e/lib/harness.mjs`) starts Vite with `--strictPort`, answers every Supabase request from `tests/fixtures/catalogue.fixture.json`, and refuses and counts every POST/PATCH/PUT/DELETE.

| Suite | Command | Result |
|---|---|---|
| unpublished-visibility | `TEST_BASE_URL=http://localhost:8084 node tests/e2e/unpublished-visibility.e2e.mjs` | **FAIL: 10 passed, 8 failed, exit 1.** All 9 checks with the product UNPUBLISHED passed (product hidden on search, listings, brand page, home, similar lists and both direct URLs). 8 of the 9 control checks with the product PUBLISHED failed ("hidden" reported where the probe product must be visible; only `/product/:id (bike)` passed). The control is what proves the hidden-checks are not vacuous, so the suite's guarantee is **unproven at this commit**. Cause not investigated (read-only task): possibilities are a harness/fixture/query-shape mismatch after the 616f52d changes, or slow rendering under load (several agents ran Vite and Chrome concurrently). Needs Agent4 follow-up in the next task. |
| search-and-filters | `TEST_BASE_URL=http://localhost:8084 node tests/e2e/search-and-filters.e2e.mjs` | **NOT COMPLETED.** Ran about 30 minutes with no output (output was piped through `tail`, so there is no partial result), then the process was stopped by hand. The documented runtime is 10-15 minutes. No pass/fail count can be reported. The last recorded results are in `docs/testing/search-and-filter-test-results.json` (2026-10-28), not re-verified here. |

Both runs used only port 8084; no write reached any database (the harness refuses writes). Afterwards port 8084 was confirmed free and the Vite and Chrome processes of this worktree were stopped. Rerun on a quiet machine, with output to a file, before relying on these suites as a gate (G5 in section 6 is therefore provisional).

---

## 2. Secret-history report (input for decisions S1 and S2)

Everything below was produced with name-only commands, for example `git show <sha>:.env | sed -E 's/=.*$/=<redacted>/'`, `git log --all -G<regex> --name-only` reduced to SHA and path, and a helper that decodes only the `role` claim of a token. `git log --all` covers 116 commits and the branches `main`, `feature/kumbh-sans`, `agent1..4/*` and `origin/*`.

### 2.1 Commits that added or changed `.env` / `.env.*`

| Commit | Date | Subject | Change |
|---|---|---|---|
| `1228531` | 2026-02-20 | feat: user authentication, direct cart enquiries, and emailjs integration | `.env` **added** |
| `976d305` | 2026-06-25 | added admin portal and order and placing | `.env` **modified** (admin and reply variables added) |
| `8ec79db` | 2026-09-27 | security: untrack .env and add .env.example template | `.env` **deleted from the tree**; `.env.example` added; `.gitignore` updated |

`.env.example` (tracked since `8ec79db`) contains the same variable names with **empty values** (checked by presence of a value, not by printing). `.gitignore` lines 14-15 ignore `.env` and `.env*.local`. No other `.env.*` file ever appeared in history. Untracking did not remove the data: every blob from `1228531` and `976d305` is still reachable from `git log --all` and from the remote.

### 2.2 Variable names exposed per commit and bundle exposure

| Variable name | In `1228531` | In `976d305` (and until `8ec79db^`) | `VITE_` prefix, so inlined into the browser bundle? | Nature |
|---|---|---|---|---|
| `VITE_SUPABASE_URL` | yes | yes | Yes (public by design) | Project URL (identifies project) |
| `VITE_SUPABASE_ANON_KEY` | yes | yes | Yes (public by design) | Anon JWT, role `anon` (verified by role claim only) |
| `VITE_EMAILJS_SERVICE_ID` | yes | yes | Yes (public by design) | EmailJS identifier |
| `VITE_EMAILJS_TEMPLATE_ID_CUSTOMER` | yes | yes | Yes (public by design) | EmailJS identifier |
| `VITE_EMAILJS_PUBLIC_KEY` | yes | yes | Yes (public by design) | EmailJS public key |
| `VITE_EMAILJS_TEMPLATE_ID_REPLY` | no | yes | Yes | EmailJS identifier |
| `VITE_ADMIN_EMAIL` | no | **yes** | **Yes: inlined, secret-class** | Admin login identity |
| `VITE_ADMIN_PASSWORD` | no | **yes** | **Yes: inlined, secret-class** | **Admin password in plaintext** |

Not exposed anywhere in history (searched by name and by token pattern): any `service_role` key, any `sb_secret_`, `sk_live_`/`sk_test_`, EmailJS private key. Note `VITE_EMAILJS_TEMPLATE_ID_ADMIN` is read by `src/lib/emailjs.ts:12` but is in neither `.env` history nor `.env.example`.

All variables in the table are `VITE_`-prefixed, so Vite inlines each of them into the client bundle (`import.meta.env.VITE_*`). The first six are designed to be public. **Only `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` are secrets, and they are also shipped to every visitor** (SEC-01).

### 2.3 Key-like strings in tracked files (HEAD and history)

JWT pattern `eyJ<..>.<..>` (reduced to SHA and path). Every decoded token has `role = anon`; none has `service_role`. Two different Supabase projects appear: P1 (early) and P2 (current). That matches the risk R3 in the readiness report.

| Commit | Path(s) | Token role / project |
|---|---|---|
| `1228531` | `.env` | anon / P1 |
| `20d225e` | `scripts/create-table.mjs`, `scripts/seed-bikes.mjs` | anon / P1 |
| `976d305` | `.env`, `scripts/add-user-columns.mjs`, `scripts/create-tables-rest.mjs`, `scripts/migrate-to-supabase.mjs` | anon / P2 |
| `a73b1ea` | `scripts/add-admin-activity-logs-table.mjs`, `scripts/add-event-stats-columns.mjs`, `scripts/add-variant-stock-column.mjs` | anon / P2 |
| `cd8dbdb` | `scripts/setup-storage-bucket.mjs` | anon / P2 |
| `d03f4df` | `scratch/test-db.js` | anon / P2 |
| `e855448` | `scripts/cleanup-duplicates.mjs`, `research-accessory-images.mjs`, `seed-accessories.mjs`, `seed-apparel-accessories.mjs`, `seed-bartape-grips.mjs`, `seed-helmets.mjs`, `seed-scraped-bikes.mjs`, `update-accessory-images.mjs` | anon / P2 |
| `8ec79db` | `.env` (deleted lines; blob content already listed under `976d305`) | n/a |

**At current HEAD (616f52d) 18 tracked files still contain a hardcoded anon JWT**: `scratch/test-db.js` and 17 files in `scripts/` (`add-admin-activity-logs-table.mjs`, `add-event-stats-columns.mjs`, `add-user-columns.mjs`, `add-variant-stock-column.mjs`, `cleanup-duplicates.mjs`, `create-table.mjs`, `create-tables-rest.mjs`, `migrate-to-supabase.mjs`, `research-accessory-images.mjs`, `seed-accessories.mjs`, `seed-apparel-accessories.mjs`, `seed-bartape-grips.mjs`, `seed-bikes.mjs`, `seed-helmets.mjs`, `seed-scraped-bikes.mjs`, `setup-storage-bucket.mjs`, `update-accessory-images.mjs`). Anon keys are public by design, but with the open RLS policies in `supabase_schema.sql` (SEC-02) the anon key is equivalent to full read/write of the database, so these leaks matter in practice.

Other patterns searched with `git log --all -G` and `git grep` over HEAD:
- `service_role`, `sb_secret_`, `sk_live_`, `sk_test_`, `SERVICE_ROLE`: no hits in code or `.env` history. A hit exists only in the other agent's audit file `docs/audits/P01-A2-supabase-audit.md` (commit `0cf30f8`, not part of this base) and in `scripts/seed-accessories.mjs` / `scripts/seed-helmets.mjs` (commit `e855448`), which mention the term in code or comments, not as a key.
- Hardcoded `password`/`secret`/`api_key`/`token` string literals (length 6+): none at HEAD or in history.
- Scripts `admin-add-images.mjs` and `admin-create-products.mjs` read `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` from a local `.env` (or `PB_ADMIN_*`); that perpetuates the admin-env pattern (SEC-01) but holds no value.
- `src/lib/activityLogger.ts:12` has a hardcoded fallback admin e-mail address literal (identity, not a credential).
- `src/components/admin/ProductsManagement.tsx:656` hardcodes a Supabase dashboard URL containing the project reference of P2 (identifier, not a secret).

### 2.4 Would a current build contain the admin credentials?

Determined by code path, since no `.env` exists.
- `src/pages/AdminLogin.tsx:7-8` reads `import.meta.env.VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` and `:33` compares the typed values with them in the browser. Vite replaces both with literal strings at build time.
- **Built here without `.env`:** the bundle contains `yJ=void 0,vJ=void 0,Lg="prh_admin_session"`, i.e. both constants are `undefined`, and zero JWT-pattern strings are in `dist/assets/index-*.js`. Therefore a clean local build holds no admin credentials and nobody can pass the gate with it (a typed string never equals `undefined`).
- **A production build on Vercel will contain both values in plaintext if `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` are set in the Vercel project environment** (the app cannot work as an admin console otherwise). The readiness report's D1 states they were found in a bundle built from the owner's `.env`. The live Vercel configuration is **Pending Verification** (blocker B2); treat the credentials as public.
- The gate is bypassable without the password: see SEC-03.

### 2.5 Input for S1 and S2

- **S1 (rotation).** Treat as compromised: the admin password and e-mail (both in `976d305` and in every deployed bundle), and the EmailJS public key and template/service IDs (low impact, but rotate with the EmailJS account if abuse is seen). The Supabase anon keys of P1 and P2 are public by design; rotating them only helps after RLS is fixed, and rotation of the anon key does not repair the open policies. P1 should be checked and, if unused, retired. No service-role key was found in history, so no service-role rotation is evidenced (the owner should still confirm outside the repository).
- **S2 (history rewrite).** Sensitive blobs live in `1228531`, `976d305` (`.env`) and in the anon-key scripts above. A rewrite (for example `git filter-repo --path .env --invert-paths`) would need to remove `.env` from 116 commits across all branches and the remote, and would change every later SHA, including the commits cited by the readiness report (D3). Since the only true secret is the admin password, and it is also in every public bundle, **rotating (S1) removes the actual risk; a rewrite is optional hygiene** and does not undo prior exposure of already-cloned or already-cached copies. Whatever is decided, rotate first.
- Prevent recurrence: add a secret scanner to the QA gate (section 6).

---

## 3. Dependency audit (`npm audit`, no fixes applied)

Raw JSON was kept in `scratch/` (untracked). Totals:

| Scope | Command | low | moderate | high | critical | total |
|---|---|---|---|---|---|---|
| Production only | `npm audit --omit=dev` | 0 | 2 | 13 | 0 | 15 |
| Everything | `npm audit` | 1 | 7 | 32 | 2 | 42 |

### 3.1 `npm audit --omit=dev` (13 high packages)

Note: this project lists several build tools under `dependencies`, so `--omit=dev` is broader than "code shipped to the browser".

| Package | Direct? | Advisory summary |
|---|---|---|
| `react-router-dom` (6.0.0-alpha.0 to 6.30.2), `react-router`, `@remix-run/router` | direct | XSS and open redirect via `//` protocol-relative paths and backslash in `<Link>`/`useNavigate`; unexpected external redirect via untrusted paths. **Relevant to the browser bundle** (`Auth.tsx:43` `navigate(redirect)`, SEC-07) |
| `zod` (<4.6.6) | direct | Memory exhaustion validating oversized constrained collections |
| `postcss` (<=8.5.22) | direct | XSS via unescaped `</style>` in stringify output; file read via `sourceMappingURL` (build-time) |
| `image-size` | direct | DoS (JXL/HEIF/ICNS parsers loop forever); build-time |
| `lodash` | transitive | Code injection via `_.template`; prototype pollution (`_.unset`, `_.omit`, `_.pullAt`) |
| `brace-expansion`, `minimatch`, `glob`, `picomatch` | transitive | ReDoS or hang; glob CLI command injection (build-time) |
| `nanoid` | transitive | Infinite loops with non-secure or invalid size |
| `source-map-js` | transitive | Event-loop DoS (build-time) |

Moderate (2): not enumerated individually in the prod run.

### 3.2 Full `npm audit` (additional high and critical)

- **Critical (2):** `vitest` (<=4.1.10; direct devDependency; the arbitrary file read and execution applies when the Vitest UI server listens, and `@vitest/mocker` path traversal) and its dependency `tinypool` (prototype pollution gadget leading to RCE in worker options). Dev-only; exploitable only on a developer machine or CI that runs the Vitest UI/untrusted config.
- **High (additional):** `vite` (<=6.4.3; dev server file-serving and `server.fs` issues; dev only), `rollup` (arbitrary file write via path traversal), `puppeteer` and chain (`puppeteer-core`, `@puppeteer/browsers`, `chromium-bidi`, `extract-zip`, `proxy-agent`, `pac-proxy-agent`, `get-uri`, `basic-ftp`, `ip-address`, `undici`, `form-data`, `follow-redirects`, `axios`; the e2e/scraping toolchain, not shipped; `axios` is also a direct devDependency), `browserslist`, `flatted`, `js-yaml`.
- Moderate: `@humanfs/node`, `@tailwindcss/typography`, `@vitest/mocker`, `ajv`, `esbuild`, `postcss-selector-parser`, `yaml`. Low: `@tootallnate/once`.
- `npm audit` reports a non-breaking fix for most; `puppeteer@25.18.1` and `zod@4.6.7` are the suggested targets and may be semver-major. **No fix applied.** `package.json` and lockfiles are orchestrator-owned, so these upgrades need an ORCH task.
- Priority: the packages that reach users' browsers are `react-router-dom` family, `zod`, and (indirectly) `lodash`/`nanoid`. Everything else is tooling.

---

## 4. Coverage map

Existing automated tests: unit tests in `src/test/` (43), and two Puppeteer suites in `tests/e2e/` that use a fake Supabase from the 80-product fixture (writes refused, so no write flow can be asserted yet).

Legend: Strong = behaviour asserted; Partial = indirect or data-only; None = no test.

| Feature | Unit | e2e | Verdict | Notes |
|---|---|---|---|---|
| Catalogue and search | `search.test.ts` (8), `search.catalogue.test.ts` (31) | `search-and-filters.e2e.mjs` (search, filters, sort, pagination, accessories/apparel pages) | **Strong** | Known weaknesses documented in `docs/testing/` |
| Unpublished product visibility | none | `unpublished-visibility.e2e.mjs` | **Strong** (customer surfaces) | Admin side of publishing not tested |
| Product page (`/product/:id`, `/db-product/:id`) | none | "similar products" only (within search suite); preview at 1440/390 outside the suite | Partial | Variants, size/colour selection, stock badge untested |
| Cart (`CartContext`) | none | none | **None** | Add, remove, quantity, pricing by variant |
| Checkout / order (`CheckoutModal`) | none | none | **None** | Order total trusted from client (D4) |
| Stock deduction | none | none | **None** | Non-atomic, ignores variants (D5) |
| Auth (Supabase sign-up, sign-in, redirect) | none | none | **None** | `redirect` param untested |
| Admin login and gate | none | none | **None** | sessionStorage gate (SEC-03) |
| Admin CRUD (products, orders, sales, queries, reviews, events, services) | none | none | **None** | |
| Services booking (`ScheduleAppointment`) | `servicing.test.ts` (3: static package data only) | none | Partial | Form, validation, DB insert and WhatsApp hand-off untested |
| Rental (`RentalBikes`) | none | none | **None** | WhatsApp URL built from user input |
| Community events | none | none | **None** | localStorage fallback in `useCommunityEvents.ts` |
| Contact / enquiry / product query | none | none | **None** | EmailJS auto-reply path |
| Reviews (`ReviewSection`, `ReviewsManagement`) | none | none | **None** | Anyone can insert; moderation untested |
| Upload (`lib/upload.ts`) | none | none | **None** | Type and size handling |
| Layout 390 px / 1440 px | n/a | assertions inside the search suite, screenshots by hand | Partial | |

### 4.1 Top 10 missing tests, ranked by risk

| Rank | Missing test | Why it ranks here | Type | Owner |
|---|---|---|---|---|
| 1 | Admin gate: `/admin/dashboard` must refuse access without a real server-verified session; setting `sessionStorage.prh_admin_session=true` must not grant data access | SEC-03; full control of data today | e2e (fake Supabase) | Agent4 with Agent2 |
| 2 | RLS policy tests: anon cannot insert, update or delete on `db_products`, `orders`, `sales`, `service_requests`, `admin_activity_logs`, `storage.objects`; anon can only insert contact/queries with constraints | SEC-02; needs a staging DB or SQL review harness | SQL/policy test | Agent2 and Agent4 |
| 3 | Checkout computes totals and validates stock server-side: tampered `total_amount`/price rejected | D4 | RPC/unit + e2e | Agent2, Agent3 |
| 4 | Stock deduction: concurrent orders, variants, never negative, restock on cancellation | D5, overselling | RPC/unit | Agent2, Agent3 |
| 5 | Checkout happy path and failure path (success state, cart cleared, error toast, retry without `user_id`) | The revenue flow has no test at all | e2e | Agent3 |
| 6 | Cart unit tests: add, merge variants, quantity limits, totals with `getItemPrice` | Pricing logic used by checkout | unit | Agent3 |
| 7 | Upload validation: MIME and extension allowlist, size cap, SVG rejection, no base64 fallback persisted | SEC-05 | unit | Agent2 |
| 8 | Auth flow: sign-up, sign-in, sign-out, `redirect` param accepts only same-origin relative paths | SEC-07 | e2e + unit | Agent2 |
| 9 | Contact, query and review forms: input validation, length caps, no unsanitised HTML rendered, EmailJS call shape and failure handling | SEC-08, stored XSS surfaces | e2e + unit | Agent3, Agent4 |
| 10 | Service booking: field validation, date rules (weekdays), payload shape, WhatsApp URL encoding | Business flow with customer data | unit + e2e | Agent3 |

Prerequisite for ranks 3, 5, 6, 10: the harness must be extended to accept and record writes into a fake store (today it refuses them) while still never contacting live Supabase. That is a change to `tests/e2e/lib/harness.mjs` (Agent4-owned).

---

## 5. Security findings register

Severity scale: Critical / High / Medium / Low. Status: Verified (confirmed in code at 616f52d) or Suspected. Line numbers refer to 616f52d.

| ID | Severity | Finding | Evidence (file:line) | Status | Proposed owner |
|---|---|---|---|---|---|
| SEC-01 | **Critical** | Admin e-mail and password are `VITE_` variables, inlined into the public bundle; login is a client-side string compare. A production build with the variables set exposes both in plaintext. A clean local build does not (both compile to `undefined`, verified in the bundle). Same pattern in `scripts/admin-*.mjs` | `src/pages/AdminLogin.tsx:7-8,33`; `src/lib/activityLogger.ts:12`; `scripts/admin-create-products.mjs:33-37`, `scripts/admin-add-images.mjs:29` | Verified | Agent2 (replace with Supabase Auth plus an admin role/claim); ORCH for S1 rotation |
| SEC-02 | **Critical** | RLS policies grant `FOR ALL USING (true) WITH CHECK (true)` to everyone on `enquiries`, `db_products`, `sales`, `orders`, `product_queries`, `product_reviews`, `service_requests`, `community_events`, `admin_activity_logs`; storage `product-images` allows public insert, update and delete. With the public anon key any visitor can read customer orders (names, phones, addresses), rewrite prices, delete data and upload files. The live policies are unverified (blocker B1) | `supabase_schema.sql:22,54,76,100,123,146,200,225,269`; storage `:243-252` | Verified in repository schema; live state Suspected | Agent2 (reviewed SQL file only; owner applies) |
| SEC-03 | **Critical** | Admin gate bypass: `AdminDashboard` is guarded only by `sessionStorage.getItem("prh_admin_session") === "true"`. Setting the key in DevTools opens the whole admin UI. Because of SEC-02 the underlying data calls need no auth anyway, so the gate protects nothing | `src/pages/AdminDashboard.tsx:63-64,95`; `src/pages/AdminLogin.tsx:10,19,34` | Verified | Agent2, with Agent3 for admin routes |
| SEC-04 | **High** | Credentials in Git history: `.env` committed in `1228531` and `976d305` (admin e-mail and password, EmailJS keys, anon keys). Untracked in `8ec79db` but still in history and on the remote. 18 tracked files at HEAD still hold anon JWTs | see section 2 | Verified | ORCH (S1, S2); Agent4 adds scanner |
| SEC-05 | **High** | Unvalidated upload: no MIME or extension allowlist and no size cap on the client; non-images are returned unchanged; SVG passes through uncompressed and the stored object keeps `contentType: image/svg+xml` although the name is forced to `.jpg`, so a public-bucket SVG with script can run when opened directly. Upload silently falls back to a base64 data URL persisted in the product row (large rows, content not validated). `upsert: true` allows overwriting. The schema's bucket limits (10 MB, MIME list incl. `application/pdf`) are only in a reference SQL file and are not applied automatically | `src/lib/upload.ts:14-21,95-188` (`:138-140` name rewrite, `:157-160` upsert and contentType, `:169,181,185` base64 fallbacks); `supabase_schema.sql:231-240` | Verified (code); bucket config live Suspected | Agent2 |
| SEC-06 | **High** | Server logic in the browser: order total and item prices come from the client; stock is read, decremented and written back from the browser, non-atomic, ignoring variants and errors; no restock | `src/components/CheckoutModal.tsx:20,41-43,73-96,111-128` | Verified | Agent2 (RPC) and Agent3 (flow) |
| SEC-07 | Medium | `navigate(redirect)` uses the `redirect` query parameter unvalidated. React Router `navigate` treats a plain string as an in-app path, so a classic external open redirect is not reproduced in code, but the dependency has known open-redirect advisories for `//` and backslash paths (section 3) | `src/pages/Auth.tsx:43`; callers `src/components/CartDrawer.tsx:24,148` | Suspected (needs a runtime test) | Agent2 (validate same-origin relative path), upgrade via ORCH |
| SEC-08 | Medium | EmailJS abuse: service ID, template IDs and public key are public by design; the contact form sends an auto-reply to a user-typed `to_email` with no CAPTCHA, honeypot, or rate limit, so the site can be used to send mail to arbitrary addresses and burn quota. No bot protection anywhere in `src` | `src/pages/Contact.tsx:48-51`; `src/lib/emailjs.ts:10-24,60-77` | Verified (no controls); abuse Suspected | Agent3 (flow), Agent2 (server-side relay if wanted) |
| SEC-09 | Medium | Stored HTML injection sink in admin: `win.document.write` interpolates an `<img src="${url}">` from a service-request image value that is stored in a table anyone can write to (SEC-02), executing in the app origin on the admin's browser | `src/components/admin/ServicesManagement.tsx:84-87` | Verified (sink); exploit chain depends on SEC-02 | Agent3 |
| SEC-10 | Low | `dangerouslySetInnerHTML` is used once, in the shadcn chart helper, for a `<style>` built from the chart config (developer-controlled, not user data). No other `innerHTML`/`eval` in `src`. No user content rendered as HTML (React escapes) | `src/components/ui/chart.tsx:70` | Verified, low risk | Agent1 (none needed; keep rule) |
| SEC-11 | Medium | No security headers: `vercel.json` contains only the SPA rewrite; no `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, `Permissions-Policy`, HSTS. `index.html` has no CSP meta. The admin and login pages can be framed | `vercel.json:1-8`; `index.html:1-27` | Verified | Agent2 (config), ORCH (shared file) |
| SEC-12 | Medium | Client-side persistence of business data: community events and admin activity logs fall back to `localStorage` and are shown to anyone using the same browser; the fallback hides DB write failures and creates local-only data that the DB never sees | `src/components/admin/EventsManagement.tsx:40,52,120-123,139-143`; `src/hooks/useCommunityEvents.ts:70,89`; `src/lib/activityLogger.ts:30-43,63-86` | Verified | Agent3 |
| SEC-13 | Medium | Dependency vulnerabilities: 13 high in production tree (React Router open redirect/XSS family, `zod`, `postcss`, `image-size`, `lodash`, `nanoid`, ...) and 2 critical plus more high in dev tooling (`vitest`, `tinypool`, `vite`, `puppeteer` chain). See section 3 | `package.json`; `npm audit` | Verified | ORCH (owns `package.json`); Agent4 re-audits after |
| SEC-14 | Medium | Anyone can create reviews, queries, enquiries and service requests with no length limits, validation or spam control (open insert policies, client-only validation). Review moderation exists only in the admin UI, which is unprotected | `src/components/ReviewSection.tsx:86`; `src/components/ProductQueryForm.tsx:25`; `src/pages/Contact.tsx:37`; `src/pages/ScheduleAppointment.tsx:137` | Verified (client); table limits Suspected | Agent2 (constraints), Agent3 |
| SEC-15 | Low | Open `window.open` and external links are mostly `rel="noopener noreferrer"`. `window.open(url, "_blank")` calls (WhatsApp, blob, admin links) lack `noopener` features but use only constant or `encodeURIComponent`-encoded URLs; `ServicesManagement.tsx:90` opens a DB-supplied URL as is (scheme not checked). `/` in `AdminDashboard.tsx:196` is same-origin | `src/components/admin/ServicesManagement.tsx:82,90`; `src/components/RentalBikes.tsx:37,57`; `src/pages/ScheduleAppointment.tsx:177-178` | Verified, low | Agent3 |
| SEC-16 | Low | Production Supabase project reference hardcoded in an admin dashboard link; Supabase URL and anon key may be empty strings at runtime (`createClient(url \|\| '', key \|\| '')`), producing a silently broken client instead of failing the build | `src/components/admin/ProductsManagement.tsx:656`; `src/lib/supabase.ts:3-6` | Verified | Agent2 |
| SEC-17 | Info | Order and price data are public to anon at the DB (see SEC-02); order confirmation e-mail and payment are not implemented (D6, D7). Not a code vulnerability, recorded for completeness | `src/components/CheckoutModal.tsx` | Verified | Agent3 |

Readiness-report P0 re-verification: D1 = SEC-01 (confirmed, with the nuance in 2.4), D2 = SEC-02 (confirmed in repo schema), D3 = SEC-04 (confirmed), D4 and D5 = SEC-06 (confirmed). D9 (lint) is confirmed with the 44 vs 63 explanation in section 1.

---

## 6. Recommended QA gate for every later phase

A phase may be merged only when all of the following pass on the integration branch, evidenced as command plus summary in the handoff (CLAUDE.md section 4).

| Gate | Command | Pass threshold |
|---|---|---|
| G1 Unit tests | `npm test` | 0 failures; test count must not go down; any new logic must add tests in `src/test/` |
| G2 Type-check | `npx tsc -p tsconfig.app.json --noEmit` | exit 0 |
| G3 Lint (no new errors) | `npx eslint . -f json -o scratch/eslint.json`, then compare with the baseline | errors per rule and per file must be less than or equal to the baseline below; **zero new errors**; new/changed files must be 0 errors |
| G4 Build | `npm run build` | exit 0; main chunk must not grow by more than 5 percent from 1,443.97 kB until code splitting lands; no new warnings |
| G5 e2e | `TEST_BASE_URL=http://localhost:8084 node tests/e2e/unpublished-visibility.e2e.mjs` (about 1-2 min, every PR) and `... search-and-filters.e2e.mjs` (about 10-15 min, when catalogue, search, shop or product pages change; always at phase end) | 0 failures other than documented known ones; **write count must be 0** (the harness refuses writes) |
| G6 Dependencies | `npm audit --omit=dev --json` | no new high or critical versus the baseline in section 3; target for release: 0 high in production tree |
| G7 Secrets | `git diff --cached` scan plus `git grep -nIE 'eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\|service_role\|sb_secret_\|sk_(live\|test)_' -- . ':!package-lock.json'` | 0 new matches; no `.env*` other than `.env.example` staged; `.env.example` values empty |
| G8 UI evidence | e2e assertion or screenshot at 390 px and 1440 px | required for any UI change |
| G9 Security review | Agent4 reviews the diff against section 5 | no new SEC finding of High or above; schema changes arrive as reviewed SQL with rollback |

### 6.1 "No new lint errors" mechanism

Baseline to freeze (at 616f52d): **63 errors, 8 warnings** with `backups/` included; **44 errors, 8 warnings** without. Proposed, in order of preference (all need orchestrator approval because they touch shared files):

1. Add `backups/**` (and `dist`, `scratch`) to the ESLint `ignores` in `eslint.config.js`, then record the 44-error baseline.
2. Commit `docs/testing/lint-baseline.json` (map of `file -> {ruleId: count}` produced from `eslint -f json`) and a small script `scripts/lint-delta.mjs` (or an Agent4-owned equivalent under `tests/`) that fails if any file or rule exceeds the baseline or a new file has any error. This works with the existing 44 errors and ratchets down as they are fixed.
3. Alternative without scripts: `npx eslint . --max-warnings=8` does not constrain errors, so use `npx eslint --quiet <changed files>` in the PR (`git diff --name-only origin/main... -- 'src/**/*.ts*'`) and require exit 0 on changed files; this guarantees zero new errors in touched files but allows old errors to remain.
4. Longer term: fix the 53 `no-explicit-any` and 10 `no-empty` errors (all pre-existing), then switch to `eslint . --max-warnings=0` as a plain gate and wire it into CI (no CI configuration exists in the repository).

### 6.2 Other process recommendations

- Add a CI workflow (GitHub Actions, owner-approved) running G1 to G4 and G7 on every PR; none exists today.
- Extend the harness so tests can record (not perform) writes, enabling the checkout, cart and admin tests ranked 3-10 in 4.1.
- Add a `git-secrets` or gitleaks pre-commit step for G7 after S1/S2 are decided.
- Re-run this audit after P01 fixes to confirm each SEC item closed, and keep this report's IDs stable.

---

## 7. Limitations

- Live Supabase policies, storage configuration, Vercel environment variables and production bundle were not inspected (blockers B1, B2). SEC-02 and SEC-05 live state is therefore Suspected.
- `.env` blob values were never printed; whether the admin password is weak or reused was not assessed.
- Static analysis only; no dynamic exploit testing (for example for SEC-07) was performed.
- The `scripts/` directory and `existing products backup/` were not executed (read-only grep only).
