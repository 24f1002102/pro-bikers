-- ============================================================
-- Phase 10 - 004: Razorpay hardening (audit 2026-11-25: H1, H2, M1-M4)
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it (CLAUDE.md s5), in the Supabase SQL editor,
-- AFTER 001_razorpay_payments.sql and 002_payment_safeguards.sql, and BEFORE deploying the Edge Functions
-- from this branch (they read orders.payment_mode and call online_payments_allowed_for / razorpay_record_refund).
--
-- What it does
--   H1  Online payments are OFF until the owner turns them on, and test-mode payments can never pass for real ones.
--       - app_settings 'online_payments' = 'off' (default) | 'test' | 'live'.
--           off  : nobody sees or can place an online-payment order.
--           test : only admins and users listed in payment_testers can (Razorpay TEST keys); real customers
--                  keep seeing Cash on Delivery only.
--           live : every signed-in customer can (Razorpay LIVE keys).
--       - orders.payment_mode ('test'|'live') is stamped on every online order when it is created. The Edge
--         Functions refuse to take a payment when the key mode differs from the order's mode, and the admin
--         panel badges test-mode orders, so a test payment can never be mistaken for real money.
--       - orders_online_payment_gate (BEFORE INSERT): create_order() for 'razorpay' fails with
--         'online_payments_unavailable' (setting/role) or 'online_payment_requires_login' (guest). This is the
--         server-side gate; the checkout UI only mirrors it (online_payments_status()).
--   H2  admin_set_payment_status() v2: refuses every change on a 'razorpay' order
--       ('online_payment_managed_by_razorpay'). An online order becomes paid only through a verified Razorpay
--       payment and refunded only through a refund Razorpay accepted (razorpay-refund -> razorpay_record_refund).
--       COD / legacy UPI orders are unchanged.
--   M1  razorpay_refunds ledger + razorpay_record_refund() (service_role; called by the razorpay-refund Edge
--       Function only after Razorpay accepted the refund). The customer's "refund issued" email (002) is now
--       only ever triggered by a real refund. A refund of an extra payment (duplicate / amount mismatch) is
--       recorded without touching the order's own payment status.
--   M2  razorpay_mark_paid() v2: an amount mismatch is RECORDED (history note ending "refund it" -> store email
--       payment_refund_required / amount_mismatch) and returned as {result:'amount_mismatch'} instead of being
--       raised and rolled back with no trace. Still never marks such an order paid.
--   M3  razorpay_mark_paid() v2: the "second payment" note is written once per payment id, so the scheduled
--       reconcile can now re-scan recently paid orders for extra captured payments without flooding history.
--   M4  orders_guard_payment_columns (BEFORE UPDATE): total_amount, subtotal, payment_method, payment_mode,
--       razorpay_order_id, razorpay_payment_id and paid_at change only inside the payment RPCs (the same
--       probikers.allow_order_change flag the status guard uses). An admin's direct PostgREST update can no
--       longer rewrite payment evidence.
--   +   notify_online_payment_fn() v2: refund_reason 'amount_mismatch'; refund-required emails deduplicated per
--       payment id (a redelivered webhook no longer sends the store a second email).
--
-- Requires: phase-03, phase-05/004, phase-10/001, phase-10/002.
-- Data affected: adds 1 nullable column to orders (existing rows: NULL = not an online order / pre-004), two new
--   empty tables, one app_settings row ('online_payments' = 'off'). Existing razorpay orders created before this
--   file have payment_mode NULL; the Edge Functions treat NULL as 'test' (nothing is live before this file).
--   No existing row is modified.
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS, guarded constraint, ON CONFLICT DO NOTHING,
--   CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Columns, settings, tables
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_mode text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_mode_check') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_payment_mode_check CHECK (payment_mode IS NULL OR payment_mode IN ('test', 'live'));
  END IF;
END;
$$;

INSERT INTO app_settings (key, value) VALUES ('online_payments', 'off') ON CONFLICT (key) DO NOTHING;

-- Users allowed to pay online while online_payments = 'test' (admins always are). Owner-managed in the SQL editor:
--   INSERT INTO payment_testers (user_id, note) SELECT id, 'QA' FROM auth.users WHERE email = '<tester email>';
CREATE TABLE IF NOT EXISTS payment_testers (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE payment_testers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON payment_testers FROM PUBLIC, anon, authenticated;
GRANT ALL ON payment_testers TO service_role;

-- One row per refund Razorpay accepted. Admins can read it; only service_role (razorpay-refund) writes.
CREATE TABLE IF NOT EXISTS razorpay_refunds (
  refund_id text PRIMARY KEY CHECK (refund_id ~ '^rfnd_[A-Za-z0-9]+$'),
  order_id uuid NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
  payment_id text NOT NULL CHECK (payment_id ~ '^pay_[A-Za-z0-9]+$'),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL,
  requested_by uuid,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS razorpay_refunds_order_id_idx ON razorpay_refunds (order_id);
ALTER TABLE razorpay_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON razorpay_refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON razorpay_refunds TO authenticated;
GRANT ALL ON razorpay_refunds TO service_role;
DROP POLICY IF EXISTS "razorpay_refunds_select" ON razorpay_refunds;
CREATE POLICY "razorpay_refunds_select" ON razorpay_refunds FOR SELECT USING (is_admin());

-- ------------------------------------------------------------
-- 2. Who may pay online (H1)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION _online_payments_setting()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE lower(btrim(coalesce((SELECT value FROM app_settings WHERE key = 'online_payments'), 'off')))
    WHEN 'live' THEN 'live'
    WHEN 'test' THEN 'test'
    ELSE 'off'
  END;
$$;
REVOKE EXECUTE ON FUNCTION _online_payments_setting() FROM PUBLIC, anon, authenticated;

-- Service-role helper (the Edge Functions re-check it before taking a payment).
CREATE OR REPLACE FUNCTION online_payments_allowed_for(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE _online_payments_setting()
    WHEN 'live' THEN p_user IS NOT NULL
    WHEN 'test' THEN p_user IS NOT NULL AND (
      EXISTS (SELECT 1 FROM user_roles WHERE user_id = p_user AND role = 'admin')
      OR EXISTS (SELECT 1 FROM payment_testers WHERE user_id = p_user))
    ELSE false
  END;
$$;
REVOKE EXECUTE ON FUNCTION online_payments_allowed_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION online_payments_allowed_for(uuid) TO service_role;

-- Client: may the CALLER pay online, and in which mode? (Checkout shows "Pay Online" only when available.)
CREATE OR REPLACE FUNCTION online_payments_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'available', online_payments_allowed_for(auth.uid()),
    'mode', CASE WHEN online_payments_allowed_for(auth.uid()) THEN _online_payments_setting() ELSE 'off' END
  );
$$;
REVOKE EXECUTE ON FUNCTION online_payments_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION online_payments_status() TO anon, authenticated;

-- The server-side gate on create_order(): runs on its INSERT, so create_order() itself is not redefined.
CREATE OR REPLACE FUNCTION orders_online_payment_gate_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.payment_method = 'razorpay' THEN
    IF NEW.user_id IS NULL THEN
      RAISE EXCEPTION 'online_payment_requires_login' USING ERRCODE = 'P0001';
    END IF;
    IF NOT online_payments_allowed_for(NEW.user_id) THEN
      RAISE EXCEPTION 'online_payments_unavailable' USING ERRCODE = 'P0001';
    END IF;
    NEW.payment_mode := _online_payments_setting(); -- 'test' or 'live' (never 'off' here)
  ELSE
    NEW.payment_mode := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION orders_online_payment_gate_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_online_payment_gate ON orders;
CREATE TRIGGER orders_online_payment_gate
  BEFORE INSERT ON orders
  FOR EACH ROW
  EXECUTE FUNCTION orders_online_payment_gate_fn();

-- ------------------------------------------------------------
-- 3. Payment evidence changes only through the RPCs (M4)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION orders_guard_payment_columns_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (NEW.total_amount IS DISTINCT FROM OLD.total_amount
      OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
      OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
      OR NEW.payment_mode IS DISTINCT FROM OLD.payment_mode
      OR NEW.razorpay_order_id IS DISTINCT FROM OLD.razorpay_order_id
      OR NEW.razorpay_payment_id IS DISTINCT FROM OLD.razorpay_payment_id
      OR NEW.paid_at IS DISTINCT FROM OLD.paid_at)
     AND coalesce(current_setting('probikers.allow_order_change', true), '') <> 'on' THEN
    RAISE EXCEPTION 'payment_fields_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION orders_guard_payment_columns_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_guard_payment_columns ON orders;
CREATE TRIGGER orders_guard_payment_columns
  BEFORE UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION orders_guard_payment_columns_fn();

-- razorpay_attach_order v2: 001 verbatim plus the allow flag (it writes razorpay_order_id, now guarded) and a
-- payment_method check.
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
  IF v_order.payment_method IS DISTINCT FROM 'razorpay' THEN
    RAISE EXCEPTION 'not_an_online_order' USING ERRCODE = 'P0001';
  END IF;

  IF v_order.razorpay_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('razorpay_order_id', v_order.razorpay_order_id, 'attached', false);
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);
  UPDATE orders SET razorpay_order_id = p_razorpay_order_id, updated_at = now() WHERE id = p_order_id;
  RETURN jsonb_build_object('razorpay_order_id', p_razorpay_order_id, 'attached', true);
END;
$$;

-- ------------------------------------------------------------
-- 4. razorpay_mark_paid v2 (M2, M3) - same signature and results as 001, plus 'amount_mismatch'
-- ------------------------------------------------------------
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
    -- Written once per payment id: verify, webhook and reconcile may all report the same extra payment.
    IF NOT EXISTS (
      SELECT 1 FROM order_status_history
      WHERE order_id = v_order.id AND kind = 'payment' AND note LIKE 'razorpay: second payment ' || p_razorpay_payment_id || ' %'
    ) THEN
      INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
      VALUES (v_order.id, 'payment', v_order.payment_status, v_order.payment_status, 'system', NULL,
              'razorpay: second payment ' || p_razorpay_payment_id || ' captured for an already-paid order - refund it');
    END IF;
    RETURN jsonb_build_object('result', 'duplicate_payment', 'order_id', v_order.id, 'order_number', v_order.order_number);
  END IF;

  v_expected := round(v_order.total_amount * 100)::bigint;
  IF p_amount_paise IS DISTINCT FROM v_expected THEN
    -- Recorded (not raised): the money was captured, so someone must refund it. Once per payment id.
    IF NOT EXISTS (
      SELECT 1 FROM order_status_history
      WHERE order_id = v_order.id AND kind = 'payment' AND note LIKE 'razorpay: payment ' || p_razorpay_payment_id || ' amount mismatch%'
    ) THEN
      INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
      VALUES (v_order.id, 'payment', v_order.payment_status, v_order.payment_status, 'system', NULL,
              'razorpay: payment ' || p_razorpay_payment_id || ' amount mismatch: captured ' || coalesce(p_amount_paise::text, '?')
              || ' paise, order total ' || v_expected || ' paise - order NOT marked paid - refund it');
    END IF;
    RETURN jsonb_build_object('result', 'amount_mismatch', 'order_id', v_order.id, 'order_number', v_order.order_number,
                              'expected_paise', v_expected, 'amount_paise', p_amount_paise);
  END IF;

  v_note := 'razorpay ' || p_source || ': ' || p_razorpay_payment_id;
  IF v_order.order_status = 'cancelled' THEN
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
-- 5. Refunds (M1)
-- ------------------------------------------------------------
-- Called by razorpay-refund ONLY after Razorpay accepted the refund (it returned a rfnd_ id). Idempotent on
-- refund_id. A full refund of the order's own recorded payment moves payment_status paid -> refunded (which
-- triggers the customer's "refund issued" email from 002); a refund of any other payment of the same Razorpay
-- order (duplicate / amount mismatch) is only added to the ledger and the history.
CREATE OR REPLACE FUNCTION razorpay_record_refund(
  p_order_id uuid,
  p_payment_id text,
  p_refund_id text,
  p_amount_paise bigint,
  p_status text,
  p_actor uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_inserted int;
  v_full boolean;
BEGIN
  IF p_refund_id IS NULL OR p_refund_id !~ '^rfnd_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_refund_id' USING ERRCODE = 'P0001';
  END IF;
  IF p_payment_id IS NULL OR p_payment_id !~ '^pay_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_razorpay_payment_id' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.payment_method IS DISTINCT FROM 'razorpay' THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO razorpay_refunds (refund_id, order_id, payment_id, amount_paise, status, requested_by, reason)
  VALUES (p_refund_id, p_order_id, p_payment_id, p_amount_paise, left(coalesce(p_status, 'unknown'), 40), p_actor, left(p_reason, 500))
  ON CONFLICT (refund_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('result', 'already_recorded', 'payment_status', v_order.payment_status);
  END IF;

  v_full := v_order.payment_status = 'paid'
            AND v_order.razorpay_payment_id = p_payment_id
            AND p_amount_paise = round(v_order.total_amount * 100)::bigint;

  IF v_full THEN
    PERFORM set_config('probikers.allow_order_change', 'on', true);
    UPDATE orders SET payment_status = 'refunded', updated_at = now() WHERE id = p_order_id;
    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (p_order_id, 'payment', 'paid', 'refunded', 'admin', p_actor,
            left('razorpay refund ' || p_refund_id || ' issued for ' || p_payment_id || coalesce(': ' || p_reason, ''), 500));
    RETURN jsonb_build_object('result', 'refunded', 'payment_status', 'refunded');
  END IF;

  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_order_id, 'payment', v_order.payment_status, v_order.payment_status, 'admin', p_actor,
          left('razorpay refund ' || p_refund_id || ' issued for extra payment ' || p_payment_id || coalesce(': ' || p_reason, ''), 500));
  RETURN jsonb_build_object('result', 'recorded', 'payment_status', v_order.payment_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION razorpay_attach_order(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION razorpay_mark_paid(text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION razorpay_record_refund(uuid, text, text, bigint, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_attach_order(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION razorpay_mark_paid(text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION razorpay_record_refund(uuid, text, text, bigint, text, uuid, text) TO service_role;

-- ------------------------------------------------------------
-- 6. admin_set_payment_status v2 (H2) - phase-03/002 verbatim plus the 'razorpay' refusal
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

  -- An online payment is confirmed only by Razorpay (verify / status / reconcile / webhook) and refunded only
  -- through razorpay-refund. A manual "paid" would unlock fulfilment without money and make the real payment
  -- look like a duplicate.
  IF v_order.payment_method = 'razorpay' THEN
    RAISE EXCEPTION 'online_payment_managed_by_razorpay' USING ERRCODE = 'P0001';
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

-- ------------------------------------------------------------
-- 7. notify_online_payment_fn v2 - 002 plus refund_reason 'amount_mismatch' and per-payment dedupe
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_online_payment_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_refund_reason text;
  v_payment_id text;
BEGIN
  BEGIN
    SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
    IF NOT FOUND OR v_order.payment_method IS DISTINCT FROM 'razorpay' THEN
      RETURN NEW;
    END IF;

    IF NEW.kind = 'payment' THEN
      IF NEW.to_value = 'paid' AND NEW.from_value IS DISTINCT FROM 'paid'
         AND coalesce(NEW.note, '') LIKE 'razorpay %' THEN
        PERFORM _notify_enqueue('payment_received', 'customer', v_order.customer_email, v_order.id,
          _notification_order_payload(v_order) || jsonb_build_object(
            'razorpay_payment_id', v_order.razorpay_payment_id,
            'paid_at', v_order.paid_at,
            'payment_mode', v_order.payment_mode,
            'order_cancelled', v_order.order_status = 'cancelled'),
          'payment_received:' || v_order.id || ':customer');
        PERFORM _notify_store('payment_received', v_order.id,
          _notification_order_store_payload(v_order) || jsonb_build_object(
            'razorpay_payment_id', v_order.razorpay_payment_id,
            'paid_at', v_order.paid_at,
            'payment_mode', v_order.payment_mode,
            'order_cancelled', v_order.order_status = 'cancelled'),
          'payment_received:' || v_order.id || ':store');
      END IF;

      -- Only razorpay_record_refund writes 'refunded' for an online order (admin_set_payment_status refuses it).
      IF NEW.to_value = 'refunded' AND NEW.from_value IS DISTINCT FROM 'refunded' THEN
        PERFORM _notify_enqueue('payment_refunded', 'customer', v_order.customer_email, v_order.id,
          _notification_order_payload(v_order) || jsonb_build_object('razorpay_payment_id', v_order.razorpay_payment_id),
          'payment_refunded:' || v_order.id || ':customer');
      END IF;

      IF coalesce(NEW.note, '') LIKE '%refund it%' THEN
        v_payment_id := substring(NEW.note FROM 'pay_[A-Za-z0-9]+');
        v_refund_reason := CASE
          WHEN NEW.note LIKE '%second payment%' THEN 'duplicate_payment'
          WHEN NEW.note LIKE '%amount mismatch%' THEN 'amount_mismatch'
          ELSE 'paid_after_cancellation'
        END;
        PERFORM _notify_store('payment_refund_required', v_order.id,
          _notification_order_store_payload(v_order) || jsonb_build_object(
            'refund_reason', v_refund_reason,
            'razorpay_payment_id', v_payment_id,
            'payment_mode', v_order.payment_mode,
            'note', left(NEW.note, 300)),
          'payment_refund_required:' || v_order.id || ':' || coalesce(v_payment_id, NEW.id::text));
      END IF;

    ELSIF NEW.kind = 'status' AND NEW.to_value = 'cancelled' AND NEW.from_value IS DISTINCT FROM 'cancelled'
          AND v_order.payment_status = 'paid' THEN
      PERFORM _notify_store('payment_refund_required', v_order.id,
        _notification_order_store_payload(v_order) || jsonb_build_object(
          'refund_reason', 'paid_order_cancelled',
          'razorpay_payment_id', v_order.razorpay_payment_id,
          'payment_mode', v_order.payment_mode,
          'cancelled_by_role', NEW.actor_role),
        'payment_refund_required:' || NEW.id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_online_payment_fn failed for order %: %', NEW.order_id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION notify_online_payment_fn() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- Turning online payments on (owner, SQL editor, after the Edge Functions are deployed):
--   UPDATE app_settings SET value = 'test', updated_at = now() WHERE key = 'online_payments';  -- rzp_test_ keys
--   UPDATE app_settings SET value = 'live', updated_at = now() WHERE key = 'online_payments';  -- rzp_live_ keys + RAZORPAY_MODE=live
--   UPDATE app_settings SET value = 'off',  updated_at = now() WHERE key = 'online_payments';  -- kill switch
-- ============================================================

-- ============================================================
-- ROLLBACK (run manually, in this order). Re-running 001 and 002 restores their versions of the replaced
-- functions; do that LAST. Refund records are kept unless you drop the table (export it first).
-- ============================================================
-- UPDATE app_settings SET value = 'off' WHERE key = 'online_payments';
-- DROP TRIGGER IF EXISTS orders_guard_payment_columns ON orders;
-- DROP FUNCTION IF EXISTS orders_guard_payment_columns_fn();
-- DROP TRIGGER IF EXISTS orders_online_payment_gate ON orders;
-- DROP FUNCTION IF EXISTS orders_online_payment_gate_fn();
-- DROP FUNCTION IF EXISTS online_payments_status();
-- DROP FUNCTION IF EXISTS online_payments_allowed_for(uuid);
-- DROP FUNCTION IF EXISTS _online_payments_setting();
-- DROP FUNCTION IF EXISTS razorpay_record_refund(uuid, text, text, bigint, text, uuid, text);
-- -- SELECT * FROM razorpay_refunds;  -- export first
-- DROP TABLE IF EXISTS razorpay_refunds;
-- DROP TABLE IF EXISTS payment_testers;
-- DELETE FROM app_settings WHERE key = 'online_payments';
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_mode_check;
-- ALTER TABLE orders DROP COLUMN IF EXISTS payment_mode;
-- -- Restore razorpay_attach_order / razorpay_mark_paid v1 and admin_set_payment_status v1:
-- --   re-run supabase/sql/phase-10/001_razorpay_payments.sql and the admin_set_payment_status block of
-- --   supabase/sql/phase-03/002_order_rpcs.sql; restore notify_online_payment_fn v1 by re-running
-- --   supabase/sql/phase-10/002_payment_safeguards.sql.
-- -- The Edge Functions from this branch need this file: roll them back to the previous commit first.
