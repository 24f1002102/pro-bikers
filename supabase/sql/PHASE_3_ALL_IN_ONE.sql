-- ============================================================
-- Phase 3 - 001: ORDER STATUS MODEL (mapping, columns, history table, guard trigger)
-- ============================================================
-- Introduces the 7-value order status machine
-- (placed -> confirmed -> packed -> shipped -> out_for_delivery -> delivered,
-- plus the terminal cancelled) and the append-only order_status_history
-- table that every status/payment change is recorded into.
--
-- Affects: remaps existing `orders.order_status` legacy values (an UPDATE,
-- not a destructive rewrite); adds four nullable columns to `orders`
-- (cancelled_at, cancel_reason, cancelled_by, stock_released_at); adds a
-- CHECK constraint on `orders.order_status`; adds a new, empty-until-backfilled
-- `order_status_history` table and backfills one row per existing order;
-- adds a BEFORE UPDATE trigger on `orders`.
--
-- Idempotent: the mapping UPDATEs only match legacy values (already-mapped
-- rows no longer match their WHERE clause on a second run), ADD COLUMN IF
-- NOT EXISTS, the CHECK constraint is guarded by a pg_constraint lookup,
-- CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS, DROP POLICY IF
-- EXISTS before CREATE POLICY, the backfill uses WHERE NOT EXISTS, and the
-- trigger is DROP TRIGGER IF EXISTS before CREATE TRIGGER.
--
-- APPLY ORDER (see supabase/sql/phase-03/README.md "Apply order" for the
-- full rollout discussion): 001 -> 002 -> 003, applied together, back to
-- back, in one sitting. This file adds a CHECK constraint that the OLD
-- (Phase 2) create_order() does not satisfy (it still writes the legacy
-- 'order placed'); 003_create_order_v2.sql is what fixes that. Between
-- this file committing and 003 committing, any call to the still-old
-- create_order() would raise a constraint violation. There is no
-- partial-apply SQL trick that removes this window (PostgreSQL enforces a
-- CHECK constraint added NOT VALID against every new row from the moment
-- it is added - NOT VALID only skips the initial scan of pre-existing
-- rows). The window is closed operationally, not structurally: apply
-- 001, 002 and 003 back to back with nothing else running against the
-- database in between (ideally by pasting all three into one SQL editor
-- tab and running them as one script, which Postgres treats as a single
-- implicit transaction when sent as one multi-statement query - that is
-- exactly how src/test/sql/phase03.test.ts applies them).
-- ============================================================

-- ------------------------------------------------------------
-- Legacy status mapping (applied once; a no-op on rows already mapped)
-- ------------------------------------------------------------
UPDATE orders
SET order_status = 'placed'
WHERE order_status IS NULL OR order_status IN ('order placed', 'to_be_delivered');

UPDATE orders
SET order_status = 'packed'
WHERE order_status = 'ready for dispatch';

UPDATE orders
SET order_status = 'out_for_delivery'
WHERE order_status = 'out for delivery';

-- 'delivered' (and 'cancelled', if present) already match a new value and
-- need no mapping. Anything else is an unrecognised legacy value: it is
-- left exactly as-is here, counted below, and reported by RAISE NOTICE so
-- it is not silently swallowed.

ALTER TABLE orders ALTER COLUMN order_status SET DEFAULT 'placed';

-- ------------------------------------------------------------
-- New columns (all nullable; existing rows are unaffected)
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users (id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_released_at timestamptz;

-- ------------------------------------------------------------
-- CHECK constraint, added NOT VALID then VALIDATEd when safe
-- ------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_order_status_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_order_status_check
      CHECK (order_status IN ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'))
      NOT VALID;
  END IF;
END $$;

-- VALIDATE scans existing rows. If any row still holds an unrecognised
-- legacy value (one the mapping above did not know about), VALIDATE would
-- fail the whole file; instead we count those rows, RAISE NOTICE how many
-- there are, and leave the constraint NOT VALID (it still rejects any new
-- write of a bad value from this point on - it just does not retroactively
-- reject the old, already-stored ones until someone fixes or re-validates
-- after cleaning them up).
DO $$
DECLARE
  v_unknown_count int;
BEGIN
  SELECT count(*) INTO v_unknown_count
  FROM orders
  WHERE order_status NOT IN ('placed', 'confirmed', 'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled');

  IF v_unknown_count > 0 THEN
    RAISE NOTICE 'orders_order_status_check left NOT VALID: % row(s) with an unmapped legacy order_status', v_unknown_count;
  ELSE
    ALTER TABLE orders VALIDATE CONSTRAINT orders_order_status_check;
  END IF;
END $$;

-- ------------------------------------------------------------
-- order_status_history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('status', 'payment')),
  from_value text,
  to_value text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'customer', 'guest', 'system')),
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_status_history_order_id_created_at_idx
  ON order_status_history (order_id, created_at);

ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;

-- SELECT only, via the parent order (own order, or admin). There are no
-- client INSERT/UPDATE/DELETE policies: history rows are written
-- exclusively by the Phase 3 RPCs (SECURITY DEFINER, not subject to RLS)
-- and by the backfill statement below (run as the migration owner).
DROP POLICY IF EXISTS "order_status_history_select" ON order_status_history;
CREATE POLICY "order_status_history_select" ON order_status_history
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM orders o WHERE o.id = order_status_history.order_id AND o.user_id = auth.uid()
    )
  );

-- Backfill: one history row per existing order that doesn't have one yet.
-- WHERE NOT EXISTS makes this idempotent, and it also means a second run
-- after 003 has started writing its own initial history rows for new
-- orders will correctly skip those orders (they already have a row).
INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, note, created_at)
SELECT o.id, 'status', NULL, o.order_status, 'system', 'backfill: phase 3 migration', o.created_at
FROM orders o
WHERE NOT EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id = o.id);

-- ------------------------------------------------------------
-- Guard trigger: order_status / payment_status change only via the RPCs
-- ------------------------------------------------------------
-- The Phase 3 RPCs set probikers.allow_order_change = 'on' (transaction-
-- local, via set_config(..., true)) immediately before the one UPDATE they
-- each issue. Any other UPDATE that touches order_status or payment_status
-- - including an admin's direct PostgREST `.from('orders').update(...)`,
-- which `orders_update` (005_rls_lockdown.sql) otherwise allows - is
-- rejected here instead. create_order()'s INSERT is a different statement
-- and is not seen by a BEFORE UPDATE trigger, so it is unaffected.
CREATE OR REPLACE FUNCTION orders_guard_status_payment_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (NEW.order_status IS DISTINCT FROM OLD.order_status OR NEW.payment_status IS DISTINCT FROM OLD.payment_status)
     AND coalesce(current_setting('probikers.allow_order_change', true), '') <> 'on' THEN
    RAISE EXCEPTION 'status_change_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_guard_status_payment ON orders;
CREATE TRIGGER orders_guard_status_payment
  BEFORE UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION orders_guard_status_payment_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 3 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS orders_guard_status_payment ON orders;
-- DROP FUNCTION IF EXISTS orders_guard_status_payment_fn();
-- DROP POLICY IF EXISTS "order_status_history_select" ON order_status_history;
-- DROP TABLE IF EXISTS order_status_history;
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
-- ALTER TABLE orders DROP COLUMN IF EXISTS stock_released_at;
-- ALTER TABLE orders DROP COLUMN IF EXISTS cancelled_by;
-- ALTER TABLE orders DROP COLUMN IF EXISTS cancel_reason;
-- ALTER TABLE orders DROP COLUMN IF EXISTS cancelled_at;
-- ALTER TABLE orders ALTER COLUMN order_status SET DEFAULT 'order placed';
-- -- The legacy -> new status mapping is NOT reversed: there is no way to
-- -- tell a row that started as 'order placed' apart from one that started
-- -- as 'to_be_delivered' or NULL once both have become 'placed'. Reverting
-- -- past this file means accepting that order_status values are now the
-- -- Phase 3 names; the Phase 2 frontend would need its own compatibility
-- -- mapping if it has to run again.


-- NEXT FILE --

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


-- NEXT FILE --

-- ============================================================
-- Phase 3 - 003: create_order() v2 (new status, initial history row, per-phone limit)
-- ============================================================
-- CREATE OR REPLACE of the Phase 2 create_order() (same name, same
-- parameters, same return shape - callers on the frontend do not change).
-- Three behavioural changes from the Phase 2 version in
-- supabase/sql/phase-02/002_orders_rpc.sql:
--   1. writes order_status = 'placed' instead of the legacy 'order placed';
--   2. writes one initial order_status_history row for the new order;
--   3. enforces the per-phone open-order limit (at most 2 orders in status
--      'placed' for the same phone number), under an advisory lock keyed
--      on the phone number so two concurrent checkouts from the same phone
--      cannot both slip past the count check.
-- Everything else (validation, locking, pricing, stock decrement,
-- idempotency replay) is unchanged from Phase 2.
--
-- Requires 001_order_status.sql (order_status_history table) to already
-- be applied - see that file's header and README.md "Apply order" for why
-- 001, 002 and 003 must be applied together, in this order, in one
-- sitting.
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

  -- Abuse limit (owner decision, Phase 3): at most 2 orders in status
  -- 'placed' per phone number. The advisory lock is per-phone and
  -- transaction-scoped (pg_advisory_xact_lock releases automatically at
  -- COMMIT/ROLLBACK), so a second concurrent create_order() call for the
  -- same phone waits here until the first one finishes, instead of both
  -- reading the same pre-insert count and both passing.
  PERFORM pg_advisory_xact_lock(hashtext('order-phone:' || v_phone));

  SELECT count(*) INTO v_open_orders_for_phone
  FROM orders
  WHERE customer_phone = v_phone AND order_status = 'placed';

  IF v_open_orders_for_phone >= 2 THEN
    RAISE EXCEPTION 'too_many_open_orders' USING ERRCODE = 'P0001';
  END IF;

  v_address := btrim(coalesce(p_customer->>'address', ''));
  IF length(v_address) < 10 OR length(v_address) > 500 THEN
    RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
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
  -- order_status is now 'placed' (Phase 3), not the Phase 2 'order placed'.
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
    items, total_amount, subtotal, payment_method, payment_status, order_status,
    order_number, idempotency_key, created_at, updated_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone, v_address,
    v_items_snapshot, v_subtotal, v_subtotal, p_payment_method, 'pending', 'placed',
    v_order_number, p_idempotency_key, now(), now()
  )
  RETURNING id INTO v_order_id;

  INSERT INTO order_items (
    order_id, product_id, product_name, brand, image, size, color,
    variant_key, unit_price, quantity, line_total, backorder
  )
  SELECT v_order_id, product_id, product_name, brand, image, size, color,
         nullif(variant_key, ''), unit_price, quantity, line_total, backorder
  FROM _order_lines;

  -- Initial history row (Phase 3): 'guest' when there is no session,
  -- 'customer' when the order is linked to a signed-in account.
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
-- Phase 2 body means re-running supabase/sql/phase-02/002_orders_rpc.sql's
-- create_order() definition. Do that only together with rolling back
-- 001_order_status.sql's CHECK constraint (otherwise the restored Phase 2
-- body's 'order placed' write is rejected by the still-present
-- constraint) and 002_order_rpcs.sql (which this file's create_order()
-- does not call, but which assumes the Phase 3 status model is in place).
