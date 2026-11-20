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
