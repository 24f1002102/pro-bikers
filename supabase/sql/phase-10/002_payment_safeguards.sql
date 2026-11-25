-- ============================================================
-- Phase 10 - 002: Razorpay safeguards and payment emails
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it (CLAUDE.md s5), AFTER
-- 001_razorpay_payments.sql, in the Supabase SQL editor.
--
-- Additive only: no function from 001 or from Phases 2-9 is redefined. This file adds two triggers
-- and their functions.
--
-- What it does
--   1. orders_require_online_payment (BEFORE UPDATE OF order_status ON orders)
--      An online (payment_method = 'razorpay') order cannot leave 'placed' for anything except
--      'cancelled' until it is paid. Without this an admin could confirm/pack/ship an order whose
--      payment never arrived, and once it is no longer 'placed' the customer can't pay it either
--      (razorpay-create-order answers order_not_payable). Raises 'payment_required'.
--      COD and legacy 'upi' orders are untouched. 'refunded' orders keep their normal flow (returns).
--
--   2. notify_online_payment (AFTER INSERT ON order_status_history) enqueues emails through the
--      existing outbox (_notify_enqueue / _notify_store from phase-05/004), so test mode, the
--      per-recipient throttle, retries and delivery tracking all apply unchanged:
--        payment_received         (customer + store)  a Razorpay payment moved the order to 'paid'
--        payment_refunded         (customer)          an admin set a Razorpay order to 'refunded'
--        payment_refund_required  (store)             money that must go back: a second payment on
--                                                     an already-paid order, a payment that arrived
--                                                     after the order was cancelled, or a paid
--                                                     order that was cancelled
--      The trigger body is wrapped so a notification problem can NEVER roll back the payment record
--      itself (it is downgraded to a WARNING), exactly like 002_welcome_email.sql.
--
-- Requires: phase-03 (order_status_history), phase-05/004 (_notify_enqueue, _notify_store,
--   _notification_order_payload, _notification_order_store_payload), phase-10/001.
-- Needs the matching send-notifications templates (payment_received, payment_refunded,
--   payment_refund_required) deployed BEFORE this file is applied; an older function marks unknown
--   events as permanently failed instead of sending them.
--
-- Data affected: none. No existing row is read for backfill or changed. Only orders and payment
--   events from now on are guarded / produce emails.
-- Idempotent: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Online orders must be paid before they are fulfilled
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION orders_require_online_payment_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.payment_method = 'razorpay'
     AND NEW.order_status IS DISTINCT FROM OLD.order_status
     AND NEW.order_status NOT IN ('placed', 'cancelled')
     AND coalesce(NEW.payment_status, '') NOT IN ('paid', 'refunded') THEN
    RAISE EXCEPTION 'payment_required' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION orders_require_online_payment_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS orders_require_online_payment ON orders;
CREATE TRIGGER orders_require_online_payment
  BEFORE UPDATE OF order_status ON orders
  FOR EACH ROW
  EXECUTE FUNCTION orders_require_online_payment_fn();

-- ------------------------------------------------------------
-- 2. Payment emails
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
BEGIN
  BEGIN
    SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
    IF NOT FOUND OR v_order.payment_method IS DISTINCT FROM 'razorpay' THEN
      RETURN NEW;
    END IF;

    IF NEW.kind = 'payment' THEN
      -- A Razorpay payment recorded by razorpay_mark_paid (note 'razorpay verify|webhook: pay_...').
      IF NEW.to_value = 'paid' AND NEW.from_value IS DISTINCT FROM 'paid'
         AND coalesce(NEW.note, '') LIKE 'razorpay %' THEN
        PERFORM _notify_enqueue('payment_received', 'customer', v_order.customer_email, v_order.id,
          _notification_order_payload(v_order) || jsonb_build_object(
            'razorpay_payment_id', v_order.razorpay_payment_id,
            'paid_at', v_order.paid_at,
            'order_cancelled', v_order.order_status = 'cancelled'),
          'payment_received:' || v_order.id || ':customer');
        PERFORM _notify_store('payment_received', v_order.id,
          _notification_order_store_payload(v_order) || jsonb_build_object(
            'razorpay_payment_id', v_order.razorpay_payment_id,
            'paid_at', v_order.paid_at,
            'order_cancelled', v_order.order_status = 'cancelled'),
          'payment_received:' || v_order.id || ':store');
      END IF;

      -- Admin marked a Razorpay order refunded (admin_set_payment_status).
      IF NEW.to_value = 'refunded' AND NEW.from_value IS DISTINCT FROM 'refunded' THEN
        PERFORM _notify_enqueue('payment_refunded', 'customer', v_order.customer_email, v_order.id,
          _notification_order_payload(v_order) || jsonb_build_object('razorpay_payment_id', v_order.razorpay_payment_id),
          'payment_refunded:' || v_order.id || ':customer');
      END IF;

      -- razorpay_mark_paid flags money that must be returned with a note ending in 'refund it'.
      IF coalesce(NEW.note, '') LIKE '%refund it%' THEN
        v_refund_reason := CASE
          WHEN NEW.note LIKE '%second payment%' THEN 'duplicate_payment'
          ELSE 'paid_after_cancellation'
        END;
        PERFORM _notify_store('payment_refund_required', v_order.id,
          _notification_order_store_payload(v_order) || jsonb_build_object(
            'refund_reason', v_refund_reason,
            'razorpay_payment_id', substring(NEW.note FROM 'pay_[A-Za-z0-9]+'),
            'note', left(NEW.note, 300)),
          'payment_refund_required:' || NEW.id);
      END IF;

    ELSIF NEW.kind = 'status' AND NEW.to_value = 'cancelled' AND NEW.from_value IS DISTINCT FROM 'cancelled'
          AND v_order.payment_status = 'paid' THEN
      -- A paid online order was cancelled (by the customer or an admin): the money has to go back.
      PERFORM _notify_store('payment_refund_required', v_order.id,
        _notification_order_store_payload(v_order) || jsonb_build_object(
          'refund_reason', 'paid_order_cancelled',
          'razorpay_payment_id', v_order.razorpay_payment_id,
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

DROP TRIGGER IF EXISTS notify_online_payment ON order_status_history;
CREATE TRIGGER notify_online_payment
  AFTER INSERT ON order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_online_payment_fn();

-- ------------------------------------------------------------
-- ROLLBACK (run manually)
-- ------------------------------------------------------------
-- DROP TRIGGER IF EXISTS notify_online_payment ON order_status_history;
-- DROP FUNCTION IF EXISTS notify_online_payment_fn();
-- DROP TRIGGER IF EXISTS orders_require_online_payment ON orders;
-- DROP FUNCTION IF EXISTS orders_require_online_payment_fn();
-- -- Queued payment emails can be left to send or removed:
-- -- DELETE FROM notification_outbox WHERE event IN ('payment_received','payment_refunded','payment_refund_required') AND status = 'pending';
