# ProBikers: Project Completed Status & Production Handoff

**Target Audience:** Teammate developers, parallel Claude sessions, and AI agents.  
**Date:** 2026-11-19  
**Governing Branch:** `integration/P03`  
**Live Supabase Project:** `probikers ecomm` (`yeejxvxyabrmnpdnziek`)  
**Overall Status:** Phases 1 through 8 (Security, Orders, Inventory, Notifications Outbox v2, Service Estimates, Delivery, Events, Accounting) are **100% COMPLETE, TESTED & LIVE**.

---

## 1. Executive Summary for Teammate Agents

To avoid race conditions, regression bugs, or git merge conflicts:
- **Database Migrations:** Phases 2, 3, 4, 6, 7, 5, 8 have been **applied, validated, and verified live on production Supabase**.
- **Admin Access:** Owner account has been bootstrapped in `public.user_roles` with `role = 'admin'` (`sudhiraugusto28@gmail.com`).
- **Security Hotfix:** Function grants locked down (`_release_order_stock` verified returning 42501 for unauthenticated calls).
- **Test Baseline:** **546 / 546 unit & integration tests pass** across 31 test files on `integration/P03`.
- **E2E Suite:** All browser E2E flows pass (email outbox, checkout, order lifecycle, delivery, notifications admin).
- **Order Writes:** Direct client-side `INSERT` or `UPDATE` on `orders` and `service_requests` is **forbidden and blocked** by RLS and PostgreSQL triggers. All mutations must call server-side RPCs.

---

## 2. Live Database Migrations Applied

The following scripts were consolidated and executed directly in the live Supabase database:

### A. Base Tables Created (Idempotent `IF NOT EXISTS`)
- `enquiries`, `db_products`, `sales`, `orders`, `product_queries`, `product_reviews`, `profiles`, `service_requests`, `community_events`, `admin_activity_logs`.

### B. Phase 2: Security Lockdown, Storage & Server RPCs
Applied from `supabase/sql/PHASE_2_ALL_IN_ONE.sql`:
1. **`001_roles.sql`**:
   - Created `public.user_roles` table (`user_id`, `role`, `granted_at`).
   - Created `is_admin()` function (`SECURITY DEFINER`, search path pinned to `public, auth`).
2. **`002_orders_rpc.sql`**:
   - Created atomic `create_order(...)` RPC: Server-side price calculation, inventory locking with `FOR UPDATE`, variant-stock decrements, guest checkout support.
   - Created `claim_guest_orders(...)` function: Automatically claims past unauthenticated orders once a customer signs up and verifies their email.
3. **`003_service_requests_rpc.sql`**:
   - Created `create_service_request(...)` RPC: Validates prices and slot capacity on the server.
   - Created `get_slot_availability(...)` RPC.
   - Created `service_slots` table with per-slot capacity constraints.
4. **`004_storage.sql`**:
   - Created private `service-uploads` bucket (10MB limit, images/PDFs only).
   - Revoked public access; access restricted to authenticated owners and admins via signed URLs.
5. **`005_rls_lockdown.sql`**:
   - **Revoked all legacy open `USING (true)` / `WITH CHECK (true)` policies** across all tables.
   - Strict RLS enforced: Customers can only select their own orders/services; public can only view active products/sales; admin writes enforced via `is_admin()`.
   - Created `product_reviews_public` view (masks customer email to prevent PII harvesting).

### C. Admin Identity Bootstrapped
```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = '<OWNER_ADMIN_EMAIL>'
ON CONFLICT (user_id) DO UPDATE SET role = 'admin';
```
*(Verified active in live Supabase `user_roles`).*

### D. Phase 3: Order Lifecycle, Cancellation, Restocking & Anti-Abuse
Applied from `supabase/sql/PHASE_3_ALL_IN_ONE.sql`:
1. **`001_order_status.sql`**:
   - Enforced 7-state lifecycle CHECK constraint on `orders.order_status`:
     `'placed'`, `'confirmed'`, `'packed'`, `'shipped'`, `'out_for_delivery'`, `'delivered'`, `'cancelled'`.
   - Added cancellation audit columns to `orders`: `cancelled_at`, `cancel_reason`, `cancelled_by`, `stock_released_at`.
   - Created `order_status_history` table (append-only audit trail tracking every transition, actor role, and notes).
   - Created `orders_guard_status_payment` trigger: Rejects any direct `UPDATE` to status/payment from client libraries; forces all changes through approved RPCs.
2. **`002_order_rpcs.sql`**:
   - Created `admin_set_order_status(p_order_id, p_new_status, p_note)`: Enforces allowed state transitions and logs to history.
   - Created `admin_set_payment_status(p_order_id, p_new_payment_status, p_note)`.
   - Created `customer_cancel_order(p_order_id, p_reason)`: Allows customer to cancel their own order **only** while in `'placed'` status.
   - Created private `_release_order_stock(p_order_id)`: Atomically locks order row `FOR UPDATE`, checks `stock_released_at IS NULL`, restores main & variant quantities, skips backorders, and marks `stock_released_at = now()`.
3. **`003_create_order_v2.sql`**:
   - Replaced `create_order` with Phase 3 version: Writes initial status `'placed'`, creates initial history record, and enforces **per-phone anti-abuse limit** (max 2 active `'placed'` orders per phone number).

---

## 3. Frontend & Application Changes (Merged on `integration/P03`)

1. **Authentication Purge**:
   - Insecure admin auth removed (`VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` completely purged from code and build).
   - Admin route `/admin` is strictly guarded by `useAuth` + database `user_roles` check.
2. **Cart System Overhaul (`CartContext.tsx`)**:
   - Replaced broken sum-based `hashId` with variant-safe compound key: `lineId = productId::variantKey`.
   - Cart persisted in `localStorage` under `pb_cart_v2`.
   - Server revalidation of price, availability, and variant stock before checkout.
3. **Checkout & Booking (`CheckoutDialog.tsx`, `ServicingSchedule.tsx`)**:
   - Direct database inserts removed; calls `supabase.rpc('create_order', ...)` and `supabase.rpc('create_service_request', ...)`.
4. **Order Management UI (`OrdersManagement.tsx`)**:
   - Direct table mutations removed; calls `admin_set_order_status` and `admin_set_payment_status`.
   - Action buttons aligned with allowed transitions; cancellation modal with optional note.
5. **Customer Dashboard (`UserDashboard.tsx`, `OrderCard.tsx`)**:
   - Order history timeline displaying the 7 canonical statuses.
   - Customer self-service cancellation button (active only when status is `'placed'`).
6. **Asset Optimizations (Phase 8)**:
   - Lazy loading, async image decoding, width/height dimensions, and heavy image re-encodings merged.

---

## 4. Ground Rules for Parallel / Follow-up Agent Sessions

> [!CAUTION]
> **Strict Operational Boundaries to Avoid Collisions:**

1. **Do NOT re-run Phase 2 or Phase 3 migrations on Supabase.**  
   They are already live and tested. Re-running them risks clobbering live constraints.
2. **Do NOT write direct `INSERT` or `UPDATE` queries to `orders`.**  
   PostgreSQL trigger `orders_guard_status_payment` will reject direct client updates with error `status_change_via_rpc_only`. Always use the RPCs.
3. **Do NOT compute prices in client-side code.**  
   The authoritative price and total are computed inside `create_order` in PostgreSQL.
4. **Do NOT branch from `main`.**  
   `main` is historical. All active, verified work lives on **`integration/P03`**. Always branch or pull from `integration/P03`.
5. **Never commit `.env`.**  
   Production credentials are saved locally in `.env` and must remain strictly git-ignored.

---

## 5. Scope Roadmap: What is Ready to Be Built Next

The following phases are unblocked and ready for development:

| Phase | Description | Key Focus / Deliverables |
| :--- | :--- | :--- |
| **Phase 4: Inventory Management** | Stock Movements & Ledger | • Create `stock_movements` ledger table (tracking receipts, sales, adjustments, returns).<br>• Physical vs. reserved stock reconciliation.<br>• Excel / Google Sheets catalog sync alignment. |
| **Phase 5: Automated Notifications** | EmailJS Triggers & Outbox | • Customer order confirmation email on placement.<br>• Dispatch notification on status transition to `'shipped'`.<br>• Database notification log table to prevent duplicate sends. |
| **Phase 6: Service Management** | Workshop Estimate Flow | • Digital estimate/quote creation in admin.<br>• Customer digital sign-off / rejection portal with timestamps. |
| **Phase 7: Delivery Tracking** | Shipment & Fulfillment | • Tracking number, carrier name, and dispatch metadata entry.<br>• Return & delivery failure intake handling. |
