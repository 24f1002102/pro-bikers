-- ============================================================
-- Phase 10 - 005: late-payment guard (sprint 2026-11-26, defect R-M1 / audit M-1)
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it (CLAUDE.md s5), in the Supabase SQL editor,
-- BEFORE deploying the razorpay-create-order Edge Function from sprint/s1-razorpay (that function calls
-- razorpay_begin_checkout, defined here).
--
-- Problem (M-1)
--   An unpaid online order is auto-cancelled by expire_unconfirmed_orders() after unconfirmed_order_ttl_hours
--   (default 24, admin-settable 1..720). A Razorpay order has no expiry, so a customer who opened checkout at
--   23 h 59 m could pay AFTER the order was cancelled and its stock released: charged, then refunded by hand.
--
-- Fix: three layers, each closing a different gap.
--   (a) razorpay_begin_checkout(order) - called by razorpay-create-order BEFORE every checkout session (first or
--       retry). Refuses with 'order_expiring' once the order is within CHECKOUT_CUTOFF (30 min) of its expiry
--       (created_at + TTL - 30 min, computed with the database clock and the LIVE TTL setting, so an admin
--       changing the TTL takes effect immediately). Otherwise it stamps orders.razorpay_checkout_at = now().
--   (b) The browser opens checkout with Razorpay's `timeout` = 900 s (returned by this function), so a checkout
--       window opened at the last allowed moment closes at least 15 min before the order expires.
--   (c) expire_unconfirmed_orders() v3 SKIPS a 'razorpay' order that has a Razorpay order attached and whose
--       checkout was opened in the last EXPIRY_GRACE (30 min).
--
-- Why this rule for (c) is safe (justification required by the sprint brief)
--   - In the normal flow (c) never fires: (a) refuses every checkout opened later than expiry - 30 min, and
--     (b) closes that window by expiry - 15 min, so razorpay_checkout_at is always older than 30 min when the
--     order reaches its expiry.
--   - It fires only when the deadline moves under an open checkout: an admin LOWERS unconfirmed_order_ttl_hours
--     (e.g. 24 -> 1) while a customer is paying, or a payment method (UPI collect / netbanking redirect) is still
--     being completed. Then the order is kept for at most 30 min after the LAST checkout was opened, which is
--     longer than the 15-min checkout window, so the payment either lands (order paid, never cancelled) or the
--     window is closed before the order expires.
--   - It cannot hold stock forever: (a) refuses to stamp razorpay_checkout_at once the order is past
--     expiry - 30 min, so after the last allowed checkout the skip lapses within 30 min and the next
--     expire_unconfirmed_orders run cancels the order as before.
--   - Only 'razorpay' orders with a Razorpay order attached are affected. COD / UPI / guest orders and orders that
--     never opened checkout expire exactly as before.
--   - Residual (documented, unchanged): a payment captured after expiry anyway (bank delay longer than the grace)
--     is still recorded on the cancelled order with a "refund it" note + store email (phase-10/002, 004), and
--     razorpay-reconcile keeps checking cancelled orders for 7 days. No oversell is possible ('cancelled' is
--     terminal and the released stock stays released).
--
-- Also: orders_guard_payment_columns_fn() v2 adds razorpay_checkout_at to the guarded payment columns (an admin's
-- direct UPDATE cannot postpone an order's expiry by touching it).
--
-- Requires (in this order): phase-09/001 (_notification_int_setting, unconfirmed_order_ttl_hours),
--   phase-09/004, phase-10/001, phase-10/002, phase-10/004 (orders_guard_payment_columns_fn v1, payment_mode).
--   Apply BEFORE 006 and 007; independent of email-delivery/*.
-- Data affected: adds one nullable column orders.razorpay_checkout_at (existing rows: NULL = no checkout recorded,
--   so expiry behaves exactly as before for them). No existing row is modified.
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE FUNCTION. Proven twice in a row in PGlite on the live
--   chain (src/test/sql/phase10LatePayment.test.ts).
-- Grants: razorpay_begin_checkout is service_role ONLY (no new anon/authenticated entry point).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Column
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS razorpay_checkout_at timestamptz;

-- ------------------------------------------------------------
-- 2. orders_guard_payment_columns_fn v2 - 004 verbatim plus razorpay_checkout_at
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
      OR NEW.razorpay_checkout_at IS DISTINCT FROM OLD.razorpay_checkout_at
      OR NEW.paid_at IS DISTINCT FROM OLD.paid_at)
     AND coalesce(current_setting('probikers.allow_order_change', true), '') <> 'on' THEN
    RAISE EXCEPTION 'payment_fields_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION orders_guard_payment_columns_fn() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 3. razorpay_begin_checkout (service_role; razorpay-create-order)
-- ------------------------------------------------------------
-- Returns {ok:true, expires_at, pay_by, checkout_timeout_seconds} and stamps razorpay_checkout_at, or
-- {ok:false, error:'order_expiring'|'order_not_payable'|'already_paid'|'not_an_online_order'|'order_not_found'}.
-- Never raises for a business refusal, so the Edge Function maps each one to a clear customer message.
CREATE OR REPLACE FUNCTION razorpay_begin_checkout(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- CHECKOUT_CUTOFF: no new checkout in the last 30 min before expiry. CHECKOUT_TIMEOUT: Razorpay `timeout`.
  c_cutoff interval := interval '30 minutes';
  c_timeout_seconds int := 900;
  v_ttl_hours int := greatest(_notification_int_setting('unconfirmed_order_ttl_hours', 24), 1);
  v_order orders;
  v_expires_at timestamptz;
  v_pay_by timestamptz;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_not_found');
  END IF;
  IF v_order.payment_method IS DISTINCT FROM 'razorpay' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_an_online_order');
  END IF;
  IF v_order.payment_status IN ('paid', 'refunded') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_paid');
  END IF;
  IF v_order.order_status IS DISTINCT FROM 'placed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_not_payable');
  END IF;

  v_expires_at := v_order.created_at + make_interval(hours => v_ttl_hours);
  v_pay_by := v_expires_at - c_cutoff;
  IF now() >= v_pay_by THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_expiring', 'expires_at', v_expires_at, 'pay_by', v_pay_by);
  END IF;

  PERFORM set_config('probikers.allow_order_change', 'on', true);
  UPDATE orders SET razorpay_checkout_at = now() WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires_at, 'pay_by', v_pay_by,
                            'checkout_timeout_seconds', c_timeout_seconds);
END;
$$;
REVOKE EXECUTE ON FUNCTION razorpay_begin_checkout(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_begin_checkout(uuid) TO service_role;

-- ------------------------------------------------------------
-- 4. expire_unconfirmed_orders() v3 - 001 v2 verbatim plus the open-checkout skip (see header)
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
      -- 005: a Razorpay checkout opened in the last 30 min may still complete; keep the order until it lapses.
      AND NOT (payment_method = 'razorpay'
               AND razorpay_order_id IS NOT NULL
               AND razorpay_checkout_at IS NOT NULL
               AND razorpay_checkout_at > now() - interval '30 minutes')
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
-- ROLLBACK (run manually, in this order). Roll the razorpay-create-order Edge Function back to the
-- integration/razorpay-email version FIRST (it calls razorpay_begin_checkout).
-- ============================================================
-- -- 1. expire_unconfirmed_orders v2 (001 section 5) and orders_guard_payment_columns_fn v1 (004 section 3):
-- --    re-run ONLY those two CREATE OR REPLACE FUNCTION blocks (plus their REVOKE/GRANT lines) from
-- --    supabase/sql/phase-10/001_razorpay_payments.sql and supabase/sql/phase-10/004_payment_hardening.sql.
-- --    Do NOT re-run those files whole (they would also reset later function versions).
-- DROP FUNCTION IF EXISTS razorpay_begin_checkout(uuid);
-- -- 2. The column only records when checkout was last opened; dropping it loses nothing else.
-- ALTER TABLE orders DROP COLUMN IF EXISTS razorpay_checkout_at;
