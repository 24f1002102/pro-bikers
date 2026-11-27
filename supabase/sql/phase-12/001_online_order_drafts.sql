-- ============================================================
-- Phase 12 - 001: an online (Razorpay / UPI) order counts as placed only once it is paid
-- ============================================================
-- Owner-approved 2026-11-27. Applied to the live project by the owner's instruction in chat.
--
-- Problem
--   create_order() saves a Razorpay order BEFORE the customer pays (it must: the order fixes the server-side total
--   and reserves stock). Until now that unpaid order was treated exactly like a placed COD order:
--     - the "order placed" email went to the customer AND the store before any payment;
--     - closing / failing the payment left it in My Orders and in the admin order list;
--     - nothing removed it: the 24 h expiry job (phase-09/003) is NOT scheduled on the live project, so an
--       abandoned checkout held its stock forever;
--     - when such an order was cancelled, the customer got an "order cancelled" email for an order they never
--       knowingly placed.
--
-- Rule after this file: an unpaid online order is a checkout DRAFT.
--   (1) notify_order_status_history_fn v3 (phase-05/004 v2 plus two guards):
--       - no 'order_placed' email (customer or store) when a 'razorpay' order is created. The confirmation is the
--         existing 'payment_received' email (customer + store, full order details), sent when the payment is
--         recorded (notify_online_payment_fn, phase-10/006) - i.e. only after a successful payment;
--       - no 'order_status' email (customer or store) when a draft is cancelled: a 'razorpay' order whose payment is
--         still 'pending' / 'failed'.
--       COD orders and paid online orders are emailed exactly as before.
--   (2) expire_online_checkout_drafts(): cancels a draft and releases its stock once BOTH
--         created_at            < now() - 30 min  and
--         razorpay_checkout_at  < now() - 30 min  (or NULL: checkout never opened).
--       Why 30 min is safe: the Razorpay window closes itself after at most 900 s (phase-10/005 (b)), and every
--       (re)opened checkout re-stamps razorpay_checkout_at (razorpay_begin_checkout), so a draft is never cancelled
--       while a payment window can still be open. The browser reuses the same draft for the same cart for 30 min
--       (checkout attempt key, src/lib/cart.ts), and the draft is younger than its key, so a retry never meets a
--       cancelled draft. A payment that still lands after cancellation (slow UPI / bank) is handled by the existing
--       path: recorded on the cancelled order with a "refund it" note + store email (phase-10/002, 004, 006), and
--       razorpay-reconcile keeps checking cancelled orders for 7 days.
--       Scheduled every 5 minutes by 002_schedule_draft_expiry.sql.
--   (3) The website hides drafts from My Orders and the admin list (src/lib/orderStatus.ts isOnlineCheckoutDraft).
--
-- Requires: phase-05/004, phase-09/004 (_release_order_stock, probikers.allow_order_change), phase-10/001-006.
-- Data affected: none when applied. When the job first runs it cancels open drafts older than 30 min and releases
--   their stock, silently (no emails). On 2026-11-27 the live project had 0 open drafts (2 online orders, both
--   already cancelled by hand).
-- Idempotent: CREATE OR REPLACE FUNCTION only. Proven twice in a row on the live chain in PGlite
--   (src/test/sql/phase12OnlineDrafts.test.ts).
-- Grants: expire_online_checkout_drafts is service_role only (pg_cron runs as postgres). No new anon/authenticated
--   entry point.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Order emails: skip drafts
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_order_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
BEGIN
  IF NEW.kind <> 'status' THEN
    RETURN NEW;
  END IF;

  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.from_value IS NULL AND NEW.to_value = 'placed' THEN
    -- phase-12: an online order is confirmed by the 'payment_received' email once it is paid, not on creation.
    IF v_order.payment_method = 'razorpay' THEN
      RETURN NEW;
    END IF;
    PERFORM _notify_enqueue('order_placed', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order), 'order_placed:' || v_order.id || ':customer');
    PERFORM _notify_store('order_placed', v_order.id,
      _notification_order_store_payload(v_order), 'order_placed:' || v_order.id || ':store');

  ELSIF NEW.from_value IS DISTINCT FROM NEW.to_value
        AND NEW.to_value IN ('confirmed', 'shipped', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'delivery_failed', 'cancelled', 'returned') THEN
    -- phase-12: cancelling an unpaid online checkout (a draft the customer never saw as an order) is silent.
    IF NEW.to_value = 'cancelled'
       AND v_order.payment_method = 'razorpay'
       AND v_order.payment_status IN ('pending', 'failed') THEN
      RETURN NEW;
    END IF;

    PERFORM _notify_enqueue('order_status', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order) || jsonb_build_object('new_status', NEW.to_value),
      'order_status:' || NEW.id);

    -- The store already knows about changes an admin makes; it needs to hear about a
    -- cancellation the customer made themselves.
    IF NEW.actor_role = 'customer' AND NEW.to_value = 'cancelled' THEN
      PERFORM _notify_store('order_status', v_order.id,
        _notification_order_store_payload(v_order) || jsonb_build_object(
          'new_status', NEW.to_value,
          'previous_status', NEW.from_value,
          'cancel_reason', left(coalesce(NEW.note, ''), 1000),
          'actor_role', NEW.actor_role
        ),
        'order_status:' || NEW.id || ':store');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_order_status_history_fn() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 2. Expire abandoned online checkouts (cancel + release stock)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION expire_online_checkout_drafts()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order record;
  v_count int := 0;
BEGIN
  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_order_change', 'on', true);

  FOR v_order IN
    SELECT id, order_status
    FROM orders
    WHERE payment_method = 'razorpay'
      AND payment_status IN ('pending', 'failed')
      AND order_status = 'placed'
      AND created_at < now() - interval '30 minutes'
      AND coalesce(razorpay_checkout_at, created_at) < now() - interval '30 minutes'
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE orders
    SET order_status = 'cancelled',
        updated_at = now(),
        cancelled_at = now(),
        cancel_reason = 'payment not completed',
        cancelled_by = NULL
    WHERE id = v_order.id;

    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_order.id, 'status', v_order.order_status, 'cancelled', 'system', NULL, 'payment not completed');

    PERFORM _release_order_stock(v_order.id);

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION expire_online_checkout_drafts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_online_checkout_drafts() TO service_role;

-- ============================================================
-- ROLLBACK (run manually, in this order)
-- ============================================================
-- -- 1. Stop the job (002):
-- SELECT cron.unschedule('expire-online-checkout-drafts');
-- -- 2. Restore notify_order_status_history_fn v2: re-run section 3 of supabase/sql/phase-05/004_notification_events_v2.sql
-- --    (the CREATE OR REPLACE FUNCTION notify_order_status_history_fn() block and its REVOKE).
-- -- 3. Remove the expiry function:
-- DROP FUNCTION IF EXISTS expire_online_checkout_drafts();
-- -- Orders already cancelled by the job stay cancelled ('cancelled' is terminal); their stock stays released.
