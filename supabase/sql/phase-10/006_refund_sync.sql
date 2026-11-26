-- ============================================================
-- Phase 10 - 006: refunds made outside the app, partial refunds (sprint 2026-11-26, defect R-M2 / audit M-2)
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it (CLAUDE.md s5), in the Supabase SQL editor,
-- AFTER 005 and BEFORE deploying razorpay-refund / razorpay-reconcile / razorpay-webhook from sprint/s1-razorpay
-- (they call razorpay_sync_refunds, defined here).
--
-- Problem (M-2)
--   - A refund made in the Razorpay Dashboard was never recorded: the order stayed 'paid' forever ("Refund due"),
--     the customer never got the "refund issued" email, and the accounting export said 'paid'.
--   - 004's razorpay_record_refund decided "fully refunded" from ONE refund (p_amount_paise = order total), so a
--     partial Dashboard refund followed by the remainder through the app was ledgered as an "extra payment" and
--     the order stayed 'paid'.
--
-- Fix
--   1. razorpay_refunds gains `source` ('app' = issued by an admin through razorpay-refund; 'razorpay' = learned
--      from Razorpay: Dashboard refunds, refund.* webhooks, reconcile) and `updated_at`.
--   2. razorpay_record_refund v2 (same signature, same results as 004 plus status updates):
--        - idempotent on refund_id; an existing row only moves pending -> processed | failed (a late or
--          redelivered 'pending' never downgrades a final status); anything else is 'already_recorded';
--        - "fully refunded" is decided from the SUM of the non-failed refunds of the order's own payment
--          (>= the order total in paise), never from a single refund;
--        - a partial refund leaves the order 'paid' and writes one history note with the running total;
--        - a refund that FAILS after it made the order 'refunded' moves it back to 'paid' with a note ending
--          "refund it" (store email, refund_reason 'refund_failed'), because the customer did NOT get the money.
--   3. razorpay_sync_refunds(razorpay_order_id, refunds jsonb) - service_role; the Edge Functions call it with
--      the refunds Razorpay reports (GET /payments/:id/refunds, refund.processed / refund.failed webhooks,
--      reconcile). It resolves our order from the Razorpay order id and applies each refund through
--      razorpay_record_refund (actor NULL, source 'razorpay'). Unknown Razorpay order -> {result:'not_found'}.
--   4. notify_online_payment_fn v3 (002/004 + refund_reason 'refund_failed', deduplicated per refund id).
--
--   The customer's "refund issued" email still fires exactly once per order: it is enqueued only on the
--   paid -> refunded transition, with dedupe_key 'payment_refunded:<order id>:customer' (UNIQUE in
--   notification_outbox), so neither a redelivered webhook, a reconcile re-scan, a Dashboard refund synced after an
--   app refund, nor a failed-then-reissued refund can send it twice.
--
-- Requires (in this order): phase-10/001, 002, 004, 005 (and their requirements). Apply BEFORE 007.
-- Data affected: adds two columns to razorpay_refunds (existing rows: source := 'app' via the default -
--   every refund recorded before 006 was issued through razorpay-refund - and updated_at NULL). No order row is
--   modified by applying this file. Orders change only when a refund is later recorded/synced.
-- Idempotent: ADD COLUMN IF NOT EXISTS, guarded constraint, CREATE OR REPLACE FUNCTION. Proven twice in a row in
--   PGlite on the live chain (src/test/sql/phase10RefundSync.test.ts).
-- Grants: razorpay_sync_refunds is service_role ONLY (no new anon/authenticated entry point).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Ledger columns
-- ------------------------------------------------------------
ALTER TABLE razorpay_refunds ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app';
ALTER TABLE razorpay_refunds ADD COLUMN IF NOT EXISTS updated_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'razorpay_refunds_source_check') THEN
    ALTER TABLE razorpay_refunds ADD CONSTRAINT razorpay_refunds_source_check CHECK (source IN ('app', 'razorpay'));
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 2. razorpay_record_refund v2 (same signature as 004)
-- ------------------------------------------------------------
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
  v_existing razorpay_refunds;
  v_status text := lower(left(coalesce(nullif(btrim(p_status), ''), 'pending'), 40));
  v_actor_role text := CASE WHEN p_actor IS NULL THEN 'system' ELSE 'admin' END;
  v_source text := CASE WHEN p_actor IS NULL THEN 'razorpay' ELSE 'app' END;
  v_own boolean;
  v_total bigint;
  v_refunded bigint;
  v_changed text; -- 'new' | 'status'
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

  SELECT * INTO v_existing FROM razorpay_refunds WHERE refund_id = p_refund_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.order_id <> p_order_id OR v_existing.payment_id <> p_payment_id THEN
      RAISE EXCEPTION 'refund_belongs_to_another_payment' USING ERRCODE = 'P0001';
    END IF;
    -- Only a pending refund settles. Final statuses never change, and a late 'pending' never downgrades one.
    IF v_existing.status = v_status OR v_existing.status IN ('processed', 'failed') OR v_status NOT IN ('processed', 'failed') THEN
      RETURN jsonb_build_object('result', 'already_recorded', 'payment_status', v_order.payment_status);
    END IF;
    UPDATE razorpay_refunds SET status = v_status, updated_at = now() WHERE refund_id = p_refund_id;
    v_changed := 'status';
  ELSE
    INSERT INTO razorpay_refunds (refund_id, order_id, payment_id, amount_paise, status, requested_by, reason, source)
    VALUES (p_refund_id, p_order_id, p_payment_id, p_amount_paise, v_status, p_actor, left(p_reason, 500), v_source);
    v_changed := 'new';
  END IF;

  v_own := v_order.razorpay_payment_id IS NOT NULL AND v_order.razorpay_payment_id = p_payment_id;

  IF NOT v_own THEN
    -- A duplicate / mismatched / post-cancellation extra payment: ledger + history only, never the order status.
    IF v_changed = 'new' THEN
      INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
      VALUES (p_order_id, 'payment', v_order.payment_status, v_order.payment_status, v_actor_role, p_actor,
              left('razorpay refund ' || p_refund_id || ' issued for extra payment ' || p_payment_id || coalesce(': ' || p_reason, ''), 500));
    END IF;
    RETURN jsonb_build_object('result', 'recorded', 'payment_status', v_order.payment_status);
  END IF;

  -- The order's own payment: decide from the SUM of every refund of it that has not failed.
  v_total := round(v_order.total_amount * 100)::bigint;
  SELECT coalesce(sum(amount_paise), 0) INTO v_refunded
  FROM razorpay_refunds
  WHERE order_id = p_order_id AND payment_id = p_payment_id AND status <> 'failed';

  PERFORM set_config('probikers.allow_order_change', 'on', true);

  IF v_order.payment_status = 'paid' AND v_refunded >= v_total THEN
    UPDATE orders SET payment_status = 'refunded', updated_at = now() WHERE id = p_order_id;
    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (p_order_id, 'payment', 'paid', 'refunded', v_actor_role, p_actor,
            left('razorpay refund ' || p_refund_id || ' issued for ' || p_payment_id
                 || CASE WHEN v_refunded <> p_amount_paise THEN ' (total refunded ' || v_refunded || ' of ' || v_total || ' paise)' ELSE '' END
                 || CASE WHEN v_source = 'razorpay' THEN ' [synced from Razorpay]' ELSE '' END
                 || coalesce(': ' || p_reason, ''), 500));
    RETURN jsonb_build_object('result', 'refunded', 'payment_status', 'refunded', 'refunded_paise', v_refunded, 'total_paise', v_total);
  END IF;

  IF v_order.payment_status = 'refunded' AND v_refunded < v_total THEN
    -- A refund that counted towards 'refunded' failed: the customer did NOT get the money back.
    UPDATE orders SET payment_status = 'paid', updated_at = now() WHERE id = p_order_id;
    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (p_order_id, 'payment', 'refunded', 'paid', 'system', NULL,
            left('razorpay: refund ' || p_refund_id || ' for ' || p_payment_id || ' failed (refunded ' || v_refunded
                 || ' of ' || v_total || ' paise) - refund it', 500));
    RETURN jsonb_build_object('result', 'recorded', 'payment_status', 'paid', 'refunded_paise', v_refunded, 'total_paise', v_total);
  END IF;

  IF v_changed = 'new' THEN
    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (p_order_id, 'payment', v_order.payment_status, v_order.payment_status, v_actor_role, p_actor,
            left('razorpay partial refund ' || p_refund_id || ' (' || p_amount_paise || ' paise, ' || v_status || ') for ' || p_payment_id
                 || ': refunded ' || v_refunded || ' of ' || v_total || ' paise'
                 || CASE WHEN v_source = 'razorpay' THEN ' [synced from Razorpay]' ELSE '' END
                 || coalesce(': ' || p_reason, ''), 500));
  END IF;
  RETURN jsonb_build_object('result', 'recorded', 'payment_status', v_order.payment_status, 'refunded_paise', v_refunded, 'total_paise', v_total);
END;
$$;
REVOKE EXECUTE ON FUNCTION razorpay_record_refund(uuid, text, text, bigint, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_record_refund(uuid, text, text, bigint, text, uuid, text) TO service_role;

-- ------------------------------------------------------------
-- 3. razorpay_sync_refunds (service_role; razorpay-refund, razorpay-reconcile, razorpay-webhook)
-- ------------------------------------------------------------
-- p_refunds: [{"id":"rfnd_..","payment_id":"pay_..","amount":12345,"status":"processed"}, ...] exactly as Razorpay
-- reports them. Malformed entries are skipped (counted in 'skipped'), never raised, so one odd entry can't block
-- the rest. Returns {result:'synced'|'not_found', payment_status, recorded, unchanged, skipped}.
CREATE OR REPLACE FUNCTION razorpay_sync_refunds(p_razorpay_order_id text, p_refunds jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_item jsonb;
  v_res jsonb;
  v_amount bigint;
  v_recorded int := 0;
  v_unchanged int := 0;
  v_skipped int := 0;
BEGIN
  IF p_razorpay_order_id IS NULL OR p_razorpay_order_id !~ '^order_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_razorpay_order_id' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_order_id FROM orders WHERE razorpay_order_id = p_razorpay_order_id AND payment_method = 'razorpay';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'not_found');
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_refunds) = 'array' THEN p_refunds ELSE '[]'::jsonb END)
  LOOP
    IF jsonb_typeof(v_item) <> 'object'
       OR coalesce(v_item->>'id', '') !~ '^rfnd_[A-Za-z0-9]+$'
       OR coalesce(v_item->>'payment_id', '') !~ '^pay_[A-Za-z0-9]+$'
       OR coalesce(v_item->>'amount', '') !~ '^[0-9]{1,15}$' THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;
    v_amount := (v_item->>'amount')::bigint;
    IF v_amount <= 0 THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;
    v_res := razorpay_record_refund(v_order_id, v_item->>'payment_id', v_item->>'id', v_amount,
                                    coalesce(v_item->>'status', 'pending'), NULL, 'razorpay sync');
    IF v_res->>'result' = 'already_recorded' THEN
      v_unchanged := v_unchanged + 1;
    ELSE
      v_recorded := v_recorded + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('result', 'synced',
                            'payment_status', (SELECT payment_status FROM orders WHERE id = v_order_id),
                            'recorded', v_recorded, 'unchanged', v_unchanged, 'skipped', v_skipped);
END;
$$;
REVOKE EXECUTE ON FUNCTION razorpay_sync_refunds(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_sync_refunds(text, jsonb) TO service_role;

-- ------------------------------------------------------------
-- 4. notify_online_payment_fn v3 - 004 v2 plus refund_reason 'refund_failed' (deduplicated per refund id)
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
  v_refund_id text;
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
      -- The dedupe key makes this fire once per order, whatever happens afterwards.
      IF NEW.to_value = 'refunded' AND NEW.from_value IS DISTINCT FROM 'refunded' THEN
        PERFORM _notify_enqueue('payment_refunded', 'customer', v_order.customer_email, v_order.id,
          _notification_order_payload(v_order) || jsonb_build_object('razorpay_payment_id', v_order.razorpay_payment_id),
          'payment_refunded:' || v_order.id || ':customer');
      END IF;

      IF coalesce(NEW.note, '') LIKE '%refund it%' THEN
        v_payment_id := substring(NEW.note FROM 'pay_[A-Za-z0-9]+');
        v_refund_id := substring(NEW.note FROM 'rfnd_[A-Za-z0-9]+');
        v_refund_reason := CASE
          WHEN NEW.note LIKE '%second payment%' THEN 'duplicate_payment'
          WHEN NEW.note LIKE '%amount mismatch%' THEN 'amount_mismatch'
          WHEN NEW.note LIKE '%refund rfnd_% failed%' THEN 'refund_failed'
          ELSE 'paid_after_cancellation'
        END;
        PERFORM _notify_store('payment_refund_required', v_order.id,
          _notification_order_store_payload(v_order) || jsonb_build_object(
            'refund_reason', v_refund_reason,
            'razorpay_payment_id', v_payment_id,
            'payment_mode', v_order.payment_mode,
            'note', left(NEW.note, 300)),
          'payment_refund_required:' || v_order.id || ':'
            || CASE WHEN v_refund_reason = 'refund_failed' THEN coalesce(v_refund_id, NEW.id::text)
                    ELSE coalesce(v_payment_id, NEW.id::text) END);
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
-- ROLLBACK (run manually, in this order). Roll razorpay-refund, razorpay-reconcile and razorpay-webhook back to
-- the 005-compatible versions FIRST (they call razorpay_sync_refunds).
-- ============================================================
-- DROP FUNCTION IF EXISTS razorpay_sync_refunds(text, jsonb);
-- -- Restore razorpay_record_refund v1 and notify_online_payment_fn v2: re-run ONLY those two CREATE OR REPLACE
-- -- FUNCTION blocks (sections 5 and 7, with their REVOKE/GRANT lines) from
-- -- supabase/sql/phase-10/004_payment_hardening.sql. Do NOT re-run 004 whole.
-- -- The ledger columns are harmless to keep (v1 ignores them). To remove them (export the ledger first):
-- -- SELECT * FROM razorpay_refunds;
-- ALTER TABLE razorpay_refunds DROP CONSTRAINT IF EXISTS razorpay_refunds_source_check;
-- ALTER TABLE razorpay_refunds DROP COLUMN IF EXISTS updated_at;
-- ALTER TABLE razorpay_refunds DROP COLUMN IF EXISTS source;
-- -- Order payment statuses set by synced refunds stay as they are (they reflect real Razorpay refunds).
