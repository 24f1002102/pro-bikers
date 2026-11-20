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
