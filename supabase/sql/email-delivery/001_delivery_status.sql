-- ============================================================
-- Email delivery status (Resend webhook) - 001
-- ============================================================
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner authorization (see docs/email/DEPLOYMENT_READINESS.md s0).
--
-- What it does
--   1. notification_outbox gains delivery_status / delivery_detail / delivery_updated_at, filled from Resend's
--      webhook events (delivered, bounced, complained, ...). `status` keeps meaning "did we hand it to Resend".
--   2. email_webhook_events: one row per processed webhook delivery (svix-id), so Resend retries and replays are
--      applied at most once. It also keeps the status/detail so an event that arrives BEFORE complete_notification()
--      has stored provider_id (a real race: `email.sent` can beat the database write) is applied afterwards by a
--      trigger instead of being lost.
--   3. record_email_event(): the only writer. SECURITY DEFINER, executable by service_role ONLY - the
--      resend-webhook Edge Function calls it after verifying the Svix signature.
--
-- Data affected: adds nullable columns to notification_outbox (no rewrite of existing rows) and one new table.
-- Requires: supabase/sql/phase-05/001_outbox.sql (notification_outbox, provider_id).
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE throughout.
-- ============================================================

ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS delivery_status text;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS delivery_detail text;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS delivery_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS notification_outbox_provider_id_idx
  ON notification_outbox (provider_id) WHERE provider_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_webhook_events (
  svix_id text PRIMARY KEY,
  provider_id text NOT NULL,
  status text NOT NULL,
  detail text,
  received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE email_webhook_events ADD COLUMN IF NOT EXISTS detail text;
CREATE INDEX IF NOT EXISTS email_webhook_events_provider_id_idx ON email_webhook_events (provider_id);
CREATE INDEX IF NOT EXISTS email_webhook_events_received_at_idx ON email_webhook_events (received_at);

-- RLS on with NO policies: no client role can read or write this table. Only service_role (which bypasses
-- RLS) and SECURITY DEFINER functions touch it.
ALTER TABLE email_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON email_webhook_events FROM PUBLIC, anon, authenticated;

-- Delivery states only move forward: a late `sent` must not overwrite `delivered`.
CREATE OR REPLACE FUNCTION _email_status_rank(p_status text)
RETURNS int
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE p_status
    WHEN 'sent' THEN 1
    WHEN 'delivery_delayed' THEN 2
    WHEN 'delivered' THEN 3
    WHEN 'bounced' THEN 4
    WHEN 'complained' THEN 4
    WHEN 'failed' THEN 4
    ELSE 0
  END;
$$;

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

-- An event that arrived before the outbox row knew its provider_id is applied the moment provider_id is set.
CREATE OR REPLACE FUNCTION _email_apply_early_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_detail text;
BEGIN
  IF NEW.provider_id IS NULL OR NEW.provider_id IS NOT DISTINCT FROM OLD.provider_id THEN
    RETURN NEW;
  END IF;
  SELECT status, detail INTO v_status, v_detail
  FROM email_webhook_events
  WHERE provider_id = NEW.provider_id
  ORDER BY _email_status_rank(status) DESC, received_at DESC
  LIMIT 1;
  IF v_status IS NOT NULL AND _email_status_rank(v_status) >= _email_status_rank(coalesce(NEW.delivery_status, '')) THEN
    NEW.delivery_status := v_status;
    NEW.delivery_detail := v_detail;
    NEW.delivery_updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notification_outbox_apply_early_events ON notification_outbox;
CREATE TRIGGER notification_outbox_apply_early_events
  BEFORE UPDATE OF provider_id ON notification_outbox
  FOR EACH ROW
  EXECUTE FUNCTION _email_apply_early_events();

-- Retention for the replay table (it also receives events for emails not in the outbox, e.g. Supabase Auth mail
-- sent through Resend SMTP). Run it from a scheduled job or by hand; service_role only.
CREATE OR REPLACE FUNCTION purge_email_webhook_events(p_days int DEFAULT 30)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted int;
BEGIN
  IF p_days IS NULL OR p_days < 7 THEN
    RAISE EXCEPTION 'invalid_retention' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM email_webhook_events WHERE received_at < now() - make_interval(days => p_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION _email_status_rank(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION _email_apply_early_events() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION purge_email_webhook_events(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION purge_email_webhook_events(int) TO service_role;
REVOKE EXECUTE ON FUNCTION record_email_event(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION record_email_event(text, text, text, text) TO service_role;

-- ------------------------------------------------------------
-- ROLLBACK (run manually, in this order)
-- ------------------------------------------------------------
-- DROP FUNCTION IF EXISTS purge_email_webhook_events(int);
-- DROP TRIGGER IF EXISTS notification_outbox_apply_early_events ON notification_outbox;
-- DROP FUNCTION IF EXISTS _email_apply_early_events();
-- DROP FUNCTION IF EXISTS record_email_event(text, text, text, text);
-- DROP FUNCTION IF EXISTS _email_status_rank(text);
-- DROP TABLE IF EXISTS email_webhook_events;
-- DROP INDEX IF EXISTS notification_outbox_provider_id_idx;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS delivery_updated_at;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS delivery_detail;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS delivery_status;
