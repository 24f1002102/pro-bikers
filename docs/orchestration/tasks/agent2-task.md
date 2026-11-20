# Agent2 tasks: Backend, Supabase and database

Written by ORCH only. Append-only: new tasks go at the bottom and older blocks are never edited (except for a `Status` line update by ORCH).
Execute **only** the latest task whose status is `ISSUED`. If none is issued, do nothing and wait.

Default ownership: migration SQL, RLS, auth, storage, server-side functions (full map in `../README.md` §3). The task's **Permitted files** list is authoritative.

## Task template
```
## <Task ID>: <title>
- Status: ISSUED | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
- Phase: P<nn>
- Assigned agent: Agent2
- Branch / worktree: agent2/<task-id>-<slug>  @  ../pro-bikers-wt/agent2  (base: <sha>)
- Objective:
- Context / references:
- Permitted files (create/modify):
- Read-only references:
- Forbidden: everything not listed above; .env values; live DB writes; merges; deploys
- Dependencies (task IDs that must be DONE first):
- Acceptance criteria:
  1.
- Required evidence: npm test · tsc --noEmit · eslint (no new errors) · npm run build · <e2e / 390px+1440px / SQL rollback>
```

---

## Tasks

## T-P02-A2-01: Admin identity, least-privilege RLS, order and service RPCs, private uploads
- Status: DONE (merged to integration/P02, see R-T-P02-A2-01-1)
- Phase: P02
- Assigned agent: Agent2
- Branch / worktree: agent2/T-P02-A2-01-db-security (base: integration/P02)
- Objective: Close audit findings A1, A2, A3/A4 (server side), A7 and A8, as specified in `docs/orchestration/phase-02-contract.md`.
- Context / references: `docs/orchestration/phase-02-contract.md` (authoritative), `docs/audit/phase-01-architecture-audit.md`, `supabase_schema.sql`, `scripts/migration.sql`, `scripts/setup-storage.sql`, `src/data/services.ts`, `src/components/services/TimeSlotSelector.tsx`, `src/components/services/BookingCalendar.tsx`
- Permitted files (create/modify): `supabase/sql/phase-02/**` (all SQL files, tests, README and notes listed in the contract); `src/lib/upload.ts`; `src/lib/activityLogger.ts`; `src/contexts/AuthContext.tsx`; `src/pages/AdminLogin.tsx`; `src/pages/AdminDashboard.tsx`; `src/components/admin/LogsManagement.tsx`; `supabase_schema.sql` and `scripts/migration.sql` (a header warning only, saying the policies are insecure and superseded by `supabase/sql/`); `.env.example` (variable names only); `docs/orchestration/handoffs/agent2-handoff.md` (append only)
- Forbidden: everything not listed above; `.env` values; any connection to live or staging Supabase; running `scripts/*`; changing `package.json` or lockfiles (`npm ci` is allowed); merges, pushes, deploys
- Dependencies: none (parallel with T-P02-A3-01)
- Acceptance criteria:
  1. The SQL files in the contract layout exist. Each one is idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`), each has a commented ROLLBACK section, and each states which data it affects.
  2. `create_order`, `claim_guest_orders`, `create_service_request`, `get_slot_availability` and `is_admin` match the contract **exactly**: names, parameter names, return shape and error codes.
  3. Every SECURITY DEFINER function sets `search_path` and revokes EXECUTE from PUBLIC before granting it to the intended roles.
  4. `005_rls_lockdown.sql` drops every open policy under **both** naming schemes and produces the contract's RLS matrix. Nothing grants public write except the specific inserts the matrix allows.
  5. `tests/phase02_checks.sql` asserts, as anon, a customer and an admin, at least:
     - anon cannot select or update orders, update db_products, read `product_reviews.customer_email`, or write to `product-images`;
     - a customer sees only their own orders;
     - `create_order` rejects tampered input (bad quantity, inactive product, insufficient stock, wrong `p_expected_total`) and decrements stock correctly, including `variant_stock`;
     - replaying an idempotency key returns the same order;
     - `slot_full` is raised at capacity;
     - a non-admin cannot insert into `user_roles`.
     The whole script runs in a transaction that ends in ROLLBACK.
  6. `supabase/sql/phase-02/notes.md` holds a self-review of the riskiest SQL details (for example `FOR UPDATE` ordering, jsonb `variant_stock` arithmetic, `auth.jwt()` being null for anon, view security, policy recursion), each one checked. Nothing here can run against a database, so re-read every statement against PostgreSQL 15 semantics and Supabase conventions (`auth.uid()`, `auth.jwt()`, `storage.objects`, `storage.buckets`).
  7. Admin login:
     - `AdminLogin.tsx` uses `supabase.auth.signInWithPassword`, then `supabase.rpc('is_admin')`. If that returns false, it signs out and shows "Not an admin account".
     - `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` are removed from `src/` entirely and from `.env.example`.
     - `sessionStorage` is no longer used for authorisation.
  8. The `AdminDashboard.tsx` guard requires a Supabase session **and** `is_admin() = true`, and redirects to `/admin` otherwise. Logout calls `supabase.auth.signOut()`. Remove the `ADMIN_SESSION_KEY` export unless something else imports it.
  9. `activityLogger.ts`:
     - takes `admin_email` from the current session user;
     - has no `localStorage` fallback (on failure it calls `console.error` only);
     - removes `clearAdminActivities`, and with it the clear button in `LogsManagement.tsx`, because logs are append-only.
  10. `upload.ts` adds `uploadServiceFile` and `getServiceFileUrl` exactly as specified in the contract. The existing `uploadFileToSupabase` stays for admin product and event images, with SVG rejected on the client and `upsert: false`.
  11. `AuthContext.tsx` calls `supabase.rpc('claim_guest_orders')` once after each `SIGNED_IN` event. Failures are ignored and never block login.
  12. No new lint errors. `tsc` is clean, `npm test` is green and `npm run build` succeeds.
- Required evidence: npm test · npx tsc -p tsconfig.app.json --noEmit · npx eslint <changed files> · npm run build · the SQL self-review notes. Commit on your branch and do not merge.

## T-P03-A2-01: Order status machine, cancellation with exactly-once restock, payment status, per-phone limit
- Status: ISSUED
- Phase: P03
- Assigned agent: Agent2
- Branch / worktree: agent2/T-P03-A2-01-order-lifecycle (base: integration/P03 @ 94da434)
- Objective: Implement the SQL in `docs/orchestration/phase-03-contract.md` ("SQL layout") and prove it in PGlite.
- Context / references: `docs/orchestration/phase-03-contract.md` (authoritative); `supabase/sql/phase-02/**` (style, and the functions you are replacing); `src/test/sql/supabaseDb.ts` and `src/test/sql/phase02.test.ts` (the harness and an example)
- Permitted files (create/modify): `supabase/sql/phase-03/**`; `src/test/sql/phase03.test.ts`; `src/test/sql/supabaseDb.ts` (append-only, new exports at the end); `docs/orchestration/handoffs/agent2-handoff.md` (append only)
- Forbidden: everything not listed above; `.env` values; any connection to any Supabase project; running `scripts/*`; changing `package.json` or lockfiles (`npm ci` is allowed); merges, pushes, deploys
- Dependencies: none (parallel with T-P03-A3-01 and T-P03-A4-01)
- Acceptance criteria:
  1. The files, names, signatures, return shapes and error codes match the contract exactly. `create_order` keeps the Phase 2 signature and return shape.
  2. `src/test/sql/phase03.test.ts` applies `supabase_schema.sql`, then Phase 2 001-005, then Phase 3 in your documented order. It applies everything **twice**, to prove idempotency. It has a separate test for each of these:
     - legacy status mapping, including NULL and an unknown value;
     - history backfill;
     - every allowed transition succeeds, and at least 4 disallowed ones raise `invalid_transition:...`;
     - a non-admin calling admin RPCs gets `not_authorized`;
     - admin cancel restores `stock_quantity` and `variant_stock` once, and a second cancel attempt raises and changes no stock;
     - backorder lines are not restocked;
     - a customer can cancel their own `placed` order;
     - a customer cannot cancel a `confirmed` order (`cannot_cancel:confirmed`);
     - a customer cannot cancel another customer's order (`order_not_found`);
     - anon cannot cancel (`not_authenticated`);
     - a direct UPDATE of `order_status` by an admin through RLS raises `status_change_via_rpc_only`;
     - the payment transitions, one valid and one invalid;
     - the third `placed` order for the same phone raises `too_many_open_orders`, and one is allowed again after an admin confirms one;
     - history rows are written with the correct `actor_role`;
     - customers can read only their own order's history.
  3. The README states the rollout order and the live-site impact, as the contract requires.
  4. You choose the safe apply order between 001 and 003 (no window in which `create_order` writes a value the CHECK rejects). It is documented and is the order the test uses.
- Required evidence: npm test (whole suite) · npx tsc -p tsconfig.app.json --noEmit · npx eslint . (problem count must not exceed 42 errors) · npm run build · npx vitest run src/test/sql (all Phase 2 and Phase 3 SQL tests green). Commit on your branch, append your handoff, and do not merge.

## T-P04-A2-01: Inventory ledger, stock adjustments, guard (Phase 4)
- Status: ISSUED
- Phase: P04
- Assigned agent: Agent2
- Branch / worktree: agent2/T-P04-A2-01-inventory (base: integration/P03 tip at issue time)
- Objective and acceptance criteria: the "Phase 4" section plus the "Shared rules" section of `docs/orchestration/phase-04-06-07-contract.md`. All of it is authoritative.
- Permitted files: the "Ownership" line of that section, plus your handoff file (append only).
- Forbidden: everything not listed; `.env`; any Supabase connection; `package.json` and lockfiles; another phase's SQL directory or functions; `harness.mjs`; merges, pushes, deploys.
- Required evidence: full `npm test` (including your PGlite test) · tsc · `npx eslint .` (at most 41 errors) · `npm run build` · your new e2e file plus every existing e2e file you touch or that covers screens you changed.

## T-P05-A2-01: Notifications (outbox, Edge Function via Resend, admin log) (Phase 5)
- Status: ISSUED
- Phase: P05
- Assigned agent: Agent2
- Branch / worktree: agent2/T-P05-A2-01-notifications (base: integration/P03 tip at issue time)
- Objective and acceptance criteria: `docs/orchestration/phase-05-contract.md` (authoritative).
- Permitted files: the contract's "Ownership" section, plus your handoff (append only).
- Forbidden: everything not listed; `.env`; any Supabase or Resend connection; `package.json`, lockfiles and tsconfig; other phases' SQL; `harness.mjs`; merges, pushes, deploys.
- Required evidence: full `npm test` · tsc · `npx eslint .` (at most 39 errors) · `npm run build` · the notifications-admin e2e (port 8162).

## T-P08-A2-01: Accounting CSV export and event-registration SQL (Phase 8 Slice C)
- Status: ISSUED
- Phase: P08
- Branch / worktree: agent2/T-P08-A2-01-accounting (base: integration tip at issue time)
- Objective and acceptance criteria: the "Shared rules" section plus "Slice C" in `docs/orchestration/phase-08-contract.md` (authoritative).
- Permitted files: that section's Ownership line, plus your handoff (append only).
- Forbidden: everything else; `.env`; any Supabase connection; package, lock and tsconfig files; merges and pushes.
- Required evidence: full npm test · tsc · eslint (at most 39 errors) · build · your e2e plus the existing e2e files that cover the screens you changed.
