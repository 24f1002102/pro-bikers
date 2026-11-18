# Phase 3 interface contract: Order management (ORCH, 2026-11-18)

Agent2 (SQL) and Agent3 (UI) build against this contract in parallel. Agent4 repairs the stale e2e suites (F-01).
If something here is wrong or impossible, **record it in your handoff; do not invent a different interface.**

Base: `integration/P02` (Phase 2 merged and owner-approved; Phase 2 SQL verified in PGlite, 17/17 checks).

## Owner decisions (2026-11-18)
- **Statuses (7):** `placed → confirmed → packed → shipped → out_for_delivery → delivered`, plus `cancelled`.
  Failed delivery and returns are Phase 7.
- **Cancellation:** a logged-in customer may cancel **their own** order only while it is `placed`.
  Admin may cancel while the order is `placed`, `confirmed` or `packed`. Guests cancel by contacting the store, and admin does it.
- **Stock is released exactly once** on cancellation.
- **Abuse limit:** a phone number may have at most **2** orders in status `placed`. A third `create_order` call raises `too_many_open_orders`.
- **SQL is tested in PGlite** (`src/test/sql/supabaseDb.ts`). Every Phase 3 SQL file must be exercised by `src/test/sql/phase03.test.ts`.

## Status model
| From | Allowed next (admin) | Customer may |
|---|---|---|
| `placed` | `confirmed`, `cancelled` | cancel |
| `confirmed` | `packed`, `cancelled` | none |
| `packed` | `shipped`, `out_for_delivery`, `cancelled` | none |
| `shipped` | `out_for_delivery`, `delivered` | none |
| `out_for_delivery` | `delivered` | none |
| `delivered` | none (terminal; returns are Phase 7) | none |
| `cancelled` | none (terminal) | none |

Legacy value mapping, applied once by the migration:
- `'order placed'`, `'to_be_delivered'` and NULL become `placed`;
- `'ready for dispatch'` becomes `packed`;
- `'out for delivery'` becomes `out_for_delivery`;
- `'delivered'` stays `delivered`.

Payment status (unchanged values from Phase 2): `pending → paid | failed`; `failed → paid`; `paid → refunded`. Admin only.
For COD, admin marks the order `paid` when the cash is collected.

## SQL layout (Agent2): `supabase/sql/phase-03/`
Each file is idempotent, has a commented ROLLBACK section and states the data it affects, like Phase 2. Apply order: 001 → 002 → 003.

| File | Contents |
|---|---|
| `001_order_status.sql` | Legacy status mapping (UPDATE); `order_status` DEFAULT `'placed'`; CHECK constraint `orders_order_status_check` over the 7 values, added **NOT VALID** and then `VALIDATE`d (if VALIDATE would fail because of unknown legacy values, the file must still apply: map known values, then `RAISE NOTICE` the count of unknown ones and leave the constraint NOT VALID). New columns: `cancelled_at timestamptz`, `cancel_reason text`, `cancelled_by uuid`, `stock_released_at timestamptz`. New table `order_status_history`. Backfill one history row per existing order. Guard trigger. |
| `002_order_rpcs.sql` | `_release_order_stock` (internal), `admin_set_order_status`, `customer_cancel_order`, `admin_set_payment_status` |
| `003_create_order_v2.sql` | `CREATE OR REPLACE create_order`, with the **same signature and return shape** as Phase 2. Changes: writes `order_status = 'placed'`, writes an initial history row (`actor_role 'customer'` or `'guest'`), and enforces the per-phone limit under `pg_advisory_xact_lock(hashtext('order-phone:' \|\| v_phone))` |
| `README.md` | Apply order, effect on the live site (see "Rollout" below), smoke tests, rollback |

### `order_status_history`
Columns: `id uuid PK default gen_random_uuid()`, `order_id uuid NOT NULL FK orders ON DELETE CASCADE`, `kind text NOT NULL CHECK (kind IN ('status','payment'))`, `from_value text NULL`, `to_value text NOT NULL`, `actor_role text NOT NULL CHECK (actor_role IN ('admin','customer','guest','system'))`, `actor_id uuid NULL`, `note text NULL`, `created_at timestamptz NOT NULL default now()`, and an index on `(order_id, created_at)`.
- RLS: SELECT if the parent order's `user_id = auth.uid()`, or `is_admin()`. There are **no** client INSERT, UPDATE or DELETE policies.
- Backfill: `(kind 'status', from NULL, to <current status>, actor 'system', note 'backfill: phase 3 migration')`. Use `WHERE NOT EXISTS` so the backfill is idempotent.

### Guard trigger
`orders_guard_status_payment` is a BEFORE UPDATE trigger on `orders`. It raises `status_change_via_rpc_only` when `order_status` or `payment_status` changes, unless `current_setting('probikers.allow_order_change', true) = 'on'`. The RPCs set that value with `set_config(..., true)`, which is transaction-local. This also stops an admin's direct PostgREST UPDATE from skipping the state machine. `create_order`'s INSERT is not affected.

### `admin_set_order_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb`
- Returns `{order_id, previous_status, order_status}`.
- Requires `is_admin()`, otherwise raises `not_authorized`.
- Locks the order with `FOR UPDATE`. If it is missing, raises `order_not_found`.
- `p_new_status` must be one of the 7 values, otherwise `invalid_status`.
- The transition must be allowed by the table above, otherwise `invalid_transition:<from>-><to>`.
- When the new status is `cancelled`, it sets `cancelled_at`, `cancel_reason = p_note` and `cancelled_by = auth.uid()`, then calls `_release_order_stock`.
- It sets `updated_at` and writes a history row (`kind 'status'`, `actor 'admin'`, `actor_id auth.uid()`, `note p_note`).

### `customer_cancel_order(p_order_id uuid, p_reason text DEFAULT NULL) RETURNS jsonb`
- Returns `{order_id, order_status}`.
- `auth.uid()` must be set, otherwise `not_authenticated`.
- The order must belong to `auth.uid()`. If it doesn't, raise `order_not_found`; never reveal that the order exists.
- The status must be `placed`, otherwise `cannot_cancel:<status>`.
- It then does the same cancel work as the admin path, with actor `'customer'`.

### `_release_order_stock(p_order_id uuid) RETURNS void`
- Internal. EXECUTE is revoked from PUBLIC, anon and authenticated.
- **Exactly once:** if `stock_released_at IS NOT NULL`, return without doing anything.
- For each `order_items` row where `product_id IS NOT NULL AND backorder = false`, it locks the products **ordered by id** and adds the quantity back:
  - to `variant_stock[variant_key]` when the key exists;
  - to `stock_quantity` in every case.
- It recomputes `stock_status` with Phase 2's managed-status rule. `'Arriving Soon'` and similar values are preserved.
- It sets `stock_released_at = now()`.
- Legacy orders without `order_items` release nothing, but still get `stock_released_at` set.

### `admin_set_payment_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb`
- Returns `{order_id, previous_payment_status, payment_status}`.
- Requires admin.
- Transitions follow the table above, otherwise `invalid_payment_transition:<from>-><to>`.
- Writes a history row with `kind 'payment'`.

### New error codes (in addition to Phase 2's)
`not_authorized`, `order_not_found`, `invalid_status`, `invalid_transition:<from>-><to>`, `cannot_cancel:<status>`,
`invalid_payment_transition:<from>-><to>`, `too_many_open_orders`, `status_change_via_rpc_only`.

### Rollout (the README must say this)
The deployed frontend still writes `order_status` with a direct UPDATE (OrdersManagement, Phase 2 code), and it uses the old status names. Once 001 is applied, the guard trigger rejects those writes, and the old UI no longer recognises the new values. So:
1. back up;
2. deploy the Phase 3 frontend;
3. **immediately** apply 001 → 002 → 003.
Until 003 is applied, create_order still writes `'order placed'`. The CHECK constraint rejects that, so **001 and 003 must be applied in the same sitting.** Better still, 001 can map and add the constraint only after 003's function exists. Agent2 chooses a safe order and documents it, and the PGlite tests must cover that order.

## Frontend (Agent3)
- **`src/lib/orderStatus.ts`** (pure, unit-tested in `src/test/orderStatus.test.ts`):
  - `ORDER_STATUSES` and `ORDER_STATUS_LABELS` (customer-friendly);
  - `normalizeOrderStatus(raw)`, applying the legacy mapping so old rows display correctly before and after migration;
  - `allowedAdminTransitions(status)`;
  - `canCustomerCancel(status)`;
  - `PAYMENT_TRANSITIONS`;
  - `statusProgress(status)`, the step index for a timeline (cancelled is handled separately).
- **`OrdersManagement.tsx`:**
  - replace the free `<select>` with buttons for the allowed next statuses only, calling `rpc('admin_set_order_status')`;
  - cancelling asks for a reason in a dialog;
  - add payment actions through `rpc('admin_set_payment_status')`;
  - show a per-order history timeline read from `order_status_history`;
  - filter tabs for the 7 statuses plus "Active" (everything not delivered or cancelled);
  - show RPC errors through `parseRpcError`;
  - make no direct `.update()` calls on `orders`.
- **`UserDashboard.tsx`:**
  - a progress timeline using `statusProgress`;
  - a "Cancel order" button when `canCustomerCancel`, with a confirm dialog and an optional reason, calling `rpc('customer_cancel_order')`;
  - a cancelled state showing the reason.
- **`AdminDashboard.tsx`:** the "pending orders" count becomes orders in `placed`, `confirmed`, `packed`, `shipped` or `out_for_delivery`. This also fixes the NULL bug.
- **`src/lib/cart.ts` `parseRpcError`:** add the new codes, including `too_many_open_orders`: "You already have 2 orders awaiting confirmation for this phone number. Please wait for us to confirm them, or contact the store."
- **`src/lib/supabase.ts`:** update the `Order` status union, add the cancel fields and an `OrderStatusHistory` type.
- **e2e `tests/e2e/order-lifecycle.e2e.mjs`:**
  - a customer dashboard with a mocked signed-in session (seed supabase-js's `sb-e2e-fake-auth-token` localStorage entry with a far-future `expires_at`) and mocked `orders` and `order_status_history` GETs;
  - "Cancel order" is visible only for `placed`, and the cancel RPC body is correct;
  - checked at 390px and 1440px.
  - If you can't mock the session reliably, record precisely why and cover the logic with component-level unit tests instead.

## File ownership in Phase 3
| Agent2 | Agent3 | Agent4 |
|---|---|---|
| `supabase/sql/phase-03/**`, `src/test/sql/phase03.test.ts` (may import from `supabaseDb.ts` but **not** edit it, except by appending new exported helpers at the end of the file if needed) | `src/lib/orderStatus.ts`, `src/test/orderStatus.test.ts`, `src/lib/cart.ts`, `src/test/cart.test.ts`, `src/components/admin/OrdersManagement.tsx`, `src/pages/UserDashboard.tsx`, `src/pages/AdminDashboard.tsx`, `src/lib/supabase.ts` (types only), `tests/e2e/order-lifecycle.e2e.mjs`, `tests/e2e/lib/harness.mjs` (**only** a new opt-in `restHandlers` option inside `openPage`'s request handler) | `tests/e2e/search-and-filters.e2e.mjs`, `tests/e2e/unpublished-visibility.e2e.mjs`, `tests/e2e/lib/harness.mjs` (**not** `openPage`'s request handler; helpers such as `queryProducts` and `settle` only), `docs/testing/**` |

## e2e rules (all agents)
- No `.env` exists. Run every e2e with `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:<your port>`.
- Ports: Agent3 uses 8131 and Agent4 uses 8141. Never use 8080. `ensureServer` reuses whatever is already listening.
- Run e2e in the **foreground** with `timeout 300`. If one crashes, kill the vite process it started before you retry.
