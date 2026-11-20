-- ============================================================
-- Phase 8 - 001: EVENT REGISTRATIONS (Slice B's SQL, owned by Agent2)
-- ============================================================
-- See docs/orchestration/phase-08-contract.md, "Slice C" item 1. Gives
-- Slice B (Agent3's community/profile/admin UI) a real "Register" /
-- "cancel registration" flow backed by the database instead of the
-- `localStorage`-only approach the contract removes elsewhere.
--
-- Affects: adds one new table (event_registrations, empty until a
-- customer registers for an event) and three new functions. Touches no
-- existing data.
--
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, DROP POLICY IF EXISTS
-- before every CREATE POLICY, CREATE OR REPLACE FUNCTION, and the
-- REVOKE/GRANT EXECUTE statements are all safe to repeat.
--
-- Security (2026-11-18 incident, see supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql):
-- every function below REVOKEs EXECUTE from PUBLIC, anon AND authenticated
-- explicitly before granting - Supabase's default privileges grant EXECUTE
-- on a new function to anon/authenticated directly, so `REVOKE ... FROM
-- PUBLIC` alone is not enough.
-- ============================================================

-- ------------------------------------------------------------
-- event_registrations
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES community_events (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS event_registrations_event_id_idx ON event_registrations (event_id);

ALTER TABLE event_registrations ENABLE ROW LEVEL SECURITY;

-- SELECT only: your own rows, or admin. There is no client INSERT/UPDATE/
-- DELETE policy at all - every write goes through the SECURITY DEFINER
-- RPCs below.
DROP POLICY IF EXISTS "event_registrations_select" ON event_registrations;
CREATE POLICY "event_registrations_select" ON event_registrations
  FOR SELECT
  USING (is_admin() OR user_id = auth.uid());

-- ------------------------------------------------------------
-- register_for_event(p_event_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
-- Idempotent on purpose: registering twice (or re-registering after a
-- cancel) always lands on 'registered' and never raises a duplicate-key
-- error, via the UNIQUE (event_id, user_id) upsert.
CREATE OR REPLACE FUNCTION register_for_event(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM community_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'event_not_found' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO event_registrations (event_id, user_id, status, updated_at)
  VALUES (p_event_id, v_uid, 'registered', now())
  ON CONFLICT (event_id, user_id) DO UPDATE
    SET status = 'registered', updated_at = now();

  RETURN jsonb_build_object('event_id', p_event_id, 'status', 'registered');
END;
$$;

REVOKE EXECUTE ON FUNCTION register_for_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION register_for_event(uuid) TO anon, authenticated;
-- anon is granted on purpose, same reasoning as create_service_request()'s siblings: an anon
-- call always has auth.uid() IS NULL and hits the not_authenticated branch above immediately.

-- ------------------------------------------------------------
-- cancel_event_registration(p_event_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION cancel_event_registration(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reg event_registrations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_reg
  FROM event_registrations
  WHERE event_id = p_event_id AND user_id = v_uid AND status = 'registered'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'registration_not_found' USING ERRCODE = 'P0001';
  END IF;

  UPDATE event_registrations SET status = 'cancelled', updated_at = now() WHERE id = v_reg.id;

  RETURN jsonb_build_object('event_id', p_event_id, 'status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION cancel_event_registration(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cancel_event_registration(uuid) TO anon, authenticated;

-- ------------------------------------------------------------
-- admin_event_registrations(p_event_id uuid) RETURNS TABLE (...)
-- ------------------------------------------------------------
-- Admin-only: the participant list for one event, joined to `profiles`
-- for a human-readable name and email (event_registrations itself only
-- has `user_id`). SECURITY DEFINER, so this join works regardless of the
-- caller's own SELECT privileges on `profiles`.
CREATE OR REPLACE FUNCTION admin_event_registrations(p_event_id uuid)
RETURNS TABLE (
  registration_id uuid,
  user_id uuid,
  full_name text,
  email text,
  status text,
  registered_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT r.id, r.user_id, p.full_name, coalesce(p.email, u.email), r.status, r.created_at
  FROM event_registrations r
  LEFT JOIN profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  WHERE r.event_id = p_event_id
  ORDER BY r.created_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_event_registrations(uuid) TO anon, authenticated;
-- Granted broadly (like every other admin_* RPC in this codebase); is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_event_registrations(uuid);
-- REVOKE EXECUTE ON FUNCTION cancel_event_registration(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS cancel_event_registration(uuid);
-- REVOKE EXECUTE ON FUNCTION register_for_event(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS register_for_event(uuid);
-- DROP POLICY IF EXISTS "event_registrations_select" ON event_registrations;
-- DROP INDEX IF EXISTS event_registrations_event_id_idx;
-- DROP TABLE IF EXISTS event_registrations;
