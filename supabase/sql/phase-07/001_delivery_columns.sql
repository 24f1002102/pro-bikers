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
