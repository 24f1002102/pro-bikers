-- ============================================================
-- Phase 9 - 001: HELPERS (normalize_phone, auth_confirmed_email) + SETTINGS WHITELIST
-- ============================================================
-- See docs/orchestration/phase-09-fix-contract.md ("Slice S") and docs/security/phase-09-security-review.md
-- (P9-01, P9-03, P9-06, P9-07). The live database already has Phases 2-8; this ships as new,
-- idempotent files on top (CREATE OR REPLACE / DROP POLICY IF EXISTS + CREATE POLICY / ADD COLUMN
-- IF NOT EXISTS), each with its own rollback section. The reviewed phase-02..08 files are not edited.
--
-- This file adds two small helper functions used by later Phase 9 files, and extends
-- admin_set_setting()'s whitelist (CREATE OR REPLACE of the Phase 5 v2 function, keeping every existing
-- key and validation byte-for-byte) with the four new settings those files read.
--
-- APPLY ORDER: this file first (001), before every other phase-09 file, which is why it is 001.
--
-- Affects: adds two functions; CREATE OR REPLACEs one function (admin_set_setting - no data change by
-- itself). Touches no existing data.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

-- ------------------------------------------------------------
-- normalize_phone(p_phone text) RETURNS text
-- ------------------------------------------------------------
-- P9-03(a): keeps digits only, then strips a leading "91" from a 12-digit result or a leading "0"
-- from an 11-digit result (so "+91 9000000001", "919000000001", "09000000001" and "9000000001" all
-- normalise to the same "9000000001"). Used by create_order() and create_service_request() both for
-- the stored customer_phone and for the per-phone abuse limit, so the two no longer disagree on what
-- "the same phone number" means. Internal helper: not SECURITY DEFINER (no table access), but still
-- explicitly revoked from PUBLIC/anon/authenticated per this codebase's convention for helpers that
-- are only ever called from within another function's body (see e.g. _notification_slot_label).
CREATE OR REPLACE FUNCTION normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH digits AS (SELECT regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') AS d)
  SELECT CASE
    WHEN length(d) = 12 AND d LIKE '91%' THEN substring(d FROM 3)
    WHEN length(d) = 11 AND d LIKE '0%' THEN substring(d FROM 2)
    ELSE d
  END
  FROM digits;
$$;

REVOKE EXECUTE ON FUNCTION normalize_phone(text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- auth_confirmed_email() RETURNS text
-- ------------------------------------------------------------
-- P9-07: the caller's own email, but ONLY when their auth.users row has email_confirmed_at IS NOT
-- NULL; otherwise NULL. Mirrors is_admin()'s shape (SQL, STABLE, SECURITY DEFINER so it can read
-- auth.users regardless of the caller's own privileges) and claim_guest_orders()'s existing
-- email_confirmed_at check, just exposed as a reusable predicate for a policy/trigger to call instead
-- of trusting the raw auth.jwt() ->> 'email' claim (which says nothing about confirmation).
CREATE OR REPLACE FUNCTION auth_confirmed_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.email FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL;
$$;

-- Granted to authenticated only, per the contract ("Revoke it from PUBLIC; grant it to authenticated
-- only"). Supabase's default privileges grant EXECUTE on a new function to anon AND authenticated
-- directly (the same gotcha the 2026-11-18 hotfix closed for _release_order_stock), so REVOKE ...
-- FROM PUBLIC alone would leave anon still able to call it - anon is revoked explicitly too.
REVOKE EXECUTE ON FUNCTION auth_confirmed_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION auth_confirmed_email() TO authenticated;

-- ------------------------------------------------------------
-- admin_set_setting(p_key text, p_value text) RETURNS jsonb - CREATE OR REPLACE from phase-05/004
-- ------------------------------------------------------------
-- Identical to the Phase 5 v2 body, plus four new whitelisted keys:
--   guest_email_hourly_limit   (P9-01c) integer 1-10000, default 30
--   store_email_hourly_limit   (P9-01d) integer 1-10000, default 60
--   unconfirmed_order_ttl_hours (P9-03b) integer 1-720, default 24
--   service_booking_horizon_days (P9-06a) integer 1-3650, default 60
CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := btrim(coalesce(p_value, ''));
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key IS NULL OR p_key NOT IN (
    'store_notify_email', 'store_name', 'customer_email_hourly_limit', 'notification_retention_days',
    'guest_email_hourly_limit', 'store_email_hourly_limit', 'unconfirmed_order_ttl_hours',
    'service_booking_horizon_days'
  ) THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND v_value <> ''
     AND (length(v_value) > 254 OR v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_name' AND (v_value = '' OR length(v_value) > 100) THEN
    RAISE EXCEPTION 'invalid_setting:store_name' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'customer_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 1 OR v_value::int > 1000) THEN
    RAISE EXCEPTION 'invalid_setting:customer_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'notification_retention_days'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 7 OR v_value::int > 3650) THEN
    RAISE EXCEPTION 'invalid_setting:notification_retention_days' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'guest_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,5}$' OR v_value::int < 1 OR v_value::int > 10000) THEN
    RAISE EXCEPTION 'invalid_setting:guest_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,5}$' OR v_value::int < 1 OR v_value::int > 10000) THEN
    RAISE EXCEPTION 'invalid_setting:store_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'unconfirmed_order_ttl_hours'
     AND (v_value !~ '^[0-9]{1,3}$' OR v_value::int < 1 OR v_value::int > 720) THEN
    RAISE EXCEPTION 'invalid_setting:unconfirmed_order_ttl_hours' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'service_booking_horizon_days'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 1 OR v_value::int > 3650) THEN
    RAISE EXCEPTION 'invalid_setting:service_booking_horizon_days' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC; is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted - only meaningful together
-- with rolling back every other phase-09 file that reads these settings)
-- ============================================================
-- -- Restores admin_set_setting() to the Phase 5 v2 whitelist (re-run supabase/sql/phase-05/004_notification_events_v2.sql's
-- -- admin_set_setting definition).
-- DELETE FROM app_settings WHERE key IN (
--   'guest_email_hourly_limit', 'store_email_hourly_limit', 'unconfirmed_order_ttl_hours', 'service_booking_horizon_days'
-- );
-- REVOKE EXECUTE ON FUNCTION auth_confirmed_email() FROM authenticated;
-- DROP FUNCTION IF EXISTS auth_confirmed_email();
-- DROP FUNCTION IF EXISTS normalize_phone(text);
