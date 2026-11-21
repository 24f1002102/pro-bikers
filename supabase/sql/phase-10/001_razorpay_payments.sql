-- ============================================================
-- Phase 10 - 001: Razorpay online payments (database half)
-- ============================================================
-- Requires Phases 2-9 to already be applied (same stack as src/test/sql/functionGrants.test.ts).
--
-- What this adds:
--   1. orders.razorpay_order_id / razorpay_payment_id / paid_at (nullable; unique when set).
--   2. razorpay_webhook_events: append-only log of verified webhook deliveries, keyed on Razorpay's
--      x-razorpay-event-id, so a redelivered webhook is processed exactly once. RLS on, no policies:
--      only service_role (the Edge Functions) can touch it.
--   3. Four service_role-only RPCs used by the Edge Functions in supabase/functions/razorpay-*:
--        razorpay_attach_order(order_id, razorpay_order_id)   remember the Razorpay order for one of ours
--        razorpay_mark_paid(razorpay_order_id, payment_id, amount_paise, source)
--        razorpay_mark_failed(razorpay_order_id, payment_id, reason)
--        razorpay_record_webhook_event(event_id, event_type, payload)   webhook idempotency
--      None is callable by anon/authenticated: a browser can never mark an order paid. The Edge Functions
--      call them only after verifying a Razorpay HMAC signature, and razorpay_mark_paid re-checks the
--      amount against the order total itself.
--   4. create_order() v5: identical to phase-09/004 v4 except the payment-method whitelist now also
--      accepts 'razorpay'. 'upi' stays accepted so an already-open browser tab on the old bundle keeps
--      working; the new checkout no longer offers it.
--   5. expire_unconfirmed_orders() v2: never auto-cancels an order whose payment_status is 'paid'.
--      Without this, a prepaid order the admin has not confirmed within the TTL would be cancelled (and
--      its stock released) while the customer's money sits captured.
--
-- Payment state machine written by these RPCs (the existing guard trigger still blocks every other path):
--   pending -> paid      razorpay_mark_paid (verified signature + amount match)
--   failed  -> paid      razorpay_mark_paid (customer retried and succeeded)
--   pending -> failed    razorpay_mark_failed (never downgrades 'paid')
--   paid    -> paid      no-op when the payment id matches (duplicate verify/webhook)
--   'refunded' stays admin-only, via the existing admin_set_payment_status().
--
-- Affects: adds 3 nullable columns to orders (existing rows: all NULL), 1 new empty table, 4 new functions,
-- and CREATE OR REPLACEs create_order() and expire_unconfirmed_orders(). No existing row is modified.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE/INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION,
-- REVOKE/GRANT EXECUTE.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_order_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_payment_id text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_order_id_key ON orders (razorpay_order_id) WHERE razorpay_order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_razorpay_payment_id_key ON orders (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;

-- ------------------------------------------------------------
-- 2. Webhook event log (idempotency + audit)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS razorpay_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE razorpay_webhook_events ENABLE ROW LEVEL SECURITY;
-- No policies on purpose. Supabase's default privileges grant table access to anon/authenticated, so revoke
-- it explicitly as well (RLS already denies them; this is belt and braces).
REVOKE ALL ON razorpay_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON razorpay_webhook_events TO service_role;

-- ------------------------------------------------------------
-- 3a. razorpay_attach_order(p_order_id uuid, p_razorpay_order_id text) RETURNS jsonb
-- ------------------------------------------------------------
-- Stores the Razorpay order id for one of our orders, once. If the order already has one (a retry, or two
-- concurrent calls), the stored id wins and is returned, so the browser always reuses a single Razorpay
-- order - which is what lets a customer retry a failed payment against the same order. The losing
-- Razorpay order is simply never paid.
CREATE OR REPLACE FUNCTION razorpay_attach_order(p_order_id uuid, p_razorpay_order_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
BEGIN
  IF p_razorpay_order_id IS NULL OR p_razorpay_order_id !~ '^order_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_razorpay_order_id' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.razorpay_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('razorpay_order_id', v_order.razorpay_order_id, 'attached', false);
  END IF;

  -- Not a status/payment_status change, so the orders_guard_status_payment trigger does not object.
  UPDATE orders SET razorpay_order_id = p_razorpay_order_id, updated_at = now() WHERE id = p_order_id;
  RETURN jsonb_build_object('razorpay_order_id', p_razorpay_order_id, 'attached', true);
END;
$$;

-- ------------------------------------------------------------
-- 3b. razorpay_mark_paid(p_razorpay_order_id, p_razorpay_payment_id, p_amount_paise, p_source) RETURNS jsonb
-- ------------------------------------------------------------
-- p_source is 'verify' (the browser handler, after signature check) or 'webhook'. Both may arrive for the
-- same payment, in either order; the second is a no-op. Returns {result: ...}:
--   'paid'               this call moved the order to paid
--   'already_paid'       same payment id already recorded - nothing to do
--   'duplicate_payment'  the order was already paid by a DIFFERENT payment: the customer was charged twice.
--                        Nothing is changed; a history note is written so the admin refunds it.
--   'not_found'          no order carries this Razorpay order id (e.g. another product on the same account)
-- Raises 'amount_mismatch' when the captured amount differs from the order total - never marks such an
-- order paid.
CREATE OR REPLACE FUNCTION razorpay_mark_paid(
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_amount_paise bigint,
  p_source text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_expected bigint;
  v_note text;
BEGIN
  IF p_source IS NULL OR p_source NOT IN ('verify', 'webhook') THEN
    RAISE EXCEPTION 'invalid_source' USING ERRCODE = 'P0001';
  END IF;
  IF p_razorpay_payment_id IS NULL OR p_razorpay_payment_id !~ '^pay_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_razorpay_payment_id' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order FROM orders WHERE razorpay_order_id = p_razorpay_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_found');
  END IF;

  IF v_order.payment_status IN ('paid', 'refunded') THEN
    IF v_order.razorpay_payment_id = p_razorpay_payment_id THEN
      RETURN jsonb_build_object('result', 'already_paid', 'order_id', v_order.id, 'order_number', v_order.order_number);
    END IF;
    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_order.id, 'payment', v_order.payment_status, v_order.payment_status, 'system', NULL,
            'razorpay: second payment ' || p_razorpay_payment_id || ' captured for an already-paid order - refund it');
    RETURN jsonb_build_object('result', 'duplicate_payment', 'order_id', v_order.id, 'order_number', v_order.order_number);
  END IF;

  v_expected := round(v_order.total_amount * 100)::bigint;
  IF p_amount_paise IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'amount_mismatch:%:%', v_expected, p_amount_paise USING ERRCODE = 'P0001';
  END IF;

  v_note := 'razorpay ' || p_source || ': ' || p_razorpay_payment_id;
  IF v_order.order_status = 'cancelled' THEN
    -- Money arrived for an order that was already cancelled (e.g. auto-expired while the customer sat on
    -- the payment page). Record the truth - it is paid - and tell the admin to refund it.
    v_note := v_note || ' (order was already cancelled - refund it)';
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);
  UPDATE orders
  SET payment_status = 'paid',
      razorpay_payment_id = p_razorpay_payment_id,
      paid_at = now(),
      updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (v_order.id, 'payment', v_order.payment_status, 'paid', 'system', NULL, v_note);

  RETURN jsonb_build_object('result', 'paid', 'order_id', v_order.id, 'order_number', v_order.order_number);
END;
$$;

-- ------------------------------------------------------------
-- 3c. razorpay_mark_failed(p_razorpay_order_id, p_razorpay_payment_id, p_reason) RETURNS jsonb
-- ------------------------------------------------------------
-- Only pending -> failed. A failed attempt never overrides 'paid' (Razorpay can report a failed attempt
-- after a later attempt on the same order succeeded, and webhooks arrive out of order).
CREATE OR REPLACE FUNCTION razorpay_mark_failed(p_razorpay_order_id text, p_razorpay_payment_id text, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
BEGIN
  SELECT * INTO v_order FROM orders WHERE razorpay_order_id = p_razorpay_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_found');
  END IF;
  IF v_order.payment_status <> 'pending' THEN
    RETURN jsonb_build_object('result', 'ignored', 'payment_status', v_order.payment_status);
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);
  UPDATE orders SET payment_status = 'failed', updated_at = now() WHERE id = v_order.id;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (v_order.id, 'payment', 'pending', 'failed', 'system', NULL,
          left('razorpay: ' || coalesce(p_razorpay_payment_id, '?') || coalesce(' - ' || p_reason, ''), 500));

  RETURN jsonb_build_object('result', 'failed', 'order_id', v_order.id);
END;
$$;

-- ------------------------------------------------------------
-- 3d. razorpay_record_webhook_event(p_event_id, p_event_type, p_payload) RETURNS boolean
-- ------------------------------------------------------------
-- true = first time this event id is seen (process it); false = a redelivery (acknowledge and skip).
CREATE OR REPLACE FUNCTION razorpay_record_webhook_event(p_event_id text, p_event_type text, p_payload jsonb)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int;
BEGIN
  IF p_event_id IS NULL OR length(p_event_id) = 0 OR length(p_event_id) > 100 THEN
    RAISE EXCEPTION 'invalid_event_id' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO razorpay_webhook_events (event_id, event_type, payload)
  VALUES (p_event_id, coalesce(p_event_type, ''), coalesce(p_payload, '{}'::jsonb))
  ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted = 1;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so revoking from
-- PUBLIC alone is not enough (2026-11-18 incident). service_role only.
REVOKE EXECUTE ON FUNCTION razorpay_attach_order(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION razorpay_mark_paid(text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION razorpay_mark_failed(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION razorpay_record_webhook_event(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_attach_order(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION razorpay_mark_paid(text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION razorpay_mark_failed(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION razorpay_record_webhook_event(text, text, jsonb) TO service_role;

-- ------------------------------------------------------------
-- 4. create_order() v5 - phase-09/004 v4 verbatim, except Step 3 also accepts 'razorpay'
-- ------------------------------------------------------------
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
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi', 'razorpay') THEN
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
-- 5. expire_unconfirmed_orders() v2 - phase-09/004 v1 plus "AND payment_status <> 'paid'"
-- ------------------------------------------------------------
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
    WHERE order_status = 'placed'
      AND payment_status <> 'paid'
      AND created_at < now() - make_interval(hours => v_ttl_hours)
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

REVOKE EXECUTE ON FUNCTION expire_unconfirmed_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_unconfirmed_orders() TO service_role;

-- ============================================================
-- ROLLBACK (run manually, in this order)
-- ============================================================
-- -- Restore create_order() v4 and expire_unconfirmed_orders() v1 by re-running
-- -- supabase/sql/phase-09/004_orders.sql (it is idempotent). Do this BEFORE dropping anything below,
-- -- and only once no order with payment_method = 'razorpay' is still awaiting payment.
-- DROP FUNCTION IF EXISTS razorpay_record_webhook_event(text, text, jsonb);
-- DROP FUNCTION IF EXISTS razorpay_mark_failed(text, text, text);
-- DROP FUNCTION IF EXISTS razorpay_mark_paid(text, text, bigint, text);
-- DROP FUNCTION IF EXISTS razorpay_attach_order(uuid, text);
-- DROP TABLE IF EXISTS razorpay_webhook_events;
-- DROP INDEX IF EXISTS orders_razorpay_payment_id_key;
-- DROP INDEX IF EXISTS orders_razorpay_order_id_key;
-- -- Dropping the columns deletes the Razorpay references of every paid online order. Export them first:
-- --   SELECT id, order_number, razorpay_order_id, razorpay_payment_id, paid_at FROM orders WHERE razorpay_order_id IS NOT NULL;
-- ALTER TABLE orders DROP COLUMN IF EXISTS paid_at;
-- ALTER TABLE orders DROP COLUMN IF EXISTS razorpay_payment_id;
-- ALTER TABLE orders DROP COLUMN IF EXISTS razorpay_order_id;
