# Agent2 handoffs: Backend, Supabase and database

Written by Agent2 only. Append-only: add one block per task (or revision) at the bottom and never edit earlier blocks.
After writing, notify ORCH and stop.

## Handoff template
```
## HANDOFF <Task ID>[-r<n>]  (YYYY-MM-DD)
- Status: READY_FOR_REVIEW | PARTIAL | BLOCKED
- Branch: agent2/<task-id>-<slug>
- Base SHA → head commit SHA:
- Completed changes (file → what changed and why):
- Files touched outside the permitted list: none | <list + justification>
- Test results (command → result):
  - npm test →
  - npx tsc -p tsconfig.app.json --noEmit →
  - npx eslint <changed files> →
  - npm run build →
  - other (e2e / screenshots / SQL dry-run) →
- Acceptance criteria: 1 ✅/❌ …
- Unresolved issues / risks:
- Dependencies or requests for other agents / ORCH:
```

---

## Handoffs

## HANDOFF T-P02-A2-01 (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent2/T-P02-A2-01-db-security
- Base SHA → head commit SHA: 2f3cace → 32c2053
- Completed changes (file → what changed and why):
  - `supabase/sql/phase-02/000_preflight_readonly.sql` → new, SELECT-only export of live tables/columns/policies/buckets/functions, to run on live first (per the contract layout).
  - `supabase/sql/phase-02/001_roles.sql` → new. `user_roles` table (no write policy for any client role) + `is_admin()` SECURITY DEFINER helper. Fixes A1.
  - `supabase/sql/phase-02/002_orders_rpc.sql` → new. `orders` gets `user_id`/`order_number`/`payment_status`/`idempotency_key`/`subtotal`/`updated_at`; new `order_items` table + RLS; `create_order()` (locks products `FOR UPDATE` ordered by id, merges duplicate product+variant lines, prices every line server-side, decrements `stock_quantity` and `variant_stock` together, recomputes `stock_status` only for machine-managed values, idempotency-key replay, order number `PB-YYMMDD-NNNNN`); `claim_guest_orders()`. Fixes A3/A4 and half of A6 (order_items.product_id is a real FK now).
  - `supabase/sql/phase-02/003_service_requests_rpc.sql` → new. `service_requests` gets `user_id`/`scheduled_date`/`idempotency_key`/`reference`; new `service_packages`/`service_addons`/`service_slots` tables, seeded from `src/data/services.ts`/`BookingCalendar.tsx`/`TimeSlotSelector.tsx`; `create_service_request()` (server-priced, advisory-locked slot-capacity check, Mon-Fri + not-in-the-past date validation, `incoming/` path validation for photos/invoice); `get_slot_availability()`.
  - `supabase/sql/phase-02/004_storage.sql` → new. Private `service-uploads` bucket (10MB, jpeg/png/webp/pdf) with `incoming/`-scoped anon/authenticated INSERT and admin-only SELECT/DELETE, no UPDATE at all; `product-images` stays public-read but INSERT/UPDATE/DELETE become admin-only and SVG/PDF are removed from allowed types. Drops every legacy storage policy from both `supabase_schema.sql` and `scripts/setup-storage.sql`. Fixes A7 and the SVG stored-XSS risk.
  - `supabase/sql/phase-02/005_rls_lockdown.sql` → new. Drops every "Allow public ..." policy (both naming schemes) on db_products, sales, orders, enquiries, product_queries, product_reviews, service_requests, community_events, admin_activity_logs, profiles, and replaces them with the contract's least-privilege matrix, plus the admin-email-only-readable `product_reviews_public` view. Fixes A2 and A8.
  - `supabase/sql/phase-02/tests/phase02_checks.sql` → new. `BEGIN/ROLLBACK` script with `auth.users`/`db_products`/`orders`/`product_reviews` fixtures, covering every scenario in acceptance criterion 5 (anon denial on orders/db_products/product_reviews/storage, customer order isolation, `create_order` rejecting bad quantity/inactive product/insufficient stock/bad variant/tampered total, stock+variant_stock decrement verification, idempotency replay with a stock-touched-once assertion, `slot_full`, non-admin blocked from `user_roles`, admin sees everything).
  - `supabase/sql/phase-02/README.md`, `notes.md` → new. Apply order, admin bootstrap SQL, verification steps, rollback order, open items (slot capacity=2 is an ORCH assumption, pre-existing public `services/*` objects in `product-images`, key rotation timing, which live project ref); a line-by-line self-review of the riskiest SQL (FOR UPDATE ordering and why it's `PERFORM`+plain `SELECT` rather than `CREATE TABLE AS SELECT ... FOR UPDATE`, jsonb `variant_stock` arithmetic, two-variant-lines-of-one-product ordering, `auth.jwt()`/`auth.uid()` for anon, idempotency vs. a genuine race, `search_path=public` vs. extension functions, view security, RLS policy recursion, storage policy scoping).
  - `src/pages/AdminLogin.tsx` → real `supabase.auth.signInWithPassword` + `supabase.rpc('is_admin')`; signs out and shows "Not an admin account" if the RPC returns false; `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` and the `ADMIN_SESSION_KEY` export are gone. Fixes A1 (frontend half).
  - `src/pages/AdminDashboard.tsx` → guard now requires a Supabase session **and** `is_admin()===true` (redirects to `/admin` otherwise); logout calls `supabase.auth.signOut()`; no more `ADMIN_SESSION_KEY` import (nothing else referenced it, confirmed by repo-wide grep).
  - `src/lib/activityLogger.ts` → `admin_email` now comes from `supabase.auth.getSession()`, not `VITE_ADMIN_EMAIL`; no `localStorage` fallback (logs on failure via `console.error` only); `clearAdminActivities()` removed (logs are append-only per the RLS matrix).
  - `src/components/admin/LogsManagement.tsx` → removed the "Clear Logs" button/handler and the `clearAdminActivities` import; updated the info banner/SQL-guide modal copy to describe the real (append-only, admin-only) policy instead of the old "public select/insert" text.
  - `src/lib/upload.ts` → added `uploadServiceFile()`/`getServiceFileUrl()` exactly per the contract's signatures (private bucket, `incoming/<uuid>.<ext>` path, throws on failure, no base64 fallback; admin-only 60-minute signed URL, legacy http(s)/data: URLs returned unchanged). `uploadFileToSupabase()` now rejects `image/svg+xml` (and `.svg` filenames) client-side and uses `upsert: false`; its existing base64 fallback for `product-images` is otherwise unchanged (out of scope for A7, which is specifically about `service-uploads`).
  - `src/contexts/AuthContext.tsx` → calls `supabase.rpc('claim_guest_orders')` (fire-and-forget, errors caught and logged only) once per `SIGNED_IN` event.
  - `.env.example` → removed `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD`.
  - `supabase_schema.sql`, `scripts/migration.sql` → header warning only ("SUPERSEDED - DO NOT RUN", pointing at `supabase/sql/phase-02/`), no other changes.
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` (`npx vitest run`) → 4 files / 43 tests passed (matches the Phase 1 baseline exactly).
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, 0 errors.
  - `npx eslint <changed files>` → 1 error reported in `src/lib/upload.ts:117` (`@typescript-eslint/no-explicit-any` on `catch (err: any)` inside the pre-existing `checkStorageBucketHealth`, which I did not touch). Verified against the base commit (`git show 2f3cace:src/lib/upload.ts`, linted standalone) that this exact error exists at baseline on the same line — lint delta is 0 new errors. No other changed file produced any lint error.
  - `npm run build` → succeeds (`dist/` built; only the pre-existing >500kB chunk-size warning, unrelated to this change). Confirmed via `grep -rl "VITE_ADMIN" dist/` that no admin credential string reaches the built bundle.
  - SQL: not executed against any database (forbidden). Re-read every file top to bottom at least twice; see `notes.md` for the line-by-line self-review. `tests/phase02_checks.sql` is written to run on staging only and is ready for ORCH/owner to execute there.
- Acceptance criteria:
  1. ✅ All 9 SQL files (000-005, README, notes.md, tests/phase02_checks.sql) exist in the contract layout, each idempotent and ending in a commented ROLLBACK section with a note on what it affects.
  2. ✅ `create_order`, `claim_guest_orders`, `create_service_request`, `get_slot_availability`, `is_admin` match the contract's names/parameter names/return shapes/error codes exactly (cross-checked line by line against the contract table; see notes.md's "design choices not pinned down by the contract" section for the few things the contract left open, e.g. `not_authenticated` is listed but unused since both checkout flows explicitly allow guests).
  3. ✅ Every SECURITY DEFINER function (`is_admin`, `create_order`, `claim_guest_orders`, `create_service_request`, `get_slot_availability`) sets `SET search_path = public` and does `REVOKE EXECUTE ... FROM PUBLIC` before the intended `GRANT`.
  4. ✅ `005_rls_lockdown.sql` drops every legacy policy under both naming schemes (verified name-by-name against `supabase_schema.sql` and `scripts/migration.sql`) and installs the contract's matrix; no table gets a public write policy. `orders`/`service_requests` have no INSERT policy at all (RPC-only, by design).
  5. ✅ `tests/phase02_checks.sql` covers every listed scenario (see file list above); runs inside `BEGIN; ... ROLLBACK;`.
  6. ✅ `notes.md` self-review covers FOR UPDATE ordering, jsonb arithmetic, `auth.jwt()`/`auth.uid()` for anon, view security, policy recursion, plus storage scoping and the search_path/extension-function question.
  7. ✅ Admin login: `signInWithPassword` + `rpc('is_admin')`, signs out + "Not an admin account" on false; `VITE_ADMIN_*` removed from `src/` and `.env.example`; no `sessionStorage` use left (grepped repo-wide).
  8. ✅ `AdminDashboard.tsx` guard requires session + `is_admin()`; logout calls `signOut()`; `ADMIN_SESSION_KEY` export removed (nothing else imported it).
  9. ✅ `activityLogger.ts`: `admin_email` from session, no localStorage fallback, `clearAdminActivities` removed along with the Clear Logs button.
  10. ✅ `upload.ts`: `uploadServiceFile`/`getServiceFileUrl` added per spec; `uploadFileToSupabase` keeps working for admin product/event images, now rejects SVG client-side and uses `upsert: false`.
  11. ✅ `AuthContext.tsx` calls `claim_guest_orders()` once per `SIGNED_IN` event, failures ignored.
  12. ✅ No new lint errors (see test results above), tsc clean, `npm test` green, `npm run build` succeeds.
- Unresolved issues / risks:
  - **Not executable here.** Every SQL file was reviewed by re-reading (twice), not by running it — there is no staging project to run `tests/phase02_checks.sql` against. ORCH/the owner should run it on a real staging database before trusting this at the same confidence as tested code. The riskiest single detail is probably the `create_order()` stock/variant_stock arithmetic and the `FOR UPDATE` locking approach (`PERFORM <select-for-update>` then a plain `SELECT` into a temp table, chosen over `CREATE TABLE AS SELECT ... FOR UPDATE` specifically because the latter's validity could not be confirmed without a live database) — see notes.md for the full reasoning.
  - **Apply-order dependency inside `claim_guest_orders()`**: it updates both `orders.user_id` and `service_requests.user_id` in one function body, so it will error with `undefined_column` if `003_service_requests_rpc.sql` hasn't been applied yet when `002`'s function is created/called. This only matters if someone applies out of order; the README states the order explicitly.
  - **`service_slots.capacity` defaults to 2 for every slot** — this is an ORCH/master-doc assumption (§12 Q10), not an owner-confirmed number. Flagged in the contract and repeated in the README's open items; changeable later with a one-line UPDATE that survives re-running `003`.
  - **Pre-existing public `services/*` objects in `product-images`** are not moved by this migration (storage has no server-side cross-bucket move primitive available to a SQL file) — flagged as an owner/ops follow-up in the README.
  - **`000_preflight_readonly.sql` has not been run against live** (forbidden for me to do) — until ORCH/the owner runs it and confirms `orders.user_id` and `db_products.variant_stock` really exist on the live schema, `002`/`003`'s `ADD COLUMN IF NOT EXISTS` assumptions about the base tables (`orders`, `service_requests`, `db_products` already existing) are unverified against live, only against the two schema files in the repo.
  - `src/lib/supabase.ts` is Agent3's file (types only) — I did not add `OrderItem`/RPC-related TS types there; Agent3's checkout/service-booking work will need matching TypeScript types for `create_order`/`create_service_request`'s jsonb payloads and return shapes, which I could not add since that file isn't in my permitted list.
- Dependencies or requests for other agents / ORCH:
  - Agent3: `create_order(p_items, p_customer, p_payment_method, p_idempotency_key, p_expected_total)`, `create_service_request(p_request, p_idempotency_key)`, `get_slot_availability(p_date)`, `claim_guest_orders()`, `is_admin()` are ready to call via `supabase.rpc(...)`, with error codes exactly as the contract's table (read `error.message`, split on the first `:`). `uploadServiceFile(file)`/`getServiceFileUrl(pathOrUrl)` are ready in `src/lib/upload.ts` for `ScheduleAppointment.tsx`. Reviews should read from `product_reviews_public`, not `product_reviews`, since the base table is now admin-only.
  - ORCH/owner: please run `000_preflight_readonly.sql` on live first (per its header and the README), then apply `001`-`005` to a staging project, run `tests/phase02_checks.sql` there, and only then apply to live. The first admin must be granted by hand per the README's bootstrap SQL before `AdminLogin.tsx` can work for anyone.
