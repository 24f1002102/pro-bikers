# ProBikers Phase 1: consolidated audit

| | |
|---|---|
| Prepared by | ORCH (Opus), from four read-only audits by Sonnet workers |
| Baseline | `main` @ `616f52d` (2026-11-18) |
| Source reports | `P01-A1-ui-audit.md` (`9756206`), `P01-A2-supabase-audit.md` (`0cf30f8`), `P01-A3-commerce-audit.md` (`ff5b238`), `P01-A4-qa-security-audit.md` (`cc48f95`) |
| Status | **For owner review.** Nothing in this document has been implemented. No branch is merged into `main` and nothing was deployed. |

Labels: **Verified** means confirmed in code or by a command run at `616f52d`, and ORCH re-checked a sample of these (§1.3). **Suspected** means inferred, or dependent on the live Supabase or Vercel state, which no agent can access.

---

## 1. Verification of the audits

### 1.1 Scope check: each branch contains only its report
| Task | Branch | Commits on top of `616f52d` | Files changed | Result |
|---|---|---|---|---|
| P01-A1-T01 | `agent1/P01-A1-T01-ui-audit` | 1 (`9756206`) | `A docs/audits/P01-A1-ui-audit.md` | OK |
| P01-A2-T01 | `agent2/P01-A2-T01-supabase-audit` | 1 (`0cf30f8`) | `A docs/audits/P01-A2-supabase-audit.md` | OK |
| P01-A3-T01 | `agent3/P01-A3-T01-commerce-audit` | 1 (`ff5b238`) | `A docs/audits/P01-A3-commerce-audit.md` | OK |
| P01-A4-T01 | `agent4/P01-A4-T01-qa-security-audit` | 1 (`cc48f95`) | `A docs/audits/P01-A4-qa-security-audit.md` | OK (interrupted once, resumed by ORCH) |

Every report was scanned: there are no JWT literals, email addresses or Supabase project references. Worker `scratch/` folders are untracked and were not committed. Agent4's `scratch/jwtlist.txt` holds SHAs and paths only.

### 1.2 Browser-test isolation
- Agent1: `tests/e2e/lib/.server.log` in the agent1 worktree shows Vite on **8081**, and no listener was left behind.
- Agent4 and the ORCH re-runs: port **8084** in the agent4 worktree.
- Port 8080 was the owner's dev server throughout (a listener existed during P01), and no agent used it. Had an agent used 8080, the harness would have silently tested the owner's checkout.

### 1.3 Claims re-verified by ORCH in code
| Claim | Source | ORCH result |
|---|---|---|
| Browser stock deduction is select-then-update and ignores errors | A2, A3, A4 | Confirmed `CheckoutModal.tsx:111-128` |
| `sendAdminNotification` has no callers | A3 | Confirmed (definition only, `emailjs.ts:10`) |
| The service-request insert is in `ScheduleAppointment.tsx:137`, not `BikeServicing.tsx:227` | A3 | Confirmed (corrects the release-readiness report) |
| 18 tracked files hold anon JWTs for 2 Supabase projects | A2, A4 | Confirmed: 17 `scripts/*` + `scratch/test-db.js`; 16 files use project P2 and 2 use P1 |
| Admin gate is a sessionStorage flag | A2, A4 | Confirmed `AdminDashboard.tsx:63` |
| Reviews `select("*")` exposes customer emails | A2 | Confirmed `ReviewSection.tsx:70-73` |
| Storage MIME lists conflict (PDF vs avif/svg) | A2 | Confirmed `supabase_schema.sql:237` vs `setup-storage.sql:20` |
| `document.write` of a database-supplied URL in admin | A4 | Confirmed `ServicesManagement.tsx:86` |
| Unvalidated `navigate(redirect)` | A4 | Confirmed `Auth.tsx:15,43` |
| Cart `hashId` collisions | A3 (reasoned only) | **Measured:** 80 fixture products give 77 distinct ids; **3 collision groups (6 products)**. Upgraded to Verified |
| App is blank without `VITE_SUPABASE_*` | A1 | Confirmed: `createClient("")` throws "supabaseUrl is required." |

### 1.4 Contradictions resolved
| # | Contradiction | Resolution |
|---|---|---|
| C1 | A4 SEC-16 says empty Supabase env gives "a silently broken client"; A1 says the app is blank | **A1 is correct.** It throws at import, so the whole SPA fails to render. |
| C2 | A4 e2e: `unpublished-visibility` 10 pass / 8 fail; `search-and-filters` stalled for 30 minutes | **Environment, not a product defect.** A4 ran with empty `VITE_SUPABASE_*` (C1). ORCH re-ran with non-secret placeholders: `unpublished-visibility` **18/18 pass**; `search-and-filters`: see §1.5. |
| C3 | Lint total: 44 (readiness report and A4 excluding backups) vs 63 (A4 `eslint .`) vs 40 (A1, `src/components src/pages src/hooks` only) | All consistent. `eslint .` also lints `backups/` (19 errors). **The baseline is 44 errors for `src/`.** |
| C4 | Unit tests: 9 (readiness report, 2026-10-23) vs 43 (A4) | Both correct at their commits. 34 tests were added in `c18a646`. |
| C5 | `ScheduleAppointment` service write: A1 "P2 Suspected" vs A2/A3/A4 P0 cluster | Severity comes from the open RLS (SEC-02), so it is **P0 as part of R-01**. A1 saw only the UI side. |
| C6 | Admin credentials "in the bundle": readiness report D1 says yes; A4 found `undefined` in a clean build | Both are true. A clean build has none; **any build with the variables set (that is, production) inlines them**. Severity is unchanged. |
| C7 | Number of open-RLS tables: A2 says 8, A4 says 9 | A4 counts `admin_activity_logs` separately. 9 policy lines are cited by both. **Use 9.** |
| C8 | `docs/testing` records search e2e at 84/25; ORCH re-run 51/58 | The suite predates the Apply Filters step added in `c18a646` (see §1.5). The test is stale; this is not a site regression |

### 1.5 e2e baseline (ORCH re-run, agent4 worktree, port 8084, placeholder env)
- `unpublished-visibility.e2e.mjs`: **18 passed, 0 failed.**
- `search-and-filters.e2e.mjs`: **109 run, 51 passed, 58 failed** (733 s). The recorded run on 2026-10-28 was 84/25.
  - All 33 newly failing tests are filter tests (F02–F54 sidebar, price and combined filters; C03–C06 accessory filters). The site showed unfiltered lists.
  - **Cause: the test is stale, not the product.** Commit `c18a646` ("filter controls") made filters two-step (draft state, then an **Apply Filters** button: `Shop.tsx:98-106,423,704`; `CategoryListingPage.tsx:44,670`), and the suite never clicks Apply.
  - The other 25 failures match the recorded run (known defects C9 and C10, data-quality checks D01 and D02, and similar-product relevance P03 and P04). There are 0 newly passing tests.
  - Action: P02-A4-T01 updates the suite for the Apply step, then re-baselines. ORCH also confirmed with the owner that two-step filtering is intended (open question Q1).
- Required harness fix (Phase 2): the harness must set placeholder `VITE_SUPABASE_*` values itself, so tests work on a clean checkout.

---

## 2. Consolidated remediation register

ID = R-nn. Priority: **P0** = security, data integrity or money; **P1** = release blocker or broken workflow; **P2** = quality or debt.
"Live?" = whether the live state must be confirmed with an owner export (S4).

### P0
| ID | Finding | Evidence | Sources | Live? | Owner / phase |
|---|---|---|---|---|---|
| R-01 | Open RLS: `FOR ALL USING (true) WITH CHECK (true)` on 9 tables. Anyone with the public anon key can read all customer PII and change or delete products, prices, orders, services and logs | `supabase_schema.sql:22,54,76,100,123,146,200,225,269` | A2 F1/F5, A3 F3, A4 SEC-02 | Yes | A2 → P04 (SQL authored in P02) |
| R-02 | Public storage bucket with anon insert, update and delete; customer service photos and invoices are stored in it | `supabase_schema.sql:241-254`, `setup-storage.sql:240-257`, `ScheduleAppointment.tsx:106,113` | A2 F3, A4 SEC-02 | Yes | A2 → P04 |
| R-03 | Admin login is client-side: `VITE_ADMIN_*` are compared in the browser and inlined into production bundles; the gate is a sessionStorage flag; admin uses the anon key | `AdminLogin.tsx:7-8,33-34`, `AdminDashboard.tsx:63` | all four | Vercel env | A2 + A1 → P03 |
| R-04 | Order totals and item prices are client-supplied; stock is decremented in the browser (non-atomic, ignores variants and errors, no restock); no CHECK constraints | `CheckoutModal.tsx:20-24,70-99,111-128`, `supabase_schema.sql:91-92` | A2 F4, A3 F1/F2/F5/F8, A4 SEC-06 | — | A2 (RPC) + A3 → P05 |
| R-05 | Exposed credentials: `.env` in history (`1228531`, `976d305`) including the **admin email and password**; 18 tracked files hold anon JWTs for 2 projects | A4 §2 | A2 F11, A4 SEC-04 | — | Owner (S1/S2), A2 cleanup → P02 |
| R-06 | Admin activity log can be forged and erased (open table, constant actor) | `activityLogger.ts:12,21,52,76` | A2 F7, A3 F4 | Yes | A2 → P04, A3 → P06 |

### P1
| ID | Finding | Evidence | Sources | Owner / phase |
|---|---|---|---|---|
| R-07 | Cart line identity: `hashId` = sum of character codes (**collisions measured**), and lines are keyed by `id` only, so size and colour variants merge | `DBProductPage.tsx:19-20`, `CartContext.tsx:34-36` | A3 F7, ORCH | A3 → P02 |
| R-08 | `variant_stock` is never decremented, and an admin re-save restores sold units | `ProductsManagement.tsx:1076-1083` | A2 F4, A3 F6 | A2 + A3 → P05 |
| R-09 | Upload: no type or size validation; SVG passes through; `upsert: true`; base64 fallback stored in the database | `upload.ts:14-21,138-185` | A2 F12, A4 SEC-05 | A2 → P02 |
| R-10 | Stored HTML injection in admin via `document.write` of a database URL | `ServicesManagement.tsx:84-87` | A4 SEC-09, A3 | A3 → P02 |
| R-11 | Schema drift: `migration.sql` lacks 7 objects used by code; no migration tooling or record of applied migrations; no staging | A2 F6/F21 | A2 | A2 + owner → P02/P04 |
| R-12 | Order lifecycle gaps: no cancellation or restock, no customer confirmation or status emails, admin notification never called, guest orders invisible, errors swallowed | `emailjs.ts:10-16`, `UserDashboard.tsx:80-96` | A3 F9/F10 | A3 → P06 |
| R-13 | Customer data linked by typed email (spoofable) instead of `user_id` (enquiries, service requests, queries) | `UserDashboard.tsx:74-87` | A2 F10, A3 F12 | A2 + A3 → P04/P06 |
| R-14 | Sales overwrite `db_products.price` with no start or end; the `sales` table has no write path; discount maths differs between two places | `SalesManagement.tsx:336-337`, `DBProductPage.tsx:273-275` | A2 F19, A3 F11 | A2 + A3 → P07 |
| R-15 | Service workflow: client-set price and status, locale-text date, no slot capacity, estimate approval not persisted or used | `ScheduleAppointment.tsx:127-137`, `EstimateApproval.tsx:18-31` | A2 F13, A3 F12/F13 | A2 + A3 → P07 |
| R-16 | Staff never see Contact or Cart enquiries (no admin tab); reviews unmoderated and expose emails; open inserts with no length limits or anti-spam | `AdminDashboard.tsx:24-31`, `ReviewSection.tsx:68-93` | A2 F9, A3 F14/F16, A4 SEC-14 | A3 → P07 |
| R-17 | EmailJS abuse: auto-reply to any typed address with no bot protection | `Contact.tsx:48` | A4 SEC-08 | A3 → P07 |
| R-18 | No security headers (CSP, frame-ancestors, nosniff, Referrer-Policy, HSTS) | `vercel.json` | A4 SEC-11 | ORCH → P02 (report-only CSP) |
| R-19 | Dependency vulnerabilities: 13 high in production (React Router open-redirect/XSS family, zod, postcss, lodash, nanoid…); 2 critical dev-only (vitest, tinypool) | A4 §3 | A4 SEC-13 | ORCH → P02 |
| R-20 | Unvalidated `redirect` parameter in Auth (Suspected open redirect, compounded by R-19) | `Auth.tsx:15,43` | A4 SEC-07 | A2 → P02 |
| R-21 | App is blank without Supabase env; e2e harness can't run on a clean checkout | `supabase.ts:6` | A1, ORCH C1/C2 | A4 (harness) → P02 |
| R-22 | Accessibility: hand-rolled dialogs and drawers lack focus trap, Esc and role; public forms have no labels; Framer Motion ignores reduced motion (no `MotionConfig`) | A1 §4 | A1 | A1 → P02 (forms, motion), P08 (dialogs) |
| R-23 | Dead product routes: `/product/{component,apparel,accessory}/:id` always redirect, because the static catalogue is empty | `ApparelAccessoryPage.tsx:33,130`, `products.ts:25` | A1 | A1 + ORCH (`App.tsx`) → P08 |
| R-24 | Performance: a single 1.44 MB JS chunk with no route splitting; 58 MB `dist/` (30 MB video, 5.9 MB JPEG) | A1, A4 §1.4 | A1, A4 | A1 + ORCH → P08 |
| R-25 | Test coverage: cart, checkout, stock, auth, admin, services, upload and forms have **no tests**; the harness refuses writes, so no write flow can be asserted | A4 §4 | A4 | A4 → P02 onwards |
| R-26 | `is_active` publish state enforced only by client filters | A2 F8 | A2 | A2 → P04 |

### P2
| ID | Finding | Owner / phase |
|---|---|---|
| R-27 | 44 lint errors in `src/` (`no-explicit-any` 53 including backups, `no-empty` 10); `backups/` is linted | ORCH (ignores) → P02; owners → P08 |
| R-28 | No CHECK constraints; status vocabulary inconsistent; `product_id` text with no FK; order lines don't store `product_id` | A2 → P04 |
| R-29 | Profile creation is client-only (no trigger); no `full_name` writer | A2 → P04 |
| R-30 | localStorage fallbacks for events and logs hide database failures (SEC-12) | A3 → P07 |
| R-31 | False "Reply sent!" after an email failure | A3 → P07 |
| R-32 | Dead code: 20 unused components, hooks and pages; 26 unused shadcn primitives; dead `src/data` JSON | A1 → P08 |
| R-33 | 5 px overflow on `/db-product/:id` at 320 px; About video has no captions | A1 → P08 |
| R-34 | `.env.example` is missing `VITE_EMAILJS_TEMPLATE_ID_ADMIN`; the project ref is hard-coded in an admin link | A2 → P02 |
| R-35 | Docs drift: ARCHITECTURE RLS description, pending migrations list, README is the Lovable template, `TODO.md` stale | ORCH/A4 → P10 |
| R-36 | `scratch/` is not gitignored and `scratch/test-db.js` is tracked | ORCH → P02 |

Out of scope (recorded only): payment gateway (R-04 leaves an integration point), catalogue population, invoice/GST.

---

## 3. Proposed 10-phase roadmap

Order is driven by dependencies: **identity (P03) before policies (P04) before server-side commerce (P05)**. Every phase ends with a gate in `orch-review.md` and owner approval.

| Phase | Name | Key work (register IDs) | Lead / support | Depends on | Exit criteria |
|---|---|---|---|---|---|
| P01 | Baseline audit | Done | All | — | This document approved |
| P02 | Containment and foundations (no live-DB changes) | Credential cleanup in scripts (R-05), upload validation (R-09), admin sink (R-10), cart identity (R-07), redirect check (R-20), harness env fix and record-writes harness (R-21, R-25), form labels and reduced motion (R-22 partial), report-only security headers (R-18), safe dependency upgrades (R-19), lint ignores (R-27), **authored, not applied** SQL baseline + RLS + admin role (R-01, R-02, R-11) | A2, A3, A1, A4; ORCH | Owner: S1 rotation started, S4 export, D3 | All tasks reviewed; QA gate green; SQL files reviewed; no new lint errors |
| P03 | Admin authentication | Supabase Auth admin login + role check (`is_admin()`), remove `VITE_ADMIN_*`, update the `admin-*` scripts, server-verified actor for logs (R-03, R-06) | A2 + A1; A4 tests | P02 SQL, S3 decision, **staging (D4)** | Gate bypass test passes; no admin secret in bundle; owner rotated credentials |
| P04 | Database hardening | Apply least-privilege RLS, private customer-upload bucket, constraints, `user_id` columns, profile trigger, publish enforcement, migration tooling (R-01, R-02, R-06, R-11, R-13, R-26, R-28, R-29) | A2; A3 adapts queries; A4 RLS tests | P03, staging | RLS tests on staging: anon cannot write or read PII; owner applies to production |
| P05 | Server-side checkout and stock | `place_order` / `cancel_order` RPC (server prices, per-variant atomic stock, `auth.uid()`), checkout rewire, cart persistence and re-validation (R-04, R-08) | A2 + A3; A1 UI; A4 | P04, S5 | Tampered totals rejected; concurrency test; no oversell |
| P06 | Order lifecycle and notifications | Cancel and restock, status history, customer confirmation and status emails, admin notifications, order history for users (R-12, R-13) | A3; A2; A1 | P05 | e2e for the full order lifecycle |
| P07 | Services, sales and content workflows | Service `user_id`, typed dates, capacity, estimate persistence; sales with start and end; enquiries admin tab; review moderation; EmailJS abuse controls; remove localStorage fallbacks (R-14–R-17, R-30, R-31) | A3; A2; A1 | P04 | Workflow e2e; moderation enforced in the database |
| P08 | Frontend quality and performance | Accessible dialogs, route-level code splitting, media optimisation, dead routes and code removal, lint cleanup, overflow and captions (R-22–R-24, R-27, R-32, R-33) | A1; ORCH (App/vite config) | P02 | Main chunk < 500 kB; axe/Lighthouse thresholds met |
| P09 | QA hardening and CI | Full e2e regression, RLS suite on staging, cross-browser (Firefox and WebKit), CI gate with secret scan, enforced CSP (R-18, R-25) | A4; all | P04–P08 | CI required on PRs; all gates green |
| P10 | Release readiness | Staging UAT, monitoring, backups and restore drill, production config review, runbook, docs refresh (R-35), go-live sign-off | ORCH + owner; A4 | P09 | Signed UAT; rollback plan; owner approval |

### 3.1 Agent ownership and dependency matrix
| Phase | Agent1 (UI) | Agent2 (DB/auth) | Agent3 (commerce) | Agent4 (QA/sec) | ORCH |
|---|---|---|---|---|---|
| P02 | Labels, reduced motion | SQL authoring, upload, redirect, script secrets | Cart identity, admin sink | Harness env + record-writes, secret scan, cart tests | eslint ignores, headers, deps, `.gitignore` |
| P03 | Admin login UI | Auth role, `is_admin()` | Log actor | Gate-bypass tests | Remove `VITE_ADMIN_*` from env docs |
| P04 | — | RLS, buckets, constraints | Query adaptation | RLS tests | Migration tooling |
| P05 | Cart and checkout UI | RPCs | Checkout rewire | Tamper and concurrency tests | — |
| P06 | Order history UI | Status history table | Lifecycle, emails | Lifecycle e2e | — |
| P07 | Admin and service UI | Columns and policies | Workflows | Workflow e2e | — |
| P08 | Lead | — | Dialog in `CheckoutModal` (shared, sequenced) | a11y and perf audit | `App.tsx` lazy routes, `vite.config.ts` |
| P09 | Fixes | Fixes | Fixes | Lead | CI config |
| P10 | — | Backups | — | UAT support | Lead |

Cross-agent file hand-offs that ORCH must sequence: `CheckoutModal.tsx` (A3 owner; A1 a11y in P08); `DBProductPage.tsx` (A1 owner; A3 needs `hashId` in P02, granted per task); `src/lib/supabase.ts` types (ORCH; A2 proposes changes); `App.tsx` and `vite.config.ts` (ORCH).

---

## 4. Outstanding decisions

### 4.1 Security
| # | Decision | ORCH recommendation | Urgency |
|---|---|---|---|
| S1 | Credential rotation | **Rotate the admin password now**, and every place it was reused, because it is in Git history and in any deployed bundle. Rotate the EmailJS keys if abuse is seen. Anon keys are public by design: rotate the P2 anon key (and disable P1) **after** RLS (P04), when rotation is meaningful | **Immediate** |
| S2 | Git history rewrite | The repo is private (anon API 404, 2026-11-18); past visibility is unknown. Recommend **no rewrite now**; rotate instead (S1). Re-decide if the repo was ever public or will be shared. A rewrite changes every SHA cited in these audits | Owner |
| S3 | Admin model | Supabase Auth + `admin_users` table + `is_admin()` SQL function (auditable, no JWT refresh issues), or the `app_metadata.role` claim | Before P03 |
| S4 | Live schema and policy export | The owner runs the read-only queries in `P01-A2-supabase-audit.md` §6 | **Before P02 SQL review** |
| S5 | Server-side mechanism | Postgres RPC (`SECURITY DEFINER`, `search_path` pinned) for `place_order` / `cancel_order`; Edge Functions only for email or secrets later | Before P05 |
| S6 | Sensitive commercial files | Dealer inventory and pricing (`data/*.xlsx`, `Probikers Bikes Stock List.xlsx`, `full_excel*.txt`), `existing products backup/products_backup.json` and `backups/` are on `origin/main`. Keep the repo private and restrict collaborators, or move them to private storage and remove them from the tree (history keeps them unless S2) | Owner |
| S7 | `VITE_*` policy | No secret may ever use the `VITE_` prefix; add a CI check (P09) | Adopt now |
| S8 | Supabase project P1 (older) | Confirm whether it is still active; if so, disable it or revoke its keys | Owner |
| S9 | Live write scripts | Freeze: do not run any `scripts/` that writes until P04. P02 removes hard-coded keys (they read env instead) | Adopt now |

### 4.2 Architecture and process

_Q1 (owner): is the two-step "Apply Filters" behaviour (commit `c18a646`) intended? The P02 e2e update assumes yes._

| # | Decision | Recommendation |
|---|---|---|
| D1 | 10 phases | Adopt §3 |
| D3 | Migration tooling | Supabase CLI layout `supabase/migrations/<timestamp>_<name>.sql`, authored by A2, applied only by the owner; baseline migration generated from the S4 export |
| D4 | Staging Supabase project | **Required before P03**; P02 needs no live database |
| D5 | = S5 | — |
| D7 | Owners | Name the business owner, QA owner and approver for UAT (P10) |
| D8 | Lint baseline | Enforce "no new errors" from P02 (baseline 44 in `src/`); clean up in P08 |
| D9 | Push policy | Recommend workers **do not push**; ORCH pushes reviewed branches |
| D10 | Rental scope | Keep WhatsApp-only (no booking system) unless the owner wants it |
| D11 | Dependency upgrades | Allow non-major upgrades in P02 (React Router 6.x patched, postcss, vite 5.x patched); majors (zod 4, vitest 4, puppeteer) in P09 |

---

## 5. Recommended Phase 2 tasks (draft, not issued)

Constraints for all P02 tasks: no live database access or writes; no merges to `main`; the QA gate (A4 report §6) applies; branch `agentN/P02-AN-Tnn-*` from the new baseline.

| Task | Agent | Objective | Permitted files | Acceptance criteria | Depends on |
|---|---|---|---|---|---|
| P02-A4-T01 | Agent4 | Make e2e run on a clean checkout; update the search suite for the **Apply Filters** step (C8); re-baseline; add a record-writes mode (writes stored in memory, never forwarded) | `tests/e2e/lib/harness.mjs`, `tests/e2e/**`, `docs/testing/**` | Both suites run with no env set; the search suite returns to ≤ 25 failures, each mapped to a known defect; writes recordable and asserted in one sample test; live requests still impossible (asserted) | — |
| P02-A4-T02 | Agent4 | Secret-scan and lint-delta scripts (no new deps) | `tests/tools/secret-scan.mjs`, `tests/tools/lint-delta.mjs`, `docs/testing/**` | Scan flags JWT, `service_role` and `VITE_*SECRET/PASSWORD` patterns, and fails today on the 18 files; lint-delta compares against the 44 baseline | — |
| P02-A2-T01 | Agent2 | SQL baseline + least-privilege RLS + storage policies + admin role (`admin_users`, `is_admin()`), **files only** with rollback | `supabase/migrations/*.sql` (new), `supabase/README.md` | Idempotent; every table has explicit select/insert/update/delete; no public write except constrained inserts; customer-upload bucket private; reviewed against the S4 export | S3, S4, D3 |
| P02-A2-T02 | Agent2 | Remove hard-coded keys from scripts (read env), and add a frozen-script banner | the 17 `scripts/*.mjs` with JWTs, `scratch/test-db.js` (delete), `.env.example` | P02-A4-T02 scan passes for `scripts/`; no script behaviour change other than the env source; nothing executed | P02-A4-T02 |
| P02-A2-T03 | Agent2 | Upload validation (allowlist jpeg/png/webp/avif, size cap, reject SVG, no base64 persistence) + safe `redirect` | `src/lib/upload.ts`, `src/pages/Auth.tsx`, `src/test/upload.test.ts`, `src/test/redirect.test.ts` | Unit tests for allowed and denied types, size and redirect (`//evil`, `\\evil`, absolute URLs rejected) | — |
| P02-A3-T01 | Agent3 | Cart line identity = product id + size + colour (replace `hashId`), quantity caps | `src/contexts/CartContext.tsx`, `src/pages/DBProductPage.tsx` (**cart-related lines only, granted for this task**), `src/test/cart.test.ts` | Unit tests: no collisions across fixture ids; variants are separate lines; totals correct | — |
| P02-A3-T02 | Agent3 | Fix the admin `document.write` sink and the false "Reply sent!" | `ServicesManagement.tsx`, `QueriesManagement.tsx`, `ReviewsManagement.tsx` | No `document.write`; URL scheme allowlist; error toast on email failure | — |
| P02-A1-T01 | Agent1 | Form labels on public forms + `MotionConfig reducedMotion="user"` | `Auth.tsx`* (labels only; coordinated after P02-A2-T03), `Contact.tsx`, `Header.tsx`, `Shop.tsx`, `SalesPage.tsx`, `AdminLogin.tsx` (labels only), `src/App.tsx` (**MotionConfig wrapper only, granted**) | Every input has an accessible name (e2e or axe check at 390 and 1440 px); reduced motion honoured | P02-A2-T03 merged first |
| P02-A0-T01 | ORCH | `eslint.config.js` ignore `backups/**`; `.gitignore` add `scratch/`; `vercel.json` report-only CSP + nosniff + Referrer-Policy + frame-ancestors; non-major dependency upgrades | shared config | Build, test and e2e green; lint baseline 44 | owner approval |

**Owner actions in parallel with P02:** S1 rotate the admin password; S4 export; D3, D4 and S3 decisions; S6 and S8 confirmations.
