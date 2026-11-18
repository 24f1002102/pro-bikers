# Phase 1: Architecture and System Audit

**Date:** 2026-11-18 · **Commit audited:** `main @ 616f52d` · **Mode:** read-only
**Governing document:** `ProBikers_Master_Project_Context_Revised.md` (§9 Phase 1)
**Status:** awaiting owner approval. No implementation starts until this audit and the Phase 2 plan (§9 below) are approved.

Owner rulings recorded on 2026-11-18:
- `npm ci` is allowed to run the baseline (exception to the Phase 1 no-install rule). It installs from the lockfile only, and `package.json` and the lockfiles were not changed.
- The payment gateway is **excluded**, following the master doc §2.2, which overrides the PDF status report. `payment_status` is still kept separate from `order_status`.

Method: three parallel read-only code reviews (orders/inventory/admin; services/portal/uploads/notifications; security/config/tests),
plus a baseline run and spot checks of the key findings. Nothing touched Supabase or any network service, and no `.env` value was read.
Everything about the **live** database is UNVERIFIED (blocker B1, which needs Supabase dashboard access).

---

## 1. Baseline (executed 2026-11-18)

| Check | Command | Result |
|---|---|---|
| Install | `npm ci` | 610 packages, OK |
| Unit tests | `npx vitest run` | **43 passed / 4 files** |
| Type-check | `npx tsc -p tsconfig.app.json --noEmit` | **0 errors** |
| Lint | `npx eslint .` | 63 errors / 8 warnings. **44 errors in `src/`** (unchanged from the 23 Oct baseline). The other 19 come from the tracked `backups/code-before-publish-switch-2026-11-16/`, which `eslint.config.js` does not ignore |
| Build | `npm run build` | OK. Warning: chunk over 500 kB |

The "43 passing tests" claimed in the PDF is now **verified**. Test coverage, though, is search plus one services data test (§7).

## 2. Architecture as built

- An SPA (React 18/Vite/TS) talks **directly to Supabase PostgREST with the anon key**.
  - There is **no server code**: no Edge Functions, no RPCs, no triggers, no `supabase/` directory and no CI.
  - EmailJS and `wa.me` links run from the browser.
  - Hosting is a Vercel SPA rewrite with no security headers.
- **Two Supabase project refs** appear in `scripts/` (`yeej…` in 16 files, `iceq…` in 2). Which one is live is UNVERIFIED.
- **Schema sources disagree.**
  - `supabase_schema.sql` covers 10 tables. `scripts/migration.sql` covers 6, has a different `order_status` default and lacks `user_id`, `on_sale` and `variant_stock`. `scripts/setup-storage.sql` allows SVG, while the main schema allows PDF.
  - The pending migrations (`orders.user_id`, `profiles`, `variant_stock`, event stats, `admin_activity_logs`) are unconfirmed live, and the code still carries the `42703` retry for the missing `user_id`.
- **Admin has no database identity.**
  - Every "admin" call runs as `anon`.
  - There is no `role`, `is_admin` or admin table anywhere.

## 3. P0 findings (must fix before any release)

| # | Finding | Evidence |
|---|---|---|
| A1 | Admin login compares input against `VITE_ADMIN_EMAIL/PASSWORD`, which are compiled into the bundle. The gate is a `sessionStorage` flag | `AdminLogin.tsx:7-8,33-34`; `AdminDashboard.tsx:63`; `activityLogger.ts:12` |
| A2 | `FOR ALL USING(true)` on 9 tables, and public SELECT/INSERT/UPDATE/DELETE on the `product-images` bucket. Anyone with the public key can read every customer's name, phone and address, and edit prices, stock, orders, reviews and logs | `supabase_schema.sql:22,54,76,100,123,146,200,225,269,243-252` |
| A3 | Order prices come from the browser. When a cart item has no price (ApparelAccessoryPage passes none, and the static lists are empty), it is ordered at **₹0** | `CheckoutModal.tsx:20-24,41-44`; `data/bikes.ts:719`; `data/products.ts:25` |
| A4 | Stock is deducted **after** the order is inserted, by reading and then writing each item. The writes are not atomic, errors are ignored and `variant_stock` is never reduced. It also overwrites statuses such as "Arriving Soon" | `CheckoutModal.tsx:111-128` |
| A5 | `.env` with credentials is in git history | commits `1228531`, `976d305` |
| A6 | **The cart ID is a hash that sums the UUID's character codes.** All UUIDs share the same length and character set, so the sums land in a narrow band of a few hundred values. With a catalogue of 150+ products, collisions are near-certain: two different products then merge into one cart line with the wrong price and name. Orders also store only this hash, so **an order cannot be traced back to a product** | `DBProductPage.tsx:19-20`; `ProductPage.tsx:30-31`; `CartContext.tsx:34`; `CheckoutModal.tsx:73-84` |
| A7 | Customer bike photos and **purchase invoices** go to the public bucket under guessable names, with `upsert:true` and public UPDATE/DELETE. When an upload fails, the file is stored as base64 in the publicly readable row | `ScheduleAppointment.tsx:106,113`; `upload.ts:138-186` |
| A8 | `product_reviews` returns `select("*")`, including `customer_email`, to every visitor | `ReviewSection.tsx:71-74` |

## 4. P1 findings

**Cart and checkout**
- Size and colour variants of the same product merge into one cart line because matching uses `id` only (`CartContext.tsx:34-36`). The order then records the wrong variant.
- The cart lives in memory only. Prices are never re-checked, and unpublished or sold-out items in the cart can still be ordered. `ApparelAccessoryPage` has no stock check.
- Duplicate-submit protection is only a disabled button, with no idempotency key. The `user_id` retry can silently create an order with no owner (`CheckoutModal.tsx:102-106`).

**Orders**
- Order status is a free `<select>` that allows any jump, including backwards (`OrdersManagement.tsx:198-207`).
- There is no cancellation and no restock.
- These are all missing: `payment_status`, an order number, `updated_at`, dispatch fields and status history.

**Inventory**
- `stock_status` is free text that can disagree with `stock_quantity`.
- There is no SKU column, no movement ledger and no system of record (an open business decision).

**Service booking**
- `total_price` (including the ₹299 and ₹199 add-ons) is computed and trusted on the client (`ScheduleAppointment.tsx:80-83,128`).
- Bookings are not linked to `user_id`, only to editable free-text email.
- There is no slot availability or conflict check: every slot is hardcoded `available:true` (`TimeSlotSelector.tsx:19-25`), and nothing prevents duplicate bookings.
- Customers cannot cancel or reschedule.
- `EstimateApproval` is never rendered, nothing about estimates is persisted and there are no estimate columns. "awaiting-approval" is a status with no mechanism behind it.

**Customer portal**
- Data isolation is enforced only by client-side filters.
- Service requests and enquiries match by **email**, so anyone who books with another person's email makes the record appear in that person's dashboard (`UserDashboard.tsx:77,87`).
- Customers cannot update their profile anywhere.

**Community**
- Event sign-up is not persisted, and there is no participants table.
- Three hardcoded placeholder events are always shown (`useCommunityEvents.ts:4-46,76`).
- Events in `localStorage` override database rows.
- The admin "Event created" message appears even when the database write failed (`EventsManagement.tsx:115-146`).

**Notifications**
- No order or service notification exists at all.
- `sendAdminNotification` is never called, so the store learns of nothing either.
- There are only four EmailJS sends: the contact form, the cart enquiry, a query reply and a review reply.
- Two different WhatsApp numbers are in use: `919876543210` and `919884057575`.

**Activity logs**
- Every entry shows one shared email address taken from the bundle.
- They fall back to one browser's `localStorage`, and anyone can forge or delete them.

**Platform**
- No security headers or CSP.
- The SVG MIME type is allowed on a public bucket (stored-XSS risk).
- 18 tracked files hard-code the anon JWT. It is not a service-role key, but under the current RLS it gives full write access.

**Tests**
- There are no tests for the cart, checkout, totals, stock, admin auth, booking, order lifecycle or data isolation.
- The e2e harness refuses writes and models only `db_products`, so it **cannot test RLS or Postgres logic**.

## 5. P2 findings

- `service_date` is saved as a locale-formatted string. `service_time_slot` stores `"slot-1"` instead of the time.
- The customer tracker's progress bar goes negative for `denied` (`ServiceStatusTracker.tsx:50,66`).
- Admin preview opens untrusted URLs through `document.write` (`ServicesManagement.tsx:84-87`), which is an injection vector.
- The Sales admin search interpolates raw text into `.or(...)` (`SalesManagement.tsx:74`).
- Forms have no rate limiting or captcha, and review ratings are not validated.
- Dead routes: `/product/{component,apparel,accessory}/:id` always redirect, and Hot Deals, New Arrivals, Summer Sale and the Header mega-menu are built from empty static lists. The rendered effect is UNVERIFIED.
- The "pending orders" count leaves out orders with a NULL status (`AdminDashboard.tsx:76`).
- Repository hygiene: `backups/`, xlsx and mp4 files, product JSON backups, `scratch/test-db.js` and `*.tsbuildinfo` are tracked. The Lovable OG tags are still in `index.html`.
- A Supabase dashboard link is hardcoded into the bundle (`ProductsManagement.tsx:655`).

## 6. Data access map (input for the RLS design)

| Table / bucket | Visitor | Customer | Admin UI |
|---|---|---|---|
| db_products | select (is_active) | select; **update stock at checkout** | full CRUD, sale fields |
| sales | select | | count only. **No writer in `src`** |
| orders | insert (guest) | insert; select own (`user_id`) | select all, update status |
| enquiries | insert | insert; select by email | count |
| service_requests | insert | select by email | select, update status |
| product_reviews | select, insert | | update reply |
| product_queries | insert | | select, update reply |
| community_events | select | | select, insert, delete |
| admin_activity_logs | | | insert, select, delete |
| profiles | | upsert own; select `full_name` | |
| storage `product-images` | upload `services/` (photos, invoices) | same | upload `products/`, `events/` |

## 7. Tests today

- `src/test/`: 1 placeholder test, 8 search-scoring tests, 31 catalogue search tests and 3 service-package data tests.
- `tests/e2e/`: search and filters, and unpublished-product visibility. These run against a read-only fake `db_products`.

## 8. Process and document state

- The orchestration system is set up but has not been used: all task and handoff files say "none".
- `orch-review.md` SETUP-001 and README D2 cite `75e9375` with 11 uncommitted files, which is stale. HEAD is `616f52d` and the tree is clean apart from the two new context files.
- D1 (phases) can be closed using master doc §9.
- The severity labels "P0/P1" collide with the phase IDs "P01–P10". This report uses **A-numbers** for findings and **Phase N** for phases.
- **Staging (D4) blocks everything from Phase 2 onwards.** RLS and order logic cannot be verified by the existing harness and must not be tested against live data.

---

## 9. Proposed Phase 2 plan: Cart, Checkout and Authentication (plus the P0 lockdown)

Master §9 Phase 2 promises "secure admin authorization" and "server-side checkout validation". Neither can be achieved without the RLS lockdown, so it is included here.

### Deliverables
1. **Admin identity**
   - Admins use Supabase Auth.
   - Roles live in a new `user_roles` table that customers cannot write. They must **not** go in `profiles`: the existing "update own profile" policy would let any user give themselves the admin role.
   - Add an `is_admin()` SECURITY DEFINER helper.
   - Remove `VITE_ADMIN_*` from `AdminLogin.tsx` and `activityLogger.ts`. Logs record the real `auth.uid()`.
2. **Least-privilege RLS** on all 10 tables and the bucket, following the §6 map:
   - Visitors read only published products, reviews (without email), events and sales.
   - Visitors can insert enquiries, queries, reviews and service requests.
   - Customers read only their own orders and service requests, by `user_id`.
   - Admins have full access through `is_admin()`.
   - Logs can be inserted only by admins and are not deletable.
   - Service uploads move to a **private** `service-uploads` bucket. SVG is removed from the allowed types.
3. **`create_order` RPC** (SECURITY DEFINER, one transaction):
   - Validates products, variants and quantities.
   - Uses database prices and computes the total on the server.
   - Locks the product rows (`FOR UPDATE`) and reduces `stock_quantity` and `variant_stock` atomically.
   - Stores `order_items` snapshots (product UUID, name, variant, unit price, quantity, line total).
   - Sets `order_status='placed'` and `payment_status='pending'`.
   - Uses an idempotency key and returns the order number.
   - The browser loses all direct order-insert and stock-write rights.
4. **Cart fix**
   - Key the cart by product UUID plus variant, and delete `hashId`.
   - Persist the cart in `localStorage` with a version number.
   - Re-check prices and stock against the database when the cart opens and before checkout.
   - Show price changes and items that became unavailable.
5. **Service booking hardening** (the same P0 class, so it is pulled forward):
   - `create_service_request` RPC: computes the price on the server from a package table, links `user_id` and checks slot capacity.
   - The current slot model is kept for now.
6. **Tests**
   - Unit tests for the cart reducer and price and validation helpers.
   - A SQL test script for the RLS and RPC rules (anonymous, customer and admin, including attempts to manipulate prices or quantities).
   - An e2e checkout test using a write-capable mock of the RPC.

All schema work is delivered as **reviewed, idempotent SQL files with a rollback section**. Only the owner applies them (CLAUDE.md §5).

### Decisions needed before Phase 2 starts
1. **Staging (D4):** create a free Supabase staging project so the SQL can be applied and tested before it touches live. *Recommended.* Without it, nothing in Phase 2 can be verified end-to-end.
2. **Server mechanism (D5):** Postgres RPC functions. *Recommended:* atomic, no extra infrastructure, no new dependency. The alternative is Edge Functions.
3. **Stock timing (master §12 Q4):** decrement stock when the order is placed. *Recommended:* it prevents overselling, and cancellation releases the stock in Phase 3. The alternative is to decrement when the admin confirms the order.
4. **Guest checkout:** keep it, with the RPC accepting `user_id` as null. Or require login.
5. **Live database access (B1):** an export of the live policies and columns from the Supabase dashboard, or someone who can run a provided read-only SQL query. The migrations must target the real live schema.
6. **Credential rotation (A5):** the owner rotates the Supabase anon key and the EmailJS keys after Phase 2 is deployed. Rotating earlier does not help while the RLS is open.

### Phases 3–10 (outline, each needs its own approval)
| Phase | Scope |
|---|---|
| 3 Orders | Status machine (mapped from the current values), `order_status_history`, idempotent cancel with restock, admin UI, order number |
| 4 Inventory | `stock_movements` ledger, manual adjustments, reservations, returns, SKU column, system-of-record decision |
| 5 Notifications | `notification_outbox` and logs, order and service emails. WhatsApp only if the provider is approved |
| 6 Service | Estimates table, customer approve/reject with timestamp and actor, status history, cancel/reschedule, fix date and slot storage |
| 7 Delivery | Delivery method, courier/AWB/dispatch date, failed delivery and returns. Manual entry first |
| 8 Integrations | Zoho/Sheets evaluation, asset audit and optimisation (with image rights), clean up dead routes and static lists, security headers and CSP |
| 9 QA and security | Full regression, access-control tests, manipulation tests, lint to zero |
| 10 Readiness | Staging deploy, monitoring, backups and restore drill, rollback runbook, final report |
