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
