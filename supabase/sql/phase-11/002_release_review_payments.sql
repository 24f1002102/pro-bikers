-- ============================================================
-- Phase 11 - 002: RELEASE REVIEW + ADMIN RETRY know about payment emails and staleness (E-L2)
-- ============================================================
-- STATUS: PROPOSED (sprint 2026-11-26, S2). NOT applied anywhere. Only the owner applies it, after ORCH review.
--
-- Requires (apply order): the full live chain (phase-02..10/004, email-delivery/001-006), then
-- phase-11/001_guest_email_hardening.sql (its new skip reasons are made retriable here), then this file.
--
-- Problem (E-L2). email-delivery/004's _notification_release_review treated only order_placed / order_status as
-- order emails, so a held payment_received / payment_refunded row was released with no check of the order, and
-- admin_retry_notification had no staleness check at all: an admin could requeue a days-old "order confirmed" or
-- "payment received" email for an order that has since been cancelled or refunded.
--
-- Changes:
--   _notification_release_review(p_id)  CREATE OR REPLACE (same signature and keys, plus 'payment_status_now'):
--     - payment_received / payment_refunded are order emails too (is_order = true, order_missing check applies).
--     - new stale reason 'payment_status_changed': payment_received needs orders.payment_status = 'paid',
--       payment_refunded needs 'refunded'.
--     - older_than_72h, order_progressed and order_status_changed are unchanged.
--     release_notification_hold (service_role only) is NOT redefined: it already refuses any stale reason unless the
--     owner passes p_acknowledge_stale, and for an order email it already requires the owner to type back the
--     order's current order_status - both now cover payment emails automatically.
--   admin_retry_notification(p_id)      CREATE OR REPLACE (same signature, return shape and grants):
--     - refuses ANY stale row: 'stale_notification:<reasons>' (older_than_72h, order_missing, order_progressed,
--       order_status_changed, payment_status_changed). An admin cannot override this; the owner can still
--       requeue through the reviewed release path if a stale email truly must go.
--     - held rows are still refused ('notification_held'), checked first.
--     - retriable skips: 'throttled', the phase-09 'rate_limited' caps, and phase-11/001's guest limits
--       (guest_recipient_limit / guest_phone_limit / guest_source_limit / guest_global_limit / guest_subject_suppressed).
--       'blocked_recipient', 'invalid_recipient' and 'no_recipient' stay final. A retried guest row keeps its
--       fixed-content payload.
--     - every retry is written to notification_admin_log ('retry').
--
-- Data impact: none on existing rows. CREATE OR REPLACEs two functions; widens notification_admin_log's action
-- CHECK only if it has one that lacks 'retry' (checked below).
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT, guarded constraint swap. Safe to run twice.
-- ============================================================

-- notification_admin_log.action: email-delivery/004 created it; add 'retry' to its CHECK if it has a CHECK.
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def
  FROM pg_constraint c
  WHERE c.conrelid = 'notification_admin_log'::regclass AND c.contype = 'c' AND c.conname = 'notification_admin_log_action_check';
  IF v_def IS NOT NULL AND v_def NOT LIKE '%''retry''%' THEN
    ALTER TABLE notification_admin_log DROP CONSTRAINT notification_admin_log_action_check;
    ALTER TABLE notification_admin_log ADD CONSTRAINT notification_admin_log_action_check
      CHECK (action IN ('hold', 'release', 'requeue_test_send', 'retry'));
  END IF;
END $$;

-- ------------------------------------------------------------
-- _notification_release_review(p_id) - CREATE OR REPLACE from email-delivery/004
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION _notification_release_review(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_is_order boolean;
  v_order_exists boolean := false;
  v_order_status text;
  v_payment_status text;
  v_stale text[] := '{}';
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  v_is_order := v_row.event IN ('order_placed', 'order_status', 'payment_received', 'payment_refunded');
  IF v_is_order AND v_row.subject_ref IS NOT NULL THEN
    SELECT true, o.order_status, o.payment_status INTO v_order_exists, v_order_status, v_payment_status
    FROM orders o WHERE o.id = v_row.subject_ref;
    v_order_exists := coalesce(v_order_exists, false);
  END IF;

  IF v_row.created_at < now() - interval '72 hours' THEN
    v_stale := v_stale || 'older_than_72h'::text;
  END IF;
  IF v_is_order AND NOT v_order_exists THEN
    v_stale := v_stale || 'order_missing'::text;
  ELSIF v_row.event = 'order_placed' AND v_order_status IS DISTINCT FROM 'placed' THEN
    v_stale := v_stale || 'order_progressed'::text;
  ELSIF v_row.event = 'order_status' AND v_order_status IS DISTINCT FROM (v_row.payload ->> 'new_status') THEN
    v_stale := v_stale || 'order_status_changed'::text;
  ELSIF v_row.event = 'payment_received' AND v_payment_status IS DISTINCT FROM 'paid' THEN
    v_stale := v_stale || 'payment_status_changed'::text;
  ELSIF v_row.event = 'payment_refunded' AND v_payment_status IS DISTINCT FROM 'refunded' THEN
    v_stale := v_stale || 'payment_status_changed'::text;
  END IF;

  RETURN jsonb_build_object(
    'is_order', v_is_order,
    'order_exists', v_order_exists,
    'order_status_now', v_order_status,
    'payment_status_now', v_payment_status,
    'payload_status', v_row.payload ->> 'new_status',
    'stale_reasons', to_jsonb(v_stale)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_release_review(uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id) - CREATE OR REPLACE from email-delivery/004
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_retry_notification(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_review jsonb;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- A held row is never claimed, so "queued for retry" would be a false success. Release needs the owner.
  IF EXISTS (SELECT 1 FROM notification_outbox_hold WHERE outbox_id = p_id) THEN
    RAISE EXCEPTION 'notification_held' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (v_row.status = 'failed'
          OR (v_row.status = 'skipped' AND v_row.recipient IS NOT NULL
              AND (v_row.skip_reason IN ('throttled', 'guest_recipient_limit', 'guest_phone_limit', 'guest_source_limit',
                                         'guest_global_limit', 'guest_subject_suppressed')
                   OR (v_row.skip_reason IS NULL AND v_row.last_error = 'rate_limited')))) THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  -- E-L2: never requeue an email that is out of date (too old, or its order/payment has moved on).
  v_review := _notification_release_review(p_id);
  IF jsonb_array_length(v_review -> 'stale_reasons') > 0 THEN
    RAISE EXCEPTION 'stale_notification:%', (SELECT string_agg(r, ',') FROM jsonb_array_elements_text(v_review -> 'stale_reasons') r)
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, skip_reason = NULL
  WHERE id = p_id;

  INSERT INTO notification_admin_log (outbox_id, action, actor, note, details)
  VALUES (p_id, 'retry', coalesce(auth.uid()::text, session_user), NULL,
          jsonb_build_object('previous_status', v_row.status, 'previous_skip_reason', v_row.skip_reason,
                             'previous_last_error', v_row.last_error));

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC; is_admin() is the real gate (unchanged from email-delivery/004).

-- ============================================================
-- ROLLBACK (run manually)
-- ============================================================
-- Re-run, from supabase/sql/email-delivery/004_audit_remediation.sql, the CREATE OR REPLACE + REVOKE/GRANT blocks of
-- _notification_release_review(uuid) and admin_retry_notification(uuid). Rows already retried stay as they are.
-- The 'retry' entries in notification_admin_log are an audit trail; keep them. If the action CHECK was widened above
-- and must be narrowed again: DELETE FROM notification_admin_log WHERE action = 'retry'; then restore the original
-- CHECK from email-delivery/004.
