# Phase 2 interface contract (ORCH, 2026-11-18)

Agent2 (database, auth, storage) and Agent3 (cart, checkout, booking UI) work in parallel against this contract.
If a signature here is wrong or impossible, **do not invent a different one**. Record it in the handoff as a dependency.

Source of findings: `docs/audit/phase-01-architecture-audit.md` (IDs A1–A8).

## Owner decisions (2026-11-18)
- The payment gateway is excluded. `payment_status` is separate and is always `'pending'` at creation.
- A staging Supabase project will be created by the owner. **Only the owner applies SQL**, first to staging and then to live.
- The server mechanism is Postgres RPC functions (`SECURITY DEFINER`, `SET search_path = public`).
- Stock is decremented **when the order is placed**, atomically inside `create_order`.
- Guests can check out.
  - The order's `user_id` is always taken from `auth.uid()`, never from the client.
  - `claim_guest_orders()` links earlier guest orders and service requests to an account once its email is **confirmed**.
- Existing `order_status` values stay unchanged in Phase 2, so new orders get `'order placed'`. The status machine is Phase 3.

## SQL delivery layout (Agent2)
`supabase/sql/phase-02/` contains files that the owner applies by hand in this order. Each file is idempotent and ends with a commented `-- ROLLBACK` section.

| File | Contents |
|---|---|
| `000_preflight_readonly.sql` | SELECT-only queries that export live tables, columns, policies, buckets, functions and the `orders.user_id` and `variant_stock` presence. The owner runs this on live first and sends the output |
| `001_roles.sql` | `user_roles`, `is_admin()` |
| `002_orders_rpc.sql` | orders columns, `order_items`, `order_number_seq`, `create_order`, `claim_guest_orders` |
| `003_service_requests_rpc.sql` | `service_packages`, `service_addons`, `service_slots`, service_requests columns, `create_service_request`, `get_slot_availability` |
| `004_storage.sql` | private `service-uploads` bucket and policies; `product-images` locked to admin writes; SVG removed |
| `005_rls_lockdown.sql` | drops every open policy (both naming schemes, `supabase_schema.sql` and `scripts/migration.sql`) and creates least-privilege policies plus the `product_reviews_public` view |
| `tests/phase02_checks.sql` | A self-checking script for staging. It runs in one transaction that ends in ROLLBACK, impersonates `anon`, a customer and an admin via `set local role` and `request.jwt.claims`, and RAISEs on any failed expectation |
| `README.md` | Apply order, how to make the first admin, how to verify, rollback order |

## Database objects

### `user_roles` and `is_admin()`
- `user_roles(user_id uuid PK REFERENCES auth.users ON DELETE CASCADE, role text NOT NULL CHECK (role IN ('admin')), granted_at timestamptz DEFAULT now())`
- RLS is on. A user can SELECT only their own row. **No** insert/update/delete policy exists, so roles are granted only through the SQL editor.
- The role is **not** stored in `profiles`, because profiles can be updated by their owner.
- `is_admin() RETURNS boolean`: STABLE, SECURITY DEFINER. Returns `EXISTS(SELECT 1 FROM user_roles WHERE user_id = auth.uid() AND role = 'admin')`. EXECUTE is granted to anon and authenticated.

### orders: new columns
`order_number text UNIQUE`, `payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid','failed','refunded'))`, `idempotency_key uuid UNIQUE`, `subtotal numeric`, `updated_at timestamptz DEFAULT now()`, and `user_id` added if it is missing.
- `items jsonb` is still written as a snapshot, so the existing admin and dashboard screens keep working. Each element: `{product_id, name, brand, image, size, color, variant_key, quantity, price, line_total}`.

### `order_items`
Columns: `id uuid PK, order_id uuid FK orders ON DELETE CASCADE, product_id uuid FK db_products ON DELETE SET NULL, product_name, brand, image, size, color, variant_key text NULL, unit_price numeric NOT NULL, quantity int NOT NULL CHECK (quantity > 0), line_total numeric NOT NULL, backorder boolean DEFAULT false, created_at`.
RLS: SELECT if the parent order is the user's own, or the user is admin. There are no client writes.

### `create_order(p_items jsonb, p_customer jsonb, p_payment_method text, p_idempotency_key uuid, p_expected_total numeric DEFAULT NULL) RETURNS jsonb`
- `p_items` is an array of `{product_id: uuid, variant_key: text|null, size: text|null, color: text|null, quantity: int}`.
- `p_customer` is `{name, email, phone, address}`.
- It returns `{order_id, order_number, total_amount, created: boolean}`. `created` is false when an earlier call with the same idempotency key is being replayed.

The function, in order:
1. If `p_idempotency_key` already exists, return that order (`created=false`).
2. Validate the customer:
   - `name` is 2–100 characters after trimming.
   - `phone` has 10–15 digits once non-digits are stripped.
   - `address` is 10–500 characters.
   - `email` is optional and validated when present. If it is absent and the user is logged in, use `auth.jwt()->>'email'`.
3. `p_payment_method` must be `'cod'` or `'upi'`.
4. Validate the items: 1–50 lines, quantity 1–20 per line, duplicate `(product_id, variant_key)` lines merged.
5. Lock the product rows with `SELECT … FOR UPDATE`, **ordered by id**, and check that each product exists and `is_active = true`.
6. Variant handling:
   - If the product's `variant_stock` is a non-empty object, `variant_key` must be one of its keys and that key's stock must be at least the quantity. Decrement `variant_stock[key]`, and `stock_quantity` by the same amount (never below 0).
   - Otherwise, `stock_quantity` must be at least the quantity, then decrement.
   - Exception: when `stock_status = 'Available on Order'`, the line is accepted as `backorder = true` and no stock is decremented.
7. Recompute `stock_status` only if the current value is one of `'In Stock'`, `'Limited Stock'`, `'Out of Stock'` or matches `'^[0-9]+ left$'`: 0 becomes `'Out of Stock'`, up to 5 becomes `'Limited Stock'`, anything else `'In Stock'`. Any other status (`'Arriving Soon'`, …) is preserved.
8. Prices: `unit_price` is `db_products.price`. The client never sends a price.
9. Compute `subtotal` and `total_amount` (the same value today; there are no delivery charges or discounts yet).
10. If `p_expected_total` is given and differs from the computed total by more than 0.01, raise `price_changed`. Nothing is written.
11. Insert the `orders` row (`order_status = 'order placed'`, `payment_status = 'pending'`, `user_id = auth.uid()`, `order_number = 'PB-' || to_char(now() at time zone 'Asia/Kolkata','YYMMDD') || '-' || lpad(nextval('order_number_seq')::text, 5, '0')`) and the `order_items` rows. Everything happens in one transaction.
12. EXECUTE is granted to anon and authenticated and revoked from PUBLIC.

### Error codes (shared by all RPCs)
Errors are raised as `RAISE EXCEPTION '<code>[:<detail>]' USING ERRCODE = 'P0001'`. The client reads `error.message` and splits on the first `:`. The `detail`, when present, is the product id or slot id.

| Code | Meaning |
|---|---|
| `invalid_customer` | A customer field failed validation. The detail is the field name |
| `invalid_payment_method` | Payment method is not `cod` or `upi` |
| `empty_cart` | No items were sent |
| `too_many_items` | More than 50 lines |
| `invalid_quantity` | A quantity is outside 1–20 |
| `product_unavailable:<id>` | The product does not exist or is not active |
| `variant_required:<id>` | The product has variants but no `variant_key` was sent |
| `invalid_variant:<id>` | The `variant_key` is not one of the product's variants |
| `insufficient_stock:<id>` | Not enough stock |
| `price_changed` | The expected total does not match the server total |
| `invalid_package` | Unknown or inactive service package |
| `invalid_date` | Past date, or a closed day |
| `invalid_slot` | Unknown slot |
| `slot_full:<slot_id>` | The slot is at capacity |
| `invalid_request:<field>` | A service request field failed validation |
| `not_authenticated` | The function needs a logged-in user |

### `claim_guest_orders() RETURNS integer`
- SECURITY DEFINER. It requires `auth.uid()` and `auth.users.email_confirmed_at IS NOT NULL`; otherwise it returns 0.
- It sets `user_id = auth.uid()` on `orders` and `service_requests` rows where `user_id IS NULL` and `lower(customer_email)` equals the user's email.
- It returns the number of rows claimed.

### Service booking
- `service_packages(id text PK, name text, price numeric NOT NULL, is_active bool DEFAULT true)` is seeded from `src/data/services.ts` with `ON CONFLICT (id) DO UPDATE`.
- `service_addons(id text PK, price numeric)` is seeded with `('pickup_delivery',299)` and `('priority',199)`.
- `service_slots(id text PK, start_time time, label text, capacity int NOT NULL DEFAULT 2, is_active bool)` is seeded from `TimeSlotSelector.tsx`, with ids `slot-1…`.
  - **The default capacity of 2 is an ORCH assumption.** It is flagged for the owner (master §12 Q10).
- These three tables are readable by everyone; only admins can write them.
- New `service_requests` columns: `user_id uuid NULL REFERENCES auth.users`, `scheduled_date date`, `idempotency_key uuid UNIQUE`, `reference text UNIQUE`.

#### `create_service_request(p_request jsonb, p_idempotency_key uuid) RETURNS jsonb`
- The input is `{customer_name, customer_email, customer_phone, package_id, date:'YYYY-MM-DD', slot_id, priority_booking:bool, pickup_delivery:bool, bike_brand, bike_model, problem_description, bike_photos: text[] (≤5 storage paths), invoice_path: text|null}`.
- It returns `{id, reference, total_price, created}`. The reference has the form `'SR-'||YYMMDD||'-'||5 digits`.
- Validation:
  - The date must be today or later (Asia/Kolkata) and fall **Monday–Friday**, the same rule as `BookingCalendar.tsx` today.
  - The slot must be active.
  - Capacity counts requests on the same `scheduled_date` and `service_time_slot` whose `status` is not in `('denied','cancelled')`. The function takes `pg_advisory_xact_lock(hashtext(date||slot))` before counting, so two concurrent requests cannot both take the last place.
  - Photo and invoice paths must start with `incoming/`.
- Pricing: `total_price` is the package price plus the add-ons, read from the tables.
- It also writes `service_date` (the ISO text), `service_time_slot` (the slot id), `status = 'received'` and `user_id = auth.uid()`.
- `invoice_url` stores the storage **path**. Legacy rows hold full URLs.

#### `get_slot_availability(p_date date) RETURNS TABLE(slot_id text, label text, remaining int)`
This uses the same counting rule. It is available to anon and authenticated.

## Storage
- **`service-uploads`** is private, with a 10 MB limit and the types `image/jpeg`, `image/png`, `image/webp` and `application/pdf`.
  - anon and authenticated may INSERT only where `name LIKE 'incoming/%'`. There is no UPDATE, so overwrites are impossible.
  - Only admins may SELECT or DELETE.
- **`product-images`** stays public-read. INSERT, UPDATE and DELETE are admin-only. The allowed types become `image/jpeg`, `image/png`, `image/webp` and `image/gif` (SVG and PDF are removed).
- Existing `services/*` objects in `product-images` stay public. Moving them is an owner/ops follow-up, recorded in the README.

## Helpers in `src/lib/upload.ts` (Agent2 writes them, Agent3 calls them)
```ts
/** Uploads to the private service-uploads bucket; returns the storage path "incoming/<uuid>.<ext>". Throws Error on failure (no base64 fallback). */
export async function uploadServiceFile(file: File): Promise<string>;
/** Admin only: returns a 60-minute signed URL for a storage path; returns http(s)/data: URLs unchanged (legacy rows). */
export async function getServiceFileUrl(pathOrUrl: string): Promise<string>;
```
Images are compressed with the existing `compressImageFile`. PDFs keep the `.pdf` extension. The size limit is 10 MB, enforced on the client before upload.

## RLS target matrix (Agent2, `005_rls_lockdown.sql`)
"admin" means `is_admin()`.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| db_products | `is_active` OR admin | admin | admin | admin |
| sales | `is_active` OR admin | admin | admin | admin |
| orders | `user_id = auth.uid()` OR admin | none (RPC only) | admin | admin |
| order_items | via the parent order (as above) | none | none | none |
| enquiries | own email (`lower(email) = lower(auth.jwt()->>'email')`) OR admin | anyone, with check `status IS NULL OR status = 'pending'` | admin | admin |
| product_queries | admin | anyone, with check `admin_reply IS NULL AND (status IS NULL OR status='pending')` | admin | admin |
| product_reviews | admin (the public reads the view) | anyone, with check `rating BETWEEN 1 AND 5 AND admin_reply IS NULL` | admin | admin |
| `product_reviews_public` (view) | everyone. Columns: `id, product_id, product_name, customer_name, rating, review_text, admin_reply, replied_at, created_at` (**no email**) | | | |
| service_requests | `user_id = auth.uid()` OR admin | none (RPC only) | admin | admin |
| community_events | everyone | admin | admin | admin |
| admin_activity_logs | admin | admin, with check `admin_email = auth.jwt()->>'email'` | none | none (append-only) |
| profiles | own OR admin | own | own | none |
| user_roles | own | none | none | none |

## Frontend ownership in Phase 2
| Agent2 | Agent3 |
|---|---|
| `supabase/**`, `src/lib/upload.ts`, `src/lib/activityLogger.ts`, `src/contexts/AuthContext.tsx`, `src/pages/AdminLogin.tsx`, `src/pages/AdminDashboard.tsx`, `src/components/admin/LogsManagement.tsx`, `supabase_schema.sql` (header warning only), `scripts/migration.sql` (header warning only), `.env.example` | `src/contexts/CartContext.tsx`, new `src/lib/cart.ts`, `src/lib/supabase.ts` (types only), `src/components/CartDrawer.tsx`, `src/components/CheckoutModal.tsx`, `src/pages/DBProductPage.tsx`, `src/pages/ProductPage.tsx`, `src/pages/ApparelAccessoryPage.tsx`, `src/pages/UserDashboard.tsx`, `src/pages/ScheduleAppointment.tsx`, `src/components/services/**`, `src/components/admin/OrdersManagement.tsx`, `src/components/admin/ServicesManagement.tsx`, `src/components/ReviewSection.tsx`, new tests in `src/test/`, new `tests/e2e/checkout.e2e.mjs`, an **additive** opt-in RPC mock option in `tests/e2e/lib/harness.mjs` |
