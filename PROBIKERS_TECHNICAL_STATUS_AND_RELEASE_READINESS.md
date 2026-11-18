# ProBikers — Technical Status and Release Readiness

| | |
|---|---|
| **Prepared for** | QIQ AI consolidated technical review (requested by management; decisions routed to Arshad) |
| **Repository** | `github.com/Sudhir128/pro-bikers`, branch `main` |
| **Commit inspected** | `75e9375` (2026-10-23) |
| **Inspection date** | 2026-10-23 |
| **Method** | Source inspection, local test, type-check, lint and build runs, and a local browser preview against the existing database (read-only). No production changes, deployments, merges or data writes were made. |

> **How to read this report.** "Verified" means checked by code inspection plus a test or runtime observation recorded in section 15. "Code present" means the implementation exists but was not exercised. Recommendations and assumptions are labelled as such. No secret values appear in this document.

---

## 1. Executive summary

**Demonstrably working (local environment)**
- The storefront builds and runs. It covers the home page, the shop and category listings, product detail pages, brand pages, community, about, contact, servicing and rental pages.
- Product listings and product detail pages render live catalogue data from Supabase. This was observed on 2026-10-23 at desktop (1440px) and mobile (390px) widths.
- Production build, TypeScript type-check and the 9 existing unit tests all pass.

**Present in code but not verified end to end**
- Cart and checkout, order creation, client-side stock deduction, customer sign-up and login, the user dashboard, the admin dashboard, service-request booking, contact enquiries and EmailJS notifications.

**Incomplete or not implemented**
- **Online payment:** no gateway exists. Checkout records "Cash on delivery" or "UPI" as a label only; nothing is collected or verified.
- **Inventory:** no Zoho or Google Sheets integration. Inventory is updated manually through the admin panel or one-off scripts.
- **Rental:** WhatsApp enquiry only, with no availability or booking records.
- **Orders:** no order cancellation or restocking, and no order confirmation email.
- **SKUs:** no SKU field in the product schema.

**Release readiness: NOT ready for production. Not ready for staging sign-off until the P0 security items are fixed.**

**Top blockers (all confirmed in code)**
1. **The admin login is client-side only.** The admin email and password are compiled into the public JavaScript bundle (checked against a local build).
2. **The database policies in the repository grant full public read/write.** This covers products, orders, enquiries, service requests, sales, reviews, events and product-image storage. If the live database matches the checked-in schema, anyone can read customer orders or change prices.
3. **Credentials were committed to Git history.** `.env` was committed in `1228531` and `976d305`, including the admin password, and was only untracked in `8ec79db`.
4. **Order totals and stock changes are calculated in the browser.** There is no server-side validation and no payment verification.
5. **There is no staging environment, monitoring, backup evidence, approved requirements, UAT or acceptance record.**

**Next recommended deliverable:** a **P0 security hardening release**:
- rotate all credentials;
- move admin access to Supabase Auth with a role check;
- replace "public all" policies with least-privilege row-level security;
- move order creation and stock deduction into a server-side function.

This should be followed by a staging environment and a documented UAT pass.

---

## 2. Project identity, scope and ownership

| Item | Finding | Basis |
|---|---|---|
| Product | ProBikers (also "Pro Riders Hub"): e-commerce and service website for a Chennai cycling store | `ARCHITECTURE.md`, `src/pages/*` |
| Origin | Scaffolded with Lovable (template README unchanged) | `README.md` |
| Repository history | 111 commits, Jan 2025 to Oct 2026; all on `main` are authored by `Sudhir128` | `git log` |
| Confirmed developer | Sudhir (sole committer) | `git log` |
| Business owner, product owner, QA owner, client approver | **Not recorded in the repository: to be confirmed** | — |
| Approved scope | **No BRD, PRD or signed scope found.** Scope below is inferred from implemented code. | Section 10 |

**Inferred functional scope (not approved scope):**
- catalogue of bikes, components, apparel and accessories;
- sale page;
- cart and checkout (COD or manual UPI);
- customer accounts;
- workshop service booking;
- rental enquiries;
- community events;
- contact enquiries, product questions and reviews;
- an admin panel for products, sales, orders, questions, reviews, services, events and activity logs.

---

## 3. Verified current stage

**Stage: Development / pre-staging.**

- **Code:** the application compiles and builds (`vite build` succeeded; `tsc --noEmit` reported 0 errors).
- **Deployment:**
  - `vercel.json` (SPA rewrite) exists.
  - Commits `073281e` ("trigger vercel redeploy") and `0e35f27` ("Fixed vercel config") show a Vercel deployment was used at some point.
  - **The current production URL, domain, environment variables and deployed commit could not be verified.** There is no access to a Vercel account and no URL in the repository.
- **Database:** a live Supabase project is in use and the app reads from it. Applied policies, migrations and backups could not be inspected (no dashboard access).
- **Recent work** (Oct 2026: `b0918df` to `75e9375`): visual redesign, motion and typography on feature branches merged to `main`. No functional commerce changes since `0e62337` (2026-09-21).

---

## 4. Working functionality

Only items with runtime or test evidence are listed here.

| Area | Status | Evidence |
|---|---|---|
| Build and type safety | Implemented and verified | `npx vite build`: success. `npx tsc -p tsconfig.app.json --noEmit`: 0 errors. |
| Search ranking utility | Implemented and verified | `src/test/search.test.ts`: 8/8 pass. Covers `stringSimilarity` and `computeSearchRelevance` in `src/lib/search.ts`. |
| Shop listing from database | Implemented and verified (local) | `src/pages/Shop.tsx:122` queries `db_products` where `is_active = true`. Rendered locally at 1440px and 390px (KB30833 preview, 2026-10-23). |
| Product detail page | Implemented and verified (local) | `src/pages/DBProductPage.tsx`: title, price, stock badge, size selector, specifications and a no-image fallback rendered. No console errors and no horizontal overflow at 1440px or 390px. |
| Catalogue data present | Implemented and verified (read-only) | Live `db_products` count was 186 rows at the 2026-10-23 read-only check. |
| Responsive layout (redesigned pages) | Implemented, partially verified | Automated Chromium checks at 320–1440px were run during the Oct 2026 redesign. Results are not stored in the repo, and the checks were Chromium-only. |

---

## 5. Incomplete and unverified functionality

| Area | Status | What is missing |
|---|---|---|
| Checkout and order creation | Implemented but not fully verified | `src/components/CheckoutModal.tsx:60-133` inserts into `orders` from the browser. **No test order was placed** (this would write to production). |
| Payment | **Not implemented** | Only a `payment_method` label (`"cod" \| "upi"`). The UPI option shows a hardcoded UPI ID with "pay and mention your order". There is no gateway, transaction ID, verification, refunds or reconciliation. |
| Stock deduction after order | Partially implemented | `CheckoutModal.tsx:111-128` reads then writes `stock_quantity` per item from the browser. It is not atomic, ignores `variant_stock`, ignores errors and is not reversed on failure or cancellation. |
| Order lifecycle | Partially implemented | Admin can set status to *order placed*, *ready for dispatch*, *out for delivery* or *delivered* (`OrdersManagement.tsx:199-206`). There is no cancellation, refund, restock or customer notification. |
| Order confirmation to customer | Not implemented | The checkout path sends no email or SMS. EmailJS is used only for enquiries and replies (`src/lib/emailjs.ts`, `Contact.tsx`, `CartDrawer.tsx`, the admin Queries and Reviews screens). |
| Cart persistence | Not implemented (by design) | `CartContext.tsx:29` uses in-memory state; the cart is lost on refresh (documented in `ARCHITECTURE.md`). |
| Customer accounts | Implemented but not fully verified | Supabase Auth email/password (`Auth.tsx:29-40`). `ARCHITECTURE.md` lists the `orders.user_id` and `profiles` migrations as "pending"; whether they were applied is unknown. |
| Admin panel | Implemented, **insecure** | Feature-complete UI (`src/components/admin/*`). Authentication is a client-side comparison against `VITE_ADMIN_*` plus a `sessionStorage` flag (`AdminLogin.tsx:7-36`, `AdminDashboard.tsx:63`). |
| Service booking | Implemented but not fully verified | `BikeServicing.tsx:227` inserts into `service_requests`. Admin can update status (`ServicesManagement.tsx:94`), and the user dashboard shows the tracker (`UserDashboard.tsx:325`). |
| Service estimate approval and reminders | Partially implemented (UI only) | `EstimateApproval.tsx` keeps approval in local state only; nothing is persisted. `TODO.md` still lists all 12 service components as unchecked although the files exist. |
| Rental | Partially implemented | `RentalBikes.tsx` builds a WhatsApp message (`wa.me`). There are no availability, booking, cancellation or status records. |
| Inventory sync (Zoho, Google Sheets) | **Not implemented** | No Zoho or Google Sheets code anywhere in `src/` or `scripts/`. Stock comes from manual admin edits and one-off seed scripts based on spreadsheets. |
| SKU handling | Not implemented | `db_products` has no SKU column (`supabase_schema.sql:28-48`); no SKU is referenced in `src/`. The dealer stock list (`data/Bikes Stock List.xlsx`) has an Item ID for only one row (KB30833). |
| Order and enquiry emails to admin | Unable to verify | `sendAdminNotification` exists. Delivery depends on the EmailJS account and templates, which were not inspected. |
| Cross-browser (Safari, Firefox, iOS) | Unable to verify | No evidence exists; only Chromium was used. |
| Accessibility | Implemented but not fully verified | 243 `aria-`/`alt=` attributes and `prefers-reduced-motion` handling in 11 files. No audit (axe or Lighthouse) on record. |

---

## 6. Application and integration status matrix

Priority: P0 = critical security, data or payment; P1 = release blocker; P2 = improvement. Owners marked *(unconfirmed)* are proposals only.

| Feature / Workstream | Current Status | Evidence | Defect / Gap | Dependency Owner | Next Action | Priority |
|---|---|---|---|---|---|---|
| Admin authentication | Implemented, insecure | `AdminLogin.tsx:7-8,34`; local build bundle contains the admin email and password (boolean check) | Credentials public; access gate is a `sessionStorage` flag | Sudhir *(unconfirmed)* | Replace with Supabase Auth plus an admin role; rotate the password | **P0** |
| Database access policies | Confirmed defect in the repo schema; live state unable to verify | `supabase_schema.sql:22,54,76,100,123,146,200,225`: `FOR ALL USING (true) WITH CHECK (true)` | Public read of orders and personal data; public write of prices and stock | Supabase project owner *(unknown)* | Export live policies; apply least-privilege RLS | **P0** |
| Storage bucket policies | Confirmed defect in the repo schema | `supabase_schema.sql:243-252`: public insert, update and delete on `product-images` | Anyone can replace or delete product images | Supabase project owner *(unknown)* | Restrict writes to admin role | **P0** |
| Secrets in Git history | Confirmed defect | `.env` in commits `1228531` and `976d305` (admin password, Supabase and EmailJS keys); untracked in `8ec79db` | Exposed if the repository is or was public or shared | Sudhir / repo owner | Rotate all keys and the admin password; confirm repo visibility | **P0** |
| Checkout and order insert | Implemented but not fully verified | `CheckoutModal.tsx:60-133` | Client-supplied `total_amount` and item prices; no server validation | Sudhir *(unconfirmed)* | Server-side order function (Supabase RPC or Edge Function) recalculating prices | **P0** |
| Payment gateway | Not implemented | `CheckoutModal.tsx:18,94,297-301` | No collection or verification; UPI ID hardcoded | Business owner (gateway account) | Decide COD-only vs gateway; if gateway, choose provider and sandbox keys | P1 *(P0 if online payment is in scope)* |
| Stock deduction | Partially implemented | `CheckoutModal.tsx:111-128` | Race condition; variants ignored; silent failures; no restock | Sudhir *(unconfirmed)* | Atomic decrement inside the order function | **P0** (data integrity) |
| Order lifecycle and notifications | Partially implemented | `OrdersManagement.tsx:31-44,199-206` | No cancel, refund or restock; no customer confirmation | Sudhir *(unconfirmed)* | Add cancelled status with restock; order confirmation email | P1 |
| Product catalogue | Implemented and verified (read) | `db_products` (186 rows, 2026-10-23); `Shop.tsx`, `DBProductPage.tsx` | No SKU; colour sometimes in name, sometimes in `color`; brand field sometimes the distributor | Store / catalogue owner *(unknown)* | Add `sku` column with a unique constraint; agree naming rules | P1 |
| Product images | Implemented, external dependency | Images hotlinked from third-party CDNs (`cdn.shopify.com`, `bumsonthesaddle.com`, `dbykstore.com`) in `scripts/*.mjs`, `src/data/*` | Third-party hosting and usage rights not documented; links can break | Store owner | Confirm image rights; move approved images to the project's own storage | P1 |
| Inventory source of truth | Partially implemented (manual) | Admin `ProductsManagement.tsx`; seed scripts; stock list spreadsheets | No integration; manual double entry; no reconciliation | Store owner | Confirm system of record (Zoho? spreadsheet?) and the sync requirement | P1 |
| Zoho / Google Sheets integration | Not implemented | No code references | — | Business owner | Confirm whether in scope; if so, write an integration spec | Needs decision |
| Customer accounts | Implemented but not fully verified | `Auth.tsx`, `AuthContext.tsx`, `UserDashboard.tsx` | Pending migrations per `ARCHITECTURE.md:477-505` | Sudhir *(unconfirmed)* | Verify on staging; confirm migrations applied | P1 |
| Service booking | Implemented but not fully verified | `BikeServicing.tsx:227`; `ServicesManagement.tsx:94-122` | Estimate approval and reminders are UI-only | Sudhir *(unconfirmed)* | Staging test; decide scope of estimates and reminders | P1 |
| Rental | Partially implemented | `RentalBikes.tsx:35-57` (WhatsApp) | No availability or booking system | Business owner | Confirm whether WhatsApp enquiry is acceptable scope | Needs decision |
| Contact, queries and reviews | Implemented but not fully verified | `Contact.tsx:35-58`; admin Queries and Reviews | Email delivery unverified | Sudhir *(unconfirmed)* | Staging test with EmailJS test template | P1 |
| Monitoring and error tracking | Not implemented | No Sentry, LogRocket or similar in `src/` | Production errors invisible | Sudhir *(unconfirmed)* | Add error tracking and uptime monitoring | P1 |
| CI/CD | Not implemented in repo | No `.github/workflows`; `vercel.json` only | No automated test or lint gate | Sudhir *(unconfirmed)* | Add CI running tests, type-check, lint and build | P2 |
| Code quality (lint) | Defect | `eslint .`: 50 problems (44 errors, 6 warnings): 39 `no-explicit-any`, 6 `exhaustive-deps`, 5 `no-empty` | Lint not enforced | Sudhir *(unconfirmed)* | Fix or adjust rules; enforce in CI | P2 |
| Performance | Defect (non-blocking) | Main JS bundle 1,436 kB (419 kB gzip); bundled 30 MB video and 5.9 MB image | Slow first load on mobile | Sudhir *(unconfirmed)* | Code-split routes; host video externally; compress images | P2 |
| Repository hygiene | Defect | Tracked: 30 MB video, `Probikers Bikes Stock List.xlsx`, `full_excel*.txt`, `test*.jpg`; untracked `vite.config.ts.timestamp-*.mjs` | Business data in Git; repo bloat | Sudhir *(unconfirmed)* | Remove from tracking; confirm repo visibility | P2 |

---

## 7. Defects, risks and blockers

### 7.1 Confirmed defects (evidence in code or test output)

| # | Defect | Severity | Evidence |
|---|---|---|---|
| D1 | Admin email and password are shipped in the public JS bundle; the admin gate is client-side | Critical | `AdminLogin.tsx:7-8`; local build bundle check |
| D2 | The repository schema grants anonymous full access to business and customer tables and to image storage | Critical | `supabase_schema.sql` (lines in section 6) |
| D3 | Credentials committed to Git history | Critical | Commits `1228531`, `976d305` |
| D4 | Order total and item prices are trusted from the client | High | `CheckoutModal.tsx:73-96` |
| D5 | Stock deduction is non-atomic, ignores variants and ignores errors; there is no restock on cancellation | High | `CheckoutModal.tsx:111-128` |
| D6 | No payment capture or verification; the UPI option relies on manual follow-up | High (if online payment is expected) | `CheckoutModal.tsx:297-301` |
| D7 | No order confirmation to the customer | Medium | No email or SMS call in `CheckoutModal.tsx` |
| D8 | Service estimate approval is not persisted | Medium | `EstimateApproval.tsx:16-18` |
| D9 | Lint fails (44 errors) | Low | `eslint .` output |
| D10 | Oversized bundle and media | Low | Build output |

### 7.2 Suspected risks (not confirmed)

- **R1 – Live policies may match the open schema.** Live RLS policies were not inspected. Earlier read-only access with the public key succeeded for `db_products`; write access was deliberately not tested.
- **R2 – Image rights.** Product images are hotlinked from retailer and distributor CDNs. Usage rights are undocumented, and the links can break without notice.
- **R3 – Multiple Supabase projects.** Two different Supabase project references appear in `scripts/`. Older scripts may target a different database.
- **R4 – Pending migrations.** The `orders.user_id` and `profiles` migrations are documented as pending. If they were not applied, "My Orders" stays empty.
- **R5 – Stale documentation.** `ARCHITECTURE.md` says bikes are hardcoded in `src/data/bikes.ts`, but `bikes.ts:718` says hardcoded bikes were removed. `hardcoded-products-audit.md` (July 2026) describes random placeholder prices that no longer exist in `src/data/`.

### 7.3 Unverified assumptions

- The production site is hosted on Vercel from `main` (inferred from commits only).
- EmailJS templates and quotas are configured and working.
- Database backups exist (Supabase plan-dependent; not checked).

### 7.4 Blockers needing external input

- **B1:** Access to the Supabase dashboard is needed to export policies, migrations and backup settings.
- **B2:** Access to Vercel (or the actual host) is needed to confirm the production URL, deployed commit and environment variables.
- **B3:** Business decisions are needed on payment gateway, inventory system of record, rental scope and approved scope.

---

## 8. Test execution and QA evidence

All commands were run locally on 2026-10-23 at commit `75e9375`. None wrote to production.

| Check | Command | Result |
|---|---|---|
| Unit tests | `npx vitest run` | **Pass**: 2 files, 9 tests (`example.test.ts` 1 placeholder; `search.test.ts` 8) |
| Type-check | `npx tsc -p tsconfig.app.json --noEmit` | **Pass**: 0 errors |
| Lint | `npx eslint .` | **Fail**: 50 problems (44 errors, 6 warnings) |
| Production build | `npx vite build` (output to a temporary folder; repo `dist/` untouched) | **Pass**, with a warning for chunks over 500 kB |
| Secret exposure check | Compared `.env` admin values against the built JS (boolean only) | **Fail**: both present in the bundle |
| Local runtime preview | `scripts/preview-kb30833.mjs` (Puppeteer; database writes blocked) | **Pass** at 1440px and 390px: shop card and product page render; 0 page errors |

**Coverage gaps**
- There are no integration, API or end-to-end tests for checkout, orders, authentication, admin, services or stock.
- Only one meaningful unit-test file exists (search).
- No cross-browser, accessibility-audit or performance-audit results are recorded.
- No defect tracker was found in the repository.

---

## 9. Deployment and release readiness

| # | Gate | Status | Evidence | Missing requirement | Responsible | Next action |
|---|---|---|---|---|---|---|
| 1 | Requirements and approved scope | **Not passed** | No BRD, PRD or FRD | Approved scope document | Business owner *(unconfirmed)* | Draft scope from section 2; obtain sign-off |
| 2 | Repository and change review | **Partially passed** | Feature branches merged to `main`; single author | Peer review record | Sudhir; reviewer TBD | Introduce pull-request review |
| 3 | Functional and integration testing | **Not passed** | 9 unit tests only | End-to-end tests for checkout, admin, services | Sudhir *(unconfirmed)* | Write a test plan and end-to-end suite |
| 4 | Security and configuration | **Failed** | D1–D3 | Server-side admin auth, RLS, rotated secrets | Sudhir and Supabase owner | Execute the P0 plan |
| 5 | Staging verification | **Not passed** | No staging environment found | Staging URL and staging database | TBD | Create a Vercel preview plus a separate Supabase project |
| 6 | Payment and order flow | **Not passed** | No gateway; no test order | Payment decision; verified test transactions | Business owner and Sudhir | Decide model; test on staging |
| 7 | Inventory consistency | **Not passed** | No SKU; manual stock | Reconciliation against the stock list | Store owner | Add SKU; one-time reconciliation |
| 8 | Backup and restoration | **Unable to verify** | No access | Backup schedule and a restore test | Supabase owner | Confirm plan; run a restore drill |
| 9 | Rollback readiness | **Unable to verify** | Vercel supports instant rollback; not confirmed | Documented rollback procedure | TBD | Document and rehearse |
| 10 | Production deployment and monitoring | **Unable to verify / not passed** | URL unknown; no monitoring | Deployment record; error tracking | TBD | Confirm host; add monitoring |
| 11 | Client UAT and recorded acceptance | **Not passed** | No UAT record | UAT script and sign-off | Client / business owner | Run UAT on staging |
| 12 | Handover and support ownership | **Not passed** | No handover document | Runbook; owner agreement | Arshad and stakeholders | See sections 13–14 |

**Conclusion:** 0 of 12 gates are passed. Gate 4 is actively failed.

---

## 10. Documentation and acceptance gaps

| Document | Exists? | Version / approval | Notes | Next action | Owner |
|---|---|---|---|---|---|
| BRD | No | — | — | Write from business goals | Business owner *(TBD)* |
| PRD | No | — | Scope inferred from code only | Write and approve | Product owner *(TBD)* |
| FRD | No | — | — | Derive from PRD | Sudhir *(unconfirmed)* |
| SRS / Architecture | Partial: `ARCHITECTURE.md` | Unversioned, no approval; partly outdated (R5) | Good structural overview | Update to match current code; add security model | Sudhir *(unconfirmed)* |
| Catalogue taxonomy | Yes: `PRODUCT_CATEGORIES.md` (untracked) | Unversioned, no approval | — | Commit and review | Sudhir *(unconfirmed)* |
| Tasks / backlog | Partial: `TODO.md` | Outdated (all items unchecked, components exist) | — | Replace with a tracked backlog | Sudhir *(unconfirmed)* |
| QA / test plan | No | — | — | Create | QA owner *(TBD)* |
| UAT plan and sign-off | No | — | — | Create; run on staging | Client *(TBD)* |
| Release notes / checklist | No | — | — | Create per release | Sudhir *(unconfirmed)* |
| Handover / runbook | No | — | `README.md` is the unmodified Lovable template | Write runbook (deploy, rollback, secrets, backups) | Sudhir *(unconfirmed)* |

---

## 11. Prioritized next deliverables and realistic ETAs

Effort figures are **reviewer estimates in developer-days, based on code inspection; they are not commitments**. They assume one developer familiar with the codebase and timely access to Supabase and Vercel. No calendar dates are set.

### Minimum viable release (MVR)

| P | Deliverable | Reason / expected outcome | Dependencies | Proposed owner | Estimate | Acceptance criteria | Required proof |
|---|---|---|---|---|---|---|---|
| P0 | Rotate all credentials; confirm repo visibility | Neutralise D3 | Supabase, EmailJS, GitHub access | Sudhir *(unconfirmed)* | 0.5 d | Old keys revoked; new keys only in host env vars | Rotation log; repo visibility screenshot |
| P0 | Admin auth via Supabase Auth plus role check; remove `VITE_ADMIN_*` | Fix D1 | Supabase dashboard | Sudhir *(unconfirmed)* | 1–2 d | No credentials in the bundle; admin routes reject non-admins server-side | Bundle scan; negative test |
| P0 | Least-privilege RLS on all tables and storage | Fix D2 | Live policy export; admin role | Sudhir with Supabase owner | 2–3 d | Anonymous users can read active products only and insert their own orders, enquiries and requests; cannot read others' data or edit products | Policy SQL in repo; anonymous-key test script output |
| P0 | Server-side order creation with price recalculation and atomic stock decrement | Fix D4, D5 | RLS work | Sudhir *(unconfirmed)* | 2–3 d | Total computed from DB prices; stock decremented atomically, including variants; failure rolls back | Automated tests; staging test orders |
| P1 | Staging environment (separate Supabase project plus Vercel preview) | Enable gates 3, 5, 6, 11 | Hosting accounts | TBD | 1 d | Staging URL with its own database and seeded data | URL plus environment list |
| P1 | Payment decision and implementation | Gate 6 | Business decision; gateway account | Business owner, then Sudhir | **Cannot estimate**: needs provider choice and scope (COD-only vs gateway, refunds) | Defined by decision | Sandbox transactions; reconciliation report |
| P1 | Order cancellation with restock, plus customer confirmation email | D7; complete lifecycle | Order function | Sudhir *(unconfirmed)* | 1–2 d | Cancelling restores stock; customer receives confirmation | Staging test evidence |
| P1 | SKU column with unique constraint; catalogue reconciliation against the stock list | Gate 7; duplicate prevention | Store's authoritative stock list with IDs | Store owner and Sudhir | 1 d engineering, plus data effort **unknown** (only 1 of the stock-list rows has an Item ID) | Every active product has a unique SKU; counts match the stock list | Reconciliation sheet |
| P1 | End-to-end tests for browse, cart, checkout, admin, service booking | Gate 3 | Staging | Sudhir *(unconfirmed)* | 2–3 d | Suite runs green in CI against staging | CI run link |
| P1 | Error tracking and uptime monitoring | Gate 10 | Account choice | Sudhir *(unconfirmed)* | 0.5 d | Errors reported; alert reaches owner | Test alert |
| P1 | Backup confirmation and restore drill; rollback runbook | Gates 8, 9 | Supabase plan | Supabase owner | 0.5–1 d | Restore to staging succeeds; rollback documented | Drill record |
| P1 | UAT script and execution | Gate 11 | Staging; approved scope | Client / business owner | Depends on scope | Signed UAT record | Signed document |

**MVR engineering subtotal (reviewer estimate):**
- **About 12–17 developer-days.** This excludes payment-gateway work, catalogue data clean-up and UAT time, all of which need scope decisions first.

### Future enhancements (P2)

- CI pipeline (tests, type-check, lint, build): about 0.5 d.
- Fix lint errors: about 1 d.
- Code-splitting and media optimisation: about 1–2 d.
- Move product images to own storage once rights are confirmed: depends on image count.
- Persistent cart: about 0.5 d.
- Rental booking system and Zoho/Sheets inventory sync: **cannot estimate** until scope is confirmed.
- Accessibility audit (axe or Lighthouse) and cross-browser testing: about 1 d.

---

## 12. Proposed release milestones and acceptance criteria

These are proposals; the sequence is a recommendation and no dates are implied.

| Milestone | Contents | Exit criteria |
|---|---|---|
| **M1 – Security hardening** | Credential rotation, server-side admin auth, RLS, storage policies | Gate 4 passed: no secrets in bundle or repo; anonymous-key test proves least privilege |
| **M2 – Staging and order integrity** | Staging environment; server-side order function; cancellation and restock; confirmation email; SKU column | Gates 3, 5 and 7 passed on staging with recorded test orders |
| **M3 – Payment (scope-dependent)** | COD-only confirmation or gateway integration | Gate 6 passed: sandbox transactions verified and reconciled |
| **M4 – Operational readiness** | Monitoring, backup and restore drill, rollback runbook, handover document | Gates 8, 9 and 10 passed |
| **M5 – UAT and go-live** | UAT on staging, sign-off, production release | Gates 1, 11 and 12 passed; signed acceptance on file |

---

## 13. ProBikers support and maintenance decision

**Status: Proposed. Not accepted.** Nothing in the repository or available records shows that Sudhir has agreed to ongoing support. The table below lists the decisions needed; the proposals are options for discussion only.

| Decision | Current state | Proposed option *(for discussion)* |
|---|---|---|
| Owner of application support after release | Undefined | Named primary plus backup developer |
| Bugs, monitoring, deployment, security updates | Undefined; no monitoring exists | Developer on retainer, with monitoring alerts routed to them |
| Product data maintenance and inventory discrepancies | Undefined; manual today | Store staff via the admin panel; developer only for tooling defects |
| Zoho and other third-party integrations (EmailJS, Supabase, Vercel, image sources) | No Zoho integration exists; account ownership unknown | Accounts owned by the business; developer has delegated access |
| Response times and escalation path | Undefined | Severity-based SLA (e.g. Critical / High / Normal), with an escalation contact |
| Support period and maintenance scope | Undefined | Fixed warranty period after go-live, then a separate maintenance agreement |
| Change and production-release approval | Undefined; single developer merges to `main` | Business approver signs off each production release |
| Commercial terms, compensation, service agreement | Undefined | Written agreement before support starts |

---

## 14. Decisions required from Arshad and other stakeholders

1. **Approved scope:** confirm which features are in the release (especially payment, rental booking, service estimates and Zoho/Sheets inventory).
2. **Payment model:** COD and manual UPI only, or an online gateway (which provider, and who owns the account).
3. **Inventory system of record:** confirm the authoritative source (Zoho, spreadsheet or the admin panel), and whether sync is required.
4. **Account ownership and access:** who owns GitHub, Supabase, Vercel, EmailJS and the domain, and whether the reviewer gets dashboard access for gates 4, 8, 9 and 10.
5. **Security remediation priority:** approve doing M1 before any further feature or design work.
6. **Image rights:** confirm permission to use third-party product images, or supply authorised images.
7. **Support ownership and terms:** all items in section 13, with Sudhir's explicit agreement and commercial terms.
8. **UAT and acceptance:** name the client-side approver and the acceptance process.
9. **Repository visibility:** confirm whether `github.com/Sudhir128/pro-bikers` is or was public (affects the severity of D3).

---

## 15. Evidence index and inspection limitations

### Evidence index

| Ref | Evidence |
|---|---|
| E1 | `git log`: 111 commits, HEAD `75e9375`; `.env` history `1228531`, `976d305`, `8ec79db` (variable names checked, values not read into this report) |
| E2 | `supabase_schema.sql`, `scripts/migration.sql`, `scripts/setup-storage.sql`: tables and policies |
| E3 | `src/App.tsx`: routes `/`, `/shop`, `/shop/:category`, `/sales`, `/components`, `/apparels`, `/accessories`, `/services`, `/servicing`, `/rental`, `/community`, `/about`, `/contact`, `/pre-owned`, `/admin`, `/admin/dashboard`, `/auth`, `/dashboard`, `/product/*`, `/brand/:brandSlug`, `/db-product/:id` |
| E4 | `src/components/CheckoutModal.tsx`: order insert, payment label, stock deduction |
| E5 | `src/pages/AdminLogin.tsx`, `src/pages/AdminDashboard.tsx`: admin gate |
| E6 | `src/components/admin/*`: admin feature set |
| E7 | `src/pages/BikeServicing.tsx`, `src/components/services/*`, `ServicesManagement.tsx`: service flow |
| E8 | `src/components/RentalBikes.tsx`: rental via WhatsApp |
| E9 | `src/lib/emailjs.ts` and its call sites: email notifications |
| E10 | Test, type-check, lint and build outputs (section 8), run 2026-10-23 |
| E11 | Local Puppeteer preview (`scripts/preview-kb30833.mjs`), 2026-10-23; read-only `db_products` count of 186 |
| E12 | `ARCHITECTURE.md`, `TODO.md`, `README.md`, `hardcoded-products-audit.md`, `PRODUCT_CATEGORIES.md` |

### Inspection limitations

- **No production or dashboard access.** Live RLS policies, applied migrations, backups, Vercel deployments, environment variables and the production URL were not inspected.
- **No write tests against the live database.** Checkout, order, admin and booking flows were not executed end to end, because doing so would create production data. A staging environment is required.
- **No external accounts inspected.** GitHub repository visibility, EmailJS configuration and payment accounts were not checked.
- **Browsers:** runtime checks used Chromium (Puppeteer) only.
- **Customer data:** no customer, order or enquiry records were read. Business pricing and contact details are deliberately omitted from this report.
- **Untracked working-tree files** at inspection time:
  - `.mcp.json`
  - `PRODUCT_CATEGORIES.md`
  - `data/`
  - `scripts/add-kb30833.mjs`
  - `scripts/preview-kb30833.mjs`
  - two `vite.config.ts.timestamp-*.mjs` build artefacts
  - this report
