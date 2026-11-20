-- ============================================================
-- Phase 9 - 004: create_order() v4 (phone normalisation, bound idempotency, length caps,
-- auto-expiry of unconfirmed orders)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (normalize_phone(), the unconfirmed_order_ttl_hours setting)
-- and Phase 7 (supabase/sql/phase-07/003_create_order_v3.sql, the function this CREATE OR REPLACEs)
-- to already be applied.
--
-- CREATE OR REPLACE of create_order(): same name, same parameters, same return shape - callers on the
-- frontend do not change. Keeps every Phase 7 behaviour (delivery_preference, pickup address rule,
-- pricing, locking, stock decrement) byte-for-byte except:
--   P9-03(a) the stored phone and the per-phone open-order count both use normalize_phone(), so
--       "+91 9000000001", "919000000001" and "9000000001" are all the same number for the limit.
--   P9-08  idempotency replay is bound to the caller: a replayed key returns the cached order only
--       when `v_existing.user_id IS NOT DISTINCT FROM auth.uid()` AND the (normalised) phone matches;
--       otherwise `idempotency_conflict`. This moves the replay check to AFTER the phone is parsed and
--       normalised (it has to be, to compare it), so a malformed phone/name on a replay call is now
--       also validated rather than skipped - that is a strictly stricter check, not a behaviour used by
--       any legitimate caller (the frontend always sends the real customer details with every call,
--       replay or not).
--   P9-11  order line length caps: `size`/`color` at most 50 characters, `variant_key` at most 100.
--       `invalid_quantity` is the wrong code for this, so these use `invalid_request:<field>` (already
--       handled generically by src/lib/cart.ts's `invalid_request` case).
--
-- Also adds expire_unconfirmed_orders(), service_role only (P9-03b): cancels orders still 'placed' and
-- older than app_settings.unconfirmed_order_ttl_hours (default 24), releasing their stock through the
-- existing _release_order_stock() - the same exactly-once release every other cancellation path uses.
-- Scheduled hourly by the (owner-applied) 003_schedule.sql.
--
-- Affects: replaces one function, adds one function. Touches no existing data by itself - every data
-- change happens later, when a caller invokes create_order(), or the cron invokes
-- expire_unconfirmed_orders().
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
  v_size text;
  v_color text;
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
  -- Step 2: validate the customer. Moved ahead of the idempotency replay check (originally Step 1):
  -- P9-08 needs the normalised phone to decide whether a replay belongs to the same caller.
  v_name := btrim(coalesce(p_customer->>'name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_customer:name' USING ERRCODE = 'P0001';
  END IF;

  -- P9-03(a): normalise before validating length and before using it for storage/the per-phone limit.
  v_phone := normalize_phone(p_customer->>'phone');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_customer:phone' USING ERRCODE = 'P0001';
  END IF;

  -- Step 1 (P9-08): idempotency replay, now bound to the caller. A replayed key returns the order
  -- created then ONLY if it belongs to this same caller (same auth.uid(), same normalised phone);
  -- otherwise this is someone else holding (or guessing) a leaked key, and the call is refused.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
        RETURN jsonb_build_object(
          'order_id', v_existing.id,
          'order_number', v_existing.order_number,
          'total_amount', v_existing.total_amount,
          'created', false
        );
      END IF;
      RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
    END IF;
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
  -- Phase 7/9: still counted at order_status = 'placed' only, now on the
  -- normalised phone (P9-03a), which is what closes the "+91 prefix" bypass.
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

    -- P9-11: length caps on free-text order line fields.
    v_size := v_item ->> 'size';
    IF v_size IS NOT NULL AND length(v_size) > 50 THEN
      RAISE EXCEPTION 'invalid_request:size' USING ERRCODE = 'P0001';
    END IF;
    v_color := v_item ->> 'color';
    IF v_color IS NOT NULL AND length(v_color) > 50 THEN
      RAISE EXCEPTION 'invalid_request:color' USING ERRCODE = 'P0001';
    END IF;

    v_variant_key := coalesce(v_item ->> 'variant_key', '');
    IF length(v_variant_key) > 100 THEN
      RAISE EXCEPTION 'invalid_request:variant_key' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO _order_lines (product_id, variant_key, size, color, quantity)
    VALUES (v_pid, v_variant_key, v_size, v_color, v_qty)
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
    -- raced past the Step-1 check before either had committed. Same P9-08
    -- ownership check as the main path above.
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
          RETURN jsonb_build_object(
            'order_id', v_existing.id,
            'order_number', v_existing.order_number,
            'total_amount', v_existing.total_amount,
            'created', false
          );
        END IF;
        RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) TO anon, authenticated;

-- ------------------------------------------------------------
-- expire_unconfirmed_orders() RETURNS int - service_role only (P9-03b)
-- ------------------------------------------------------------
-- Cancels every order still 'placed' and older than app_settings.unconfirmed_order_ttl_hours (default
-- 24 hours), the same way admin_set_order_status(..., 'cancelled') does: sets cancelled_at/
-- cancel_reason, writes the history row, and releases stock through _release_order_stock() (exactly
-- once, via its own stock_released_at guard). actor_role is 'system' (not 'admin'/'customer'/'guest'):
-- this is an automatic consequence of time passing, not a decision a person made at this moment.
CREATE OR REPLACE FUNCTION expire_unconfirmed_orders()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ttl_hours int := greatest(_notification_int_setting('unconfirmed_order_ttl_hours', 24), 1);
  v_order record;
  v_count int := 0;
BEGIN
  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_order_change', 'on', true);

  FOR v_order IN
    SELECT id, order_status
    FROM orders
    WHERE order_status = 'placed' AND created_at < now() - make_interval(hours => v_ttl_hours)
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE orders
    SET order_status = 'cancelled',
        updated_at = now(),
        cancelled_at = now(),
        cancel_reason = 'expired: not confirmed in time',
        cancelled_by = NULL
    WHERE id = v_order.id;

    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_order.id, 'status', v_order.order_status, 'cancelled', 'system', NULL, 'expired: not confirmed in time');

    PERFORM _release_order_stock(v_order.id);

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so revoking
-- from PUBLIC alone is not enough (same incident as the 2026-11-18 hotfix).
REVOKE EXECUTE ON FUNCTION expire_unconfirmed_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_unconfirmed_orders() TO service_role;

-- ============================================================
-- ROLLBACK
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION expire_unconfirmed_orders() FROM service_role;
-- DROP FUNCTION IF EXISTS expire_unconfirmed_orders();
-- -- There is no clean "rollback" for create_order()'s CREATE OR REPLACE: restoring the Phase 7 body
-- -- means re-running supabase/sql/phase-07/003_create_order_v3.sql's definition.
