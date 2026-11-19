-- ============================================================
-- Phase 9 - 002: CLOSE THE OPEN EMAIL RELAY (P9-01)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (auth_confirmed_email(), the new app_settings keys) and the
-- full Phase 5 v2 outbox (supabase/sql/phase-05/004_notification_events_v2.sql) to already be applied.
--
-- Extends Phase 5 v2's existing mechanism (_notify_enqueue, the single write path into
-- notification_outbox) instead of building a parallel one, per the contract:
--   (a)+(b) notify_enquiry_fn: a customer acknowledgement is enqueued only when the submitter is a
--       signed-in, email-confirmed user whose account email matches the enquiry's email (case-
--       insensitive) - auth_confirmed_email() is the exact source of truth for "confirmed account
--       email", so a spoofed or unconfirmed session never gets an ack. The store copy is unaffected
--       and is the only one that still carries the free-text subject/message; the customer payload
--       never includes them.
--   (c) _notify_enqueue: once the existing per-recipient 'throttled' check (unchanged) does not fire,
--       a CUSTOMER email to a recipient that is NOT a confirmed account's email (any guest checkout/
--       booking/contact-form address) also counts against a GLOBAL hourly cap
--       (app_settings.guest_email_hourly_limit, default 30) over ALL such rows in the last hour,
--       regardless of recipient. Over the cap: status 'skipped', last_error 'rate_limited' (skip_reason
--       is left NULL - it is CHECK-constrained to the three existing reasons and this is a distinct,
--       recipient-agnostic reason).
--   (d) _notify_enqueue: STORE emails (previously never throttled at all) now count against a global
--       hourly cap too (app_settings.store_email_hourly_limit, default 60), same mechanism.
--
-- Also (ORCH code-review follow-up item 3): admin_retry_notification is extended so an admin can
-- requeue a row this file's new global caps skipped (status 'skipped', last_error 'rate_limited'),
-- the same way an existing 'throttled' (skip_reason) row was already retriable.
--
-- Affects: CREATE OR REPLACEs three functions. Touches no existing data; adds one index used by
-- the new store-side cap.
--
-- Idempotent: CREATE INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION, REVOKE EXECUTE.
-- ============================================================

CREATE INDEX IF NOT EXISTS notification_outbox_store_created_idx
  ON notification_outbox (created_at) WHERE audience = 'store';

-- ------------------------------------------------------------
-- _notify_enqueue(...) - CREATE OR REPLACE from phase-05/004 (adds (c) and (d))
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION _notify_enqueue(
  p_event text,
  p_audience text,
  p_recipient text,
  p_subject_ref uuid,
  p_payload jsonb,
  p_dedupe_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient text := nullif(btrim(coalesce(p_recipient, '')), '');
  v_status text := 'pending';
  v_reason text;
  v_rate_limited boolean := false;
  v_limit int;
  v_recent int;
  v_is_account_recipient boolean;
BEGIN
  IF v_recipient IS NULL THEN
    v_status := 'skipped';
    v_reason := 'no_recipient';
  ELSIF length(v_recipient) > 254 OR v_recipient !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    v_status := 'skipped';
    v_reason := 'invalid_recipient';
  ELSIF p_audience = 'customer' THEN
    -- Existing per-recipient throttle (Phase 5 v2), unchanged.
    v_limit := greatest(_notification_int_setting('customer_email_hourly_limit', 10), 1);
    PERFORM pg_advisory_xact_lock(hashtext('notify-recipient:' || lower(v_recipient)));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'customer'
      AND lower(recipient) = lower(v_recipient)
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped';
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_reason := 'throttled';
    ELSE
      -- P9-01(c): a GLOBAL cap on customer email sent to an address that is not a confirmed
      -- account's email (the open-relay vector: any number of distinct throw-away recipients).
      v_is_account_recipient := EXISTS (
        SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(v_recipient) AND u.email_confirmed_at IS NOT NULL
      );
      IF NOT v_is_account_recipient THEN
        v_limit := greatest(_notification_int_setting('guest_email_hourly_limit', 30), 1);
        PERFORM pg_advisory_xact_lock(hashtext('notify-guest-global'));
        SELECT count(*) INTO v_recent
        FROM notification_outbox o
        WHERE o.audience = 'customer'
          AND o.created_at > now() - interval '1 hour'
          AND o.status <> 'skipped'
          AND NOT EXISTS (
            SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(o.recipient) AND u.email_confirmed_at IS NOT NULL
          );
        IF v_recent >= v_limit THEN
          v_status := 'skipped';
          v_rate_limited := true;
        END IF;
      END IF;
    END IF;
  ELSIF p_audience = 'store' THEN
    -- P9-01(d): store copies were never throttled before Phase 9. A GLOBAL cap on all store rows,
    -- regardless of event, closes the "flood the store inbox" half of the open-relay finding.
    v_limit := greatest(_notification_int_setting('store_email_hourly_limit', 60), 1);
    PERFORM pg_advisory_xact_lock(hashtext('notify-store-global'));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'store'
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped';
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_rate_limited := true;
    END IF;
  END IF;

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, last_error)
  VALUES (
    p_event, v_recipient, p_audience, p_subject_ref, p_payload, p_dedupe_key, v_status, v_reason,
    CASE WHEN v_rate_limited THEN 'rate_limited' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_enqueue(text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- notify_enquiry_fn() - CREATE OR REPLACE from phase-05/004 (P9-01 a+b)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_enquiry_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_payload jsonb;
  v_store_payload jsonb;
BEGIN
  -- The customer-facing payload NEVER carries the enquiry's free-text subject/message (P9-01b) -
  -- only the store needs that content to act on the enquiry.
  v_customer_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'customer_name', left(coalesce(NEW.name, ''), 200),
    'received_at', NEW.created_at
  );

  -- P9-01(a): a customer acknowledgement is created only when the submission can be tied to a
  -- signed-in, EMAIL-CONFIRMED account whose own email matches the enquiry's email. An anonymous
  -- submission, an unconfirmed account, or a confirmed account enquiring with someone else's address
  -- gets no customer-audience row at all (not even a skipped one) - only the store copy below.
  IF NEW.email IS NOT NULL AND lower(coalesce(auth_confirmed_email(), '')) = lower(NEW.email) THEN
    PERFORM _notify_enqueue('enquiry_received', 'customer', NEW.email, NEW.id,
      v_customer_payload, 'enquiry_received:' || NEW.id || ':customer');
  END IF;

  v_store_payload := v_customer_payload || jsonb_build_object(
    'subject', left(coalesce(NEW.subject, ''), 200),
    'message', left(coalesce(NEW.message, ''), 4000),
    'customer_email', NEW.email
  );
  PERFORM _notify_store('enquiry_received', NEW.id, v_store_payload, 'enquiry_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_enquiry_fn() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id uuid) - CREATE OR REPLACE from phase-05/004 (ORCH follow-up item 3)
-- ------------------------------------------------------------
-- Identical to the Phase 5 v2 body, plus one retriable case: a row this phase's new global caps
-- skipped (status = 'skipped', last_error = 'rate_limited') is now retriable too, the same way an
-- existing 'throttled' (skip_reason) row already was - an admin can requeue a legitimate email that
-- got caught by the hourly cap, once they've confirmed it was not actually abuse.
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

  -- Retriable: a failed send, a customer email held back by the per-recipient rate limit
  -- (skip_reason 'throttled'), or a customer/store email held back by one of Phase 9's global caps
  -- (last_error 'rate_limited'). A row skipped for having no (or an invalid) address can never be
  -- sent, so it is not retriable.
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
-- Granted broadly, like every other admin_* RPC; is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually; restores the Phase 5 v2 bodies - only meaningful together with 001's
-- rollback, since this file's logic reads the settings 001 adds)
-- ============================================================
-- -- Re-run supabase/sql/phase-05/004_notification_events_v2.sql's _notify_enqueue,
-- -- notify_enquiry_fn and admin_retry_notification definitions to restore the pre-Phase-9 behaviour.
-- DROP INDEX IF EXISTS notification_outbox_store_created_idx;
