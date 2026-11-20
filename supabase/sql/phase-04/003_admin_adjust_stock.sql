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
