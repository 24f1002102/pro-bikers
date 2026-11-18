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
