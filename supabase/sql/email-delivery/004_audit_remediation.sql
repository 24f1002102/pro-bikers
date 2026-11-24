-- ============================================================
-- Email delivery - 004: independent audit remediation (H1, H2, M1, M3, L1, L4)
-- ============================================================
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner approval.
--
-- What it does
--   H1  notification_outbox.sent_mode ('test' | 'production'): records whether a 'sent' row went to the TEST inbox
--       (EMAIL_MODE=test redirect) or to the real recipient. complete_notification() gains p_mode and stores it.
--       Backfill: rows sent on/after 2026-11-24 (the day test mode went live; no sender existed before) whose
--       sent_mode is NULL are marked 'test'. admin_test_mode_customer_sends() lists customer rows that only ever
--       reached the test inbox (masked recipient); requeue_test_mode_send() is the ONLY way to send one again, is
--       service_role-only, refuses held rows and requires an explicit production assertion. Nothing is requeued here.
--   H2  release_notification_hold(): service_role-only (owner, SQL editor). Requires a written review note, the
--       order's CURRENT status typed back (proof the order was looked at; 'order_missing' if it no longer exists),
--       and p_acknowledge_stale = true when the notification is stale (older than 72 h, order missing, order moved
--       on since an order_placed email, or the order status differs from an order_status email's status).
--       Every hold/release/requeue is written to notification_admin_log.
--   M1  defer_notifications(): puts claimed rows back to 'pending' after a delay WITHOUT consuming an attempt.
--       Used by send-notifications when Resend answers 401/403 (configuration) or 429 (rate limit / quota).
--   M3  admin_retry_notification() refuses held rows (it used to report success for a held 'failed' row that the
--       claim would then never pick up). Admins can SELECT the hold list, call admin_hold_notification() and
--       admin_list_held_notifications() (review data incl. current order status). Release is NOT admin-callable.
--   L1  complete_notification(): the final failure is attempt 5, matching claim_notifications' cap (phase-09/008).
--       Backoff after attempts 1-4: 1, 5, 15, 60 minutes.
--   L4  record_email_event(): rejects svix ids longer than 100 characters or with unexpected characters.
--
-- Data affected: adds one nullable column + check constraint, one log table, backfills sent_mode on rows sent on or
--   after 2026-11-24. No row is requeued, released, deleted or failed. The 7 held rows are not touched.
-- Deploy order: apply this file, THEN redeploy send-notifications (it calls complete_notification(..., p_mode) and
--   defer_notifications). The previous function build keeps working against this file (p_mode defaults to NULL).
-- Requires: phase-05/001+004, phase-09/002+008, email-delivery/001+003.
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE / DROP ... IF EXISTS.
-- ============================================================

-- ---------- H1: sent_mode ----------
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS sent_mode text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_outbox_sent_mode_check') THEN
    ALTER TABLE notification_outbox
      ADD CONSTRAINT notification_outbox_sent_mode_check CHECK (sent_mode IS NULL OR sent_mode IN ('test', 'production'));
  END IF;
END $$;

UPDATE notification_outbox
SET sent_mode = 'test'
WHERE status = 'sent' AND sent_mode IS NULL AND sent_at >= timestamptz '2026-11-24 00:00:00+00';

-- ---------- Audit log for hold / release / requeue ----------
CREATE TABLE IF NOT EXISTS notification_admin_log (
  id bigserial PRIMARY KEY,
  outbox_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('hold', 'release', 'requeue_test_send')),
  actor text,
  note text,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notification_admin_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notification_admin_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON notification_admin_log TO authenticated;
DROP POLICY IF EXISTS "notification_admin_log_select" ON notification_admin_log;
CREATE POLICY "notification_admin_log_select" ON notification_admin_log FOR SELECT USING (is_admin());

-- Admins may READ the hold list (the admin screen shows a "Held" badge). Writes stay function-only.
GRANT SELECT ON notification_outbox_hold TO authenticated;
DROP POLICY IF EXISTS "notification_outbox_hold_select" ON notification_outbox_hold;
CREATE POLICY "notification_outbox_hold_select" ON notification_outbox_hold FOR SELECT USING (is_admin());

-- ---------- L1 + H1: complete_notification ----------
-- Dropped and recreated (not overloaded): two candidates with defaults would make a 5-argument named call ambiguous.
DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text, boolean);
CREATE OR REPLACE FUNCTION complete_notification(
  p_id uuid,
  p_ok boolean,
  p_error text DEFAULT NULL,
  p_provider_id text DEFAULT NULL,
  p_permanent boolean DEFAULT false,
  p_mode text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_error text := left(p_error, 1000);
BEGIN
  IF p_mode IS NOT NULL AND p_mode NOT IN ('test', 'production') THEN
    RAISE EXCEPTION 'invalid_mode' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Only a row this worker claimed can be completed; a late or duplicate completion changes nothing.
  IF v_row.status <> 'sending' THEN
    RETURN;
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL, sent_mode = p_mode
    WHERE id = p_id;
  ELSIF coalesce(p_permanent, false) OR v_row.attempts >= 5 THEN
    -- 5 = claim_notifications' cap (phase-09/008): attempt 5 is the last one, so its failure is final now
    -- instead of waiting 240 minutes for the claim safety net.
    UPDATE notification_outbox
    SET status = 'failed', last_error = v_error
    WHERE id = p_id;
  ELSE
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = v_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          ELSE interval '60 minutes'
        END)
    WHERE id = p_id;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean, text) TO service_role;

-- ---------- M1: defer_notifications ----------
CREATE OR REPLACE FUNCTION defer_notifications(p_ids uuid[], p_delay_seconds int, p_error text)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_delay int := least(greatest(coalesce(p_delay_seconds, 60), 1), 86400);
  v_count int;
BEGIN
  -- Only rows still claimed by this run ('sending'). The attempt the claim consumed is given back, so a provider
  -- outage, a bad API key or a rate limit can never use up a row's 5 attempts.
  UPDATE notification_outbox
  SET status = 'pending',
      attempts = greatest(attempts - 1, 0),
      next_attempt_at = now() + make_interval(secs => v_delay),
      last_error = left(p_error, 1000)
  WHERE id = ANY(coalesce(p_ids, '{}')) AND status = 'sending';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION defer_notifications(uuid[], int, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION defer_notifications(uuid[], int, text) TO service_role;

-- ---------- H2 / M3: review helper ----------
-- Returns the review facts for one outbox row: current order status (when the row is about an order) and the
-- reasons it is stale. Internal; not granted to any client role.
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
  v_stale text[] := '{}';
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  v_is_order := v_row.event IN ('order_placed', 'order_status');
  IF v_is_order AND v_row.subject_ref IS NOT NULL THEN
    SELECT true, o.order_status INTO v_order_exists, v_order_status FROM orders o WHERE o.id = v_row.subject_ref;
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
  END IF;

  RETURN jsonb_build_object(
    'is_order', v_is_order,
    'order_exists', v_order_exists,
    'order_status_now', v_order_status,
    'payload_status', v_row.payload ->> 'new_status',
    'stale_reasons', to_jsonb(v_stale)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_release_review(uuid) FROM PUBLIC, anon, authenticated;

-- ---------- M3: admin list / hold ----------
CREATE OR REPLACE FUNCTION admin_list_held_notifications()
RETURNS TABLE (
  outbox_id uuid, event text, audience text, status text, created_at timestamptz, held_at timestamptz, reason text,
  recipient_masked text, review jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  SELECT o.id, o.event, o.audience, o.status, o.created_at, h.held_at, h.reason,
         regexp_replace(coalesce(o.recipient, ''), '^(.).*(@.*)$', '\1***\2'),
         _notification_release_review(o.id)
  FROM notification_outbox_hold h
  JOIN notification_outbox o ON o.id = h.outbox_id
  ORDER BY o.created_at;
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_list_held_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_held_notifications() TO authenticated;

CREATE OR REPLACE FUNCTION admin_hold_notification(p_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_reason text := nullif(btrim(left(coalesce(p_reason, ''), 300)), '');
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;
  -- Holding only stops FUTURE claims. A sent row is done; a row in flight (unexpired lease) may be sending now.
  IF v_row.status = 'sent' OR (v_row.status = 'sending' AND v_row.next_attempt_at > now()) THEN
    RAISE EXCEPTION 'invalid_transition:%->held', v_row.status USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO notification_outbox_hold (outbox_id, reason) VALUES (p_id, v_reason) ON CONFLICT (outbox_id) DO NOTHING;
  IF FOUND THEN
    INSERT INTO notification_admin_log (outbox_id, action, actor, note) VALUES (p_id, 'hold', auth.uid()::text, v_reason);
  END IF;
  RETURN jsonb_build_object('id', p_id, 'held', true);
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_hold_notification(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_hold_notification(uuid, text) TO authenticated;

-- ---------- H2: release (service_role / SQL editor ONLY) ----------
CREATE OR REPLACE FUNCTION release_notification_hold(
  p_id uuid,
  p_reviewed_order_status text,
  p_review_note text,
  p_acknowledge_stale boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_review jsonb;
  v_expected text;
  v_note text := nullif(btrim(left(coalesce(p_review_note, ''), 500)), '');
BEGIN
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM notification_outbox_hold WHERE outbox_id = p_id) THEN
    RAISE EXCEPTION 'not_held' USING ERRCODE = 'P0001';
  END IF;

  v_review := _notification_release_review(p_id);
  IF (v_review ->> 'is_order')::boolean THEN
    -- The caller must type back what the order looks like NOW. This proves the order was reviewed.
    v_expected := CASE WHEN (v_review ->> 'order_exists')::boolean THEN v_review ->> 'order_status_now' ELSE 'order_missing' END;
    IF p_reviewed_order_status IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'order_review_mismatch' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF jsonb_array_length(v_review -> 'stale_reasons') > 0 AND NOT coalesce(p_acknowledge_stale, false) THEN
    RAISE EXCEPTION 'stale_notification:%', (SELECT string_agg(r, ',') FROM jsonb_array_elements_text(v_review -> 'stale_reasons') r)
      USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM notification_outbox_hold WHERE outbox_id = p_id;
  -- A held row stuck in 'sending' is handed back to the queue explicitly; attempts are left as they were.
  UPDATE notification_outbox
  SET status = CASE WHEN status = 'sending' THEN 'pending' ELSE status END,
      next_attempt_at = CASE WHEN status IN ('sending', 'pending') THEN now() ELSE next_attempt_at END
  WHERE id = p_id;
  INSERT INTO notification_admin_log (outbox_id, action, actor, note, details)
  VALUES (p_id, 'release', session_user, v_note, v_review || jsonb_build_object('acknowledged_stale', coalesce(p_acknowledge_stale, false)));
  RETURN jsonb_build_object('id', p_id, 'released', true, 'review', v_review);
END;
$$;
REVOKE EXECUTE ON FUNCTION release_notification_hold(uuid, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION release_notification_hold(uuid, text, text, boolean) TO service_role;

-- ---------- M3: admin retry refuses held rows ----------
-- Identical to phase-09/002 plus the hold check.
CREATE OR REPLACE FUNCTION admin_retry_notification(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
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
              AND (v_row.skip_reason = 'throttled' OR v_row.last_error = 'rate_limited'))) THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, skip_reason = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;

-- ---------- H1: pre-production review of test-mode customer sends ----------
CREATE OR REPLACE FUNCTION admin_test_mode_customer_sends()
RETURNS TABLE (outbox_id uuid, event text, created_at timestamptz, sent_at timestamptz, recipient_masked text,
               subject_ref uuid, is_synthetic_test boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- current_user is the function owner inside SECURITY DEFINER, so the caller is identified by its request JWT:
  -- an admin user, the service_role key, or no JWT at all (a direct database session such as the SQL editor; every
  -- PostgREST request carries claims).
  IF NOT (is_admin()
          OR coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role'
          OR nullif(current_setting('request.jwt.claims', true), '') IS NULL) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;
  -- Customer emails that were only ever delivered to the TEST inbox: the customer did not receive them.
  RETURN QUERY
  SELECT o.id, o.event, o.created_at, o.sent_at,
         regexp_replace(coalesce(o.recipient, ''), '^(.).*(@.*)$', '\1***\2'),
         o.subject_ref,
         (o.dedupe_key LIKE 'e2etest-%' OR o.recipient ILIKE '%@example.com')
  FROM notification_outbox o
  WHERE o.audience = 'customer' AND o.status = 'sent' AND o.sent_mode = 'test'
  ORDER BY o.created_at;
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_test_mode_customer_sends() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_test_mode_customer_sends() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION requeue_test_mode_send(p_id uuid, p_review_note text, p_confirm_production_mode boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_note text := nullif(btrim(left(coalesce(p_review_note, ''), 500)), '');
BEGIN
  IF NOT coalesce(p_confirm_production_mode, false) THEN
    -- The database cannot see EMAIL_MODE. The caller asserts the function now runs in production; requeuing in
    -- test mode would only send the owner a second copy.
    RAISE EXCEPTION 'production_mode_not_confirmed' USING ERRCODE = 'P0001';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_row.status <> 'sent' OR v_row.sent_mode IS DISTINCT FROM 'test' OR v_row.audience IS DISTINCT FROM 'customer' THEN
    RAISE EXCEPTION 'not_a_test_mode_customer_send' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM notification_outbox_hold WHERE outbox_id = p_id) THEN
    RAISE EXCEPTION 'notification_held' USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), sent_at = NULL, sent_mode = NULL,
      provider_id = NULL, delivery_status = NULL, delivery_detail = NULL, delivery_updated_at = NULL,
      last_error = 'requeued_after_test_mode'
  WHERE id = p_id;
  INSERT INTO notification_admin_log (outbox_id, action, actor, note) VALUES (p_id, 'requeue_test_send', session_user, v_note);
  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;
REVOKE EXECUTE ON FUNCTION requeue_test_mode_send(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION requeue_test_mode_send(uuid, text, boolean) TO service_role;

-- ---------- L4: svix id validation ----------
CREATE OR REPLACE FUNCTION record_email_event(p_svix_id text, p_provider_id text, p_status text, p_detail text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int;
  v_updated int;
BEGIN
  IF p_svix_id IS NULL OR btrim(p_svix_id) = '' OR p_provider_id IS NULL OR btrim(p_provider_id) = '' THEN
    RAISE EXCEPTION 'invalid_event' USING ERRCODE = 'P0001';
  END IF;
  IF length(p_svix_id) > 100 OR p_svix_id !~ '^[A-Za-z0-9_.:-]+$' OR length(p_provider_id) > 100 THEN
    RAISE EXCEPTION 'invalid_event' USING ERRCODE = 'P0001';
  END IF;
  IF _email_status_rank(p_status) = 0 THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO email_webhook_events (svix_id, provider_id, status, detail)
  VALUES (p_svix_id, p_provider_id, p_status, left(p_detail, 300))
  ON CONFLICT (svix_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN 'duplicate';
  END IF;

  UPDATE notification_outbox
  SET delivery_status = p_status,
      delivery_detail = left(p_detail, 300),
      delivery_updated_at = now()
  WHERE provider_id = p_provider_id
    AND _email_status_rank(p_status) >= _email_status_rank(coalesce(delivery_status, ''));
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN CASE WHEN v_updated > 0 THEN 'updated' ELSE 'no_change' END;
END;
$$;
REVOKE EXECUTE ON FUNCTION record_email_event(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_email_event(text, text, text, text) TO service_role;

-- ------------------------------------------------------------
-- ROLLBACK (run manually, in this order). Redeploy the previous send-notifications build FIRST.
-- ------------------------------------------------------------
-- Re-apply email-delivery/001_delivery_status.sql (restores record_email_event).
-- Re-apply supabase/sql/phase-09/002_notification_relay.sql's admin_retry_notification block (or the whole file).
-- DROP FUNCTION IF EXISTS requeue_test_mode_send(uuid, text, boolean);
-- DROP FUNCTION IF EXISTS admin_test_mode_customer_sends();
-- DROP FUNCTION IF EXISTS release_notification_hold(uuid, text, text, boolean);
-- DROP FUNCTION IF EXISTS admin_hold_notification(uuid, text);
-- DROP FUNCTION IF EXISTS admin_list_held_notifications();
-- DROP FUNCTION IF EXISTS _notification_release_review(uuid);
-- DROP FUNCTION IF EXISTS defer_notifications(uuid[], int, text);
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text, boolean, text);
-- Re-create complete_notification(uuid, boolean, text, text, boolean) from phase-05/004 (its CREATE + GRANT block).
-- DROP POLICY IF EXISTS "notification_outbox_hold_select" ON notification_outbox_hold;
-- REVOKE SELECT ON notification_outbox_hold FROM authenticated;
-- DROP TABLE IF EXISTS notification_admin_log;
-- ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_sent_mode_check;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS sent_mode;
