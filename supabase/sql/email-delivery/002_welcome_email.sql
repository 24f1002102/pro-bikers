-- ============================================================
-- Welcome email after successful email confirmation - 002
-- ============================================================
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner authorization (see docs/email/DEPLOYMENT_READINESS.md s0).
--
-- What it does
--   Enqueues ONE 'welcome' notification_outbox row (customer audience) the first time an account's email is
--   confirmed, i.e. auth.users.email_confirmed_at goes from NULL to a value (or a user is created already
--   confirmed, e.g. OAuth or confirmations switched off). The existing send-notifications Edge Function then
--   sends it, so test mode, the recipient redirect, throttling, retry and delivery tracking all apply unchanged.
--
-- Duplicate-send prevention (three independent layers)
--   1. The trigger fires only on the NULL -> value transition (or on INSERT with a value). Later updates to
--      auth.users (logins, password changes, metadata) never re-enqueue.
--   2. dedupe_key = 'welcome:<user id>' is UNIQUE in notification_outbox and _notify_enqueue() uses
--      ON CONFLICT DO NOTHING, so even a repeated transition (e.g. an operator clearing and re-setting
--      email_confirmed_at) cannot create a second row.
--   3. send-notifications passes dedupe_key to Resend as the Idempotency-Key.
--
-- Safety: the trigger body is wrapped so ANY error is downgraded to a WARNING. A problem in the notification
-- path must never block a customer from confirming their account. No backfill: existing confirmed users are
-- NOT emailed.
--
-- Data affected: adds one function and one trigger on auth.users. No existing rows are changed. Nothing is sent
-- until the function runs, and in EMAIL_MODE=test every message goes to EMAIL_TEST_RECIPIENT.
-- Requires: supabase/sql/phase-05/001_outbox.sql, 004_notification_events_v2.sql (_notify_enqueue,
-- _notification_store_name). Applying 001_delivery_status.sql first is recommended but not required.
-- Privilege note: run in the Supabase SQL editor (postgres role), which may create triggers on auth.users.
-- Idempotent: CREATE OR REPLACE / DROP TRIGGER IF EXISTS.
-- ============================================================

CREATE OR REPLACE FUNCTION notify_welcome_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  IF NEW.email_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.email_confirmed_at IS NOT NULL THEN
    RETURN NEW; -- already confirmed before: not a first confirmation
  END IF;

  BEGIN
    v_name := nullif(btrim(left(coalesce(NEW.raw_user_meta_data ->> 'full_name', ''), 200)), '');
    PERFORM _notify_enqueue(
      'welcome',
      'customer',
      NEW.email,
      NEW.id,
      jsonb_build_object('store_name', _notification_store_name(), 'customer_name', coalesce(v_name, '')),
      'welcome:' || NEW.id
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_welcome_fn failed for user %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_welcome_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_welcome ON auth.users;
CREATE TRIGGER notify_welcome
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION notify_welcome_fn();

-- ------------------------------------------------------------
-- ROLLBACK (run manually)
-- ------------------------------------------------------------
-- DROP TRIGGER IF EXISTS notify_welcome ON auth.users;
-- DROP FUNCTION IF EXISTS notify_welcome_fn();
-- -- Pending 'welcome' rows can be left to send or removed:
-- -- DELETE FROM notification_outbox WHERE event = 'welcome' AND status = 'pending';
