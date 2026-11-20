# Phases 4, 6 and 7 contract: inventory, service management, delivery (ORCH, 2026-11-18)

These three phases run **in parallel**, one vertical slice (SQL, UI and tests) per agent, all on top of `integration/P03`.
Phase 5 (notifications) follows them and hooks into the history tables created here.
If something here is wrong or impossible, **record it in your handoff; do not invent a different interface.**

## Owner decisions (2026-11-18)
- **Inventory:** the admin panel plus a stock ledger is the source of truth. Zoho Books gets a one-way push of finished sales later (Phase 8).
- **Service:** customers can cancel or reschedule online until **24 hours before** the slot start (Asia/Kolkata). After that, they call the store. Capacity is 2 per slot.
- **Delivery:** all three methods are supported, chosen per order: `courier`, `store_delivery` and `pickup`. Customers choose `delivery` or `pickup` at checkout. Dispatch details are entered by admin manually.
- **Email:** server-side (Resend via Edge Function and an outbox) in Phase 5. Not part of this contract.

## Shared rules (all three agents)
- SQL goes in `supabase/sql/phase-0N/`. Files are idempotent, each has a commented ROLLBACK section and states the data it affects, and each directory has a `README.md` with the rollout. The rollout is always "deploy the frontend, then immediately apply all of this phase's files as **one script**".
- Every SECURITY DEFINER function uses `SET search_path = public`, and REVOKEs PUBLIC before granting. Errors use the `RAISE EXCEPTION '<code>[:<detail>]' USING ERRCODE = 'P0001'` style.
- Every SQL file is exercised in PGlite: `src/test/sql/phase0N.test.ts` applies `PHASE_02`, then Phase 3 001+002+003, then your files, then **applies everything again** to prove idempotency. Use `createSupabaseDb` from `src/test/sql/supabaseDb.ts`, which you may append to but never edit.
- Do not edit another phase's SQL directory, and do not `CREATE OR REPLACE` a function owned by another phase (ownership is listed below).
- `src/lib/supabase.ts`: add your types in **your own section** at the end of the file, under a comment `// ---- Phase N types ----`. Do not edit existing types. ORCH resolves any merge conflicts.
- `src/lib/cart.ts` `parseRpcError`: add your new error codes in **your own** contiguous block of `case` lines, with tests.
- e2e: run with `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:<port>`, in the foreground, one file at a time, with `timeout 600`. If a run crashes, kill the vite process on your port. Ports: Agent2 **8161**, Agent3 **8171**, Agent4 **8181**. You may use the harness's existing `rpcHandlers` and `restHandlers` options and the `sb-e2e-fake-auth-token` session seeding (see `tests/e2e/order-lifecycle.e2e.mjs`). Do not edit `harness.mjs`.
- Lint must stay at **41 errors or fewer**. All existing unit tests and e2e suites must keep passing.

## Function ownership
| Function / object | Owner |
|---|---|
| `create_order` | **Phase 7** (v3: reads `p_customer->>'delivery_preference'`) |
| `_release_order_stock` | **Phase 4** (adds ledger rows) |
| `admin_set_order_status`, `orders` status CHECK | **Phase 7** (new statuses and method-aware transitions) |
| `customer_cancel_order`, `admin_set_payment_status` | unchanged (Phase 3) |
| `create_service_request`, `get_slot_availability` | unchanged (Phase 2) |
| all new service functions and tables | **Phase 6** |
| `stock_movements`, `admin_adjust_stock`, stock guard trigger | **Phase 4** |

---

## Phase 4: Inventory ledger (Agent2)

**SQL `supabase/sql/phase-04/`:**
- `stock_movements` table:
  - columns: `id uuid PK`, `product_id uuid NOT NULL FK db_products ON DELETE CASCADE`, `variant_key text NULL`, `delta int NOT NULL CHECK (delta <> 0)`, `reason text NOT NULL CHECK (reason IN ('opening','receipt','sale','cancel_release','return','adjustment','damage','correction'))`, `order_id uuid NULL FK orders ON DELETE SET NULL`, `note text`, `actor_role text NOT NULL CHECK (actor_role IN ('admin','customer','guest','system'))`, `actor_id uuid NULL`, `created_at timestamptz DEFAULT now()`;
  - index on `(product_id, created_at)`;
  - RLS: SELECT for admin only, and no client writes.
- **Opening balances**, which are idempotent:
  - one `opening` movement per product for `stock_quantity` (only when it is greater than 0), with `variant_key` NULL;
  - plus one per variant key for `variant_stock` values greater than 0;
  - `note 'opening balance (phase 4)'`.

  *Rule:* the product total is `stock_quantity`. Variant movements are informational for per-variant history. Document this in the README.
- **Sales:** an AFTER INSERT trigger on `order_items` inserts a `sale` movement (`delta = -quantity`, with `variant_key`, `order_id`, and `actor_role` taken from the order: `customer` if `user_id` is set, otherwise `guest`) when `backorder = false` and `product_id IS NOT NULL`. `create_order` is not touched.
- **Releases:** `CREATE OR REPLACE _release_order_stock(p_order_id uuid)` keeps the Phase 3 behaviour exactly, and adds one ledger row per restocked line. The `reason` is `'return'` if the order's current `order_status = 'returned'`, otherwise `'cancel_release'`.
- **`admin_adjust_stock(p_product_id uuid, p_variant_key text, p_delta int, p_reason text, p_note text DEFAULT NULL) RETURNS jsonb`** returns `{product_id, stock_quantity, variant_stock, stock_status}`.
  - It is admin-only (`not_authorized`).
  - `p_reason` must be in `('receipt','adjustment','damage','correction')`, otherwise `invalid_reason`. `damage` requires a negative delta, otherwise `invalid_delta`.
  - `p_delta` must be non-zero and between -10000 and 10000, otherwise `invalid_delta`.
  - If the product has a non-empty `variant_stock`, `p_variant_key` is required and must exist (`variant_required` / `invalid_variant`). Both the variant value and `stock_quantity` move by `p_delta`.
  - A result below 0 raises `negative_stock`.
  - It recomputes `stock_status` with the managed-status rule from Phases 2 and 3.
  - It writes the ledger row and locks the product with `FOR UPDATE`.
- **Guard trigger** `db_products_guard_stock`: BEFORE UPDATE. If `stock_quantity` or `variant_stock` changes **and** `current_user IN ('anon','authenticated')`, raise `stock_change_via_rpc_only`. SECURITY DEFINER RPCs run as the owner and pass. The SQL editor (postgres) passes. INSERTs are not affected.
- **New products:** an AFTER INSERT trigger on `db_products` writes the `opening` movements, using the same rule as the backfill.

**UI (`src/components/admin/ProductsManagement.tsx`):**
- When **editing** an existing product, the stock quantity and per-variant stock fields become read-only.
- An "Adjust stock" dialog sets variant (if any), delta (+/-), reason and note, and calls `rpc('admin_adjust_stock')`.
- A per-product "Stock history" view reads `stock_movements`, newest first.
- A "Low stock" filter shows `stock_quantity <= 5` and not `Available on Order`.
- The edit-save payload must **not** include stock fields, because the guard would reject it.
- Creating a product still sets the initial stock.

**Ownership:** `supabase/sql/phase-04/**`, `src/test/sql/phase04.test.ts`, `src/components/admin/ProductsManagement.tsx`, new `src/lib/inventory.ts` with `src/test/inventory.test.ts`, `src/lib/supabase.ts` (your section), `src/lib/cart.ts` (your error-code block plus tests in `src/test/cart.test.ts`), new `tests/e2e/inventory-admin.e2e.mjs` (admin session plus mocked `is_admin` → true).

**Must-test in PGlite:**
- the opening backfill is idempotent;
- a sale movement is created via create_order, and none for backorder lines;
- cancel creates `cancel_release` movements exactly once;
- a direct `returned`-status release logs `return` (simulate by setting the status via superuser with the Phase 3 GUC, then calling the function);
- adjust happy paths for receipt, damage and correction;
- `negative_stock`, `invalid_reason`, `invalid_delta`, `variant_required`, `invalid_variant` and `not_authorized`;
- the guard blocks an authenticated admin's direct UPDATE of stock but allows a price-only UPDATE;
- inserting a new product writes opening movements;
- **ledger consistency:** for a product after a mix of operations, the opening balance plus the sum of non-opening variant-NULL-and-variant deltas equals `stock_quantity`. Define this precisely in the README and test it.

---

## Phase 6: Service management (Agent3)

**Statuses:** `received`, `diagnosing`, `awaiting-approval`, `in-service`, `ready`, `delivered`, `denied`, `cancelled`. `cancelled` is new.

| From | Admin may set | Customer |
|---|---|---|
| `received` | `diagnosing`, `in-service`, `denied`, `cancelled` | cancel or reschedule (if 24h or more before the slot) |
| `diagnosing` | `awaiting-approval` (via estimate only), `in-service`, `denied`, `cancelled` | cancel (if 24h or more before the slot) |
| `awaiting-approval` | `in-service`, `cancelled` | approve or reject the estimate |
| `in-service` | `ready` | none |
| `ready` | `delivered` | none |
| `delivered`, `denied`, `cancelled` | terminal | none |

**SQL `supabase/sql/phase-06/`:**
- `service_requests`:
  - add `cancelled_at`, `cancel_reason` and `approved_estimate_total numeric`;
  - add a CHECK on `status` over the 8 values (NOT VALID, then VALIDATE when possible, as in Phase 3);
  - add a `service_status_history` table (same shape as `order_status_history`, with `service_request_id`, `kind IN ('status','estimate','schedule')` and `actor_role IN ('admin','customer','system')`), with the same RLS style (owner via `service_requests.user_id`, or admin);
  - backfill history idempotently;
  - add the guard trigger `service_requests_guard_status` (status, schedule or total changes by `anon`/`authenticated` raise `service_change_via_rpc_only`).
- `service_estimates` table:
  - columns: `id uuid PK`, `service_request_id uuid FK ON DELETE CASCADE`, `version int NOT NULL`, `items jsonb NOT NULL` (array of `{description text, amount numeric >= 0}`, 1 to 30 items), `total numeric NOT NULL`, `note text`, `status text CHECK IN ('pending','approved','rejected','superseded')`, `created_by uuid`, `created_at`, `decided_at`, `decided_by uuid`, `decision_note text`;
  - a unique partial index giving at most one `pending` estimate per request;
  - RLS: SELECT by the request's owner or admin, and no client writes.
- RPCs:
  - **`admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL)`** follows the table above. `awaiting-approval` cannot be set directly (`use_estimate`). Other errors: `not_authorized`, `request_not_found`, `invalid_status`, `invalid_transition:<from>-><to>`. Cancelling sets `cancelled_at` and `cancel_reason`.
  - **`admin_create_estimate(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL)`** is allowed when the status is in `received`, `diagnosing` or `awaiting-approval`, otherwise `invalid_transition:...`. It validates the items (`invalid_estimate`), computes the total on the server, supersedes any pending estimate, increments `version`, sets the status to `awaiting-approval` and writes history. It returns `{estimate_id, version, total}`.
  - **`customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL)`** requires auth (`not_authenticated`) and that the request is the caller's (`request_not_found`). The estimate must be `pending` (`estimate_not_pending`), and the decision must be `approve` or `reject` (`invalid_decision`).
    - approve: the estimate becomes `approved`, `approved_estimate_total` is set, and the status becomes `in-service`;
    - reject: the estimate becomes `rejected`, and the status becomes `ready` with the history note "estimate rejected - bike ready for collection" (**ORCH assumption**, flagged for the owner).
  - **`customer_cancel_service(p_request_id uuid, p_reason text DEFAULT NULL)`** requires the caller to be the owner. The status must be `received` or `diagnosing` (`cannot_cancel:<status>`). The slot start must be 24h or more away (`too_late_to_change`). Legacy rows without `scheduled_date` raise `too_late_to_change`.
  - **`customer_reschedule_service(p_request_id uuid, p_date date, p_slot_id text)`** requires the owner and status `received`. The **current** slot must be 24h or more away, and the new slot must pass the same date, weekday and slot validation as `create_service_request` (`invalid_date`, `invalid_slot`, `slot_full:<id>`). It uses the same advisory lock key format as Phase 2's create_service_request. It updates `scheduled_date`, `service_date` and `service_time_slot`, and writes `schedule` history.
  - The slot start time comes from `service_slots.start_time` on `scheduled_date`, in Asia/Kolkata.

**UI:**
- `ServicesManagement.tsx`: status buttons for allowed transitions only; an estimate builder dialog (line items with a live total) calling `admin_create_estimate`; the estimate history; the status history; the slot shown as its time label, not the slot id; no direct `.update()` on `service_requests`.
- `UserDashboard.tsx` (service section only): show the pending estimate through the existing `src/components/services/EstimateApproval.tsx` (rewire it), with Approve and Reject calling `customer_decide_estimate`; Cancel and Reschedule buttons when allowed (the reschedule dialog reuses `BookingCalendar` and `TimeSlotSelector` with `get_slot_availability`); and a message explaining the 24h rule when a change is not allowed.
- `ServiceStatusTracker.tsx`: handle `denied` and `cancelled` without a negative progress width.

**Ownership:** `supabase/sql/phase-06/**`, `src/test/sql/phase06.test.ts`, `src/components/admin/ServicesManagement.tsx`, `src/components/services/**`, `src/pages/UserDashboard.tsx` (**service section only**; Agent4 edits the orders section), new `src/lib/serviceStatus.ts` with `src/test/serviceStatus.test.ts`, `src/lib/supabase.ts` (your section), `src/lib/cart.ts` (your error block plus tests), new `tests/e2e/service-lifecycle.e2e.mjs`.

**Must-test in PGlite:** every allowed transition and at least 4 disallowed ones; the estimate flow (create, supersede, approve or reject, and a non-owner trying it); cancel and reschedule within and outside 24h (use dates relative to `now()`); reschedule capacity; legacy rows without `scheduled_date`; the guard trigger; history RLS; and all three re-applied for idempotency.

---

## Phase 7: Delivery (Agent4)

**Order statuses (10):** Phase 3's 7, plus `ready_for_pickup`, `delivery_failed` and `returned`. The CHECK is replaced idempotently.

| From | Admin may set (condition) |
|---|---|
| `placed` | `confirmed`, `cancelled` |
| `confirmed` | `packed`, `cancelled` |
| `packed` | `shipped` (method `courier`, and `courier_name` plus `tracking_number` are set), `out_for_delivery` (method `store_delivery` or `courier`), `ready_for_pickup` (method `pickup`), `cancelled` |
| `shipped` | `out_for_delivery`, `delivered`, `delivery_failed` |
| `out_for_delivery` | `delivered`, `delivery_failed` |
| `ready_for_pickup` | `delivered`, `cancelled` |
| `delivery_failed` | `out_for_delivery`, `shipped`, `cancelled` |
| `delivered` | `returned` |
| `cancelled`, `returned` | terminal |

- `cancelled` (from any state) and `returned` call `_release_order_stock`. It releases exactly once. Phase 4 makes it log `return` versus `cancel_release` based on the status, so **set the status first, then call the release**.
- A condition failure raises `dispatch_details_required`. `delivered` sets `delivered_at`. `delivery_failed` increments `delivery_attempts`.

**SQL `supabase/sql/phase-07/`:**
- `orders` gets new columns:
  - `delivery_preference text CHECK IN ('delivery','pickup') DEFAULT 'delivery'`;
  - `delivery_method text NULL CHECK IN ('courier','store_delivery','pickup')`;
  - `courier_name`, `tracking_number`, `tracking_url` (must start with `https://` when set), `delivery_person`, `dispatched_at`, `delivered_at` and `delivery_note`;
  - `delivery_attempts int DEFAULT 0`.
- **`admin_set_dispatch(p_order_id uuid, p_details jsonb) RETURNS jsonb`** is admin-only. It sets the method and courier/person/tracking fields with validation (`invalid_dispatch:<field>`) and writes history `kind 'status'` with `from_value = to_value = current status` and a note summarising the dispatch. It is allowed in `confirmed`, `packed`, `shipped`, `out_for_delivery` and `delivery_failed`. `pickup` is only valid when `delivery_preference = 'pickup'`. It sets `dispatched_at` when it moves to shipped or out_for_delivery, if it is null.
- **`CREATE OR REPLACE admin_set_order_status`** keeps the same signature and return. It uses the table above and keeps everything else from Phase 3 (guard GUC, history, cancel fields, exactly-once release).
- **`CREATE OR REPLACE create_order`** keeps the same signature and return as Phase 3, and all of Phase 3's behaviour, including the per-phone limit and the history row. Additionally:
  - it reads `p_customer->>'delivery_preference'` (default `'delivery'`, otherwise `invalid_customer:delivery_preference`);
  - for `pickup`, `address` is optional (an empty value or 10-500 characters);
  - it stores `delivery_preference`.
- The Phase 3 per-phone open-order count stays at `order_status = 'placed'` only.

**UI:**
- `src/lib/orderStatus.ts`: add the 3 statuses, their labels, and method-aware `allowedAdminTransitions(status, order)`, with tests.
- `OrdersManagement.tsx`:
  - a dispatch dialog (method, courier, AWB, tracking URL, person, date note) calling `admin_set_dispatch`;
  - next-status buttons respect the conditions, and a disabled button explains why;
  - a dispatch summary on the order card.
- `UserDashboard.tsx` (**orders section only**): delivery or pickup info, the courier and AWB with a tracking link (`target=_blank rel=noopener`), and a timeline variant for the pickup path and for failed or returned orders.
- `CheckoutModal.tsx`: a "Home delivery" / "Store pickup" choice. Pickup makes the address optional, sends `delivery_preference` in `p_customer`, and shows the store address text "Pro Bikers store, Chennai" (placeholder flagged for the owner).

**Ownership:** `supabase/sql/phase-07/**`, `src/test/sql/phase07.test.ts`, `src/lib/orderStatus.ts`, `src/test/orderStatus.test.ts`, `src/components/admin/OrdersManagement.tsx`, `src/pages/UserDashboard.tsx` (**orders section only**), `src/components/CheckoutModal.tsx`, `src/lib/supabase.ts` (your section), `src/lib/cart.ts` (your error block plus tests), `tests/e2e/delivery.e2e.mjs`, plus updating `tests/e2e/order-lifecycle.e2e.mjs` and `tests/e2e/checkout.e2e.mjs` where they assert the old behaviour.

**Must-test in PGlite:** every allowed transition, including each method condition, and at least 6 disallowed ones; dispatch validation; pickup without an address; the `delivery_preference` default; returned and cancelled releasing exactly once; delivery_failed attempts; the Phase 3 per-phone limit still working; and everything re-applied for idempotency. Also test **with Phase 4 applied when it is present**: if `supabase/sql/phase-04/` exists in your tree it won't, because you work in parallel, so ORCH tests the combination at merge.
