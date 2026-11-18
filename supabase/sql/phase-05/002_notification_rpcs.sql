-- ============================================================
-- Phase 5 - 002: NOTIFICATION RPCs (claim, complete, admin retry, admin settings)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md "RPCs". Requires 001_outbox.sql to already be
-- applied (notification_outbox, app_settings).
--
-- Affects: adds four new functions. Touches no existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- Service-role-only functions: `claim_notifications` and `complete_notification` are
-- REVOKEd from PUBLIC, `anon` and `authenticated` explicitly, and GRANTed only to
-- `service_role`. PGlite (src/test/sql/phase05.test.ts) has no `service_role` JWT path to exercise through
-- `sb.as(...)`; the contract's own instruction is to call these as the superuser instead
-- (`sb.db.query(...)` / `sb.admin(...)`, which PGlite's harness never assigns a role to -
-- see src/test/sql/supabaseDb.ts). PostgreSQL superusers bypass every privilege check,
-- including a function's EXECUTE grant, so that path succeeds regardless of the GRANT
-- below; `sb.as({role: 'anon', ...}, ...)` / `sb.as({role: 'authenticated', ...}, ...)` on
-- the same call correctly hits "permission denied for function ..." because neither role
-- was ever granted EXECUTE. This mirrors exactly how Supabase itself enforces this in
-- production: PostgREST (anon/authenticated) and the Edge Function's service-role client
-- are different Postgres roles, and only service_role holds this GRANT.
-- ============================================================

-- ------------------------------------------------------------
-- claim_notifications(p_limit int DEFAULT 20) RETURNS SETOF notification_outbox
-- ------------------------------------------------------------
-- Claims up to p_limit rows that are 'pending' with next_attempt_at <= now(), or 'sending'
-- and stale (next_attempt_at <= now(), which claim_notifications itself always sets 10
-- minutes into the future when it claims a row - see the comment on that column in
-- 001_outbox.sql - so a 'sending' row only becomes claimable again once a worker has held
-- it past that window without ever calling complete_notification). FOR UPDATE SKIP LOCKED
-- so two concurrent callers never claim the same row.
CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT id FROM notification_outbox
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now()
    ORDER BY next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

-- REVOKE FROM PUBLIC alone is not enough here, unlike every admin_*/customer_* RPC
-- elsewhere in this codebase: Supabase's own default grants (and this repo's PGlite stub,
-- see src/test/sql/supabaseDb.ts's `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO
-- anon, authenticated, service_role`) give anon and authenticated EXECUTE on every new
-- function as a specific-role grant, not merely via PUBLIC - revoking PUBLIC's grant never
-- touches that. anon/authenticated must be revoked explicitly for a function to be truly
-- service_role-only.
REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- ------------------------------------------------------------
-- complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
-- ------------------------------------------------------------
-- On success: 'sent', with sent_at and provider_id set. On failure: back to 'pending' with
-- the next backoff delay (1, 5, 15 or 60 minutes, keyed off the attempt count
-- claim_notifications already incremented) while attempts < 5, otherwise 'failed'.
CREATE OR REPLACE FUNCTION complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL
    WHERE id = p_id;
  ELSIF v_row.attempts < 5 THEN
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = p_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          WHEN 4 THEN interval '60 minutes'
          ELSE interval '240 minutes'
        END)
    WHERE id = p_id;
  ELSE
    UPDATE notification_outbox
    SET status = 'failed', last_error = p_error
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) TO service_role;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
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

  IF v_row.status <> 'failed' THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC in this codebase: is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_set_setting(p_key text, p_value text) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := coalesce(p_value, '');
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key NOT IN ('store_notify_email', 'store_name') THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND btrim(v_value) <> ''
     AND v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 5 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_setting(text, text);
-- REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_retry_notification(uuid);
-- REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM service_role;
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);
-- REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM service_role;
-- DROP FUNCTION IF EXISTS claim_notifications(int);
-- -- Run this file's rollback BEFORE 001's: these functions operate on the tables 001 adds.
