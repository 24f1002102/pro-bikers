# P01-A2-T01: Supabase, data-access and auth audit

- Author: Agent2 (Backend/Supabase/Database). Date: 2026-11-18. Base commit: 616f52d. Branch: `agent2/P01-A2-T01-supabase-audit`.
- Method: static read of the repository only. No connection to the live Supabase project, no script executed, no `.env` read. `.env.example` was read for variable names only.
- Labels: **Verified** = seen in code in this repo. **Suspected** = inferred; cannot be confirmed without the live-schema export in section 6 (decision S4).
- Key limitation: the repository SQL files are reference only. What is actually enforced live is unknown (section 6). "Repo policy" below means the policy the repository SQL would create.

---

## 1. Data-access matrix: `src/`

Principal legend: **anon** = anonymous visitor; **user** = logged-in Supabase Auth customer; **admin** = the browser-side admin gate (sessionStorage flag, see section 5). "Repo policy" is what `supabase_schema.sql` (S) grants; `scripts/migration.sql` (M) is noted where it differs. For every table below except `profiles` the repo policy is `FOR ALL USING (true) WITH CHECK (true)` for all roles (M: four separate open policies), i.e. anon can select, insert, update and delete everything. `profiles` is own-row only. Storage is covered in section 4.

| Table / bucket | Operation | Caller (file:line) | Principal the UI intends | Repo policy actually enforces |
|---|---|---|---|---|
| `db_products` | select (active only) | `home/FeaturedGear.tsx:29`, `pages/Shop.tsx:131`, `pages/CategoryListingPage.tsx:392`, `pages/BrandGallery.tsx:58`, `pages/DBProductPage.tsx:92,106`, `pages/ProductPage.tsx:52`, `pages/SalesPage.tsx:52` | anon | anon, all rows incl. `is_active=false` (the `is_active` filter is client-side only) |
| `db_products` | select (all, incl. unpublished) | `admin/ProductsManagement.tsx:318`, `admin/SalesManagement.tsx:43,70`, `pages/AdminDashboard.tsx:74` (count) | admin | anon |
| `db_products` | insert | `admin/ProductsManagement.tsx:493` | admin | anon |
| `db_products` | update | `admin/ProductsManagement.tsx:486`, `admin/SalesManagement.tsx:121,151` (sets `on_sale`) | admin | anon |
| `db_products` | select + update (stock) | `CheckoutModal.tsx:114-126` (read then write `stock_quantity` / `stock_status`) | should be server-side logic (today: customer browser) | anon, any value |
| `db_products` | delete | `admin/ProductsManagement.tsx:515` | admin | anon |
| `sales` | select (active) | `AnnouncementBar.tsx:24`, `Header.tsx:111`, `home/DynamicSaleBanner.tsx:16`, `pages/SalesPage.tsx:57` | anon | anon |
| `sales` | select count | `AdminDashboard.tsx:75` | admin | anon |
| `sales` | insert/update/delete | no caller found in `src/` (the Sales admin section edits `db_products.on_sale`, not `sales` rows) | admin (none today) | anon |
| `orders` | insert | `CheckoutModal.tsx:99` (retry without `user_id` at :104 on error 42703) | anon or user | anon, any column values incl. `user_id`, `total_amount`, `order_status` |
| `orders` | select by `user_id` | `pages/UserDashboard.tsx:79` | user (own orders) | anon select of ALL orders; `.eq("user_id")` is a client filter only |
| `orders` | select all | `admin/OrdersManagement.tsx:22` | admin | anon |
| `orders` | select count | `AdminDashboard.tsx:76` | admin | anon |
| `orders` | update `order_status` | `admin/OrdersManagement.tsx:32` | admin | anon |
| `enquiries` | insert | `pages/Contact.tsx:35` (anon form), `CartDrawer.tsx:38` (UI requires login, `CartDrawer.tsx:26-30`) | anon / user | anon |
| `enquiries` | select by email | `pages/UserDashboard.tsx:74` | user (own) | anon select all (client filter only) |
| `product_queries` | insert | `ProductQueryForm.tsx:25` | anon | anon |
| `product_queries` | select / update (reply) | `admin/QueriesManagement.tsx:25,41` | admin | anon |
| `product_queries` | select count | `AdminDashboard.tsx:77` | admin | anon |
| `product_reviews` | select by product | `ReviewSection.tsx:70` | anon | anon (full `select("*")`, includes `customer_email`) |
| `product_reviews` | insert | `ReviewSection.tsx:86` | anon (no login, no purchase check) | anon, unmoderated; rating unconstrained in S (M has CHECK 1..5) |
| `product_reviews` | select / update (admin reply) | `admin/ReviewsManagement.tsx:29,46` | admin | anon |
| `service_requests` | insert | `pages/ScheduleAppointment.tsx:137` | anon or user | anon |
| `service_requests` | select by `customer_email` | `pages/UserDashboard.tsx:84` | user (own) | anon select all (client filter) |
| `service_requests` | select / update status | `admin/ServicesManagement.tsx:53,96` | admin | anon |
| `service_requests` | select count | `AdminDashboard.tsx:78` | admin | anon |
| `community_events` | select | `hooks/useCommunityEvents.ts:65` | anon | anon |
| `community_events` | insert | `admin/EventsManagement.tsx:100` | admin | anon |
| `community_events` | delete | `admin/EventsManagement.tsx:166` | admin | anon |
| `profiles` | upsert `{id,email}` | `contexts/AuthContext.tsx:25` (on session load :34 and SIGNED_IN :44) | user (own row) | own row only (INSERT `auth.uid()=id`, UPDATE `auth.uid()=id`). Silently fails if table or policies are missing (`.catch(console.error)`) |
| `profiles` | select own | `services/ServiceRequestForm.tsx:51` | user | own row only |
| `admin_activity_logs` | insert | `lib/activityLogger.ts:21` (falls back to localStorage on error) | admin | anon |
| `admin_activity_logs` | select all | `lib/activityLogger.ts:52` | admin | anon |
| `admin_activity_logs` | delete all | `lib/activityLogger.ts:76` (`clearAdminActivities`) | admin | anon: anyone can erase the audit trail |
| Storage `product-images` | upload (`upsert:true`) + `getPublicUrl` | `lib/upload.ts:155,173`; called from `ProductsManagement.tsx:339` (admin), `EventsManagement.tsx:64` (admin), `ScheduleAppointment.tsx:106,113` (anon/user: service photos and invoice) | admin for products/events; anon/user for services | anon insert/update/delete (`setup-storage.sql`, S section 10) |
| Storage (list buckets) | `listBuckets` | `lib/upload.ts:103` (health check used by `ProductsManagement.tsx`) | admin | Suspected: the anon key usually cannot list buckets, so the health check may report "not found" even when the bucket exists |
| Auth | `signUp`, `signInWithPassword` | `pages/Auth.tsx:29,36` | anon | Supabase Auth; email-confirmation setting unknown (Suspected: on) |
| Auth | `getSession`, `onAuthStateChange`, `signOut` | `contexts/AuthContext.tsx:30,40,53` | user | n/a |
| RPC | none | no `.rpc(` call exists anywhere in `src/` | | |

Observations:
- Verified: the admin screens use the same anon client and anon key as the public site (`lib/supabase.ts:3-6`), so "admin" and "anonymous" are the same database principal. Every restriction listed as "intended" is enforced only in the browser.
- Verified: `sales` rows are read by 4 components but never written by `src/` code; the "Sales" admin section edits `db_products.on_sale`. How `sales` rows are created (probably the SQL editor) is Suspected.
- Verified: `uploadFileToSupabase` falls back to a base64 `data:` URL when the upload fails (`lib/upload.ts:166-185`), so large base64 strings can be stored in `banner_image`, `images`, `bike_photos` and `invoice_url`.

## 2. Data-access matrix: `scripts/` and `existing products backup/`

The principal for every database call below is the **anon key**, which is also the key shipped to the browser, so a write only succeeds if live policies allow anon writes (Verified for repo SQL, Suspected for live). No `service_role` key is used by any script (it is only mentioned as an alternative in comments at `seed-accessories.mjs:10,1144` and `seed-helmets.mjs:12`). I did not run any script.

Credential key (variable names only): "hardcoded anon" = a JWT literal committed in the script (value not reproduced here); "env anon" = `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` read from `.env`. Project A = the project the app uses; project B = an older project ref also hardcoded.

| Script | Target / operation | Writes live data? | Credential |
|---|---|---|---|
| `seed-accessories.mjs` | POST `/rest/v1/db_products` (~:1119) | YES | hardcoded anon (A) |
| `seed-apparel-accessories.mjs` | POST `db_products` (:2004) | YES | hardcoded anon (A) |
| `seed-bartape-grips.mjs` | POST `db_products` (:1086) | YES | hardcoded anon (A) |
| `seed-helmets.mjs` | POST `db_products` (:1937) | YES | hardcoded anon (A) |
| `seed-scraped-bikes.mjs` | POST `db_products` (:182) | YES | hardcoded anon (A) |
| `seed-bikes.mjs` | POST `/rest/v1/bikes` (:98) | YES, older project B, table `bikes` exists in no repo SQL | hardcoded anon (B) |
| `update-accessory-images.mjs` | PATCH `db_products?id=eq.` (:13) | YES | hardcoded anon (A) |
| `cleanup-duplicates.mjs` | DELETE `db_products?id=eq.` (:31-37) | YES, destructive | hardcoded anon (A) |
| `add-kb30833.mjs` | select + insert `db_products` through supabase-js (:91,106); dry-run by default, `--apply` writes | YES with `--apply` | env anon |
| `migrate-to-supabase.mjs` | select probes; `storage.createBucket("product-images")` (:93) | YES (creates bucket) | hardcoded anon (A); also a `sb_publishable_` key literal at :13 |
| `setup-storage-bucket.mjs` | `listBuckets`; uploads a test file then removes it in `product-images` (:44-58) | YES (temporary object write and delete) | hardcoded anon (A) |
| `create-table.mjs` | POST `/rest/v1/rpc/exec_sql` and `/pg/query` attempts (:44-53) | attempts DDL; expected to fail with anon | hardcoded anon (B) |
| `create-tables-rest.mjs` | POST `/rest/v1/rpc/` (:215), attempts to create tables | attempts DDL; expected to fail | hardcoded anon (A) |
| `admin-create-products.mjs` | Puppeteer drives the admin UI at `TEST_BASE_URL` (default localhost:8080); `--live` creates products through the real UI, so it writes to whichever Supabase that dev server points at | YES in `--live` | admin-gate creds `PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD`, else `VITE_ADMIN_EMAIL` / `VITE_ADMIN_PASSWORD` from `.env`; DB access is then through the app's anon key |
| `admin-add-images.mjs` | same Puppeteer approach, adds images (storage upload + product update) | YES | same as above |
| `add-admin-activity-logs-table.mjs` | GET `admin_activity_logs?limit=0` existence probe, prints SQL | read-only | hardcoded anon (A) |
| `add-event-stats-columns.mjs` | GET `community_events?select=event_count,...` probe, prints SQL | read-only | hardcoded anon (A) |
| `add-user-columns.mjs` | GET `orders?select=user_id` probe, prints SQL | read-only | hardcoded anon (A) |
| `add-variant-stock-column.mjs` | GET `db_products?select=variant_stock` probe, prints SQL | read-only | hardcoded anon (A) |
| `research-accessory-images.mjs` | GET `db_products?type=in.(accessory,apparel)` (:87) plus web fetches | read-only on DB | hardcoded anon (A) |
| `verify-onboarded-products.mjs` | GET `db_products` (:31-32) | read-only | env anon (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`) |
| `existing products backup/export-products.mjs` | GET `/rest/v1/...` export (:24-29) | read-only | env anon |
| `build-creation-plan`, `build-image-plan`, `build-image-source-list`, `build-onboarding-report`, `build-onboarding-results`, `build-publication-report`, `check-customer-view`, `harvest-image-candidates`, `make-publish-batch`, `parse-excel`, `preview-kb30833`, `reconcile-catalogue`, `scrape-bikes`, `scrape-bikes-v2` | local file processing and/or third-party site fetches; `preview-kb30833.mjs:57-66` only forwards Supabase GETs | no DB write | none for Supabase |
| `scripts/migration.sql`, `scripts/setup-storage.sql` | SQL for the SQL editor (not run by tooling) | n/a | n/a |

Findings from this section:
- Verified: two distinct Supabase project refs are hardcoded (project A in most scripts; project B in `seed-bikes.mjs` and `create-table.mjs`). Project B may still be live and exposed (Suspected).
- Verified: anon JWTs for both projects are committed in script files. The anon key is public by design (it ships in the bundle); the risk is that these scripts rely on, and demonstrate, anon being able to write and delete the catalogue.
- The scripts only work if live RLS allows anon INSERT/UPDATE/DELETE on `db_products` and storage, so their existence is circumstantial evidence that live policies are permissive (Suspected for live).

## 3. Schema drift

Sources: TS types in `src/lib/supabase.ts` (T), `supabase_schema.sql` (S, 271 lines, 11 sections), `scripts/migration.sql` (M, 205 lines, 5 tables), `scripts/setup-storage.sql` (ST), code usage.

| Item | T | S | M | Code usage | Drift / note |
|---|---|---|---|---|---|
| `db_products.variant_stock` (jsonb) | yes (:36) | yes (:44) | **missing** | write `ProductsManagement.tsx:482`; read `DBProductPage.tsx:127-156` | M never creates it; `add-variant-stock-column.mjs` only probes it. No fallback: if live lacks it, admin product save fails. Checkout ignores it (`CheckoutModal.tsx:114-126`). Live state Suspected |
| `db_products.on_sale` | yes (:35) | yes (:46) | **missing** | `ProductsManagement.tsx:481`, `SalesManagement.tsx:46,124,154`, `DbProductCard.tsx:104` | Not in M and not in ARCHITECTURE's pending list. If live lacks it, product save and the Sales admin break |
| `db_products.is_active` | yes | yes (default true) | yes | filters in 8 public pages; toggle `ProductsManagement.tsx:805`; badge :1310 | Client-side filter only; the open policy returns unpublished rows to anon |
| `db_products.stock_status`, `type` | string union | text | text | `CheckoutModal.tsx:119-125` writes status strings | No CHECK constraints |
| `orders.user_id` | yes (:72) | yes (:84) | **missing** | write `CheckoutModal.tsx:98`; read `UserDashboard.tsx:79`; fallback on 42703 at `CheckoutModal.tsx:102-105` | ARCHITECTURE pending migration #1. Code tolerates absence, but the order is then invisible in "My Orders" |
| `orders.order_status` | union of 5 (:80) | default `'order placed'` | default `'to_be_delivered'` | admin UI uses `order placed / ready for dispatch / out for delivery / delivered` and still handles legacy `to_be_delivered` (`OrdersManagement.tsx`) | Defaults differ between S and M; ARCHITECTURE says `to_be_delivered | delivered`. No CHECK. Docs stale |
| `orders.items` | `OrderItem` (`id:number`, `price?`) | jsonb | jsonb | `CheckoutModal.tsx:70-83` | `dbProductId` is not stored in order lines, so an order cannot be tied reliably to a `db_products` row afterwards |
| `profiles` | `Profile` | yes (section 7) | **missing** | `AuthContext.tsx:25`, `ServiceRequestForm.tsx:51` | ARCHITECTURE pending migration #2. Errors swallowed. `full_name` is read but never written by any code path (Verified), so the service-form prefill is empty |
| `admin_activity_logs` | no TS type (`AdminActivityLog` in `activityLogger.ts:3-9`) | yes (section 11) | **missing** | `activityLogger.ts` insert, select, delete | Not in ARCHITECTURE pending list; only referenced by `add-admin-activity-logs-table.mjs`. Absence is silent (localStorage fallback) |
| `community_events` stats `event_count`, `date_range`, `location`, `reward` | optional (:139-142) | yes | **missing** (table itself absent from M) | `EventsManagement.tsx:92-93,109-110`; `eventHelpers.tsx:37-38`; `UpcomingRides.tsx` | Added later (`add-event-stats-columns.mjs` is a probe). If live lacks the columns, admin event insert fails while reads still work (`select("*")`). Default events plus localStorage merge in `useCommunityEvents.ts:60-100` mask an empty or broken table |
| `service_requests` | yes | yes (section 8) | **missing** | many | `service_date` is `text` holding `toLocaleDateString()` output (`ScheduleAppointment.tsx:127`): locale dependent, not queryable. `status` has no CHECK. `bike_photos` / `invoice_url` may hold base64 |
| `sales` | `Sale` | yes | yes | read only | consistent |
| `product_reviews.rating` | number | no CHECK | CHECK 1..5 | | S and M differ; live unknown |
| `product_reviews` / `product_queries` `product_id` | string | `text` | `text` | | `db_products.id` is uuid; no FK; static-catalogue ids are numeric |
| `enquiries` | `Enquiry` | yes | yes | writes only | No admin screen reads `enquiries` (no `from("enquiries")` in `src/components/admin/`), so contact and cart enquiries have no admin UI in this repo |
| `bikes` (project B) | none | none | none | `scripts/seed-bikes.mjs:98` | Orphan table, schema untracked |
| Storage MIME list | n/a | jpeg, png, webp, gif, jpg, **pdf** | n/a | ST: jpeg, png, webp, gif, jpg, **avif, svg+xml** (no pdf) | If ST ran last, PDF invoice upload (`ScheduleAppointment.tsx:113`) is rejected server-side and the client silently stores a base64 `data:` URL in `invoice_url` (Suspected). Public svg is a stored-XSS vector (Suspected) |
| Policy scripts | n/a | single `FOR ALL` policy | four separate open policies | | Equivalent open access, but inconsistent; neither is applied by tooling |

"Pending migrations" in ARCHITECTURE.md (lines 477-506) and whether code references them:
1. `orders.user_id`: referenced at `CheckoutModal.tsx:98,102-105` and `UserDashboard.tsx:79`.
2. `profiles` table and 3 policies: referenced at `AuthContext.tsx:25` and `ServiceRequestForm.tsx:51`.

Required by code but absent from both M and the ARCHITECTURE list: `db_products.variant_stock`, `db_products.on_sale`, `admin_activity_logs`, `service_requests`, `community_events` and its 4 stat columns. ARCHITECTURE's RLS statements ("admin full access", "user reads own orders by user_id", lines 282 and 299) do not match the repo SQL, which has no per-user or admin policies.

## 4. RLS and storage policies

### 4.1 Policies in the repo and their risk

| Table / bucket | Repo policy (S) | M variant | Risk |
|---|---|---|---|
| `enquiries` | `FOR ALL USING(true) WITH CHECK(true)` | 4 open policies | **P0**: all names, emails and messages readable, editable and deletable by anyone |
| `db_products` | same | 4 open | **P0**: anon can change prices and stock, insert or delete products; unpublished items readable |
| `sales` | same | 4 open | **P1**: anon can create or alter site-wide banners (defacement) |
| `orders` | same | 4 open | **P0**: customer PII (name, phone, address, email) readable by anyone; anyone can alter `total_amount`, change status, delete orders, or insert orders carrying another user's `user_id` |
| `product_queries` | same | 4 open | **P1**: customer emails readable; anyone can write `admin_reply` and impersonate the shop |
| `product_reviews` | same | 4 open | **P1**: emails exposed; anyone can edit or delete reviews and forge `admin_reply` |
| `profiles` | own-row SELECT / INSERT / UPDATE (`auth.uid() = id`) | absent | **P2**: sound pattern. Gaps: no admin read, no trigger to create the row, user may store any `email` / `full_name` text |
| `service_requests` | `FOR ALL USING(true)` | absent | **P0**: customer name, phone, email, bike photos and invoices readable and editable by anyone |
| `community_events` | same | absent | **P1**: anyone can add or delete events |
| `admin_activity_logs` | same | absent | **P1**: audit trail forgeable and erasable by anyone |
| storage `product-images` | public bucket; public SELECT plus **public INSERT, UPDATE, DELETE** (S section 10; ST section 3); 10 MB limit; MIME list differs between S and ST | | **P0**: anyone can upload, overwrite (client uses `upsert:true`) or delete every product image; customer service photos and invoices share this public bucket and are reachable by URL |
| other buckets | none in repo | | Suspected: unknown |

Also absent from the repo: GRANT/REVOKE, views, triggers, functions, and CHECK constraints on status, price and stock columns.

### 4.2 Draft least-privilege TARGET policy (prose, no SQL)

Principals: **anon** (public), **customer** (authenticated, non-admin), **admin** (a role verifiable by the database, per decision S3), **server function** (SECURITY DEFINER RPC or Edge Function; never the browser).

- `db_products`: anon and customer may select only rows with `is_active = true`. Admin may select all rows and insert, update and delete. Nobody else writes. Stock is decremented only inside the server-side order function.
- `sales`: anon and customer select rows where `is_active` is true and the date window is valid. Admin selects all, inserts, updates, deletes.
- `orders`: anon has no select, update or delete. Order creation does not use direct INSERT: a server function validates items against `db_products`, computes the total, decrements stock atomically and inserts. A customer may select only their own orders (`user_id = auth.uid()`). Admin may select all and update `order_status` only. Delete: admin only, or never (prefer a cancelled status).
- `enquiries`: anon and customer may insert only (length limits, rate limiting at the edge); no anon select. Customer reads own rows only once the table gains a `user_id` (matching by email is spoofable). Admin selects, updates status, deletes.
- `product_queries`: anon and customer insert only. A customer reads only their own queries (needs `user_id`). The public reads nothing unless the shop publishes answered questions (then expose only `product_id`, `query_message`, `admin_reply` for rows flagged public). Admin selects, updates reply fields, deletes.
- `product_reviews`: anon and customer select only approved reviews through a column set that excludes `customer_email` (needs an approval column and a view). Insert by customers (ideally verified purchasers) with rating 1 to 5 and rate limiting; new rows default to pending. No customer update or delete. Admin selects all, approves, replies, deletes.
- `profiles`: keep own-row select, insert and update; `id` immutable; no role or privilege data stored here; no anon access. Prefer creating the row from a trigger on `auth.users`. Admin read only if needed.
- `service_requests`: anon and customer insert only, with `status` forced to `received` and price validated server-side. A customer selects only their own rows (needs `user_id`). Admin selects all, updates `status` and admin fields, deletes.
- `community_events`: anon and customer select; admin inserts, updates, deletes.
- `admin_activity_logs`: no anon or customer access. Admin select only. Insert from a server function or an admin-role policy with the actor taken from the verified token, not client input. Update and delete: nobody (append-only); retention by the owner via SQL.
- Storage `product-images` (public-read catalogue and event banners): anyone reads; only admin inserts, updates, deletes; restrict path prefixes (`products/`, `events/`), MIME (jpeg, png, webp, avif; drop svg) and size.
- Storage for customer uploads (service photos and invoices): a separate private bucket; anon and customers may insert only under a constrained prefix with MIME and size limits; read by the uploader (signed URL) and admin only. Stop storing base64 fallbacks in DB columns.
- General: no `FOR ALL` policies; one policy per command; `TO` roles stated explicitly; RLS enabled and verified on every table; revoke default table privileges from `anon` where not needed.

## 5. Auth review

### 5.1 Customer auth (`AuthContext`, `Auth.tsx`)
- Verified: Supabase Auth email and password. `Auth.tsx:29` calls `signUp` with no `full_name` or metadata; `Auth.tsx:36` calls `signInWithPassword`.
- Verified: `AuthContext.tsx:24-26` upserts `profiles {id, email}` from the browser on session restore (:34) and on `SIGNED_IN` (:44). If `profiles` or its policies are missing the error is only logged. The email is overwritten on every sign-in; no code writes `full_name`. A trigger on `auth.users` is more robust.
- Verified: `UserDashboard` isolates data by client-side filters (`UserDashboard.tsx:74-87`); privacy depends on RLS that the repo does not define (section 4). Lookups for enquiries and service requests match by email string, which is spoofable.
- Verified: `CheckoutModal.tsx:98` attaches `user_id` from the session but nothing server-side checks it equals `auth.uid()`.
- Suspected: no password-reset or email-change flow and no MFA (none seen in code).

### 5.2 Admin gate (`AdminLogin.tsx`, `AdminDashboard.tsx`)
- **Verified, P0**: `AdminLogin.tsx:7-8` reads `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` and `AdminLogin.tsx:33` compares the typed values to them in the browser. Vite inlines every `VITE_*` variable into the public bundle, so the admin email and password are readable by anyone who loads the site. ARCHITECTURE.md ("Admin auth is env-var based") records this as a design decision.
- **Verified, P0**: success only sets `sessionStorage["prh_admin_session"] = "true"` (`AdminLogin.tsx:34`, key at :10). `AdminDashboard.tsx:65-70` checks that flag only to decide whether to render. Anyone can set the flag from the console and open `/admin/dashboard` without the password. Even a perfect UI gate protects nothing, because the database accepts the same writes from anon.
- Verified: no Supabase session is created for admin; every admin request carries the anon token, so no RLS policy can tell admin from visitor. This is the root cause of the open-policy design.
- Verified: `activityLogger.ts:12` logs the constant `VITE_ADMIN_EMAIL` (with a hardcoded fallback address) as actor, so the log does not identify a person.
- Verified: the Puppeteer admin scripts read the same credentials from `.env` (`admin-create-products.mjs:30-37`, `admin-add-images.mjs:29`), which keeps them in operational use.
- Credentials were previously committed to Git history (CLAUDE.md section 3); rotation is owner/orchestrator work. I did not read any `.env` or history.

### 5.3 `VITE_*` variables compiled into the browser bundle (names only)
| Variable | Used in | Sensitivity |
|---|---|---|
| `VITE_ADMIN_EMAIL` | `AdminLogin.tsx:7`, `activityLogger.ts:12` | secret-class, must not be a `VITE_` variable |
| `VITE_ADMIN_PASSWORD` | `AdminLogin.tsx:8` | secret, must not be a `VITE_` variable |
| `VITE_SUPABASE_URL` | `supabase.ts:3` | public by design |
| `VITE_SUPABASE_ANON_KEY` | `supabase.ts:4` | public by design, but its power equals the RLS policies; with the current policies it is effectively a full-access key |
| `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_PUBLIC_KEY`, `VITE_EMAILJS_TEMPLATE_ID_CUSTOMER`, `VITE_EMAILJS_TEMPLATE_ID_REPLY` | `emailjs.ts` | public by EmailJS design; abusable for spam unless EmailJS domain and rate limits are set (Suspected) |
| `VITE_EMAILJS_TEMPLATE_ID_ADMIN` | `emailjs.ts:12` | used in code, **missing from `.env.example`** (Verified) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | only `scripts/verify-onboarded-products.mjs:9` | alias of anon; not in `.env.example` |

### 5.4 Decision S3: admin role model
| Option | How it works | Pros | Cons |
|---|---|---|---|
| A. Supabase Auth user with role in `app_metadata`, checked in RLS via the JWT claim | Admin signs in with `signInWithPassword`; policies test `auth.jwt() -> 'app_metadata' ->> 'role'`; `app_metadata` can only be set server-side, so users cannot self-promote | No extra table or join; works in table policies, storage policies and Edge Functions; uses the Auth already integrated | Role changes apply only after the token refreshes (up to about an hour) unless the session is refreshed; setting the claim needs a service-role call or dashboard step (owner action); little built-in tooling to list or audit admins; the claim must never be read from `user_metadata` (user-editable) |
| B. `admin_users` table plus an `is_admin()` SECURITY DEFINER function used in policies | Policies call `is_admin()`; rows managed by SQL | Immediate grant and revoke; supports several roles (admin, staff, read-only) and audit columns; easy to list | One extra lookup per check (negligible at this scale); function and table need careful RLS and `search_path` hardening; one more table to migrate; first admin bootstrapped by SQL editor (owner action) |
| C. Hybrid: `admin_users` as source of truth plus an Auth hook that copies the role into the JWT | Role is both fast to check and table-managed | Immediate, auditable, cheap checks | Most moving parts (hook function and Auth config); overkill for one shop today |
| D. Hardcode admin UUIDs or emails in policies | Policy compares `auth.uid()` to a literal | Simplest to write | Every change needs a SQL deployment; poor for staff turnover; not recommended |
| E. Keep the env-var gate | Current behaviour | None | Rejected: P0 (section 5.2) |

Recommendation for ORCH/owner to decide: A or B. For a small shop that applies SQL by hand, B gives immediate revocation and a clear audit trail; A is lighter if the owner is happy to set `app_metadata` once. Either way: the admin UI signs in through Supabase Auth, RLS (not the UI) is the enforcement point, `VITE_ADMIN_*` is removed and the old password rotated.

### 5.5 Decision S5: server-side order and stock logic
| Option | Pros | Cons |
|---|---|---|
| A. Postgres RPC or SECURITY DEFINER function `place_order(...)` called with `supabase.rpc` | One atomic transaction: validate items against `db_products`, compute the total from DB prices, check and decrement `stock_quantity` and `variant_stock` with row locks, insert the order, return its id; no new infrastructure; direct anon INSERT/UPDATE on `orders` and stock can then be revoked; fits the "reviewed SQL file, owner applies" workflow | Logic lives in plpgsql (harder to test locally; no staging project exists); needs strict `search_path`, input validation and `GRANT EXECUTE`; cannot call third parties (EmailJS, payment) directly; weaker rate limiting; an anon-callable RPC needs abuse protection |
| B. Supabase Edge Function (Deno) using the service role | Full TypeScript, can call EmailJS or payment APIs, central rate limiting and CAPTCHA, secrets in server env | New deploy surface and tooling (Supabase CLI, secrets, CORS) not present today; cold starts; the DB work should still be one transaction (best done by calling an RPC); a service-role key becomes a new risk; deployment is an owner/orchestrator action |
| C. Vercel serverless function (`/api/...`) | Same platform as the frontend (`vercel.json` exists); Node/TypeScript; secrets in Vercel | Another vendor boundary holding the Supabase service-role key; two deploy pipelines; the live Vercel environment is **[Pending Verification]**; no `/api` directory exists; atomicity again needs an RPC |
| D. Hybrid: RPC for the atomic order and stock step, optionally fronted later by an Edge Function for rate limit, CAPTCHA and email | Atomic core enforced by the DB; edge layer is incremental | Two layers to maintain if the edge layer is added |

Recommendation for ORCH/owner to decide: A as the foundation, optionally D later. It removes the P0 of browser-computed totals and non-atomic stock (`CheckoutModal.tsx:99-128`) with the least new infrastructure and lets direct anon writes on `orders` and `db_products` be revoked. The RPC must handle `variant_stock` (currently ignored), out-of-stock rejection and quantity above stock. Static-catalogue items (`src/data/bikes.ts`, no `dbProductId`) cannot be validated server-side and need a decision (migrate into `db_products` or treat as enquiry-only). Payment verification is out of scope (CLAUDE.md section 6).

## 6. What only an owner-provided read-only export can confirm (decision S4)

Needed because live policies, columns, applied migrations, Auth settings and the status of project B are unknown. The owner runs these read-only statements in the Supabase SQL editor and shares the output (no secrets in the output). Only items 9 and 10 return counts of data; none returns row contents.

1. RLS flag per table:
```
select schemaname, tablename, rowsecurity from pg_tables where schemaname in ('public','storage') order by 1,2;
```
2. All policies (shows whether the open anon policies are live and which of S / M / ST ran):
```
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','storage') order by schemaname, tablename, policyname;
```
3. Columns and types (confirms `variant_stock`, `on_sale`, `orders.user_id`, event stat columns, `profiles`, defaults):
```
select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema='public' order by table_name, ordinal_position;
```
4. Tables and views that exist (confirms `profiles`, `admin_activity_logs`, `service_requests`, `community_events`, and unknown tables such as `bikes`):
```
select table_schema, table_name, table_type from information_schema.tables where table_schema not in ('pg_catalog','information_schema') order by 1,2;
```
5. Constraints (CHECK, FK, unique):
```
select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition from pg_constraint where connamespace = 'public'::regnamespace order by 1,2;
```
6. Table privileges granted to anon and authenticated:
```
select table_schema, table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','public') order by table_name, grantee, privilege_type;
```
7. Functions and triggers that may already exist (for example `exec_sql`, `is_admin`, a new-user trigger):
```
select n.nspname, p.proname, p.prosecdef as security_definer, pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname not in ('pg_catalog','information_schema','extensions','graphql','graphql_public','pgsodium','realtime','vault','pgbouncer','storage','auth') order by 1,2;
select event_object_table, trigger_name, action_timing, event_manipulation, action_statement from information_schema.triggers where trigger_schema in ('public','auth') order by 1,2;
```
8. Storage buckets (public flag, size and MIME limits; settles the S versus ST MIME conflict):
```
select id, name, public, file_size_limit, allowed_mime_types, created_at from storage.buckets order by id;
```
9. Row counts (sizing only). If a table does not exist the statement errors; run per table in that case, which is itself the answer:
```
select 'db_products' t, count(*) from public.db_products union all select 'orders', count(*) from public.orders union all select 'service_requests', count(*) from public.service_requests union all select 'enquiries', count(*) from public.enquiries union all select 'product_reviews', count(*) from public.product_reviews union all select 'product_queries', count(*) from public.product_queries union all select 'community_events', count(*) from public.community_events union all select 'admin_activity_logs', count(*) from public.admin_activity_logs union all select 'profiles', count(*) from public.profiles;
```
10. Base64 media stored in text columns (counts only):
```
select count(*) filter (where invoice_url like 'data:%') as base64_invoices, count(*) filter (where exists (select 1 from unnest(bike_photos) x where x like 'data:%')) as base64_photos from public.service_requests;
select count(*) as base64_product_images from public.db_products where exists (select 1 from unnest(images) x where x like 'data:%');
```
11. Auth configuration (dashboard screens, not SQL; owner reports the settings): email confirmation required (yes/no), sign-ups enabled, minimum password length, the number and emails (not passwords) of users in Authentication, SMTP provider, redirect URL allow-list, and whether the second project (project B) is still active.
12. Backups: Database > Backups (plan, point-in-time recovery on or off, last backup time) and the object count of `product-images`.
13. Migration history (errors harmlessly if no tooling was used, which also answers the question):
```
select * from supabase_migrations.schema_migrations;
```
14. Realtime and API exposure:
```
select * from pg_publication_tables where pubname = 'supabase_realtime';
```
   plus the list of exposed schemas under Settings > API.

What this resolves: whether anon can write today; whether `variant_stock`, `on_sale`, `user_id` and the event columns exist; whether `profiles` and `admin_activity_logs` exist; which MIME list is live; whether unknown tables or RPCs exist; whether the role model can be introduced without conflicting objects.

## 7. Findings, ranked

| # | Sev | Status | Finding | Evidence | Proposed follow-up |
|---|---|---|---|---|---|
| F1 | P0 | Verified (repo); live Suspected | Repo RLS grants public `FOR ALL USING(true) WITH CHECK(true)` on 8 tables; anon can read, change and delete everything, including customer PII in `orders`, `service_requests`, `enquiries`, `product_queries`, `product_reviews` | `supabase_schema.sql:22,54,76,100,123,146,200,225,269`; `scripts/migration.sql:16-200` | A2-T02: least-privilege RLS SQL file (section 4.2) with rollback; owner applies after the section 6 export |
| F2 | P0 | Verified | Admin credentials are `VITE_*` variables compared in the browser and compiled into the bundle; the admin "session" is a sessionStorage flag settable from the console | `AdminLogin.tsx:7-8,33-34`; `AdminDashboard.tsx:65-70`; ARCHITECTURE "Admin auth is env-var based" | Decision S3; A2-T03 admin role SQL; A1 Supabase-Auth admin login; owner rotates the exposed credentials |
| F3 | P0 | Verified (repo); live Suspected | Storage bucket `product-images` is public and allows anon insert, update and delete; customer service photos and invoices are stored in it | `supabase_schema.sql:241-254`; `scripts/setup-storage.sql:240-257`; `lib/upload.ts:155`; `ScheduleAppointment.tsx:106,113` | A2-T02: admin-only writes on the catalogue bucket, private bucket for customer uploads; A1/A3 adjust upload UI |
| F4 | P0 | Verified | Order total and stock are computed in the browser: the client sends `total_amount` and prices; stock decrement is a non-atomic read-then-write per item that ignores `variant_stock` and errors and is not reversed on failure | `CheckoutModal.tsx:70-83,99,111-128` | Decision S5; A2-T04 `place_order` RPC (SQL file only); A3 rewires checkout after approval |
| F5 | P0 | Verified (code); live Suspected | Any visitor can read all customer PII in `orders`; `UserDashboard` isolation is a client filter only | `UserDashboard.tsx:74-87`; `supabase_schema.sql:100` | Covered by F1; add per-user select and `user_id` columns |
| F6 | P1 | Verified | Schema drift: M lacks `variant_stock`, `on_sale`, `orders.user_id`, `profiles`, `service_requests`, `community_events`, `admin_activity_logs`; ARCHITECTURE's pending list covers 2 of them. Code for `variant_stock`, `on_sale` and event stats has no fallback, so a missing live column breaks admin saves | `scripts/migration.sql`; `ProductsManagement.tsx:481-482`; `EventsManagement.tsx:109-110` | A2-T02: one idempotent consolidated schema file built from the verified live export; mark `migration.sql` and ARCHITECTURE as stale |
| F7 | P1 | Verified | `admin_activity_logs` is readable, writable and deletable by anyone; actor is a constant; a missing table silently falls back to localStorage | `activityLogger.ts:12,21,52,76,93-109` | A2-T02 (append-only, admin-only); A3 uses a verified actor |
| F8 | P1 | Verified | `is_active` publish/unpublish is enforced only by client filters; unpublished products are returned to anon | `FeaturedGear.tsx:29`, `DBProductPage.tsx:96`, others; open policy | A2-T02 policy on `is_active`; depends on S3 |
| F9 | P1 | Verified | Customer emails are publicly selectable in `product_reviews` (`select("*")`) and `product_queries`; reviews are unmoderated; anyone can forge `admin_reply` | `ReviewSection.tsx:70-73`; `supabase_schema.sql:123,146` | A2-T02 (view without email, approval column); A3 moderation workflow |
| F10 | P1 | Verified | Customer lookups of enquiries and service requests match on an email string (spoofable), not a user id | `UserDashboard.tsx:74-77,84-87` | A2: add `user_id` to `enquiries`, `service_requests`, `product_queries` in the SQL file; A3 updates inserts |
| F11 | P1 | Verified | Scripts carry committed anon JWTs for two Supabase projects and perform anon writes and deletes on the live catalogue (`cleanup-duplicates.mjs` deletes); one targets an orphan `bikes` table in an older project | section 2 | ORCH: freeze or archive write scripts (do not run); owner: confirm status of project B and rotate/disable; A4: add a secret-scan check |
| F12 | P1 | Verified drift; live Suspected | MIME conflict: S allows PDF (invoices), ST allows avif and svg but not PDF; invoices may silently fall back to base64 in a DB column; public svg is an XSS vector | `supabase_schema.sql:237`; `setup-storage.sql:220`; `upload.ts:166-185` | A2: one canonical bucket definition; A1/A3 remove the base64 fallback once the bucket is fixed |
| F13 | P1 | Verified | `service_requests.service_date` is locale-formatted text; no CHECK on `status`; `total_price` computed client-side | `ScheduleAppointment.tsx:127-130`; `supabase_schema.sql:182` | A2: typed date column and server-side price validation; A3 |
| F14 | P2 | Verified | Profile creation happens only in the browser; no `full_name` writer; no DB trigger; email overwritten on each SIGNED_IN | `AuthContext.tsx:24-26,34,44` | A2: trigger-based profile creation; A1: profile edit UI |
| F15 | P2 | Verified | No CHECK constraints on `order_status`, service `status`, `type`, `stock_status`, non-negative price or stock; status vocabulary differs across code, S, M and docs | `supabase_schema.sql:92,192`; `migration.sql:115`; `OrdersManagement.tsx` | A2-T02 constraints; correct ARCHITECTURE |
| F16 | P2 | Verified | `product_id` in reviews and queries is `text` with no FK to `db_products.id` (uuid); static-catalogue ids are numeric; `dbProductId` is not stored in order lines | `supabase_schema.sql:108,131`; `supabase.ts:52-61`; `CheckoutModal.tsx:70-83` | A2/A3: decide catalogue unification and store `product_id` in order lines |
| F17 | P2 | Suspected | `listBuckets` with the anon key usually returns nothing, so `checkStorageBucketHealth` may mislead admins | `upload.ts:103-117` | A1/A2: replace with an upload probe or remove after admin auth |
| F18 | P2 | Verified | `VITE_EMAILJS_TEMPLATE_ID_ADMIN` is used in code but missing from `.env.example`; `VITE_SUPABASE_PUBLISHABLE_KEY` is used only by a script | `emailjs.ts:12`; `.env.example` | A4/ORCH: update the example file |
| F19 | P2 | Verified | `sales` rows have no write path in `src/`; `enquiries` have no admin reader | grep of `src/` | A3: confirm the intended workflow |
| F20 | P2 | Verified | Community events merge hard-coded defaults and localStorage with DB rows, which masks missing-table or missing-column errors and allows stale data | `useCommunityEvents.ts:60-100` | A1/A3 |
| F21 | P2 | Verified | No migration tooling, no staging project, no record of applied migrations; ARCHITECTURE's RLS descriptions do not match the repo SQL | `ARCHITECTURE.md:282,299,477-506` | ORCH decision on tooling; A4 corrects docs |

F1 to F5 are one cluster; a real admin identity (F2) is the prerequisite for most of F1, F3, F7 and F8.

### Suggested follow-up order (for ORCH)
1. Owner runs the section 6 export (decision S4); Agent2 re-confirms F1, F6 and F12 against it.
2. Owner decisions S3 (admin model) and S5 (order-logic mechanism).
3. A2-T02: consolidated idempotent schema, least-privilege RLS and storage policies as a reviewed SQL file (section 4.2) with rollback; not applied by the agent.
4. A2-T03: admin-role SQL, plus A1: Supabase-Auth admin login; owner rotates the old admin credentials and removes `VITE_ADMIN_*`.
5. A2-T04: `place_order` RPC SQL file; A3: checkout and stock rewire after approval; A4: e2e on the fake-Supabase harness.
6. A4: secret-scan check for JWT literals in `scripts/`; ORCH policy to freeze the write scripts.

## 8. Limitations
- Live schema, policies, applied migrations, Auth settings, backups and project B status are unverified; nothing was connected to or run.
- Verified findings describe repo code and SQL; live exposure is Suspected until section 6 is answered.
- Not reviewed: the `tests/e2e/` fake-Supabase harness, `src/data/*` static-catalogue logic beyond what is cited, EmailJS template security.
