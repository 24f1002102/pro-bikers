-- ============================================================
-- PRO-BIKERS COMPLETE REMAINING DATABASE PHASES (4, 6, 7, 5, 8)
-- Applies in exact dependency order:
-- Phase 4 (Inventory) -> Phase 6 (Services) -> Phase 7 (Delivery) -> Phase 5 (Notifications) -> Phase 8 (Accounting/Events)
-- Run this ONCE in Supabase SQL Editor to finish the entire database!
-- ============================================================

-- ============================================================
-- PRO-BIKERS PHASE 4 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 4: Inventory Management & Ledger (stock_movements, triggers, adjust_stock)
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-04/001_stock_movements.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 4 - 001: STOCK MOVEMENTS (ledger table + idempotent opening backfill)
-- ============================================================
-- Creates the append-only inventory ledger, `stock_movements`, that every
-- later Phase 4 file (and the admin UI) reads from or writes to, and
-- backfills one "opening" movement per existing product (and per existing
-- non-zero variant) so the ledger has a starting point that matches
-- `db_products.stock_quantity` as it stands today.
--
-- Affects: adds one new table (empty until the backfill INSERT below runs),
-- one index, and RLS policies on that table. The backfill INSERT writes
-- rows into the new table only - it does not touch `db_products` at all.
--
-- Idempotent: CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- DROP POLICY IF EXISTS before every CREATE POLICY, and the backfill
-- INSERTs are each guarded by a NOT EXISTS check keyed on (product_id,
-- variant_key, reason = 'opening') - see "Opening backfill" below for why
-- that key is safe to re-run.
-- ============================================================

-- ------------------------------------------------------------
-- stock_movements
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES db_products (id) ON DELETE CASCADE,
  variant_key text,
  delta int NOT NULL CHECK (delta <> 0),
  reason text NOT NULL CHECK (reason IN ('opening', 'receipt', 'sale', 'cancel_release', 'return', 'adjustment', 'damage', 'correction')),
  order_id uuid REFERENCES orders (id) ON DELETE SET NULL,
  note text,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'customer', 'guest', 'system')),
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_movements_product_id_created_at_idx
  ON stock_movements (product_id, created_at);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;

-- SELECT for admin only. There is no INSERT/UPDATE/DELETE policy at all:
-- with RLS enabled and no permissive policy for those commands, every
-- client-side write attempt (including an admin's) is rejected by
-- Postgres itself. The ledger is written exclusively by: the backfill
-- statement below and the `db_products` AFTER INSERT trigger (both run as
-- the migration/table-owner role, which bypasses RLS entirely by default),
-- the `order_items` AFTER INSERT trigger and `_release_order_stock()`
-- (both reached only from inside a SECURITY DEFINER RPC, which runs as
-- that same owner role for the duration of the call), and
-- `admin_adjust_stock()` (SECURITY DEFINER, admin-gated internally). See
-- 002_stock_triggers.sql and 003_admin_adjust_stock.sql.
DROP POLICY IF EXISTS "stock_movements_select" ON stock_movements;
CREATE POLICY "stock_movements_select" ON stock_movements FOR SELECT USING (is_admin());

-- ------------------------------------------------------------
-- Opening backfill (idempotent)
-- ------------------------------------------------------------
-- Rule (restated in README.md "Ledger consistency"): the product's total
-- is always `stock_quantity`. Variant-level opening rows are informational
-- only - they document the starting per-variant split but are never
-- counted again on top of the product-level row, so running this twice
-- (or alongside the per-product AAFTER INSERT trigger for new rows) never
-- double-counts.
--
-- One product-level row (variant_key NULL) per product whose
-- stock_quantity is currently > 0:
INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
SELECT p.id, NULL, p.stock_quantity, 'opening', 'system', 'opening balance (phase 4)'
FROM db_products p
WHERE p.stock_quantity > 0
  AND NOT EXISTS (
    SELECT 1 FROM stock_movements m
    WHERE m.product_id = p.id AND m.variant_key IS NULL AND m.reason = 'opening'
  );

-- One row per (product, variant key) whose variant_stock value is
-- currently > 0:
INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
SELECT p.id, kv.key, kv.value::int, 'opening', 'system', 'opening balance (phase 4)'
FROM db_products p
CROSS JOIN LATERAL jsonb_each_text(coalesce(p.variant_stock, '{}'::jsonb)) AS kv(key, value)
WHERE kv.value ~ '^-?[0-9]+$' AND kv.value::int > 0
  AND NOT EXISTS (
    SELECT 1 FROM stock_movements m
    WHERE m.product_id = p.id AND m.variant_key = kv.key AND m.reason = 'opening'
  );

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 4 must be reverted)
-- ============================================================
-- DROP POLICY IF EXISTS "stock_movements_select" ON stock_movements;
-- DROP TABLE IF EXISTS stock_movements;
-- -- Dropping the table deletes the entire ledger history. There is no
-- -- way to recover it from db_products alone (db_products only ever
-- -- shows the current balance, never the history that produced it).


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-04/002_stock_triggers.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 4 - 002: STOCK TRIGGERS (sale ledger, new-product opening, guard)
-- ============================================================
-- Three triggers:
--   1. `stock_movements_sale_fn` (AFTER INSERT ON order_items) - logs a
--      `sale` movement whenever `create_order()` inserts a non-backorder
--      line. `create_order()` itself is NOT touched (per the contract).
--   2. `db_products_opening_fn` (AFTER INSERT ON db_products) - logs the
--      same "opening" rows 001's backfill writes for existing products,
--      but for a brand-new row, the moment it is created.
--   3. `db_products_guard_stock_fn` (BEFORE UPDATE ON db_products) - blocks
--      any direct client UPDATE of `stock_quantity` / `variant_stock`,
--      forcing every stock change through a SECURITY DEFINER RPC
--      (`create_order`, `_release_order_stock`, `admin_adjust_stock`).
--
-- Affects: adds three trigger functions and three triggers. Touches no
-- existing data - 1 and 2 only fire on rows written after this file is
-- applied, and 3 only changes the outcome of a future UPDATE, not any
-- existing row.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS before
-- every CREATE TRIGGER.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Sale movement on order_items insert
-- ------------------------------------------------------------
-- SECURITY DEFINER so the insert into `stock_movements` (admin-SELECT-only,
-- no client INSERT policy at all) succeeds regardless of who ends up being
-- `current_user` at the point `create_order()` inserts the row - which, in
-- practice, is already the function-owner role, because `create_order()`
-- itself is SECURITY DEFINER and current_user is changed for the whole
-- duration of its call. Marking this trigger SECURITY DEFINER as well
-- keeps it correct even if some future caller inserts order_items from a
-- context that is not already elevated, and matches the "every SECURITY
-- DEFINER function..." shared rule.
CREATE OR REPLACE FUNCTION stock_movements_sale_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_actor_role text;
BEGIN
  IF NEW.backorder = false AND NEW.product_id IS NOT NULL THEN
    SELECT user_id INTO v_user_id FROM orders WHERE id = NEW.order_id;
    v_actor_role := CASE WHEN v_user_id IS NOT NULL THEN 'customer' ELSE 'guest' END;

    INSERT INTO stock_movements (product_id, variant_key, delta, reason, order_id, actor_role, actor_id)
    VALUES (NEW.product_id, NEW.variant_key, -NEW.quantity, 'sale', NEW.order_id, v_actor_role, v_user_id);
  END IF;
  RETURN NEW;
END;
$$;

-- Internal only: fired automatically by the trigger below, never called
-- directly (no RPC wraps it, and there is nothing to GRANT it to - a
-- trigger's own firing is not subject to the invoking session's EXECUTE
-- privilege on the trigger function).
REVOKE EXECUTE ON FUNCTION stock_movements_sale_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS stock_movements_sale ON order_items;
CREATE TRIGGER stock_movements_sale
  AFTER INSERT ON order_items
  FOR EACH ROW
  EXECUTE FUNCTION stock_movements_sale_fn();

-- ------------------------------------------------------------
-- 2. Opening movements on a brand-new product
-- ------------------------------------------------------------
-- Same rule as 001's backfill: one product-level row (variant_key NULL)
-- when stock_quantity > 0, plus one row per variant key whose
-- variant_stock value is > 0. SECURITY DEFINER for the same reason as
-- above - a product is normally inserted directly by an admin's
-- `.from('db_products').insert(...)` (RLS-gated by `is_admin()`, not a
-- SECURITY DEFINER RPC), so `current_user` at insert time is genuinely
-- `authenticated`, and without SECURITY DEFINER here the nested INSERT
-- into the admin-only `stock_movements` would itself be rejected by RLS.
CREATE OR REPLACE FUNCTION db_products_opening_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.stock_quantity > 0 THEN
    INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
    VALUES (NEW.id, NULL, NEW.stock_quantity, 'opening', 'system', 'opening balance (phase 4)');
  END IF;

  INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
  SELECT NEW.id, kv.key, kv.value::int, 'opening', 'system', 'opening balance (phase 4)'
  FROM jsonb_each_text(coalesce(NEW.variant_stock, '{}'::jsonb)) AS kv(key, value)
  WHERE kv.value ~ '^-?[0-9]+$' AND kv.value::int > 0;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION db_products_opening_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS db_products_opening ON db_products;
CREATE TRIGGER db_products_opening
  AFTER INSERT ON db_products
  FOR EACH ROW
  EXECUTE FUNCTION db_products_opening_fn();

-- ------------------------------------------------------------
-- 3. Guard: stock_quantity / variant_stock change only via an RPC
-- ------------------------------------------------------------
-- Deliberately NOT SECURITY DEFINER: this function must see the REAL
-- calling role in `current_user` to tell a direct PostgREST
-- `.from('db_products').update(...)` (current_user = 'anon' or
-- 'authenticated') apart from an UPDATE issued from inside a SECURITY
-- DEFINER RPC such as `create_order`, `_release_order_stock` or
-- `admin_adjust_stock` (current_user already changed to the function-
-- owner role for the whole duration of that call) or a migration run
-- directly by the project owner in the SQL editor (current_user =
-- 'postgres', the table owner). Marking this trigger itself SECURITY
-- DEFINER would change current_user to its own owner *inside this
-- function's body*, making the check always pass and defeating the
-- entire guard - see the Phase 3 guard (`orders_guard_status_payment_fn`)
-- for the same pattern.
CREATE OR REPLACE FUNCTION db_products_guard_stock_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (NEW.stock_quantity IS DISTINCT FROM OLD.stock_quantity OR NEW.variant_stock IS DISTINCT FROM OLD.variant_stock)
     AND current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'stock_change_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS db_products_guard_stock ON db_products;
CREATE TRIGGER db_products_guard_stock
  BEFORE UPDATE ON db_products
  FOR EACH ROW
  EXECUTE FUNCTION db_products_guard_stock_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 4 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS db_products_guard_stock ON db_products;
-- DROP FUNCTION IF EXISTS db_products_guard_stock_fn();
-- DROP TRIGGER IF EXISTS db_products_opening ON db_products;
-- DROP FUNCTION IF EXISTS db_products_opening_fn();
-- DROP TRIGGER IF EXISTS stock_movements_sale ON order_items;
-- DROP FUNCTION IF EXISTS stock_movements_sale_fn();
-- -- Run this file's rollback BEFORE 001's rollback if both are being
-- -- reverted (001 drops the stock_movements table these triggers write
-- -- to; dropping it first would leave a trigger referencing a
-- -- non-existent table until this file's rollback also runs).


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-04/003_admin_adjust_stock.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 4 - 003: _release_order_stock() ledger rows, admin_adjust_stock()
-- ============================================================
-- `_release_order_stock` is owned by Phase 4 for this one change (see the
-- contract's "Function ownership" table): `CREATE OR REPLACE` it to add one
-- ledger row per restocked line, keeping every other line of its Phase 3
-- body (supabase/sql/phase-03/002_order_rpcs.sql) byte-for-byte - same
-- exactly-once guard, same locking order, same managed-status rule, same
-- return shape (void). `admin_set_order_status` and `customer_cancel_order`
-- (which call it) are NOT touched here - they still live in Phase 3's file
-- and are unaffected by this replacement, since the signature and
-- semantics they depend on are unchanged.
--
-- `admin_adjust_stock` is new: the admin-only RPC behind "Adjust stock" in
-- ProductsManagement.tsx.
--
-- Affects: replaces one function, adds one function. Touches no existing
-- data by itself - every data change happens later, when a caller invokes
-- one of them.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

-- ------------------------------------------------------------
-- _release_order_stock(p_order_id uuid) RETURNS void
-- ------------------------------------------------------------
-- Identical to supabase/sql/phase-03/002_order_rpcs.sql's version, except:
--   - the initial SELECT also reads `order_status` (needed to choose the
--     ledger `reason` below);
--   - each restocked line writes one `stock_movements` row, `reason`
--     'return' when the order's CURRENT order_status is 'returned',
--     otherwise 'cancel_release'. Phase 7 is what ever sets order_status
--     to 'returned'; Phase 3/4 alone never do, but the branch is here so
--     Phase 7's `admin_set_order_status` → `_release_order_stock` call
--     (made with order_status already set to 'returned', per the
--     contract's "set the status first, then call the release") logs the
--     correct reason without Phase 7 having to touch this function.
--   - `actor_role` for these release movements is 'system': the movement
--     is an automatic consequence of a status change the admin or
--     customer already made (and which is itself recorded in
--     `order_status_history` with the correct actor), not a separate
--     inventory decision by a person.
CREATE OR REPLACE FUNCTION _release_order_stock(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released timestamptz;
  v_order_status text;
  v_reason text;
  v_product_ids uuid[];
  v_line record;
  v_product record;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
BEGIN
  SELECT stock_released_at, order_status INTO v_released, v_order_status FROM orders WHERE id = p_order_id FOR UPDATE;

  IF v_released IS NOT NULL THEN
    RETURN;
  END IF;

  v_reason := CASE WHEN v_order_status = 'returned' THEN 'return' ELSE 'cancel_release' END;

  SELECT array_agg(DISTINCT oi.product_id) INTO v_product_ids
  FROM order_items oi
  WHERE oi.order_id = p_order_id AND oi.product_id IS NOT NULL AND oi.backorder = false;

  IF v_product_ids IS NOT NULL THEN
    -- Lock every affected product in one statement, ordered by id, before
    -- touching any of them - the same deadlock-avoidance pattern
    -- create_order() uses.
    PERFORM 1 FROM db_products WHERE id = ANY (v_product_ids) ORDER BY id FOR UPDATE;

    FOR v_line IN
      SELECT oi.product_id, oi.variant_key, sum(oi.quantity) AS quantity
      FROM order_items oi
      WHERE oi.order_id = p_order_id AND oi.product_id IS NOT NULL AND oi.backorder = false
      GROUP BY oi.product_id, oi.variant_key
      ORDER BY oi.product_id
    LOOP
      SELECT stock_quantity, stock_status, coalesce(variant_stock, '{}'::jsonb) AS variant_stock
      INTO v_product
      FROM db_products WHERE id = v_line.product_id;

      IF NOT FOUND THEN
        CONTINUE; -- product since deleted: nothing to restock
      END IF;

      v_new_stock_qty := v_product.stock_quantity + v_line.quantity;

      IF v_line.variant_key IS NOT NULL AND (v_product.variant_stock ? v_line.variant_key) THEN
        v_new_variant_stock := jsonb_set(
          v_product.variant_stock,
          ARRAY[v_line.variant_key],
          to_jsonb(coalesce((v_product.variant_stock ->> v_line.variant_key)::int, 0) + v_line.quantity)
        );
      ELSE
        v_new_variant_stock := v_product.variant_stock;
      END IF;

      -- Same managed-status rule as create_order(): only recompute
      -- stock_status when it is one of the machine-managed values.
      -- 'Arriving Soon' and similar values are preserved.
      IF v_product.stock_status IN ('In Stock', 'Limited Stock', 'Out of Stock')
         OR v_product.stock_status ~ '^[0-9]+ left$' THEN
        v_new_stock_status := CASE
          WHEN v_new_stock_qty = 0 THEN 'Out of Stock'
          WHEN v_new_stock_qty <= 5 THEN 'Limited Stock'
          ELSE 'In Stock'
        END;
      ELSE
        v_new_stock_status := v_product.stock_status;
      END IF;

      UPDATE db_products
      SET stock_quantity = v_new_stock_qty,
          variant_stock = v_new_variant_stock,
          stock_status = v_new_stock_status
      WHERE id = v_line.product_id;

      INSERT INTO stock_movements (product_id, variant_key, delta, reason, order_id, actor_role)
      VALUES (v_line.product_id, v_line.variant_key, v_line.quantity, v_reason, p_order_id, 'system');
    END LOOP;
  END IF;

  UPDATE orders SET stock_released_at = now() WHERE id = p_order_id;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so revoking from
-- PUBLIC alone is not enough (security fix 2026-11-18).
REVOKE EXECUTE ON FUNCTION _release_order_stock(uuid) FROM PUBLIC, anon, authenticated;
-- No GRANT at all: granted to nobody, per the contract (unchanged from Phase 3).

-- ------------------------------------------------------------
-- admin_adjust_stock(p_product_id uuid, p_variant_key text, p_delta int, p_reason text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_adjust_stock(
  p_product_id uuid,
  p_variant_key text,
  p_delta int,
  p_reason text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product record;
  v_variant_key text;
  v_current_variant_qty int;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_reason NOT IN ('receipt', 'adjustment', 'damage', 'correction') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = 'P0001';
  END IF;

  IF p_delta IS NULL OR p_delta = 0 OR p_delta < -10000 OR p_delta > 10000 THEN
    RAISE EXCEPTION 'invalid_delta' USING ERRCODE = 'P0001';
  END IF;

  -- 'damage' only ever removes stock.
  IF p_reason = 'damage' AND p_delta > 0 THEN
    RAISE EXCEPTION 'invalid_delta' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, stock_quantity, stock_status, coalesce(variant_stock, '{}'::jsonb) AS variant_stock
  INTO v_product
  FROM db_products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'product_not_found' USING ERRCODE = 'P0001';
  END IF;

  v_variant_key := nullif(btrim(coalesce(p_variant_key, '')), '');

  IF v_product.variant_stock <> '{}'::jsonb THEN
    IF v_variant_key IS NULL THEN
      RAISE EXCEPTION 'variant_required' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (v_product.variant_stock ? v_variant_key) THEN
      RAISE EXCEPTION 'invalid_variant' USING ERRCODE = 'P0001';
    END IF;

    v_current_variant_qty := coalesce((v_product.variant_stock ->> v_variant_key)::int, 0);
    IF v_current_variant_qty + p_delta < 0 THEN
      RAISE EXCEPTION 'negative_stock' USING ERRCODE = 'P0001';
    END IF;

    v_new_variant_stock := jsonb_set(v_product.variant_stock, ARRAY[v_variant_key], to_jsonb(v_current_variant_qty + p_delta));
  ELSE
    v_variant_key := NULL; -- no variants on this product: ignore any p_variant_key, log at the product level
    v_new_variant_stock := v_product.variant_stock; -- stays '{}'
  END IF;

  v_new_stock_qty := v_product.stock_quantity + p_delta;
  IF v_new_stock_qty < 0 THEN
    RAISE EXCEPTION 'negative_stock' USING ERRCODE = 'P0001';
  END IF;

  -- Same managed-status rule as create_order() / _release_order_stock().
  IF v_product.stock_status IN ('In Stock', 'Limited Stock', 'Out of Stock')
     OR v_product.stock_status ~ '^[0-9]+ left$' THEN
    v_new_stock_status := CASE
      WHEN v_new_stock_qty = 0 THEN 'Out of Stock'
      WHEN v_new_stock_qty <= 5 THEN 'Limited Stock'
      ELSE 'In Stock'
    END;
  ELSE
    v_new_stock_status := v_product.stock_status;
  END IF;

  UPDATE db_products
  SET stock_quantity = v_new_stock_qty,
      variant_stock = v_new_variant_stock,
      stock_status = v_new_stock_status
  WHERE id = p_product_id;

  INSERT INTO stock_movements (product_id, variant_key, delta, reason, note, actor_role, actor_id)
  VALUES (p_product_id, v_variant_key, p_delta, p_reason, p_note, 'admin', auth.uid());

  RETURN jsonb_build_object(
    'product_id', p_product_id,
    'stock_quantity', v_new_stock_qty,
    'variant_stock', v_new_variant_stock,
    'stock_status', v_new_stock_status
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_adjust_stock(uuid, text, int, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_adjust_stock(uuid, text, int, text, text) TO anon, authenticated;
-- Granted broadly (like every other admin-gated RPC in this codebase):
-- is_admin() is the real gate and raises 'not_authorized' uniformly for
-- anon and for a signed-in non-admin.

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 4 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_adjust_stock(uuid, text, int, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_adjust_stock(uuid, text, int, text, text);
-- -- Restore the Phase 3 _release_order_stock() body (without ledger rows)
-- -- by re-running supabase/sql/phase-03/002_order_rpcs.sql's
-- -- CREATE OR REPLACE for that function - do this only together with
-- -- 001's rollback (the stock_movements table it would otherwise still
-- -- try to insert into).


-- ============================================================
-- NEXT: PHASE 6 (Workshop Services & Estimates)
-- ============================================================

-- ============================================================
-- PRO-BIKERS PHASE 6 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 6: Workshop Service Management, Estimates & Cancellation
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-06/001_service_status.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 6 - 001: SERVICE STATUS MODEL (columns, history table, guard trigger)
-- ============================================================
-- Introduces the 8-value service status machine (received, diagnosing,
-- awaiting-approval, in-service, ready, delivered, denied, cancelled --
-- `cancelled` is the only new value; the other 7 are the Phase 2 values
-- already written by create_service_request()/ServicesManagement.tsx) and
-- the append-only service_status_history table that every status,
-- estimate and schedule change is recorded into.
--
-- See docs/orchestration/phase-04-06-07-contract.md, "Phase 6: Service
-- management" and "Shared rules".
--
-- Affects: adds three nullable columns to `service_requests`
-- (cancelled_at, cancel_reason, approved_estimate_total); adds a CHECK
-- constraint on `service_requests.status`; adds a new, empty-until-
-- backfilled `service_status_history` table and backfills one row per
-- existing service request; adds a BEFORE UPDATE trigger on
-- `service_requests`.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, the CHECK constraint is guarded by
-- a pg_constraint lookup, CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT
-- EXISTS, DROP POLICY IF EXISTS before CREATE POLICY, the backfill uses
-- WHERE NOT EXISTS, and the trigger is DROP TRIGGER IF EXISTS before
-- CREATE TRIGGER.
--
-- APPLY ORDER: 001 -> 002, applied together, back to back, in one sitting
-- (same reasoning as supabase/sql/phase-03/README.md "Apply order" --
-- 002_service_rpcs.sql references service_status_history and the new
-- columns this file creates, and the guard trigger this file adds blocks
-- any direct UPDATE of status/schedule/total, including from the
-- still-deployed admin UI, until the Phase 6 frontend calling the new
-- RPCs is live). `src/test/sql/phase06.test.ts` applies both as one
-- script, exactly like phase03.test.ts does for Phase 3.
-- ============================================================

-- ------------------------------------------------------------
-- service_requests: new columns
-- ------------------------------------------------------------
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS approved_estimate_total numeric;

-- ------------------------------------------------------------
-- CHECK constraint, added NOT VALID then VALIDATEd when safe
-- ------------------------------------------------------------
-- Every value service_requests.status has ever been written with by
-- create_service_request()/the Phase 2 admin UI (received, diagnosing,
-- awaiting-approval, in-service, ready, delivered, denied) is already one
-- of these 8 values, so there is no legacy mapping step (unlike Phase 3's
-- orders.order_status). The NOT VALID / VALIDATE / RAISE NOTICE pattern is
-- kept anyway, in case a row was ever hand-edited to something else.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_requests_status_check') THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_requests_status_check
      CHECK (status IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled'))
      NOT VALID;
  END IF;
END $$;

DO $$
DECLARE
  v_unknown_count int;
BEGIN
  SELECT count(*) INTO v_unknown_count
  FROM service_requests
  WHERE status NOT IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled');

  IF v_unknown_count > 0 THEN
    RAISE NOTICE 'service_requests_status_check left NOT VALID: % row(s) with an unrecognised status', v_unknown_count;
  ELSE
    ALTER TABLE service_requests VALIDATE CONSTRAINT service_requests_status_check;
  END IF;
END $$;

-- ------------------------------------------------------------
-- service_status_history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('status', 'estimate', 'schedule')),
  from_value text,
  to_value text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'customer', 'system')),
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_status_history_request_id_created_at_idx
  ON service_status_history (service_request_id, created_at);

ALTER TABLE service_status_history ENABLE ROW LEVEL SECURITY;

-- SELECT only, via the parent request (own request, or admin). There are
-- no client INSERT/UPDATE/DELETE policies: history rows are written
-- exclusively by the Phase 6 RPCs (SECURITY DEFINER, not subject to RLS)
-- and by the backfill statement below (run as the migration owner).
DROP POLICY IF EXISTS "service_status_history_select" ON service_status_history;
CREATE POLICY "service_status_history_select" ON service_status_history
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM service_requests sr WHERE sr.id = service_status_history.service_request_id AND sr.user_id = auth.uid()
    )
  );

-- Backfill: one history row per existing service request that doesn't
-- have one yet. WHERE NOT EXISTS makes this idempotent, and it also means
-- a second run after 002 has started writing its own history rows for new
-- status/estimate/schedule changes will correctly skip those requests
-- (they already have a row).
INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, note, created_at)
SELECT sr.id, 'status', NULL, sr.status, 'system', 'backfill: phase 6 migration', sr.created_at
FROM service_requests sr
WHERE sr.status IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM service_status_history h WHERE h.service_request_id = sr.id);

-- ------------------------------------------------------------
-- Guard trigger: status / schedule / total change only via the RPCs
-- ------------------------------------------------------------
-- The Phase 6 RPCs set probikers.allow_service_change = 'on' (transaction-
-- local, via set_config(..., true)) immediately before the one UPDATE
-- they each issue. Any other UPDATE that touches status, the schedule
-- columns (scheduled_date, service_date, service_time_slot) or
-- approved_estimate_total -- including an admin's direct
-- `.from('service_requests').update(...)`, which `service_requests_update`
-- (005_rls_lockdown.sql) otherwise allows -- is rejected here instead.
-- create_service_request()'s INSERT is a different statement and is not
-- seen by a BEFORE UPDATE trigger, so it is unaffected.
CREATE OR REPLACE FUNCTION service_requests_guard_status_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.scheduled_date IS DISTINCT FROM OLD.scheduled_date
       OR NEW.service_date IS DISTINCT FROM OLD.service_date
       OR NEW.service_time_slot IS DISTINCT FROM OLD.service_time_slot
       OR NEW.approved_estimate_total IS DISTINCT FROM OLD.approved_estimate_total
     )
     AND coalesce(current_setting('probikers.allow_service_change', true), '') <> 'on' THEN
    RAISE EXCEPTION 'service_change_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS service_requests_guard_status ON service_requests;
CREATE TRIGGER service_requests_guard_status
  BEFORE UPDATE ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION service_requests_guard_status_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 6 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS service_requests_guard_status ON service_requests;
-- DROP FUNCTION IF EXISTS service_requests_guard_status_fn();
-- DROP POLICY IF EXISTS "service_status_history_select" ON service_status_history;
-- DROP TABLE IF EXISTS service_status_history;
-- ALTER TABLE service_requests DROP CONSTRAINT IF EXISTS service_requests_status_check;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS approved_estimate_total;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS cancel_reason;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS cancelled_at;
-- -- Run 002's rollback BEFORE this one: service_estimates and the Phase 6
-- -- RPCs reference the columns and table this file adds.


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-06/002_service_rpcs.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 6 - 002: SERVICE ESTIMATES + LIFECYCLE RPCs
-- ============================================================
-- service_estimates table; admin_set_service_status(), admin_create_estimate(),
-- customer_decide_estimate(), customer_cancel_service(), customer_reschedule_service().
--
-- Requires 001_service_status.sql to already be applied (uses
-- service_status_history, service_requests.cancelled_at/cancel_reason/
-- approved_estimate_total, and relies on the service_requests_guard_status
-- trigger to block any UPDATE of status/schedule/approved_estimate_total
-- that does not go through one of these functions).
--
-- Affects: adds one new table (service_estimates) and five new functions.
-- Touches no existing data by itself (every data change happens later,
-- when a caller invokes one of the functions).
--
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, CREATE OR REPLACE
-- FUNCTION, and REVOKE/GRANT EXECUTE statements are safe to repeat.
-- ============================================================

-- ------------------------------------------------------------
-- service_estimates
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  version int NOT NULL,
  -- array of {description: text, amount: numeric >= 0}, 1 to 30 items; validated by admin_create_estimate(), not by a CHECK,
  -- because a CHECK over jsonb array contents is awkward to express and the RPC is the only writer anyway.
  items jsonb NOT NULL,
  total numeric NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  decision_note text
);

CREATE INDEX IF NOT EXISTS service_estimates_request_id_created_at_idx
  ON service_estimates (service_request_id, created_at);

-- At most one pending estimate per request (admin_create_estimate()
-- supersedes any existing pending estimate before inserting a new one, so
-- this should never actually be hit, but it is the real invariant guard).
CREATE UNIQUE INDEX IF NOT EXISTS service_estimates_one_pending_idx
  ON service_estimates (service_request_id) WHERE status = 'pending';

ALTER TABLE service_estimates ENABLE ROW LEVEL SECURITY;

-- SELECT by the request's owner or admin. No INSERT/UPDATE/DELETE policy:
-- written exclusively by the SECURITY DEFINER RPCs below.
DROP POLICY IF EXISTS "service_estimates_select" ON service_estimates;
CREATE POLICY "service_estimates_select" ON service_estimates
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM service_requests sr WHERE sr.id = service_estimates.service_request_id AND sr.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_previous text;
  v_allowed boolean;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_status NOT IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  -- "awaiting-approval" is reached only via admin_create_estimate(), never set directly.
  IF p_new_status = 'awaiting-approval' THEN
    RAISE EXCEPTION 'use_estimate' USING ERRCODE = 'P0001';
  END IF;

  v_previous := v_req.status;

  v_allowed := CASE v_previous
    WHEN 'received' THEN p_new_status IN ('diagnosing', 'in-service', 'denied', 'cancelled')
    WHEN 'diagnosing' THEN p_new_status IN ('in-service', 'denied', 'cancelled')
    WHEN 'awaiting-approval' THEN p_new_status IN ('in-service', 'cancelled')
    WHEN 'in-service' THEN p_new_status = 'ready'
    WHEN 'ready' THEN p_new_status = 'delivered'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_new_status = 'cancelled' THEN
    UPDATE service_requests
    SET status = p_new_status, cancelled_at = now(), cancel_reason = p_note
    WHERE id = p_request_id;
  ELSE
    UPDATE service_requests SET status = p_new_status WHERE id = p_request_id;
  END IF;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_request_id, 'status', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('request_id', p_request_id, 'previous_status', v_previous, 'status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) TO anon, authenticated;
-- Granted broadly (like is_admin() itself); is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_create_estimate(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_create_estimate(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_item jsonb;
  v_desc text;
  v_amount numeric;
  v_total numeric := 0;
  v_count int;
  v_version int;
  v_estimate_id uuid;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.status NOT IN ('received', 'diagnosing', 'awaiting-approval') THEN
    RAISE EXCEPTION 'invalid_transition:%->estimate', v_req.status USING ERRCODE = 'P0001';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
  END IF;

  v_count := jsonb_array_length(p_items);
  IF v_count < 1 OR v_count > 30 THEN
    RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    v_desc := btrim(coalesce(v_item ->> 'description', ''));
    IF v_desc = '' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    IF jsonb_typeof(v_item -> 'amount') <> 'number' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;
    v_amount := (v_item ->> 'amount')::numeric;
    IF v_amount < 0 THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    v_total := v_total + v_amount;
  END LOOP;

  -- Supersede any pending estimate for this request before inserting the new one.
  UPDATE service_estimates SET status = 'superseded' WHERE service_request_id = p_request_id AND status = 'pending';

  SELECT coalesce(max(version), 0) + 1 INTO v_version FROM service_estimates WHERE service_request_id = p_request_id;

  INSERT INTO service_estimates (service_request_id, version, items, total, note, status, created_by)
  VALUES (p_request_id, v_version, p_items, v_total, p_note, 'pending', auth.uid())
  RETURNING id INTO v_estimate_id;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests SET status = 'awaiting-approval' WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    p_request_id, 'estimate', v_req.status, 'awaiting-approval', 'admin', auth.uid(),
    coalesce(p_note, 'estimate v' || v_version || ' created, total ' || v_total)
  );

  RETURN jsonb_build_object('estimate_id', v_estimate_id, 'version', v_version, 'total', v_total);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) TO anon, authenticated;

-- ------------------------------------------------------------
-- customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_estimate service_estimates;
  v_req service_requests;
  v_new_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  -- Matching ownership in the same lookup means a wrong-owner estimate and a missing one produce the exact same
  -- NOT FOUND path below, the same way customer_cancel_order() hides another customer's order (Phase 3).
  SELECT e.* INTO v_estimate
  FROM service_estimates e
  JOIN service_requests sr ON sr.id = e.service_request_id
  WHERE e.id = p_estimate_id AND sr.user_id = v_uid
  FOR UPDATE OF e;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_estimate.status <> 'pending' THEN
    RAISE EXCEPTION 'estimate_not_pending' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = v_estimate.service_request_id FOR UPDATE;

  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_decision = 'approve' THEN
    UPDATE service_estimates
    SET status = 'approved', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    UPDATE service_requests SET status = 'in-service', approved_estimate_total = v_estimate.total WHERE id = v_req.id;
    v_new_status := 'in-service';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'approved', 'customer', v_uid, p_note);
  ELSE
    UPDATE service_estimates
    SET status = 'rejected', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    -- "estimate rejected - bike ready for collection" is an ORCH assumption (contract's Phase 6 section), flagged
    -- for the owner: a rejected estimate means the customer declined the proposed work, so the bike goes back to
    -- them as-is rather than staying in the workshop queue.
    UPDATE service_requests SET status = 'ready' WHERE id = v_req.id;
    v_new_status := 'ready';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'rejected', 'customer', v_uid, p_note);
  END IF;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    v_req.id, 'status', v_req.status, v_new_status, 'customer', v_uid,
    CASE WHEN p_decision = 'reject' THEN 'estimate rejected - bike ready for collection' ELSE NULL END
  );

  RETURN jsonb_build_object('estimate_id', p_estimate_id, 'decision', p_decision, 'status', v_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) TO anon, authenticated;
-- anon is granted on purpose, same reasoning as Phase 3's customer_cancel_order(): an anon call always has
-- auth.uid() IS NULL and hits the not_authenticated branch above immediately.

-- ------------------------------------------------------------
-- customer_cancel_service(p_request_id uuid, p_reason text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_cancel_service(p_request_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req service_requests;
  v_slot service_slots;
  v_slot_start timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.status NOT IN ('received', 'diagnosing') THEN
    RAISE EXCEPTION 'cannot_cancel:%', v_req.status USING ERRCODE = 'P0001';
  END IF;

  -- Legacy rows booked before Phase 2's scheduled_date column (or any row whose slot has since been removed)
  -- can't have their slot start computed, so they are always "too late to change" -- the contract's instruction.
  IF v_req.scheduled_date IS NULL THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_slot FROM service_slots WHERE id = v_req.service_time_slot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  v_slot_start := (v_req.scheduled_date + v_slot.start_time) AT TIME ZONE 'Asia/Kolkata';
  IF v_slot_start - now() < interval '24 hours' THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests SET status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_request_id, 'status', v_req.status, 'cancelled', 'customer', v_uid, p_reason);

  RETURN jsonb_build_object('request_id', p_request_id, 'status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_cancel_service(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_cancel_service(uuid, text) TO anon, authenticated;

-- ------------------------------------------------------------
-- customer_reschedule_service(p_request_id uuid, p_date date, p_slot_id text) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_reschedule_service(p_request_id uuid, p_date date, p_slot_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req service_requests;
  v_old_slot service_slots;
  v_old_slot_start timestamptz;
  v_dow int;
  v_new_slot service_slots;
  v_lock_key bigint;
  v_taken int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Reschedule is allowed only from `received` (the contract's Phase 6 table has no reschedule row for
  -- `diagnosing`, unlike cancel). `cannot_reschedule:<status>` is an ORCH-style assumption: the contract names the
  -- condition but not its error code, so this mirrors `cannot_cancel:<status>`'s shape; flagged in the handoff.
  IF v_req.status <> 'received' THEN
    RAISE EXCEPTION 'cannot_reschedule:%', v_req.status USING ERRCODE = 'P0001';
  END IF;

  IF v_req.scheduled_date IS NULL THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old_slot FROM service_slots WHERE id = v_req.service_time_slot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  v_old_slot_start := (v_req.scheduled_date + v_old_slot.start_time) AT TIME ZONE 'Asia/Kolkata';
  IF v_old_slot_start - now() < interval '24 hours' THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  -- New-slot validation mirrors create_service_request() (Phase 2) exactly, including the error codes.
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;
  v_dow := extract(isodow FROM p_date)::int; -- 1=Mon ... 5=Fri, 6=Sat, 7=Sun
  IF p_date < (now() AT TIME ZONE 'Asia/Kolkata')::date OR v_dow > 5 THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_new_slot FROM service_slots WHERE id = p_slot_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = 'P0001';
  END IF;

  -- Same advisory-lock key format as Phase 2's create_service_request(), scoped to (date, slot), so two
  -- concurrent reschedules into the last place can't both pass the count below before either has committed.
  v_lock_key := hashtext(p_date::text || p_slot_id)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  SELECT count(*) INTO v_taken
  FROM service_requests
  WHERE scheduled_date = p_date
    AND service_time_slot = p_slot_id
    AND status NOT IN ('denied', 'cancelled')
    AND id <> p_request_id; -- this request's own (old) slot row must not count against the new slot

  IF v_taken >= v_new_slot.capacity THEN
    RAISE EXCEPTION 'slot_full:%', p_slot_id USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests
  SET scheduled_date = p_date, service_date = p_date::text, service_time_slot = p_slot_id
  WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    p_request_id, 'schedule',
    v_req.scheduled_date::text || ' ' || v_req.service_time_slot,
    p_date::text || ' ' || p_slot_id,
    'customer', v_uid, NULL
  );

  RETURN jsonb_build_object('request_id', p_request_id, 'scheduled_date', p_date, 'slot_id', p_slot_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 6 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_reschedule_service(uuid, date, text);
-- REVOKE EXECUTE ON FUNCTION customer_cancel_service(uuid, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_cancel_service(uuid, text);
-- REVOKE EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_decide_estimate(uuid, text, text);
-- REVOKE EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_create_estimate(uuid, jsonb, text);
-- REVOKE EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_service_status(uuid, text, text);
-- DROP POLICY IF EXISTS "service_estimates_select" ON service_estimates;
-- DROP TABLE IF EXISTS service_estimates;
-- -- Run this file's rollback BEFORE 001's rollback: these objects reference columns and the table 001 adds.


-- ============================================================
-- NEXT: PHASE 7 (Delivery Tracking & Dispatch)
-- ============================================================

-- ============================================================
-- PRO-BIKERS PHASE 7 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 7: Delivery Tracking (Courier, Store Delivery, Pickup)
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-07/001_delivery_columns.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 7 - 001: DELIVERY COLUMNS + ORDER STATUS MODEL (10 values)
-- ============================================================
-- Adds the delivery/pickup columns to `orders` and replaces
-- `orders_order_status_check` (owned by Phase 7 per the contract's
-- "Function ownership" table) so it accepts the 10-value status model:
-- Phase 3's 7 values, plus `ready_for_pickup`, `delivery_failed` and
-- `returned`.
--
-- Affects: adds ten nullable/defaulted columns to `orders`
-- (delivery_preference, delivery_method, courier_name, tracking_number,
-- tracking_url, delivery_person, dispatched_at, delivered_at,
-- delivery_note, delivery_attempts); adds three new CHECK constraints on
-- those columns; replaces the `orders_order_status_check` CHECK
-- constraint added in supabase/sql/phase-03/001_order_status.sql with a
-- 10-value version (a strict superset of the 7-value one, so every row
-- that satisfied the old constraint still satisfies the new one).
-- Touches no existing order rows' data (every new column defaults to
-- NULL except `delivery_preference` which defaults to 'delivery' and
-- `delivery_attempts` which defaults to 0 - both safe defaults for
-- pre-Phase-7 orders, which were all `delivery` orders by definition).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS; each new CHECK constraint is
-- guarded by a pg_constraint lookup before being added; the
-- order_status CHECK is DROP CONSTRAINT IF EXISTS then re-added (so
-- re-running this file lands on the same constraint definition, not a
-- duplicate).
--
-- Requires supabase/sql/phase-03/001_order_status.sql to already be
-- applied (this file replaces the constraint that one added, and reads
-- `orders.order_status`'s existing values when validating the new
-- constraint).
-- ============================================================

-- ------------------------------------------------------------
-- New columns
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_preference text NOT NULL DEFAULT 'delivery';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_method text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_name text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_person text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_note text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_attempts int NOT NULL DEFAULT 0;

-- ------------------------------------------------------------
-- CHECK constraints on the new columns
-- ------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_delivery_preference_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_delivery_preference_check
      CHECK (delivery_preference IN ('delivery', 'pickup'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_delivery_method_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_delivery_method_check
      CHECK (delivery_method IS NULL OR delivery_method IN ('courier', 'store_delivery', 'pickup'));
  END IF;
END $$;

-- "must start with https:// when set" (contract, Phase 7 SQL layout).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_tracking_url_https_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_tracking_url_https_check
      CHECK (tracking_url IS NULL OR tracking_url LIKE 'https://%');
  END IF;
END $$;

-- ------------------------------------------------------------
-- orders_order_status_check: replaced with the 10-value model
-- ------------------------------------------------------------
-- Every value the old (Phase 3) 7-value constraint accepted is still
-- accepted here - the new list is a strict superset - so no existing
-- row can fail this VALIDATE, unlike Phase 3's own migration off the
-- legacy free-text statuses (which needed the NOT-VALID / count-unknown
-- dance because older rows genuinely held values the new model didn't
-- recognise at all). Nothing analogous is needed here.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_order_status_check
  CHECK (order_status IN (
    'placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery',
    'ready_for_pickup', 'delivery_failed', 'delivered', 'cancelled', 'returned'
  ))
  NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_order_status_check;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 7 must be reverted)
-- ============================================================
-- -- Restores the Phase 3 7-value constraint. Only safe if no order
-- -- currently holds 'ready_for_pickup', 'delivery_failed' or 'returned'
-- -- (check first: select count(*) from orders where order_status in
-- -- ('ready_for_pickup', 'delivery_failed', 'returned');) - otherwise
-- -- VALIDATE below fails and those rows must be re-triaged by hand first.
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
-- ALTER TABLE orders ADD CONSTRAINT orders_order_status_check
--   CHECK (order_status IN ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'));
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_tracking_url_https_check;
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_method_check;
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_preference_check;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivery_attempts;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivery_note;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivered_at;
-- ALTER TABLE orders DROP COLUMN IF EXISTS dispatched_at;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivery_person;
-- ALTER TABLE orders DROP COLUMN IF EXISTS tracking_url;
-- ALTER TABLE orders DROP COLUMN IF EXISTS tracking_number;
-- ALTER TABLE orders DROP COLUMN IF EXISTS courier_name;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivery_method;
-- ALTER TABLE orders DROP COLUMN IF EXISTS delivery_preference;
-- -- Run this file's rollback BEFORE 002's and 003's (those functions
-- -- reference these columns and the wider status set).


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-07/002_dispatch_and_status.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 7 - 002: admin_set_dispatch() (new), admin_set_order_status() (CREATE OR REPLACE)
-- ============================================================
-- Requires 001_delivery_columns.sql to already be applied (uses the new
-- `orders` columns and the 10-value order_status CHECK).
--
-- Affects: adds one new function (`admin_set_dispatch`); replaces one
-- existing function (`admin_set_order_status`, owned by Phase 7 per the
-- contract - "new statuses and method-aware transitions"). Touches no
-- existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- ERROR CODES introduced here (see docs/orchestration/phase-04-06-07-contract.md
-- "Phase 7" - the contract specifies `invalid_dispatch:<field>` and
-- `dispatch_details_required` exactly; it does not specify a code for
-- calling admin_set_dispatch while the order is in a status dispatch
-- cannot touch at all, so this file uses `dispatch_not_allowed:<status>`
-- for that case - flagged for the owner/ORCH as an assumption, same as
-- the "estimate rejected" note in the Phase 6 section of the contract.
-- ============================================================

-- ------------------------------------------------------------
-- admin_set_dispatch(p_order_id uuid, p_details jsonb) RETURNS jsonb
-- ------------------------------------------------------------
-- p_details shape (all optional except method): { method, courier_name,
-- tracking_number, tracking_url, delivery_person, note }. Dialog fields
-- per the contract's UI section: method, courier, AWB (tracking_number),
-- tracking URL, person, note.
CREATE OR REPLACE FUNCTION admin_set_dispatch(p_order_id uuid, p_details jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_method text;
  v_courier_name text;
  v_tracking_number text;
  v_tracking_url text;
  v_delivery_person text;
  v_note text;
  v_summary text;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- "It is allowed in confirmed, packed, shipped, out_for_delivery and delivery_failed."
  IF v_order.order_status NOT IN ('confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivery_failed') THEN
    RAISE EXCEPTION 'dispatch_not_allowed:%', v_order.order_status USING ERRCODE = 'P0001';
  END IF;

  v_method := p_details ->> 'method';
  IF v_method IS NULL OR v_method NOT IN ('courier', 'store_delivery', 'pickup') THEN
    RAISE EXCEPTION 'invalid_dispatch:method' USING ERRCODE = 'P0001';
  END IF;
  -- "pickup is only valid when delivery_preference = 'pickup'."
  IF v_method = 'pickup' AND v_order.delivery_preference <> 'pickup' THEN
    RAISE EXCEPTION 'invalid_dispatch:method' USING ERRCODE = 'P0001';
  END IF;

  v_courier_name := nullif(btrim(coalesce(p_details ->> 'courier_name', '')), '');
  IF v_courier_name IS NOT NULL AND length(v_courier_name) > 100 THEN
    RAISE EXCEPTION 'invalid_dispatch:courier_name' USING ERRCODE = 'P0001';
  END IF;

  v_tracking_number := nullif(btrim(coalesce(p_details ->> 'tracking_number', '')), '');
  IF v_tracking_number IS NOT NULL AND length(v_tracking_number) > 50 THEN
    RAISE EXCEPTION 'invalid_dispatch:tracking_number' USING ERRCODE = 'P0001';
  END IF;

  v_tracking_url := nullif(btrim(coalesce(p_details ->> 'tracking_url', '')), '');
  IF v_tracking_url IS NOT NULL AND (length(v_tracking_url) > 500 OR v_tracking_url NOT LIKE 'https://%') THEN
    RAISE EXCEPTION 'invalid_dispatch:tracking_url' USING ERRCODE = 'P0001';
  END IF;

  v_delivery_person := nullif(btrim(coalesce(p_details ->> 'delivery_person', '')), '');
  IF v_delivery_person IS NOT NULL AND length(v_delivery_person) > 100 THEN
    RAISE EXCEPTION 'invalid_dispatch:delivery_person' USING ERRCODE = 'P0001';
  END IF;

  v_note := nullif(btrim(coalesce(p_details ->> 'note', '')), '');
  IF v_note IS NOT NULL AND length(v_note) > 500 THEN
    RAISE EXCEPTION 'invalid_dispatch:note' USING ERRCODE = 'P0001';
  END IF;

  -- Not an order_status/payment_status change, so the orders_guard_status_payment
  -- trigger (Phase 3) never fires for this UPDATE - no set_config() needed.
  UPDATE orders
  SET delivery_method = v_method,
      courier_name = v_courier_name,
      tracking_number = v_tracking_number,
      tracking_url = v_tracking_url,
      delivery_person = v_delivery_person,
      delivery_note = coalesce(v_note, delivery_note),
      -- "It sets dispatched_at when it moves to shipped or out_for_delivery, if it
      -- is null" - read here as: if the order is *already* shipped/out_for_delivery
      -- (dispatch details edited/completed after the status moved) and dispatched_at
      -- was never stamped, stamp it now. The main-flow stamp (dispatch set while
      -- `packed`, then the status itself moves to shipped/out_for_delivery) is
      -- handled in admin_set_order_status below, where "moves to" has a literal
      -- transition to anchor to.
      dispatched_at = CASE
        WHEN order_status IN ('shipped', 'out_for_delivery') AND dispatched_at IS NULL THEN now()
        ELSE dispatched_at
      END,
      updated_at = now()
  WHERE id = p_order_id;

  v_summary := format(
    'Dispatch set: method=%s%s%s%s%s',
    v_method,
    CASE WHEN v_courier_name IS NOT NULL THEN ', courier=' || v_courier_name ELSE '' END,
    CASE WHEN v_tracking_number IS NOT NULL THEN ', AWB=' || v_tracking_number ELSE '' END,
    CASE WHEN v_delivery_person IS NOT NULL THEN ', person=' || v_delivery_person ELSE '' END,
    CASE WHEN v_note IS NOT NULL THEN ', note: ' || v_note ELSE '' END
  );

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'status', v_order.order_status, v_order.order_status, 'admin', auth.uid(), v_summary);

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'delivery_method', v_method,
    'courier_name', v_courier_name,
    'tracking_number', v_tracking_number,
    'tracking_url', v_tracking_url,
    'delivery_person', v_delivery_person
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_dispatch(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_dispatch(uuid, jsonb) TO anon, authenticated;
-- Granted broadly, like admin_set_order_status: is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_set_order_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
-- Same signature and return shape as Phase 3's version. Keeps the guard
-- GUC, the history row, the cancel fields and the exactly-once release
-- (now also triggered by `returned`, per the contract).
CREATE OR REPLACE FUNCTION admin_set_order_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_previous text;
  v_allowed boolean;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_status NOT IN (
    'placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery',
    'ready_for_pickup', 'delivery_failed', 'delivered', 'cancelled', 'returned'
  ) THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  v_previous := v_order.order_status;

  -- Phase 7 status model (contract "Phase 7" table).
  v_allowed := CASE v_previous
    WHEN 'placed' THEN p_new_status IN ('confirmed', 'cancelled')
    WHEN 'confirmed' THEN p_new_status IN ('packed', 'cancelled')
    WHEN 'packed' THEN p_new_status IN ('shipped', 'out_for_delivery', 'ready_for_pickup', 'cancelled')
    WHEN 'shipped' THEN p_new_status IN ('out_for_delivery', 'delivered', 'delivery_failed')
    WHEN 'out_for_delivery' THEN p_new_status IN ('delivered', 'delivery_failed')
    WHEN 'ready_for_pickup' THEN p_new_status IN ('delivered', 'cancelled')
    WHEN 'delivery_failed' THEN p_new_status IN ('out_for_delivery', 'shipped', 'cancelled')
    WHEN 'delivered' THEN p_new_status = 'returned'
    ELSE false -- cancelled, returned: terminal
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  -- Method-aware conditions out of `packed` (contract: "Admin may set (condition)").
  IF v_previous = 'packed' THEN
    IF p_new_status = 'shipped' THEN
      IF coalesce(v_order.delivery_method, '') <> 'courier'
         OR coalesce(btrim(v_order.courier_name), '') = ''
         OR coalesce(btrim(v_order.tracking_number), '') = '' THEN
        RAISE EXCEPTION 'dispatch_details_required' USING ERRCODE = 'P0001';
      END IF;
    ELSIF p_new_status = 'out_for_delivery' THEN
      IF coalesce(v_order.delivery_method, '') NOT IN ('store_delivery', 'courier') THEN
        RAISE EXCEPTION 'dispatch_details_required' USING ERRCODE = 'P0001';
      END IF;
    ELSIF p_new_status = 'ready_for_pickup' THEN
      IF coalesce(v_order.delivery_method, '') <> 'pickup' THEN
        RAISE EXCEPTION 'dispatch_details_required' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_order_change', 'on', true);

  UPDATE orders
  SET order_status = p_new_status,
      updated_at = now(),
      cancelled_at = CASE WHEN p_new_status = 'cancelled' THEN now() ELSE cancelled_at END,
      cancel_reason = CASE WHEN p_new_status = 'cancelled' THEN p_note ELSE cancel_reason END,
      cancelled_by = CASE WHEN p_new_status = 'cancelled' THEN auth.uid() ELSE cancelled_by END,
      -- "delivered sets delivered_at."
      delivered_at = CASE WHEN p_new_status = 'delivered' AND delivered_at IS NULL THEN now() ELSE delivered_at END,
      -- "delivery_failed increments delivery_attempts."
      delivery_attempts = CASE WHEN p_new_status = 'delivery_failed' THEN delivery_attempts + 1 ELSE delivery_attempts END,
      -- "It sets dispatched_at when it moves to shipped or out_for_delivery, if it is null."
      dispatched_at = CASE
        WHEN p_new_status IN ('shipped', 'out_for_delivery') AND dispatched_at IS NULL THEN now()
        ELSE dispatched_at
      END
  WHERE id = p_order_id;

  -- "cancelled (from any state) and returned call _release_order_stock. It releases
  -- exactly once ... so set the status first, then call the release" - done: the
  -- UPDATE above already landed before this PERFORM runs.
  IF p_new_status IN ('cancelled', 'returned') THEN
    PERFORM _release_order_stock(p_order_id);
  END IF;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'status', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('order_id', p_order_id, 'previous_status', v_previous, 'order_status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 7 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) FROM anon, authenticated;
-- -- Restores the Phase 3 body (supabase/sql/phase-03/002_order_rpcs.sql's
-- -- admin_set_order_status) - only meaningful together with 001's rollback
-- -- (the Phase 3 body never writes the new columns or new statuses, but the
-- -- CHECK constraint must also be back to the 7-value set or stale
-- -- 'ready_for_pickup'/'delivery_failed'/'returned' rows would still pass it).
-- REVOKE EXECUTE ON FUNCTION admin_set_dispatch(uuid, jsonb) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_dispatch(uuid, jsonb);


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-07/003_create_order_v3.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 7 - 003: create_order() v3 (delivery_preference, pickup address rule)
-- ============================================================
-- CREATE OR REPLACE of Phase 3's create_order() (same name, same
-- parameters, same return shape - callers on the frontend do not
-- change). Behavioural changes from the Phase 3 version in
-- supabase/sql/phase-03/003_create_order_v2.sql:
--   1. reads p_customer->>'delivery_preference' (default 'delivery',
--      otherwise invalid_customer:delivery_preference) and stores it;
--   2. for 'pickup', `address` is optional (an empty value, or 10-500
--      characters if given at all) instead of being required.
-- Everything else - validation, locking, pricing, stock decrement,
-- per-phone open-order limit (still counted at order_status = 'placed'
-- only, per the contract), idempotency replay, the initial history row -
-- is unchanged from Phase 3.
--
-- Requires 001_delivery_columns.sql (the `delivery_preference` column
-- and its CHECK constraint) to already be applied.
--
-- Affects: replaces one function. Touches no existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

CREATE OR REPLACE FUNCTION create_order(
  p_items jsonb,
  p_customer jsonb,
  p_payment_method text,
  p_idempotency_key uuid,
  p_expected_total numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing orders;
  v_name text;
  v_phone text;
  v_address text;
  v_email text;
  v_delivery_preference text;
  v_item jsonb;
  v_pid_text text;
  v_pid uuid;
  v_qty int;
  v_variant_key text;
  v_product_ids uuid[];
  v_missing_id uuid;
  v_inactive_id uuid;
  v_line record;
  v_product record;
  v_variant_stock jsonb;
  v_current_variant_qty int;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
  v_backorder boolean;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_order_id uuid;
  v_order_number text;
  v_items_snapshot jsonb;
  v_open_orders_for_phone int;
BEGIN
  -- Step 1: idempotency replay. If this key was already used, return the
  -- order that was created then, and do not touch stock a second time.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'total_amount', v_existing.total_amount,
        'created', false
      );
    END IF;
  END IF;

  -- Step 2: validate the customer.
  v_name := btrim(coalesce(p_customer->>'name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_customer:name' USING ERRCODE = 'P0001';
  END IF;

  v_phone := regexp_replace(coalesce(p_customer->>'phone', ''), '\D', '', 'g');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_customer:phone' USING ERRCODE = 'P0001';
  END IF;

  -- Phase 7: delivery vs pickup (contract "Owner decisions" -> "Delivery").
  v_delivery_preference := coalesce(p_customer->>'delivery_preference', 'delivery');
  IF v_delivery_preference NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'invalid_customer:delivery_preference' USING ERRCODE = 'P0001';
  END IF;

  -- Abuse limit (owner decision, Phase 3): at most 2 orders in status
  -- 'placed' per phone number. The advisory lock is per-phone and
  -- transaction-scoped (pg_advisory_xact_lock releases automatically at
  -- COMMIT/ROLLBACK), so a second concurrent create_order() call for the
  -- same phone waits here until the first one finishes, instead of both
  -- reading the same pre-insert count and both passing. Unchanged by
  -- Phase 7: still counted at order_status = 'placed' only.
  PERFORM pg_advisory_xact_lock(hashtext('order-phone:' || v_phone));

  SELECT count(*) INTO v_open_orders_for_phone
  FROM orders
  WHERE customer_phone = v_phone AND order_status = 'placed';

  IF v_open_orders_for_phone >= 2 THEN
    RAISE EXCEPTION 'too_many_open_orders' USING ERRCODE = 'P0001';
  END IF;

  -- Phase 7: for 'pickup', the address is optional - an empty value, or
  -- 10-500 characters if the customer does give one. 'delivery' keeps
  -- the Phase 2/3 rule (always required, 10-500 characters).
  v_address := btrim(coalesce(p_customer->>'address', ''));
  IF v_delivery_preference = 'pickup' THEN
    IF v_address <> '' AND (length(v_address) < 10 OR length(v_address) > 500) THEN
      RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF length(v_address) < 10 OR length(v_address) > 500 THEN
      RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_email := btrim(coalesce(p_customer->>'email', ''));
  IF v_email <> '' THEN
    IF v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
      RAISE EXCEPTION 'invalid_customer:email' USING ERRCODE = 'P0001';
    END IF;
  ELSIF auth.uid() IS NOT NULL THEN
    -- auth.jwt() is '{}'::jsonb for anon (never null itself), so ->> on a
    -- missing key returns NULL, which is what we want when there is no
    -- session-derived email either.
    v_email := auth.jwt() ->> 'email';
  ELSE
    v_email := NULL;
  END IF;

  -- Step 3: payment method.
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = 'P0001';
  END IF;

  -- Step 4: validate the item list shape, then merge duplicate
  -- (product_id, variant_key) lines into a temp table.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  -- Defensive: a plain RPC call is its own transaction, so these never
  -- exist yet. But a test harness (or any other caller) that invokes
  -- create_order() more than once inside one BEGIN/ROLLBACK transaction
  -- would otherwise hit "relation already exists", since ON COMMIT DROP
  -- only fires at transaction end, not at function return.
  DROP TABLE IF EXISTS _order_lines;
  DROP TABLE IF EXISTS _locked_products;

  CREATE TEMP TABLE _order_lines (
    product_id uuid NOT NULL,
    variant_key text NOT NULL DEFAULT '', -- '' is the "no variant" sentinel; never a real variant key
    size text,
    color text,
    quantity int NOT NULL,
    unit_price numeric,
    line_total numeric,
    backorder boolean NOT NULL DEFAULT false,
    product_name text,
    brand text,
    image text,
    PRIMARY KEY (product_id, variant_key)
  ) ON COMMIT DROP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid_text := v_item ->> 'product_id';
    IF v_pid_text IS NULL OR v_pid_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'product_unavailable:%', coalesce(v_pid_text, 'null') USING ERRCODE = 'P0001';
    END IF;
    v_pid := v_pid_text::uuid;

    IF (v_item ->> 'quantity') IS NULL OR (v_item ->> 'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;
    v_qty := (v_item ->> 'quantity')::int;
    IF v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    v_variant_key := coalesce(v_item ->> 'variant_key', '');

    INSERT INTO _order_lines (product_id, variant_key, size, color, quantity)
    VALUES (v_pid, v_variant_key, v_item ->> 'size', v_item ->> 'color', v_qty)
    ON CONFLICT (product_id, variant_key) DO UPDATE
      SET quantity = _order_lines.quantity + EXCLUDED.quantity,
          size = EXCLUDED.size,
          color = EXCLUDED.color;
  END LOOP;

  -- Step 5: lock the affected product rows, ordered by id, in one
  -- statement, before any per-line work. PERFORM-ing a SELECT ... FOR
  -- UPDATE acquires the locks (in id order) without needing to shape its
  -- result; the rows are then (already locked) read into the temp table
  -- by a second, ordinary SELECT. This two-step form is used instead of
  -- `CREATE TABLE ... AS SELECT ... FOR UPDATE` because the locking
  -- clause's interaction with CTAS is not something that can be verified
  -- without a live database, while PERFORM + a plain SELECT is a
  -- well-documented plpgsql idiom.
  SELECT array_agg(DISTINCT product_id) INTO v_product_ids FROM _order_lines;

  PERFORM 1 FROM db_products WHERE id = ANY (v_product_ids) ORDER BY id FOR UPDATE;

  CREATE TEMP TABLE _locked_products ON COMMIT DROP AS
  SELECT p.id, p.name, p.brand, p.images, p.price, p.stock_quantity, p.stock_status,
         coalesce(p.variant_stock, '{}'::jsonb) AS variant_stock, p.is_active
  FROM db_products p
  WHERE p.id = ANY (v_product_ids);

  IF (SELECT count(*) FROM _locked_products) < coalesce(array_length(v_product_ids, 1), 0) THEN
    SELECT ol.product_id INTO v_missing_id
    FROM _order_lines ol
    LEFT JOIN _locked_products lp ON lp.id = ol.product_id
    WHERE lp.id IS NULL
    LIMIT 1;
    RAISE EXCEPTION 'product_unavailable:%', v_missing_id USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_inactive_id FROM _locked_products WHERE is_active IS NOT TRUE LIMIT 1;
  IF v_inactive_id IS NOT NULL THEN
    RAISE EXCEPTION 'product_unavailable:%', v_inactive_id USING ERRCODE = 'P0001';
  END IF;

  -- Step 6 + 7: variant handling, stock decrement, stock_status recompute.
  -- Lines are processed in a stable order so that two lines for the same
  -- product (two different variants) both see the other's effect on
  -- stock_quantity via _locked_products, which we update after each line.
  FOR v_line IN SELECT * FROM _order_lines ORDER BY product_id, variant_key
  LOOP
    SELECT * INTO v_product FROM _locked_products WHERE id = v_line.product_id;

    v_unit_price := v_product.price;
    v_variant_stock := v_product.variant_stock;

    IF v_variant_stock IS NOT NULL AND v_variant_stock <> '{}'::jsonb THEN
      IF v_line.variant_key = '' THEN
        RAISE EXCEPTION 'variant_required:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;
      IF NOT (v_variant_stock ? v_line.variant_key) THEN
        RAISE EXCEPTION 'invalid_variant:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;

      v_current_variant_qty := (v_variant_stock ->> v_line.variant_key)::int;

      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_variant_stock := v_variant_stock;
        v_new_stock_qty := v_product.stock_quantity;
      ELSE
        IF v_current_variant_qty < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_variant_stock := jsonb_set(
          v_variant_stock,
          ARRAY[v_line.variant_key],
          to_jsonb(greatest(v_current_variant_qty - v_line.quantity, 0))
        );
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
      END IF;
    ELSE
      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_stock_qty := v_product.stock_quantity;
        v_new_variant_stock := v_variant_stock;
      ELSE
        IF v_product.stock_quantity < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
        v_new_variant_stock := v_variant_stock;
      END IF;
    END IF;

    -- Only recompute stock_status when the current value is one of the
    -- machine-managed ones. Anything else ('Arriving Soon', ...) is left
    -- exactly as it was, even if stock_quantity just hit 0.
    IF v_product.stock_status IN ('In Stock', 'Limited Stock', 'Out of Stock')
       OR v_product.stock_status ~ '^[0-9]+ left$' THEN
      v_new_stock_status := CASE
        WHEN v_new_stock_qty = 0 THEN 'Out of Stock'
        WHEN v_new_stock_qty <= 5 THEN 'Limited Stock'
        ELSE 'In Stock'
      END;
    ELSE
      v_new_stock_status := v_product.stock_status;
    END IF;

    UPDATE _locked_products
    SET stock_quantity = v_new_stock_qty,
        variant_stock = v_new_variant_stock,
        stock_status = v_new_stock_status
    WHERE id = v_line.product_id;

    v_line_total := v_unit_price * v_line.quantity;
    v_subtotal := v_subtotal + v_line_total;

    UPDATE _order_lines
    SET unit_price = v_unit_price,
        line_total = v_line_total,
        backorder = v_backorder,
        product_name = v_product.name,
        brand = v_product.brand,
        image = CASE WHEN v_product.images IS NOT NULL AND array_length(v_product.images, 1) > 0
                     THEN v_product.images[1] ELSE NULL END
    WHERE product_id = v_line.product_id AND variant_key = v_line.variant_key;
  END LOOP;

  -- Step 9/10: totals, and the price-tamper check.
  IF p_expected_total IS NOT NULL AND abs(p_expected_total - v_subtotal) > 0.01 THEN
    RAISE EXCEPTION 'price_changed' USING ERRCODE = 'P0001';
  END IF;

  -- Write the decremented stock back to db_products.
  UPDATE db_products p
  SET stock_quantity = lp.stock_quantity,
      variant_stock = lp.variant_stock,
      stock_status = lp.stock_status
  FROM _locked_products lp
  WHERE p.id = lp.id;

  -- Step 11: insert the order + order_items, in this same transaction.
  v_order_number := 'PB-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                    || '-' || lpad(nextval('order_number_seq')::text, 5, '0');

  SELECT jsonb_agg(jsonb_build_object(
    'product_id', product_id,
    'name', product_name,
    'brand', brand,
    'image', image,
    'size', size,
    'color', color,
    'variant_key', nullif(variant_key, ''),
    'quantity', quantity,
    'price', unit_price,
    'line_total', line_total
  )) INTO v_items_snapshot
  FROM _order_lines;

  INSERT INTO orders (
    user_id, customer_name, customer_email, customer_phone, delivery_address,
    delivery_preference, items, total_amount, subtotal, payment_method, payment_status,
    order_status, order_number, idempotency_key, created_at, updated_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone, v_address,
    v_delivery_preference, v_items_snapshot, v_subtotal, v_subtotal, p_payment_method, 'pending',
    'placed', v_order_number, p_idempotency_key, now(), now()
  )
  RETURNING id INTO v_order_id;

  INSERT INTO order_items (
    order_id, product_id, product_name, brand, image, size, color,
    variant_key, unit_price, quantity, line_total, backorder
  )
  SELECT v_order_id, product_id, product_name, brand, image, size, color,
         nullif(variant_key, ''), unit_price, quantity, line_total, backorder
  FROM _order_lines;

  -- Initial history row: 'guest' when there is no session, 'customer'
  -- when the order is linked to a signed-in account. Unchanged from Phase 3.
  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    v_order_id, 'status', NULL, 'placed',
    CASE WHEN auth.uid() IS NOT NULL THEN 'customer' ELSE 'guest' END,
    auth.uid(), NULL
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_subtotal,
    'created', true
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Covers a second, concurrent call with the same idempotency_key that
    -- raced past the Step-1 check before either had committed.
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'order_id', v_existing.id,
          'order_number', v_existing.order_number,
          'total_amount', v_existing.total_amount,
          'created', false
        );
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) TO anon, authenticated;

-- ============================================================
-- ROLLBACK
-- ============================================================
-- There is no clean "rollback" for a CREATE OR REPLACE: restoring the
-- Phase 3 body means re-running supabase/sql/phase-03/003_create_order_v2.sql's
-- create_order() definition, which only makes sense together with
-- rolling back 001_delivery_columns.sql (the Phase 3 body never writes
-- delivery_preference, but the column has a NOT NULL constraint with a
-- default, so leaving it in place after reverting is harmless either way).


-- ============================================================
-- NEXT: PHASE 5 (Notification Outbox & Triggers)
-- ============================================================

-- ============================================================
-- PRO-BIKERS PHASE 5 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 5: Notification Outbox & Trigger Functions
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/001_outbox.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 001: NOTIFICATION OUTBOX (app_settings, notification_outbox, event triggers)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md. Implements the transactional outbox: every
-- notification-worthy event (order placed, order status change, service booked, service
-- status change, estimate ready, service rescheduled) is recorded by an AFTER INSERT
-- trigger, inside the same transaction as the event itself, as a row in
-- `notification_outbox`. Nothing in this file sends an email - sending happens later,
-- outside this transaction, by the Edge Function (`supabase/functions/send-notifications/`)
-- via the RPCs in 002_notification_rpcs.sql.
--
-- Affects: adds two new tables (app_settings, notification_outbox), four new trigger
-- functions + triggers (on order_status_history, service_requests, service_status_history,
-- service_estimates), and two small internal helper functions. Touches no existing data -
-- these are AFTER INSERT triggers, so they only fire on rows written from this point
-- forward; nothing already in order_status_history / service_status_history is backfilled
-- into the outbox (and the backfill rows those tables already carry, from Phase 3's and
-- Phase 6's own migrations, are explicitly excluded below even if re-inserted by hand).
--
-- Idempotent: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS, the seed INSERT uses
-- ON CONFLICT DO NOTHING, CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS before CREATE
-- TRIGGER, DROP POLICY IF EXISTS before CREATE POLICY.
--
-- Requires supabase/sql/phase-03/001_order_status.sql (order_status_history) and
-- supabase/sql/phase-06/001_service_status.sql / 002_service_rpcs.sql (service_status_history,
-- service_estimates) to already be applied.
--
-- APPLY ORDER: 001 -> 002, applied together, back to back, in one sitting (same reasoning as
-- every other phase's README "Apply order" - 002_notification_rpcs.sql's claim/complete
-- RPCs operate on the table this file creates, though unlike Phase 3/6 there is no guard
-- trigger here that would reject anything in between: these triggers only ever INSERT, so
-- applying 001 alone is harmless, it just means outbox rows pile up with nothing yet able
-- to claim them until 002 is applied too).
-- ============================================================

-- ------------------------------------------------------------
-- app_settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO app_settings (key, value)
VALUES ('store_notify_email', ''), ('store_name', 'Pro Bikers')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

-- SELECT and UPDATE to admin only, per the contract. In practice every write also goes
-- through `admin_set_setting()` (002_notification_rpcs.sql), which whitelists the key and
-- validates the value before writing; this policy additionally allows an admin's direct
-- `.from('app_settings').update(...)` to succeed (the contract's literal instruction -
-- unlike notification_outbox, which has no client write policy at all). No INSERT/DELETE
-- policy: the two rows above are seeded once by this migration; there is no product need
-- to add or remove a setting from the client.
DROP POLICY IF EXISTS "app_settings_select" ON app_settings;
CREATE POLICY "app_settings_select" ON app_settings
  FOR SELECT
  USING (is_admin());

-- ORCH (integration): no client UPDATE policy. admin_set_setting() is the only writer, so its
-- whitelist and email validation cannot be bypassed with a direct PostgREST update.
DROP POLICY IF EXISTS "app_settings_update" ON app_settings;

-- ------------------------------------------------------------
-- notification_outbox
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  recipient text, -- NULL means skipped (no email on file for this audience)
  audience text CHECK (audience IN ('customer', 'store')),
  subject_ref uuid, -- the order or service request id
  payload jsonb NOT NULL,
  dedupe_key text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int NOT NULL DEFAULT 0,
  -- Doubles as "claimable not before this time" for BOTH 'pending' and 'sending' rows: a
  -- freshly-inserted pending row defaults to now() (claimable immediately); claim_notifications
  -- pushes it forward by 10 minutes while 'sending' (so a crashed worker's claim is retried,
  -- not retried every second); complete_notification pushes it forward again on a retriable
  -- failure, per the backoff schedule.
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS notification_outbox_status_next_attempt_idx
  ON notification_outbox (status, next_attempt_at);

ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;

-- SELECT to admin only. No INSERT/UPDATE/DELETE policy at all: rows are written exclusively
-- by the triggers below (SECURITY DEFINER, not subject to RLS) and by the service-role-only
-- RPCs in 002_notification_rpcs.sql (also SECURITY DEFINER). No client, admin or otherwise,
-- can write this table directly.
DROP POLICY IF EXISTS "notification_outbox_select" ON notification_outbox;
CREATE POLICY "notification_outbox_select" ON notification_outbox
  FOR SELECT
  USING (is_admin());

-- ------------------------------------------------------------
-- Internal helpers (not granted to anyone; called only from the SECURITY DEFINER trigger
-- functions below, which run with their owner's privileges and so need no EXECUTE grant of
-- their own on these, the same pattern as Phase 4's _release_order_stock()).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION _notification_store_name()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT value FROM app_settings WHERE key = 'store_name'), 'Pro Bikers');
$$;

REVOKE EXECUTE ON FUNCTION _notification_store_name() FROM PUBLIC, anon, authenticated;

-- The payload shared by `order_placed` and `order_status`: order number, customer name, the
-- items snapshot (already carries name/size/color/quantity/price/line_total - see
-- create_order()'s v_items_snapshot), the total, and tracking info when present. Carrying
-- everything the template needs means the Edge Function does no extra reads (contract).
CREATE OR REPLACE FUNCTION _notification_order_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'order_number', p_order.order_number,
    'customer_name', p_order.customer_name,
    'items', coalesce(p_order.items, '[]'::jsonb),
    'total_amount', p_order.total_amount,
    'delivery_preference', p_order.delivery_preference,
    'delivery_method', p_order.delivery_method,
    'courier_name', p_order.courier_name,
    'tracking_number', p_order.tracking_number,
    'tracking_url', p_order.tracking_url
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_payload(orders) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Event: order_placed, order_status (source: order_status_history)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_order_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_customer_email text;
  v_store_email text;
  v_payload jsonb;
BEGIN
  -- Only 'status' history rows notify. 'payment' rows (admin_set_payment_status, Phase 3)
  -- are not in the contract's event table.
  IF NEW.kind <> 'status' THEN
    RETURN NEW;
  END IF;

  -- Backfilled rows (Phase 3's own migration, or any future hand-run backfill written the
  -- same way) must never create outbox rows.
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; order_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_order.customer_email, '')), '');

  IF NEW.from_value IS NULL AND NEW.to_value = 'placed' THEN
    v_payload := _notification_order_payload(v_order);

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'order_placed', v_customer_email, 'customer', v_order.id, v_payload,
      'order_placed:' || v_order.id || ':customer',
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
    IF v_store_email IS NOT NULL THEN
      INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
      VALUES (
        'order_placed', v_store_email, 'store', v_order.id, v_payload,
        'order_placed:' || v_order.id || ':store', 'pending'
      )
      ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;

  -- `admin_set_dispatch` also inserts a 'status' history row, but with from_value =
  -- to_value (the order's status did not change) - IS DISTINCT FROM is false for that row,
  -- so it is correctly excluded here without a separate check.
  ELSIF NEW.from_value IS DISTINCT FROM NEW.to_value
        AND NEW.to_value IN ('confirmed', 'shipped', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'delivery_failed', 'cancelled', 'returned') THEN
    v_payload := _notification_order_payload(v_order) || jsonb_build_object('new_status', NEW.to_value);

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'order_status', v_customer_email, 'customer', v_order.id, v_payload,
      'order_status:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_order_status_history_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
CREATE TRIGGER notify_order_status_history
  AFTER INSERT ON order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_order_status_history_fn();

-- ------------------------------------------------------------
-- Event: service_booked (source: AFTER INSERT on service_requests)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_booked_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_email text;
  v_store_email text;
  v_payload jsonb;
BEGIN
  v_customer_email := nullif(btrim(coalesce(NEW.customer_email, '')), '');
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(NEW.reference, NEW.id::text),
    'customer_name', NEW.customer_name,
    'package_name', NEW.package_name,
    'service_date', NEW.service_date,
    'service_time_slot', NEW.service_time_slot,
    'total_price', NEW.total_price
  );

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
  VALUES (
    'service_booked', v_customer_email, 'customer', NEW.id, v_payload,
    'service_booked:' || NEW.id || ':customer',
    CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
  IF v_store_email IS NOT NULL THEN
    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_booked', v_store_email, 'store', NEW.id, v_payload,
      'service_booked:' || NEW.id || ':store', 'pending'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_booked_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
CREATE TRIGGER notify_service_booked
  AFTER INSERT ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_booked_fn();

-- ------------------------------------------------------------
-- Events: service_status, service_rescheduled (source: service_status_history)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_customer_email text;
  v_payload jsonb;
BEGIN
  -- Backfilled rows (Phase 6's own migration) must never create outbox rows. Phase 6's
  -- backfill only ever writes kind = 'status', but the check is kept general in case a
  -- future hand-run backfill writes some other kind the same way.
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; service_request_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_req.customer_email, '')), '');

  IF NEW.kind = 'status' AND NEW.to_value IN ('in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    v_payload := jsonb_build_object(
      'store_name', _notification_store_name(),
      'reference', coalesce(v_req.reference, v_req.id::text),
      'customer_name', v_req.customer_name,
      'package_name', v_req.package_name,
      'new_status', NEW.to_value
    );

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_status', v_customer_email, 'customer', v_req.id, v_payload,
      'service_status:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

  ELSIF NEW.kind = 'schedule' THEN
    -- v_req was read after this request's own UPDATE (same function call, earlier
    -- statement in the RPC) already committed within this transaction, so it already
    -- carries the NEW schedule, not the old one - exactly what the customer needs to see.
    v_payload := jsonb_build_object(
      'store_name', _notification_store_name(),
      'reference', coalesce(v_req.reference, v_req.id::text),
      'customer_name', v_req.customer_name,
      'package_name', v_req.package_name,
      'service_date', v_req.service_date,
      'service_time_slot', v_req.service_time_slot
    );

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_rescheduled', v_customer_email, 'customer', v_req.id, v_payload,
      'service_rescheduled:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_status_history_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
CREATE TRIGGER notify_service_status_history
  AFTER INSERT ON service_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_status_history_fn();

-- ------------------------------------------------------------
-- Event: estimate_ready (source: INSERT on service_estimates with status 'pending')
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_estimate_ready_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_customer_email text;
  v_payload jsonb;
BEGIN
  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; service_request_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_req.customer_email, '')), '');
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(v_req.reference, v_req.id::text),
    'customer_name', v_req.customer_name,
    'package_name', v_req.package_name,
    'items', NEW.items,
    'total', NEW.total
  );

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
  VALUES (
    'estimate_ready', v_customer_email, 'customer', NEW.service_request_id, v_payload,
    'estimate_ready:' || NEW.id,
    CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_estimate_ready_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
CREATE TRIGGER notify_estimate_ready
  AFTER INSERT ON service_estimates
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION notify_estimate_ready_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 5 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
-- DROP FUNCTION IF EXISTS notify_estimate_ready_fn();
-- DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
-- DROP FUNCTION IF EXISTS notify_service_status_history_fn();
-- DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
-- DROP FUNCTION IF EXISTS notify_service_booked_fn();
-- DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
-- DROP FUNCTION IF EXISTS notify_order_status_history_fn();
-- DROP FUNCTION IF EXISTS _notification_order_payload(orders);
-- DROP FUNCTION IF EXISTS _notification_store_name();
-- DROP POLICY IF EXISTS "notification_outbox_select" ON notification_outbox;
-- DROP TABLE IF EXISTS notification_outbox;
-- DROP POLICY IF EXISTS "app_settings_update" ON app_settings;
-- DROP POLICY IF EXISTS "app_settings_select" ON app_settings;
-- DROP TABLE IF EXISTS app_settings;
-- -- Run 002's rollback BEFORE this one: the RPCs there operate on notification_outbox/app_settings.


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/002_notification_rpcs.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 002: NOTIFICATION RPCs (claim, complete, admin retry, admin settings)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md "RPCs". Requires 001_outbox.sql to already be
-- applied (notification_outbox, app_settings).
--
-- Affects: adds four new functions. Touches no existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- Service-role-only functions: `claim_notifications` and `complete_notification` are
-- REVOKEd from PUBLIC, `anon` and `authenticated` explicitly, and GRANTed only to
-- `service_role`. PGlite (src/test/sql/phase05.test.ts) has no `service_role` JWT path to exercise through
-- `sb.as(...)`; the contract's own instruction is to call these as the superuser instead
-- (`sb.db.query(...)` / `sb.admin(...)`, which PGlite's harness never assigns a role to -
-- see src/test/sql/supabaseDb.ts). PostgreSQL superusers bypass every privilege check,
-- including a function's EXECUTE grant, so that path succeeds regardless of the GRANT
-- below; `sb.as({role: 'anon', ...}, ...)` / `sb.as({role: 'authenticated', ...}, ...)` on
-- the same call correctly hits "permission denied for function ..." because neither role
-- was ever granted EXECUTE. This mirrors exactly how Supabase itself enforces this in
-- production: PostgREST (anon/authenticated) and the Edge Function's service-role client
-- are different Postgres roles, and only service_role holds this GRANT.
-- ============================================================

-- ------------------------------------------------------------
-- claim_notifications(p_limit int DEFAULT 20) RETURNS SETOF notification_outbox
-- ------------------------------------------------------------
-- Claims up to p_limit rows that are 'pending' with next_attempt_at <= now(), or 'sending'
-- and stale (next_attempt_at <= now(), which claim_notifications itself always sets 10
-- minutes into the future when it claims a row - see the comment on that column in
-- 001_outbox.sql - so a 'sending' row only becomes claimable again once a worker has held
-- it past that window without ever calling complete_notification). FOR UPDATE SKIP LOCKED
-- so two concurrent callers never claim the same row.
CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT id FROM notification_outbox
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now()
    ORDER BY next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

-- REVOKE FROM PUBLIC alone is not enough here, unlike every admin_*/customer_* RPC
-- elsewhere in this codebase: Supabase's own default grants (and this repo's PGlite stub,
-- see src/test/sql/supabaseDb.ts's `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO
-- anon, authenticated, service_role`) give anon and authenticated EXECUTE on every new
-- function as a specific-role grant, not merely via PUBLIC - revoking PUBLIC's grant never
-- touches that. anon/authenticated must be revoked explicitly for a function to be truly
-- service_role-only.
REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- ------------------------------------------------------------
-- complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
-- ------------------------------------------------------------
-- On success: 'sent', with sent_at and provider_id set. On failure: back to 'pending' with
-- the next backoff delay (1, 5, 15 or 60 minutes, keyed off the attempt count
-- claim_notifications already incremented) while attempts < 5, otherwise 'failed'.
CREATE OR REPLACE FUNCTION complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL
    WHERE id = p_id;
  ELSIF v_row.attempts < 5 THEN
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = p_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          WHEN 4 THEN interval '60 minutes'
          ELSE interval '240 minutes'
        END)
    WHERE id = p_id;
  ELSE
    UPDATE notification_outbox
    SET status = 'failed', last_error = p_error
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) TO service_role;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_retry_notification(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_row.status <> 'failed' THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC in this codebase: is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_set_setting(p_key text, p_value text) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := coalesce(p_value, '');
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key NOT IN ('store_notify_email', 'store_name') THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND btrim(v_value) <> ''
     AND v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 5 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_setting(text, text);
-- REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_retry_notification(uuid);
-- REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM service_role;
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);
-- REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM service_role;
-- DROP FUNCTION IF EXISTS claim_notifications(int);
-- -- Run this file's rollback BEFORE 001's: these functions operate on the tables 001 adds.


-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/004_notification_events_v2.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 004: NOTIFICATION EVENTS v2 (store copies, enquiries, product queries, review
-- replies, per-recipient rate limit, permanent failures, corrected backoff, retention)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md, section "v2 (feature/email-notifications)".
--
-- Requires 001_outbox.sql and 002_notification_rpcs.sql to already be applied, plus the
-- Phase 3/6/7 objects they depend on. APPLY ORDER: 001 -> 002 -> 004. On a database that
-- already has 001 + 002, apply THIS FILE ONLY. 004 replaces (CREATE OR REPLACE) the four
-- trigger functions from 001 and redefines three RPCs from 002. If 002 is ever re-run
-- after 004, re-run 004 afterwards too: 002 would restore the v1 RPC bodies.
--
-- What changes:
--   1. notification_outbox gains `skip_reason` ('no_recipient' | 'invalid_recipient' |
--      'throttled') and a recipient/created_at index used by the rate limit.
--   2. Every trigger now enqueues through `_notify_enqueue()`, which:
--        - skips (skip_reason 'no_recipient') when there is no email;
--        - skips (skip_reason 'invalid_recipient') when the address is not a valid email;
--        - for CUSTOMER emails only, skips (skip_reason 'throttled') once that address has had
--          `customer_email_hourly_limit` (app_settings, default 10) non-skipped emails in the
--          last hour. This limits how far guest checkout/booking/contact forms (which accept
--          any typed address) can be used to send mail to a third party.
--      Store emails go through `_notify_store()` (store_notify_email; never throttled).
--   3. New events:
--        order_status (store copy)       when a CUSTOMER cancels an order
--        service_status (store copy)     when a CUSTOMER cancels a service
--        service_rescheduled (store)     when a CUSTOMER reschedules
--        estimate_decided (store)        when a CUSTOMER approves or rejects an estimate
--        enquiry_received (customer + store)   new row in `enquiries` (Contact page, cart enquiry)
--        product_query_received (store)        new row in `product_queries`
--        query_reply (customer)                admin sets/changes product_queries.admin_reply
--        review_reply (customer)               admin sets/changes product_reviews.admin_reply
--   4. Store payloads carry what the store needs to act (phone, email, address, payment
--      method, delivery preference, bike and problem details); customer payloads do not.
--      Payloads also carry `placed_at`, slot labels, and `has_account` (drives dashboard links).
--   5. complete_notification(..., p_permanent boolean DEFAULT false): a permanent failure
--      (e.g. the provider rejected the address) is marked 'failed' at once, instead of being
--      retried. The backoff now matches the published schedule: 1 initial attempt + 5 retries
--      after 1, 5, 15, 60 and 240 minutes; 'failed' after the 6th failed attempt. A completion
--      for a row that is no longer 'sending' is ignored, so a late duplicate cannot overwrite
--      a newer state.
--   6. admin_retry_notification also re-queues 'throttled' skipped rows.
--   7. admin_set_setting whitelists two new keys: customer_email_hourly_limit (1-1000) and
--      notification_retention_days (7-3650). store_name must be 1-100 characters.
--   8. purge_notification_outbox(p_days int DEFAULT NULL), service_role only: deletes sent,
--      skipped and failed rows older than the retention period (app_settings
--      notification_retention_days, default 90). Scheduled daily in 003_schedule.sql.
--
-- Affects data: adds one nullable column and seeds two app_settings rows (ON CONFLICT DO
-- NOTHING). Existing outbox rows are untouched. The new triggers are AFTER INSERT / AFTER
-- UPDATE and only fire for rows written from now on; nothing is backfilled, so applying this
-- file sends no email for past enquiries, queries or replies.
--
-- Idempotent: ADD COLUMN / CREATE INDEX IF NOT EXISTS, ON CONFLICT DO NOTHING, CREATE OR
-- REPLACE FUNCTION, DROP FUNCTION IF EXISTS (old complete_notification signature), DROP
-- TRIGGER IF EXISTS before CREATE TRIGGER. Rollback section at the end.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Schema additions and settings
-- ------------------------------------------------------------
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS skip_reason text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_outbox_skip_reason_check') THEN
    ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_skip_reason_check
      CHECK (skip_reason IS NULL OR skip_reason IN ('no_recipient', 'invalid_recipient', 'throttled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS notification_outbox_customer_recipient_created_idx
  ON notification_outbox (lower(recipient), created_at)
  WHERE audience = 'customer';

CREATE INDEX IF NOT EXISTS notification_outbox_created_at_idx
  ON notification_outbox (created_at);

INSERT INTO app_settings (key, value)
VALUES ('customer_email_hourly_limit', '10'), ('notification_retention_days', '90')
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------
-- 2. Internal helpers (granted to nobody; called only from SECURITY DEFINER triggers/RPCs)
-- ------------------------------------------------------------

-- Reads a whole-number setting defensively: a malformed value can never break the business
-- transaction that fired the trigger (admin_set_setting also validates before writing).
CREATE OR REPLACE FUNCTION _notification_int_setting(p_key text, p_default int)
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,6}$' THEN btrim(value)::int END FROM app_settings WHERE key = p_key),
    p_default
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_int_setting(text, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION _notification_slot_label(p_slot text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT label FROM service_slots WHERE id = p_slot), p_slot);
$$;

REVOKE EXECUTE ON FUNCTION _notification_slot_label(text) FROM PUBLIC, anon, authenticated;

-- The single write path into notification_outbox for every trigger.
CREATE OR REPLACE FUNCTION _notify_enqueue(
  p_event text,
  p_audience text,
  p_recipient text,
  p_subject_ref uuid,
  p_payload jsonb,
  p_dedupe_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient text := nullif(btrim(coalesce(p_recipient, '')), '');
  v_status text := 'pending';
  v_reason text;
  v_limit int;
  v_recent int;
BEGIN
  IF v_recipient IS NULL THEN
    v_status := 'skipped';
    v_reason := 'no_recipient';
  ELSIF length(v_recipient) > 254 OR v_recipient !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    v_status := 'skipped';
    v_reason := 'invalid_recipient';
  ELSIF p_audience = 'customer' THEN
    v_limit := greatest(_notification_int_setting('customer_email_hourly_limit', 10), 1);
    -- Serialise concurrent inserts for the same address so the count below is exact.
    PERFORM pg_advisory_xact_lock(hashtext('notify-recipient:' || lower(v_recipient)));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'customer'
      AND lower(recipient) = lower(v_recipient)
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped';
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_reason := 'throttled';
    END IF;
  END IF;

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason)
  VALUES (p_event, v_recipient, p_audience, p_subject_ref, p_payload, p_dedupe_key, v_status, v_reason)
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_enqueue(text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- A store copy, only when store_notify_email is set. Never rate limited.
CREATE OR REPLACE FUNCTION _notify_store(p_event text, p_subject_ref uuid, p_payload jsonb, p_dedupe_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store_email text;
BEGIN
  SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
  IF v_store_email IS NULL THEN
    RETURN;
  END IF;
  PERFORM _notify_enqueue(p_event, 'store', v_store_email, p_subject_ref, p_payload, p_dedupe_key);
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_store(text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- Customer-facing order payload (same signature as 001; now also placed_at, payment_method
-- and has_account).
CREATE OR REPLACE FUNCTION _notification_order_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'order_number', p_order.order_number,
    'customer_name', p_order.customer_name,
    'items', coalesce(p_order.items, '[]'::jsonb),
    'total_amount', p_order.total_amount,
    'payment_method', p_order.payment_method,
    'delivery_preference', p_order.delivery_preference,
    'delivery_method', p_order.delivery_method,
    'courier_name', p_order.courier_name,
    'tracking_number', p_order.tracking_number,
    'tracking_url', p_order.tracking_url,
    'placed_at', p_order.created_at,
    'has_account', p_order.user_id IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_payload(orders) FROM PUBLIC, anon, authenticated;

-- Store-facing order payload: the customer payload plus the details needed to fulfil it.
CREATE OR REPLACE FUNCTION _notification_order_store_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _notification_order_payload(p_order) || jsonb_build_object(
    'customer_phone', p_order.customer_phone,
    'customer_email', p_order.customer_email,
    'delivery_address', p_order.delivery_address,
    'payment_status', p_order.payment_status
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_store_payload(orders) FROM PUBLIC, anon, authenticated;

-- Customer-facing service payload.
CREATE OR REPLACE FUNCTION _notification_service_payload(p_req service_requests)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(p_req.reference, p_req.id::text),
    'customer_name', p_req.customer_name,
    'package_name', p_req.package_name,
    'service_date', coalesce(p_req.scheduled_date::text, p_req.service_date),
    'service_time_slot', p_req.service_time_slot,
    'service_time_label', _notification_slot_label(p_req.service_time_slot),
    'total_price', p_req.total_price,
    'has_account', p_req.user_id IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_service_payload(service_requests) FROM PUBLIC, anon, authenticated;

-- Store-facing service payload.
CREATE OR REPLACE FUNCTION _notification_service_store_payload(p_req service_requests)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _notification_service_payload(p_req) || jsonb_build_object(
    'customer_phone', p_req.customer_phone,
    'customer_email', p_req.customer_email,
    'bike_brand', p_req.bike_brand,
    'bike_model', p_req.bike_model,
    'problem_description', left(coalesce(p_req.problem_description, ''), 1000),
    'priority_booking', p_req.priority_booking,
    'pickup_delivery', p_req.pickup_delivery
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_service_store_payload(service_requests) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 3. Order events (source: order_status_history) - replaces 001's function body
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_order_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
BEGIN
  IF NEW.kind <> 'status' THEN
    RETURN NEW;
  END IF;

  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.from_value IS NULL AND NEW.to_value = 'placed' THEN
    PERFORM _notify_enqueue('order_placed', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order), 'order_placed:' || v_order.id || ':customer');
    PERFORM _notify_store('order_placed', v_order.id,
      _notification_order_store_payload(v_order), 'order_placed:' || v_order.id || ':store');

  ELSIF NEW.from_value IS DISTINCT FROM NEW.to_value
        AND NEW.to_value IN ('confirmed', 'shipped', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'delivery_failed', 'cancelled', 'returned') THEN
    PERFORM _notify_enqueue('order_status', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order) || jsonb_build_object('new_status', NEW.to_value),
      'order_status:' || NEW.id);

    -- The store already knows about changes an admin makes; it needs to hear about a
    -- cancellation the customer made themselves.
    IF NEW.actor_role = 'customer' AND NEW.to_value = 'cancelled' THEN
      PERFORM _notify_store('order_status', v_order.id,
        _notification_order_store_payload(v_order) || jsonb_build_object(
          'new_status', NEW.to_value,
          'previous_status', NEW.from_value,
          'cancel_reason', left(coalesce(NEW.note, ''), 1000),
          'actor_role', NEW.actor_role
        ),
        'order_status:' || NEW.id || ':store');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_order_status_history_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
CREATE TRIGGER notify_order_status_history
  AFTER INSERT ON order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_order_status_history_fn();

-- ------------------------------------------------------------
-- 4. Service events - replaces 001's function bodies
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_booked_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('service_booked', 'customer', NEW.customer_email, NEW.id,
    _notification_service_payload(NEW), 'service_booked:' || NEW.id || ':customer');
  PERFORM _notify_store('service_booked', NEW.id,
    _notification_service_store_payload(NEW), 'service_booked:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_booked_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
CREATE TRIGGER notify_service_booked
  AFTER INSERT ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_booked_fn();

CREATE OR REPLACE FUNCTION notify_service_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_estimate service_estimates;
BEGIN
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.kind = 'status' AND NEW.to_value IN ('in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    PERFORM _notify_enqueue('service_status', 'customer', v_req.customer_email, v_req.id,
      _notification_service_payload(v_req) || jsonb_build_object('new_status', NEW.to_value),
      'service_status:' || NEW.id);

    IF NEW.actor_role = 'customer' AND NEW.to_value = 'cancelled' THEN
      PERFORM _notify_store('service_status', v_req.id,
        _notification_service_store_payload(v_req) || jsonb_build_object(
          'new_status', NEW.to_value,
          'previous_status', NEW.from_value,
          'cancel_reason', left(coalesce(NEW.note, ''), 1000),
          'actor_role', NEW.actor_role
        ),
        'service_status:' || NEW.id || ':store');
    END IF;

  ELSIF NEW.kind = 'schedule' THEN
    -- v_req already carries the new schedule (the RPC updates the row before writing history).
    PERFORM _notify_enqueue('service_rescheduled', 'customer', v_req.customer_email, v_req.id,
      _notification_service_payload(v_req), 'service_rescheduled:' || NEW.id);

    IF NEW.actor_role = 'customer' THEN
      PERFORM _notify_store('service_rescheduled', v_req.id,
        _notification_service_store_payload(v_req) || jsonb_build_object(
          'previous_schedule', NEW.from_value,
          'actor_role', NEW.actor_role
        ),
        'service_rescheduled:' || NEW.id || ':store');
    END IF;

  ELSIF NEW.kind = 'estimate' AND NEW.to_value IN ('approved', 'rejected') AND NEW.actor_role = 'customer' THEN
    SELECT * INTO v_estimate
    FROM service_estimates
    WHERE service_request_id = v_req.id AND status = NEW.to_value
    ORDER BY decided_at DESC NULLS LAST, created_at DESC
    LIMIT 1;

    PERFORM _notify_store('estimate_decided', v_req.id,
      _notification_service_store_payload(v_req) || jsonb_build_object(
        'decision', NEW.to_value,
        'estimate_total', v_estimate.total,
        'estimate_items', coalesce(v_estimate.items, '[]'::jsonb),
        'decision_note', left(coalesce(NEW.note, ''), 1000)
      ),
      'estimate_decided:' || NEW.id || ':store');
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_status_history_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
CREATE TRIGGER notify_service_status_history
  AFTER INSERT ON service_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_status_history_fn();

CREATE OR REPLACE FUNCTION notify_estimate_ready_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
BEGIN
  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  PERFORM _notify_enqueue('estimate_ready', 'customer', v_req.customer_email, NEW.service_request_id,
    _notification_service_payload(v_req) || jsonb_build_object(
      'estimate_id', NEW.id,
      'items', NEW.items,
      'total', NEW.total,
      'note', left(coalesce(NEW.note, ''), 1000)
    ),
    'estimate_ready:' || NEW.id);

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_estimate_ready_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
CREATE TRIGGER notify_estimate_ready
  AFTER INSERT ON service_estimates
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION notify_estimate_ready_fn();

-- ------------------------------------------------------------
-- 5. Enquiries, product queries, review replies (new)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_enquiry_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'customer_name', left(coalesce(NEW.name, ''), 200),
    'subject', left(coalesce(NEW.subject, ''), 200),
    'message', left(coalesce(NEW.message, ''), 4000),
    'received_at', NEW.created_at
  );

  PERFORM _notify_enqueue('enquiry_received', 'customer', NEW.email, NEW.id,
    v_payload, 'enquiry_received:' || NEW.id || ':customer');
  PERFORM _notify_store('enquiry_received', NEW.id,
    v_payload || jsonb_build_object('customer_email', NEW.email),
    'enquiry_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_enquiry_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_enquiry ON enquiries;
CREATE TRIGGER notify_enquiry
  AFTER INSERT ON enquiries
  FOR EACH ROW
  EXECUTE FUNCTION notify_enquiry_fn();

CREATE OR REPLACE FUNCTION notify_product_query_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_store('product_query_received', NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'customer_email', NEW.customer_email,
      'query_message', left(coalesce(NEW.query_message, ''), 4000),
      'received_at', NEW.created_at
    ),
    'product_query_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_product_query_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_product_query ON product_queries;
CREATE TRIGGER notify_product_query
  AFTER INSERT ON product_queries
  FOR EACH ROW
  EXECUTE FUNCTION notify_product_query_fn();

-- A reply email is sent each time the admin sets a NEW reply text. The dedupe key includes a
-- hash of the reply, so re-saving the same text never sends twice, while a corrected reply
-- does send.
CREATE OR REPLACE FUNCTION notify_query_reply_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('query_reply', 'customer', NEW.customer_email, NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'query_message', left(coalesce(NEW.query_message, ''), 4000),
      'reply_message', left(NEW.admin_reply, 4000)
    ),
    'query_reply:' || NEW.id || ':' || md5(NEW.admin_reply));
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_query_reply_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_query_reply ON product_queries;
CREATE TRIGGER notify_query_reply
  AFTER UPDATE OF admin_reply ON product_queries
  FOR EACH ROW
  WHEN (NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND btrim(coalesce(NEW.admin_reply, '')) <> '')
  EXECUTE FUNCTION notify_query_reply_fn();

CREATE OR REPLACE FUNCTION notify_review_reply_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('review_reply', 'customer', NEW.customer_email, NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'rating', NEW.rating,
      'review_text', left(coalesce(NEW.review_text, ''), 4000),
      'reply_message', left(NEW.admin_reply, 4000)
    ),
    'review_reply:' || NEW.id || ':' || md5(NEW.admin_reply));
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_review_reply_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_review_reply ON product_reviews;
CREATE TRIGGER notify_review_reply
  AFTER UPDATE OF admin_reply ON product_reviews
  FOR EACH ROW
  WHEN (NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND btrim(coalesce(NEW.admin_reply, '')) <> '')
  EXECUTE FUNCTION notify_review_reply_fn();

-- ------------------------------------------------------------
-- 6. RPCs (redefined from 002, plus purge)
-- ------------------------------------------------------------

-- The v1 signature (uuid, boolean, text, text) is replaced by one with p_permanent. Dropping it
-- first avoids leaving two overloads that PostgREST could not choose between.
DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);

CREATE OR REPLACE FUNCTION complete_notification(
  p_id uuid,
  p_ok boolean,
  p_error text DEFAULT NULL,
  p_provider_id text DEFAULT NULL,
  p_permanent boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_error text := left(p_error, 1000);
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Only a row this worker claimed can be completed. A late or duplicate completion (the row
  -- was already reclaimed and completed, or retried by an admin) changes nothing.
  IF v_row.status <> 'sending' THEN
    RETURN;
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL
    WHERE id = p_id;
  ELSIF coalesce(p_permanent, false) OR v_row.attempts >= 6 THEN
    UPDATE notification_outbox
    SET status = 'failed', last_error = v_error
    WHERE id = p_id;
  ELSE
    -- attempts was already incremented by claim_notifications: after attempt N fails, wait
    -- 1, 5, 15, 60, 240 minutes (N = 1..5). The 6th failure is final (branch above).
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = v_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          WHEN 4 THEN interval '60 minutes'
          ELSE interval '240 minutes'
        END)
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION admin_retry_notification(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Retriable: a failed send, or a customer email held back by the rate limit. A row skipped
  -- for having no (or an invalid) address can never be sent, so it is not retriable.
  IF NOT (v_row.status = 'failed'
          OR (v_row.status = 'skipped' AND v_row.skip_reason = 'throttled' AND v_row.recipient IS NOT NULL)) THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, skip_reason = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := btrim(coalesce(p_value, ''));
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key IS NULL OR p_key NOT IN ('store_notify_email', 'store_name', 'customer_email_hourly_limit', 'notification_retention_days') THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND v_value <> ''
     AND (length(v_value) > 254 OR v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_name' AND (v_value = '' OR length(v_value) > 100) THEN
    RAISE EXCEPTION 'invalid_setting:store_name' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'customer_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 1 OR v_value::int > 1000) THEN
    RAISE EXCEPTION 'invalid_setting:customer_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'notification_retention_days'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 7 OR v_value::int > 3650) THEN
    RAISE EXCEPTION 'invalid_setting:notification_retention_days' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION purge_notification_outbox(p_days int DEFAULT NULL)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days int := coalesce(p_days, _notification_int_setting('notification_retention_days', 90));
  v_deleted int;
BEGIN
  IF v_days < 7 THEN
    RAISE EXCEPTION 'invalid_retention' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM notification_outbox
  WHERE status IN ('sent', 'skipped', 'failed')
    AND created_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION purge_notification_outbox(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION purge_notification_outbox(int) TO service_role;

-- ============================================================
-- ROLLBACK (run manually, in this order, to return to the 001 + 002 behaviour)
-- ============================================================
-- DROP FUNCTION IF EXISTS purge_notification_outbox(int);
-- DROP TRIGGER IF EXISTS notify_review_reply ON product_reviews;
-- DROP FUNCTION IF EXISTS notify_review_reply_fn();
-- DROP TRIGGER IF EXISTS notify_query_reply ON product_queries;
-- DROP FUNCTION IF EXISTS notify_query_reply_fn();
-- DROP TRIGGER IF EXISTS notify_product_query ON product_queries;
-- DROP FUNCTION IF EXISTS notify_product_query_fn();
-- DROP TRIGGER IF EXISTS notify_enquiry ON enquiries;
-- DROP FUNCTION IF EXISTS notify_enquiry_fn();
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text, boolean);
-- -- Then re-run 001_outbox.sql and 002_notification_rpcs.sql (restores the v1 trigger
-- -- bodies, complete_notification(uuid, boolean, text, text), admin_retry_notification and
-- -- admin_set_setting), and IMMEDIATELY redeploy the v1 Edge Function, which does not send
-- -- p_permanent. Then:
-- DROP FUNCTION IF EXISTS _notification_service_store_payload(service_requests);
-- DROP FUNCTION IF EXISTS _notification_service_payload(service_requests);
-- DROP FUNCTION IF EXISTS _notification_order_store_payload(orders);
-- DROP FUNCTION IF EXISTS _notify_store(text, uuid, jsonb, text);
-- DROP FUNCTION IF EXISTS _notify_enqueue(text, text, text, uuid, jsonb, text);
-- DROP FUNCTION IF EXISTS _notification_slot_label(text);
-- DROP FUNCTION IF EXISTS _notification_int_setting(text, int);
-- DROP INDEX IF EXISTS notification_outbox_created_at_idx;
-- DROP INDEX IF EXISTS notification_outbox_customer_recipient_created_idx;
-- ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_skip_reason_check;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS skip_reason;
-- DELETE FROM app_settings WHERE key IN ('customer_email_hourly_limit', 'notification_retention_days');
-- -- Note: re-running 001 re-defines _notification_order_payload with the v1 payload shape.


-- ============================================================
-- NEXT: PHASE 8 (Accounting Export & Community Events)
-- ============================================================

-- ============================================================
-- PRO-BIKERS PHASE 8 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 8: Event Registrations & Zoho Accounting Export
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-08/001_event_registrations.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 8 - 001: EVENT REGISTRATIONS (Slice B's SQL, owned by Agent2)
-- ============================================================
-- See docs/orchestration/phase-08-contract.md, "Slice C" item 1. Gives
-- Slice B (Agent3's community/profile/admin UI) a real "Register" /
-- "cancel registration" flow backed by the database instead of the
-- `localStorage`-only approach the contract removes elsewhere.
--
-- Affects: adds one new table (event_registrations, empty until a
-- customer registers for an event) and three new functions. Touches no
-- existing data.
--
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, DROP POLICY IF EXISTS
-- before every CREATE POLICY, CREATE OR REPLACE FUNCTION, and the
-- REVOKE/GRANT EXECUTE statements are all safe to repeat.
--
-- Security (2026-11-18 incident, see supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql):
-- every function below REVOKEs EXECUTE from PUBLIC, anon AND authenticated
-- explicitly before granting - Supabase's default privileges grant EXECUTE
-- on a new function to anon/authenticated directly, so `REVOKE ... FROM
-- PUBLIC` alone is not enough.
-- ============================================================

-- ------------------------------------------------------------
-- event_registrations
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES community_events (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS event_registrations_event_id_idx ON event_registrations (event_id);

ALTER TABLE event_registrations ENABLE ROW LEVEL SECURITY;

-- SELECT only: your own rows, or admin. There is no client INSERT/UPDATE/
-- DELETE policy at all - every write goes through the SECURITY DEFINER
-- RPCs below.
DROP POLICY IF EXISTS "event_registrations_select" ON event_registrations;
CREATE POLICY "event_registrations_select" ON event_registrations
  FOR SELECT
  USING (is_admin() OR user_id = auth.uid());

-- ------------------------------------------------------------
-- register_for_event(p_event_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
-- Idempotent on purpose: registering twice (or re-registering after a
-- cancel) always lands on 'registered' and never raises a duplicate-key
-- error, via the UNIQUE (event_id, user_id) upsert.
CREATE OR REPLACE FUNCTION register_for_event(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM community_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'event_not_found' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO event_registrations (event_id, user_id, status, updated_at)
  VALUES (p_event_id, v_uid, 'registered', now())
  ON CONFLICT (event_id, user_id) DO UPDATE
    SET status = 'registered', updated_at = now();

  RETURN jsonb_build_object('event_id', p_event_id, 'status', 'registered');
END;
$$;

REVOKE EXECUTE ON FUNCTION register_for_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION register_for_event(uuid) TO anon, authenticated;
-- anon is granted on purpose, same reasoning as create_service_request()'s siblings: an anon
-- call always has auth.uid() IS NULL and hits the not_authenticated branch above immediately.

-- ------------------------------------------------------------
-- cancel_event_registration(p_event_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION cancel_event_registration(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reg event_registrations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_reg
  FROM event_registrations
  WHERE event_id = p_event_id AND user_id = v_uid AND status = 'registered'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'registration_not_found' USING ERRCODE = 'P0001';
  END IF;

  UPDATE event_registrations SET status = 'cancelled', updated_at = now() WHERE id = v_reg.id;

  RETURN jsonb_build_object('event_id', p_event_id, 'status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION cancel_event_registration(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cancel_event_registration(uuid) TO anon, authenticated;

-- ------------------------------------------------------------
-- admin_event_registrations(p_event_id uuid) RETURNS TABLE (...)
-- ------------------------------------------------------------
-- Admin-only: the participant list for one event, joined to `profiles`
-- for a human-readable name and email (event_registrations itself only
-- has `user_id`). SECURITY DEFINER, so this join works regardless of the
-- caller's own SELECT privileges on `profiles`.
CREATE OR REPLACE FUNCTION admin_event_registrations(p_event_id uuid)
RETURNS TABLE (
  registration_id uuid,
  user_id uuid,
  full_name text,
  email text,
  status text,
  registered_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT r.id, r.user_id, p.full_name, coalesce(p.email, u.email), r.status, r.created_at
  FROM event_registrations r
  LEFT JOIN profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  WHERE r.event_id = p_event_id
  ORDER BY r.created_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_event_registrations(uuid) TO anon, authenticated;
-- Granted broadly (like every other admin_* RPC in this codebase); is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_event_registrations(uuid);
-- REVOKE EXECUTE ON FUNCTION cancel_event_registration(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS cancel_event_registration(uuid);
-- REVOKE EXECUTE ON FUNCTION register_for_event(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS register_for_event(uuid);
-- DROP POLICY IF EXISTS "event_registrations_select" ON event_registrations;
-- DROP INDEX IF EXISTS event_registrations_event_id_idx;
-- DROP TABLE IF EXISTS event_registrations;


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-08/002_accounting_export.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 8 - 002: ACCOUNTING EXPORT (admin_accounting_export)
-- ============================================================
-- See docs/orchestration/phase-08-contract.md, "Slice C" item 2, and
-- docs/research/zoho-books-inventory-evaluation.md SS2.3 ("Data mapping").
-- Feeds the admin "Accounting export" CSV download (src/lib/accountingCsv.ts,
-- src/components/admin/AccountingExport.tsx) one row per invoiceable line:
-- one row per `order_items` line of every order that reached `delivered_at`
-- in the requested range, and one row per service request that reached
-- status `delivered` in the range.
--
-- Requires supabase/sql/phase-03 (order_status_history), supabase/sql/phase-06
-- (service_status_history, service_requests.approved_estimate_total) and
-- supabase/sql/phase-07 (orders.delivered_at) to already be applied.
--
-- Affects: adds one function. Touches no existing data (read-only).
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- Security: SECURITY DEFINER with REVOKE ... FROM PUBLIC, anon, authenticated
-- before granting (2026-11-18 incident - see the hotfix file for why
-- `REVOKE ... FROM PUBLIC` alone is not enough against Supabase's default
-- grants). is_admin() is the real gate; anon/authenticated are only
-- granted EXECUTE so PostgREST will route the call there at all.
-- ============================================================

-- ------------------------------------------------------------
-- admin_accounting_export(p_from date, p_to date)
-- ------------------------------------------------------------
-- `kind` is 'order_line' or 'service'. Columns that don't apply to a given
-- kind are NULL (e.g. payment_method/payment_status for a service row;
-- variant for a service row holds the add-on summary instead, since there
-- is no size/colour concept for a workshop job). GST/HSN/tax columns are
-- deliberately not part of this function's output at all - the evaluation
-- doc SS2.3 and SS1 Q2/Q3/Q9 note that data does not exist anywhere in this
-- schema; the CSV builder (src/lib/accountingCsv.ts) is what adds the
-- blank placeholder columns, with a header note, per the contract.
CREATE OR REPLACE FUNCTION admin_accounting_export(p_from date, p_to date)
RETURNS TABLE (
  kind text,
  doc_number text,
  doc_date date,
  customer_name text,
  customer_email text,
  customer_phone text,
  payment_method text,
  payment_status text,
  item_name text,
  variant text,
  quantity int,
  unit_price numeric,
  line_total numeric,
  doc_total numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = 'P0001';
  END IF;

  -- "at most 366 days" (contract): p_to - p_from is the number of days
  -- *between* the two dates, so an inclusive range of 366 calendar days
  -- (e.g. a leap-year year) is p_to - p_from = 365.
  IF (p_to - p_from) > 365 THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  -- One row per order_items line, for every order whose delivered_at (in
  -- Asia/Kolkata local date) falls inside [p_from, p_to]. Filtered by
  -- delivered_at itself, not by the order's *current* order_status: a
  -- delivered order that is later returned keeps its delivered_at, and
  -- the sale genuinely happened in this window (the return is a separate
  -- later event with its own stock_movements ledger row, per Phase 4).
  SELECT
    'order_line'::text AS kind,
    o.order_number AS doc_number,
    (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date AS doc_date,
    o.customer_name,
    o.customer_email,
    o.customer_phone,
    o.payment_method,
    o.payment_status,
    oi.product_name AS item_name,
    oi.variant_key AS variant,
    oi.quantity,
    oi.unit_price,
    oi.line_total,
    o.total_amount AS doc_total
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  WHERE o.delivered_at IS NOT NULL
    AND (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to

  UNION ALL

  -- One row per service request whose most recent transition into
  -- `delivered` (service_status_history has at most one, since `delivered`
  -- is a terminal state - see admin_set_service_status()'s transition
  -- table) falls inside [p_from, p_to].
  SELECT
    'service'::text AS kind,
    sr.reference AS doc_number,
    (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date AS doc_date,
    sr.customer_name,
    sr.customer_email,
    sr.customer_phone,
    NULL::text AS payment_method,
    NULL::text AS payment_status,
    sr.package_name AS item_name,
    nullif(
      concat_ws(', ', CASE WHEN sr.pickup_delivery THEN 'Pickup & delivery' END, CASE WHEN sr.priority_booking THEN 'Priority booking' END),
      ''
    ) AS variant,
    1 AS quantity,
    coalesce(sr.approved_estimate_total, sr.total_price) AS unit_price,
    coalesce(sr.approved_estimate_total, sr.total_price) AS line_total,
    coalesce(sr.approved_estimate_total, sr.total_price) AS doc_total
  FROM service_requests sr
  JOIN (
    SELECT DISTINCT ON (h.service_request_id) h.service_request_id, h.created_at AS delivered_at
    FROM service_status_history h
    WHERE h.kind = 'status' AND h.to_value = 'delivered'
    ORDER BY h.service_request_id, h.created_at DESC
  ) d ON d.service_request_id = sr.id
  WHERE sr.status = 'delivered'
    AND (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to

  ORDER BY 3, 1, 2;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_accounting_export(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_accounting_export(date, date) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually if this file must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_accounting_export(date, date) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_accounting_export(date, date);

