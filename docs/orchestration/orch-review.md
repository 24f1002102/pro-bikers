# ORCH review log

Append-only. Newest entries go at the bottom. Every review cites the actual commit range inspected and the commands re-run.

## Review template
```
### R-<task-id>-<n>  (YYYY-MM-DD)
- Task / agent / branch:
- Commits inspected: <base>..<sha>
- Diff scope check: files changed vs permitted files → OK / VIOLATION (list)
- Checks re-run by ORCH: test / tsc / lint delta / build / e2e → results
- QA/security pass (Agent4): <review id or n/a>
- Findings:
- Decision: APPROVED | CHANGES_REQUESTED | REJECTED
- Follow-up: <new task ID or none>
- Integration: merged into integration/P<nn> at <sha> | pending
```

## Phase gate template
```
### GATE-P<nn>  (YYYY-MM-DD)
- Tasks included and their review IDs:
- Integration branch sha and full check results:
- Open issues carried forward:
- Decision: PHASE APPROVED | NOT APPROVED. Owner approval: <name/date or pending>
```

---

## Log

### SETUP-001 (2026-11-18)
- The orchestration structure and `CLAUDE.md` were created. No application code, schema or configuration was changed.
- Repository verified at `main` @ `75e9375`. The working tree has 11 uncommitted modified files plus untracked work (see README D2).
- Decision: **awaiting owner approval** of decisions D1–D9 before P01 starts. No worker tasks have been issued.

### DEC-P01-P02 (2026-11-18)
- Phase 1 audit delivered: `docs/audit/phase-01-architecture-audit.md` (baseline at 616f52d: 43 tests pass, tsc clean, build OK, 44 lint errors in `src/`).
- **Owner approved** the Phase 1 audit and the Phase 2 plan. Decisions:
  - D1: the phases are defined by `ProBikers_Master_Project_Context_Revised.md` §9.
  - D2: the base is `616f52d`, and the integration branch is `integration/P02`.
  - D3: reviewed, hand-applied SQL in `supabase/sql/phase-<nn>/`. Only the owner applies it.
  - D4: the owner will create a staging Supabase project.
  - D5: Postgres RPC.
  - D8: the rule is "no new lint errors". `backups/` is excluded from ESLint (it was adding 19 errors from a stale copy).
  - D9: no pushes.
  - Payment gateway excluded (the master doc overrides the PDF).
  - Stock is decremented at order placement.
  - Guests can check out, and past orders are auto-claimed once the account email is confirmed.
- Phase 2 contract: `docs/orchestration/phase-02-contract.md`. Tasks issued: T-P02-A2-01 (Agent2) and T-P02-A3-01 (Agent3), in parallel.

### R-T-P02-A2-01-1  (2026-11-18)
- Task / agent / branch: T-P02-A2-01 / Agent2 / agent2/T-P02-A2-01-db-security
- Commits inspected: 2f3cace..bb47ca1
- Diff scope check: all 19 files are within the permitted list. OK
- Checks re-run by ORCH: 43/43 tests, tsc 0, lint 44 (no new errors), build OK, `VITE_ADMIN` absent from src and dist
- Findings: the SQL was reviewed line by line against the contract.
  - create_order locks rows in id order, handles variants, prices on the server, is idempotent, and keeps the existing status vocabulary.
  - The RLS matrix matches the contract. There is no client INSERT path on orders or service_requests.
  - Storage is correct.
  - Gap fixed at integration: the README now requires "Confirm email" to be ON, and covers staging bootstrap (create the base tables first).
  - Carried risk: guest COD orders can reserve stock (inventory DoS). Mitigation goes to Phase 3 (cancel/restock) and Phase 4 (per-phone limits).
  - The SQL is UNEXECUTED until the owner runs it on staging.
- Decision: APPROVED
- Integration: merged into integration/P02 at b5fe67e

### R-T-P02-A3-01-1  (2026-11-18)
- Task / agent / branch: T-P02-A3-01 / Agent3 / agent3/T-P02-A3-01-cart-checkout
- Commits inspected: 2f3cace..c473450
- Diff scope check: within the permitted list plus the agreed shim.
  - Deviation accepted: CartDrawer's login gate was removed, because the owner decided guests can check out.
  - Deviation accepted: static bikes now route to WhatsApp, since they have no DB UUID.
- Checks re-run by ORCH: 83/83 tests, tsc 0, lint 42, build OK.
- Findings:
  - resolveVariantKey matches DBProductPage's original stock-lookup rule exactly.
  - The checkout and booking RPC calls match the contract, with no client prices.
  - The document.write injection is removed, and reviews are read from the public view.
- e2e root cause of the agent's "hang": no `.env` exists in any checkout, so `VITE_SUPABASE_URL` was empty and the harness (which intercepts `*.supabase.co` only) served nothing. The crashed runs also left orphan vite processes on 8080, and `ensureServer` reuses whatever server is on 8080, possibly another worktree's. **Rule from now on:** run e2e with `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:<unique port>`.
- checkout.e2e: 9/9 after an ORCH test fix. The viewport checks seed a cart, because the earlier success empties it.
- Pre-existing failures, identical on the A2 branch (which does not touch these pages), so they are **not P02 regressions**:
  - unpublished-visibility: 3 failures (Shop search, bike listing, accessories listing);
  - search-and-filters: 12 failures (S01-S04, SP02-SP07, SP09, S30).
  - Likely the tests are stale after c18a646 (filter draft/applied UI). Logged as follow-up F-01.
- Decision: APPROVED
- Integration: merged into integration/P02 at 55ef811

### INT-P02-1  (2026-11-18)
- ORCH integration fixups:
  - removed the `src/lib/serviceUploads.ts` shim (imports now come from `@/lib/upload`);
  - checkout.e2e viewport seeding;
  - phase-02 README (Confirm email, staging bootstrap);
  - ESLint ignores `.claude` (agent worktrees).
- Integration checks: 83/83 tests, tsc 0, lint 42 errors (baseline 44), build OK, checkout.e2e 9/9.
- Open follow-up F-01: repair search-and-filters and unpublished-visibility e2e against the current Shop UI (pre-existing).
- Phase gate: **NOT YET.** GATE-P02 needs the owner to run 000 on live (send the output), apply 001-005 plus the checks on staging, and smoke-test the app against staging.

### DEC-PARALLEL-1  (2026-11-18)
- **Owner approved** three parallel branches from session pro-bikers-97, all based on integration/P02 @ de072f1 and unpushed:
  - `parallel/P10-readiness-docs` (docs/readiness/**);
  - `parallel/P08-zoho-evaluation` (docs/research/**);
  - `parallel/P08-asset-delivery` (86f8289, 42 files: src/assets re-encodes, lazy loading, src/lib/image.ts plus a test, an asset-loading e2e).
- Owner instruction: keep them unmerged and review them **after GATE-P02 passes**. ORCH will review each diff and re-run the checks before integrating. The asset-delivery branch gets a full code review.

### GATE-P02  (2026-11-18)
- Tasks included: T-P02-A2-01 (R-T-P02-A2-01-1) and T-P02-A3-01 (R-T-P02-A3-01-1); integration fixups INT-P02-1.
- Integration branch: integration/P02. Checks at de072f1: 83/83 unit tests, tsc 0, lint 42 errors (baseline 44), build OK, checkout.e2e 9/9.
- **Owner decision D4 revised:** there will be no staging project. The owner applies 001-005 directly to the single Supabase project that the deployed site uses, and bootstraps the admin. The rollout order is in `supabase/sql/phase-02/README.md` § "Single-project rollout":
  - backup;
  - run 000;
  - apply 001-003 (additive, so the old site keeps working; ORCH checked there are no DROP or NOT NULL changes that affect old writes);
  - enable Confirm email and bootstrap the admin;
  - deploy the new frontend;
  - **immediately** apply 004 and 005 (these break the old frontend);
  - smoke tests;
  - rotate keys.
  - `tests/phase02_checks.sql` must **not** be run on this project.
- Waivers accepted by the owner: the SQL was not executed in any test environment, and verification is the post-apply smoke tests on the real project.
- Open issues carried forward:
  - F-01: stale search/visibility e2e tests.
  - Guest-COD stock reservation abuse goes to Phase 3/4.
  - Moving legacy `services/*` objects is an ops task.
  - Slot capacity of 2 is unconfirmed.
  - Key rotation is pending.
  - Deploying needs the integration/P02 merge to `main`, which only happens with owner approval.
- Decision: **PHASE APPROVED.** Owner approval: project owner, 2026-11-18, in conversation.
- Parallel branches (DEC-PARALLEL-1) are now unblocked for ORCH review.

### R-PARALLEL-1  (2026-11-18)
- Branches: parallel/P10-readiness-docs (6055daf, 7 docs), parallel/P08-zoho-evaluation (228119c, 1 doc), parallel/P08-asset-delivery (86f8289, 42 files). All based on de072f1.
- Diff scope check: no Phase 2-owned or shared files were touched. The four deleted PNGs have 0 remaining references outside docs. OK
- Asset-delivery code review: `imageLoadingProps` helper (lazy plus async decode; the hero gets eager loading and high fetch priority), explicit width and height, a video poster with `preload="none"`, and PNG→JPG imports. No behaviour or data changes.
- Checks on the merged result (0d02b76): 86/86 unit tests, tsc 0, lint 42 errors (0 new), build OK, checkout.e2e 9/9, asset-loading.e2e 32/32 (isolated port 8094).
- Decision: APPROVED and merged into integration/P02 (b261d26, 774bb14, 0d02b76).

### INFRA-SQLTEST-1  (2026-11-18)
- Owner approved adding `@electric-sql/pglite` as a **devDependency** (test-only; not in the app bundle).
- `src/test/sql/supabaseDb.ts`: PGlite plus a Supabase stub (anon/authenticated/service_role with Supabase default grants, `auth.uid()/jwt()/users`, `storage.buckets/objects` with RLS). It applies `supabase_schema.sql`, then the migration files as written.
- `src/test/sql/phase02.test.ts`:
  - 001-005 apply cleanly, **and re-apply cleanly (idempotent)**, on PostgreSQL 18 (PGlite 0.5.16);
  - `tests/phase02_checks.sql` runs end to end with **17/17 PASS** (RLS denials, customer isolation, create_order validation, atomic stock and variant decrement, idempotent replay, slot capacity, is_admin);
  - anon cannot insert orders or update products.
- This found and fixed a bug in `phase02_checks.sql`: the temp table `_test_vars` was unreadable under `SET ROLE authenticated`. A GRANT was added. The same failure would have happened on real Supabase.
- `src/test/setup.ts` is guarded for node-environment tests.
- Suite: 89/89, tsc 0, lint 42, build OK.
- Limits: PGlite is not Supabase. Storage API behaviour, PostgREST and the real `auth` schema are stubbed, so the post-apply smoke tests on the real project are still required.

### DEC-P03  (2026-11-18)
- Owner decisions for Phase 3:
  - 7 statuses (placed, confirmed, packed, shipped, out_for_delivery, delivered, cancelled);
  - a customer may cancel their own order while it is `placed`;
  - at most 2 `placed` orders per phone;
  - PGlite approved for SQL tests.
- Contract: `docs/orchestration/phase-03-contract.md`. Integration branch: `integration/P03`, created from integration/P02 @ b99c1b6.
- Tasks issued in parallel:
  - T-P03-A2-01 (SQL plus PGlite tests);
  - T-P03-A3-01 (UI);
  - T-P03-A4-01 (F-01 e2e repair).

### R-T-P03-A2-01-1  (2026-11-18)
- Agent2 / agent2/T-P03-A2-01-order-lifecycle, commits 46ec4b2..101f566. Scope: supabase/sql/phase-03/** and src/test/sql/phase03.test.ts. OK
- Re-run: 120/120 tests (SQL: phase02 3 tests plus phase03 31 tests on PGlite, including a double-apply idempotency check), lint 42.
- Review:
  - The transition table matches the contract.
  - `_release_order_stock` locks the order row FOR UPDATE before the `stock_released_at` check (so it releases exactly once), then locks products in id order. It restores variant stock, skips backorder lines and preserves unmanaged statuses.
  - `_release_order_stock` is not granted to any client role.
  - The guard GUC is transaction-local, and `set_config` is not callable via PostgREST.
  - Admin and customer RPCs are granted to anon and authenticated, and authorise inside the function body. Accepted.
- Apply rule: 001+002+003 must run as **one script** (a single SQL-editor run is one implicit transaction). The README says so.
- Note: an order with an unknown legacy status can't be transitioned (ELSE false). The 001 NOTICE reports the count; fix by hand if any are found.
- Decision: APPROVED. Merged at 53c9717.

### R-T-P03-A3-01-1  (2026-11-18)
- Agent3 / agent3/T-P03-A3-01-order-lifecycle-ui, commits 46ec4b2..d8ae58a. Scope: the contract's Agent3 list only. OK
- RPC parameter names verified against the merged SQL: `admin_set_order_status(p_order_id,p_new_status,p_note)`, `admin_set_payment_status(...)`, `customer_cancel_order(p_order_id,p_reason)`. No direct writes to `orders`.
- Accepted: the admin cancel reason is optional, matching `p_note DEFAULT NULL`.
- Integration checks (after merge, d8ae58a on top of 53c9717): 139/139 tests, tsc 0, lint 41 errors, build OK, checkout.e2e 9/9, order-lifecycle.e2e 9/9 (port 8095).
- Decision: APPROVED. Merged.

### DEC-P04-P06-P07  (2026-11-18)
- Owner instruction: fix every known bug, finish all phases quickly without cutting checks.
- T-P03-A1-01 (Agent1) issued to fix all 25 KNOWN Shop/search/filter defects plus the Shop loading race. It counts toward GATE-P03.
- Owner decisions:
  - inventory source of truth is the admin panel plus a stock ledger;
  - email is "most reliable", which ORCH chose as Resend via Edge Function plus outbox (Phase 5);
  - delivery is "recommend best", which ORCH chose as all three methods per order (courier, store_delivery, pickup) plus a checkout preference;
  - service cancel/reschedule is allowed up to 24h before the slot, with 2 per slot.
- Phases 4, 6 and 7 run in parallel as vertical slices: contract `docs/orchestration/phase-04-06-07-contract.md`, tasks T-P04-A2-01, T-P06-A3-01 and T-P07-A4-01.
- ORCH assumptions flagged for the owner:
  - rejecting an estimate moves the service to `ready` (bike returned without service);
  - the pickup store address text is a placeholder.

### R-P06-P04-P07  (2026-11-18)
- T-P06-A3-01 (1f8954c), T-P04-A2-01 (9eeb77a) and T-P07-A4-01 (a11b8de) were reviewed and merged into integration/P03. Scopes matched their ownership lines.
- Integration fixes:
  - the shared `invalid_transition` and `cannot_cancel` messages were generalised (orders and services);
  - the cart.ts / cart.test.ts conflicts were resolved by keeping every phase's block;
  - the UserDashboard icon imports were unioned.
- **New `src/test/sql/combined.test.ts`** (ORCH) applies Phases 2→3→4→6→7, each as one script, then **re-applies the whole stack**. It checks:
  - courier sale → dispatch → ship → deliver → return restocks exactly once and logs `return`;
  - customer cancel logs `cancel_release`;
  - admin adjust, with the guard blocking direct edits;
  - the ledger reconciles;
  - the pickup path without an address;
  - the service book → estimate → approve flow.

  7/7 pass.
- Checks: 318/318 unit tests, tsc 0, lint 39 errors, build OK.
- Phase 5 issued: `docs/orchestration/phase-05-contract.md`, T-P05-A2-01.

### R-T-P05-A2-01-1  (2026-11-18)
- Agent2 / agent2/T-P05-A2-01-notifications, commits adca148..e6d311b. Scope matched the ownership list. Merged.
- Review:
  - Outbox rows are inserted by triggers in the business transaction, with a UNIQUE `dedupe_key`.
  - `claim_notifications` and `complete_notification` are revoked from PUBLIC, anon and authenticated, so only service_role can call them.
  - The Edge Function checks the `CRON_SECRET` bearer, keeps the service key server-side, and sends a Resend `Idempotency-Key` equal to `dedupe_key`.
  - Templates HTML-escape all customer data (tested).
- Accepted deviation: 5 attempts with waits of 1/5/15/60 minutes, then `failed`.
- **ORCH change:** the `app_settings` UPDATE policy was removed, so `admin_set_setting()` is the only writer. A test proves an admin's direct UPDATE affects 0 rows and the RPC works (stack applied 2→3→4→6→7→5).
- Integration checks: 374/374 tests, tsc 0, lint 39, build OK.
- Not verifiable here: the Deno runtime, the Resend API and pg_cron (`003_schedule.sql`). Owner smoke test per the README, step 6.

### SEC-2026-11-18-1: internal SECURITY DEFINER functions were executable by anon and authenticated (CORRECTION)
- Reported by session pro-bikers-97, and reproduced by the owner's reviewer on live: anon restocked a `placed` order (7→10).
- **R-T-P03-A2-01-1 was wrong** to say `_release_order_stock` "is not granted to any client role". Supabase default privileges grant EXECUTE on new public functions **directly** to anon and authenticated, so `REVOKE ... FROM PUBLIC` does not remove access. The PGlite stub copies this default, but ORCH never asserted grants. That was a review gap.
- An audit of every public function on the full stack (2→3→4→6→7→5) found three internal non-trigger functions exposed: `_release_order_stock` (critical: inventory inflation), `_notification_order_payload(orders)` (it reads order items) and `_notification_store_name()`. All other client-executable functions are deliberate entry points that authorise inside the function body.
- Fixes:
  - phase-03/002, phase-04/003 and phase-05/001 now `REVOKE ... FROM PUBLIC, anon, authenticated`;
  - live hotfix `supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql` (idempotent, privileges only, with verification and a forensic query for orders released while still active);
  - **permanent guard** `src/test/sql/functionGrants.test.ts`: the set of functions anon and authenticated can execute must equal an explicit allowlist, so new functions are closed by default; it also re-runs the exploit, which is now `permission denied`.
- The pushed branch `origin/feature/phase-02-sql` (010f8aa, not created by this session) has the same bug in `supabase/sql/PHASE_3_ALL_IN_ONE.sql:318`, and its `docs/orchestration/PHASE_2_3_COMPLETED_STATUS_AND_SQL_HANDOFF.md` contains the owner's email, a user UID and the live project URL. These are reported to the owner; ORCH did not modify `origin`.
- Checks: 378/378 tests.

### DEC-P08  (2026-11-18)
- Owner decisions:
  - Zoho: CSV export now; the API push waits for the accountant's answers.
  - WhatsApp number: undecided, so one central placeholder is used and the owner gets a reminder.
  - Pickup address: taken from the Contact page, centralised in `src/lib/storeInfo.ts`.
- Phase 8 contract `docs/orchestration/phase-08-contract.md`, three parallel slices: T-P08-A1-01, T-P08-A3-01 and T-P08-A2-01. These include every audit finding not assigned to an earlier phase.

### R-T-P08-A3-01-1  (2026-11-18)
- Agent3 / agent3/T-P08-A3-01-community (8393618). Scope matched Slice B. Merged.
- Review: fake events and the localStorage override are gone; admin create/delete report real errors; register/cancel RPCs are called as named; the profile edit is limited to the caller's own row (RLS); SalesManagement `.or()` injection is fixed.
- ORCH hardening: the sanitiser now also strips PostgREST's `*` wildcard, `"` and `\`, with a test.
- ORCH change: `vitest.config.ts` testTimeout is 30s. A PGlite test that builds a fresh schema inside the test exceeded 5s under heavy parallel load; it passes alone, and 49/49 pass in that file.
- Checks: 392/392 tests, tsc 0, lint 33 errors, build OK.

### R-T-P08-A2-01-1  (2026-11-18)
- Agent2 / agent2/T-P08-A2-01-accounting (e1f8029). Scope matched Slice C. Merged.
- Review:
  - The four new SECURITY DEFINER RPCs revoke from PUBLIC, anon and authenticated, and are in the grant allowlist.
  - The CSV builder handles formula injection and RFC 4180 escaping (tested).
  - The service "delivered" date comes from service_status_history, because there is no column for it.
- Integration fixes:
  - Slice B and C had both declared participant and error-code types. `EventRegistrationParticipant` is now an alias of the SQL-accurate `AdminEventRegistrationRow`. The screen only uses user_id, full_name, email and status, which the SQL returns.
  - Duplicate `case` labels for event_not_found and registration_not_found were removed (lint back to 33).
- Open for the owner: returned orders still appear in the export for their original delivery period.
- Checks: 422/422 tests, tsc 0, lint 33 errors, build OK.

### R-T-P03-A1-02 / R-T-P08-A1-01  (2026-11-18)
- T-P03-A1-02: the owner stopped the worker after its final foreground search run (107 passed, 2 KNOWN data, 0 failed). ORCH reverted the regenerated screenshots, re-ran checks (366/366, tsc 0, build OK), committed on the branch (483092c) and merged. This includes the CategoryListingPage price ceiling fix that the storefront worker found.
- T-P08-A1-01 (c5cb76e) is reviewed:
  - the CSP was checked against every external origin in src (maps and mail are links only, videos are bundled, YouTube is in frame-src, no inline scripts in index.html);
  - all WhatsApp numbers and addresses come from storeInfo.ts, and a test fails on a hard-coded number;
  - the old product routes redirect.
- App.tsx conflict with route splitting: kept the AppRoutes/lazyWithRetry version, re-applied the 3 `RedirectToDbProduct` routes, removed the now-unused lazy ApparelAccessoryPage import, and added the `Navigate`/`useParams` imports. agent1-handoff.md was union-merged.
- Final checks: 475/475 unit tests, tsc 0, lint 33 errors (baseline 44), build OK with no chunk warning.

### IMPL-EMAIL-V2  (2026-11-19)
- **Task:** complete the email feature on the existing outbox (owner request), branch `feature/email-notifications` from `integration/P03` @ `17f6123`. Implemented by ORCH directly; no subagents.
- **Scope:**
  - SQL: `supabase/sql/phase-05/004_notification_events_v2.sql` (new, additive) and `003_schedule.sql` (adds a purge job). Bundles regenerated; the Phase 3 bundle received a comment-only sync.
  - Edge Function: `templates.ts`, `process.ts`, `index.ts`, plus the new `resend.ts` and `.env.example` (secret names only).
  - Frontend: `Contact.tsx`, `CartDrawer.tsx`, `QueriesManagement.tsx`, `ReviewsManagement.tsx`, `NotificationsManagement.tsx`, plus the new `src/lib/notifications.ts`, `supabase.ts` types and the `cart.ts` error messages.
  - EmailJS removed: the package, `src/lib/emailjs.ts`, `emailjs_template.html`, its env vars and its CSP origin.
  - Docs: the Phase 5 README and contract v2, `csp.md`, the readiness docs, `ARCHITECTURE.md`, and two factual lines in `CLAUDE.md`.
  - Tests: unit, SQL and e2e as listed below. The e2e harness gains an opt-in `writeHandlers` option; default behaviour is unchanged.
- **Checks** (local; PGlite and the fake-Supabase harness only, nothing live):
  - `npx vitest run`: **546/546** (31 files; baseline 475).
  - `npx tsc -p tsconfig.app.json --noEmit`: 0 errors.
  - `npx eslint .`: 33 errors and 9 warnings, identical to baseline, with no new error in any file.
  - `npm run build`: OK, and no EmailJS code in the bundle.
  - SQL bundle drift test: 9/9 bundles verbatim.
  - e2e, run with placeholder Supabase env:

    | Suite | Result |
    |---|---|
    | email-outbox-flows | 22/22 |
    | notifications-admin | 25/25 |
    | checkout | 9/9 |
    | order-lifecycle | 9/9 |
    | service-lifecycle | 14/14 |
    | storefront-hygiene | 19/19 |
    | route-splitting | 22/22 |

    The UI suites check 390px and 1440px.
- **Not verified here:** the Deno runtime, real Resend delivery, pg_cron/pg_net/Vault, and the live schema. No staging project or credentials exist, so the owner's smoke tests in the Phase 5 README are required.
- **Owner actions and decisions:**
  - Verify the Resend domain.
  - Set `NOTIFY_FROM`, `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` and `CRON_SECRET`.
  - Apply `004` before deploying the function (`--no-verify-jwt`).
  - Confirm the hourly limit (default 10) and retention period (default 90 days).
  - Delete the `VITE_EMAILJS_*` variables from Vercel and disable EmailJS.
  - `bun.lock`/`bun.lockb` were not regenerated (bun is not installed); npm is canonical.
- **Decision:** ready for owner review. **Not merged** into `integration/P03` or `main`. Nothing deployed or applied live.

### PHASE 9 (2026-11-19): review, fixes, integration on `orch/p09-production`
- Independent security review (`docs/security/phase-09-security-review.md`): 3 High, 3 Medium, 7 Low and 4 Info, all DB findings proven on PGlite. Correctness review (`docs/testing/phase-09-code-review.md`) of 5f955b2..4441755: 0 Blockers, 4 Majors, 8 Minors.
- Fixes:
  - T-P09-A2-01 (SQL, `supabase/sql/phase-09/` plus `PHASE_9_ALL_IN_ONE.sql`): P9-01/02/03/06/07/08/09/10/11/13/14 plus R-05/R-11, and rate-limited rows can be retried.
  - T-P09-A1-01 (frontend): P9-04/05/09-UI/12/16 plus R-02/03/06/07/08/09/10/12.
  - Each proven exploit is a regression test that now fails to exploit.
- ORCH:
  - WhatsApp Business is 919142666663 (owner, 2026-11-19); `tel:` links now dial the call number (they were dialling the WhatsApp number);
  - `bundlesSchema.test.ts`: both live bundle paths produce schemas identical to the reviewed files;
  - the visibility e2e oracle now uses a genuinely similar product;
  - `docs/PRODUCTION_GO_LIVE.md`.
- Accepted: the email retry cap is 5 attempts (P5 v2 documented 6); the harness `authHandlers` opt-in.
- Open (owner): CAPTCHA, monitoring, S1 rotation, S2 history, the pickup street address, catalogue data D01/D02, the P9-15 CSP host pinning (needs the project ref).
- Checks: 645/645 tests, tsc 0, lint 0 errors, build OK, no secrets in dist. Full e2e: see the next entry.
