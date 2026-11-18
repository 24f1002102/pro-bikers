-- ============================================================
-- Phase 3 - 002: ORDER LIFECYCLE RPCs
-- ============================================================
-- _release_order_stock() (internal), admin_set_order_status(),
-- customer_cancel_order(), admin_set_payment_status().
--
-- Requires 001_order_status.sql to already be applied (uses
-- order_status_history, orders.cancelled_at/cancel_reason/cancelled_by/
-- stock_released_at, and relies on the orders_guard_status_payment
-- trigger to block any UPDATE of order_status/payment_status that does
-- not go through one of these functions).
--
-- Affects: adds four new functions. Touches no existing data by itself
-- (every data change happens later, when a caller invokes one of them).
--
-- Idempotent: CREATE OR REPLACE FUNCTION, and REVOKE/GRANT EXECUTE
-- statements are safe to repeat.
-- ============================================================

-- ------------------------------------------------------------
-- _release_order_stock(p_order_id uuid) RETURNS void
-- ------------------------------------------------------------
-- Internal only - EXECUTE is revoked from PUBLIC and granted to nobody.
-- It is called exclusively from admin_set_order_status() and
-- customer_cancel_order() below, both SECURITY DEFINER functions owned by
-- the same role that owns this function; the owning role bypasses the
-- EXECUTE privilege check entirely; there is no grant for anon or
-- authenticated to call it directly, by RPC or otherwise.
--
-- Exactly once: guarded by orders.stock_released_at. Locks the order row
-- itself (FOR UPDATE) before checking that flag, so two concurrent cancel
-- attempts on the same order serialise instead of racing. Legacy orders
-- with no order_items rows release nothing but still get
-- stock_released_at stamped, per the contract.
CREATE OR REPLACE FUNCTION _release_order_stock(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released timestamptz;
  v_product_ids uuid[];
  v_line record;
  v_product record;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
BEGIN
  SELECT stock_released_at INTO v_released FROM orders WHERE id = p_order_id FOR UPDATE;

  IF v_released IS NOT NULL THEN
    RETURN;
  END IF;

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
    END LOOP;
  END IF;

  UPDATE orders SET stock_released_at = now() WHERE id = p_order_id;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so revoking from
-- PUBLIC alone is not enough (security fix 2026-11-18).
REVOKE EXECUTE ON FUNCTION _release_order_stock(uuid) FROM PUBLIC, anon, authenticated;
-- No GRANT at all: granted to nobody, per the contract.

-- ------------------------------------------------------------
-- admin_set_order_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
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

  IF p_new_status NOT IN ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  v_previous := v_order.order_status;

  v_allowed := CASE v_previous
    WHEN 'placed' THEN p_new_status IN ('confirmed', 'cancelled')
    WHEN 'confirmed' THEN p_new_status IN ('packed', 'cancelled')
    WHEN 'packed' THEN p_new_status IN ('shipped', 'out_for_delivery', 'cancelled')
    WHEN 'shipped' THEN p_new_status IN ('out_for_delivery', 'delivered')
    WHEN 'out_for_delivery' THEN p_new_status = 'delivered'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never
  -- leaks into another request.
  PERFORM set_config('probikers.allow_order_change', 'on', true);

  IF p_new_status = 'cancelled' THEN
    UPDATE orders
    SET order_status = p_new_status,
        updated_at = now(),
        cancelled_at = now(),
        cancel_reason = p_note,
        cancelled_by = auth.uid()
    WHERE id = p_order_id;

    PERFORM _release_order_stock(p_order_id);
  ELSE
    UPDATE orders
    SET order_status = p_new_status,
        updated_at = now()
    WHERE id = p_order_id;
  END IF;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'status', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('order_id', p_order_id, 'previous_status', v_previous, 'order_status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) TO anon, authenticated;
-- Granted broadly (like is_admin()); is_admin() is the real gate and
-- raises 'not_authorized' uniformly for anon and for a signed-in
-- non-admin, instead of letting Postgres's own permission-denied error
-- (a different shape) leak through for one of those two callers.

-- ------------------------------------------------------------
-- customer_cancel_order(p_order_id uuid, p_reason text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_cancel_order(p_order_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_order orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  -- Matching on user_id in the same lookup (rather than fetching by id and
  -- comparing after) means a wrong-owner order and a missing order produce
  -- the exact same NOT FOUND path below - the error never reveals that an
  -- order with this id exists but belongs to someone else.
  SELECT * INTO v_order FROM orders WHERE id = p_order_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.order_status <> 'placed' THEN
    RAISE EXCEPTION 'cannot_cancel:%', v_order.order_status USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);

  UPDATE orders
  SET order_status = 'cancelled',
      updated_at = now(),
      cancelled_at = now(),
      cancel_reason = p_reason,
      cancelled_by = v_uid
  WHERE id = p_order_id;

  PERFORM _release_order_stock(p_order_id);

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'status', 'placed', 'cancelled', 'customer', v_uid, p_reason);

  RETURN jsonb_build_object('order_id', p_order_id, 'order_status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_cancel_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_cancel_order(uuid, text) TO anon, authenticated;
-- anon is granted on purpose: an anon call always has auth.uid() IS NULL
-- and hits the not_authenticated branch above immediately: a guest is
-- told to contact the store (per the owner decision), never routed
-- through this RPC by the frontend, but the RPC itself still needs to be
-- able to say *why* it refused rather than erroring on the grant.

-- ------------------------------------------------------------
-- admin_set_payment_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_payment_status(p_order_id uuid, p_new_status text, p_note text DEFAULT NULL)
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

  v_previous := v_order.payment_status;

  v_allowed := CASE v_previous
    WHEN 'pending' THEN p_new_status IN ('paid', 'failed')
    WHEN 'failed' THEN p_new_status = 'paid'
    WHEN 'paid' THEN p_new_status = 'refunded'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_payment_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);

  UPDATE orders SET payment_status = p_new_status, updated_at = now() WHERE id = p_order_id;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'payment', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('order_id', p_order_id, 'previous_payment_status', v_previous, 'payment_status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_payment_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_payment_status(uuid, text, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 3 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_set_payment_status(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_payment_status(uuid, text, text);
-- REVOKE EXECUTE ON FUNCTION customer_cancel_order(uuid, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_cancel_order(uuid, text);
-- REVOKE EXECUTE ON FUNCTION admin_set_order_status(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_order_status(uuid, text, text);
-- DROP FUNCTION IF EXISTS _release_order_stock(uuid);
-- -- Run this file's rollback BEFORE 001's rollback: these functions
-- -- reference columns and the table that 001 adds.
