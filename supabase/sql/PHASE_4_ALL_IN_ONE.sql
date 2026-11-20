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
