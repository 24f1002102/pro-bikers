-- ============================================================
-- PRO-BIKERS PHASE 6 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 6: Workshop Service Management, Estimates & Cancellation
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-06/001_service_status.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 6 - 001: SERVICE STATUS MODEL (columns, history table, guard trigger)
-- ============================================================
-- Introduces the 8-value service status machine (received, diagnosing,
-- awaiting-approval, in-service, ready, delivered, denied, cancelled --
-- `cancelled` is the only new value; the other 7 are the Phase 2 values
-- already written by create_service_request()/ServicesManagement.tsx) and
-- the append-only service_status_history table that every status,
-- estimate and schedule change is recorded into.
--
-- See docs/orchestration/phase-04-06-07-contract.md, "Phase 6: Service
-- management" and "Shared rules".
--
-- Affects: adds three nullable columns to `service_requests`
-- (cancelled_at, cancel_reason, approved_estimate_total); adds a CHECK
-- constraint on `service_requests.status`; adds a new, empty-until-
-- backfilled `service_status_history` table and backfills one row per
-- existing service request; adds a BEFORE UPDATE trigger on
-- `service_requests`.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, the CHECK constraint is guarded by
-- a pg_constraint lookup, CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT
-- EXISTS, DROP POLICY IF EXISTS before CREATE POLICY, the backfill uses
-- WHERE NOT EXISTS, and the trigger is DROP TRIGGER IF EXISTS before
-- CREATE TRIGGER.
--
-- APPLY ORDER: 001 -> 002, applied together, back to back, in one sitting
-- (same reasoning as supabase/sql/phase-03/README.md "Apply order" --
-- 002_service_rpcs.sql references service_status_history and the new
-- columns this file creates, and the guard trigger this file adds blocks
-- any direct UPDATE of status/schedule/total, including from the
-- still-deployed admin UI, until the Phase 6 frontend calling the new
-- RPCs is live). `src/test/sql/phase06.test.ts` applies both as one
-- script, exactly like phase03.test.ts does for Phase 3.
-- ============================================================

-- ------------------------------------------------------------
-- service_requests: new columns
-- ------------------------------------------------------------
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS approved_estimate_total numeric;

-- ------------------------------------------------------------
-- CHECK constraint, added NOT VALID then VALIDATEd when safe
-- ------------------------------------------------------------
-- Every value service_requests.status has ever been written with by
-- create_service_request()/the Phase 2 admin UI (received, diagnosing,
-- awaiting-approval, in-service, ready, delivered, denied) is already one
-- of these 8 values, so there is no legacy mapping step (unlike Phase 3's
-- orders.order_status). The NOT VALID / VALIDATE / RAISE NOTICE pattern is
-- kept anyway, in case a row was ever hand-edited to something else.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_requests_status_check') THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_requests_status_check
      CHECK (status IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled'))
      NOT VALID;
  END IF;
END $$;

DO $$
DECLARE
  v_unknown_count int;
BEGIN
  SELECT count(*) INTO v_unknown_count
  FROM service_requests
  WHERE status NOT IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled');

  IF v_unknown_count > 0 THEN
    RAISE NOTICE 'service_requests_status_check left NOT VALID: % row(s) with an unrecognised status', v_unknown_count;
  ELSE
    ALTER TABLE service_requests VALIDATE CONSTRAINT service_requests_status_check;
  END IF;
END $$;

-- ------------------------------------------------------------
-- service_status_history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('status', 'estimate', 'schedule')),
  from_value text,
  to_value text NOT NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'customer', 'system')),
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_status_history_request_id_created_at_idx
  ON service_status_history (service_request_id, created_at);

ALTER TABLE service_status_history ENABLE ROW LEVEL SECURITY;

-- SELECT only, via the parent request (own request, or admin). There are
-- no client INSERT/UPDATE/DELETE policies: history rows are written
-- exclusively by the Phase 6 RPCs (SECURITY DEFINER, not subject to RLS)
-- and by the backfill statement below (run as the migration owner).
DROP POLICY IF EXISTS "service_status_history_select" ON service_status_history;
CREATE POLICY "service_status_history_select" ON service_status_history
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM service_requests sr WHERE sr.id = service_status_history.service_request_id AND sr.user_id = auth.uid()
    )
  );

-- Backfill: one history row per existing service request that doesn't
-- have one yet. WHERE NOT EXISTS makes this idempotent, and it also means
-- a second run after 002 has started writing its own history rows for new
-- status/estimate/schedule changes will correctly skip those requests
-- (they already have a row).
INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, note, created_at)
SELECT sr.id, 'status', NULL, sr.status, 'system', 'backfill: phase 6 migration', sr.created_at
FROM service_requests sr
WHERE sr.status IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM service_status_history h WHERE h.service_request_id = sr.id);

-- ------------------------------------------------------------
-- Guard trigger: status / schedule / total change only via the RPCs
-- ------------------------------------------------------------
-- The Phase 6 RPCs set probikers.allow_service_change = 'on' (transaction-
-- local, via set_config(..., true)) immediately before the one UPDATE
-- they each issue. Any other UPDATE that touches status, the schedule
-- columns (scheduled_date, service_date, service_time_slot) or
-- approved_estimate_total -- including an admin's direct
-- `.from('service_requests').update(...)`, which `service_requests_update`
-- (005_rls_lockdown.sql) otherwise allows -- is rejected here instead.
-- create_service_request()'s INSERT is a different statement and is not
-- seen by a BEFORE UPDATE trigger, so it is unaffected.
CREATE OR REPLACE FUNCTION service_requests_guard_status_fn()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.scheduled_date IS DISTINCT FROM OLD.scheduled_date
       OR NEW.service_date IS DISTINCT FROM OLD.service_date
       OR NEW.service_time_slot IS DISTINCT FROM OLD.service_time_slot
       OR NEW.approved_estimate_total IS DISTINCT FROM OLD.approved_estimate_total
     )
     AND coalesce(current_setting('probikers.allow_service_change', true), '') <> 'on' THEN
    RAISE EXCEPTION 'service_change_via_rpc_only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS service_requests_guard_status ON service_requests;
CREATE TRIGGER service_requests_guard_status
  BEFORE UPDATE ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION service_requests_guard_status_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 6 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS service_requests_guard_status ON service_requests;
-- DROP FUNCTION IF EXISTS service_requests_guard_status_fn();
-- DROP POLICY IF EXISTS "service_status_history_select" ON service_status_history;
-- DROP TABLE IF EXISTS service_status_history;
-- ALTER TABLE service_requests DROP CONSTRAINT IF EXISTS service_requests_status_check;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS approved_estimate_total;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS cancel_reason;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS cancelled_at;
-- -- Run 002's rollback BEFORE this one: service_estimates and the Phase 6
-- -- RPCs reference the columns and table this file adds.


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-06/002_service_rpcs.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 6 - 002: SERVICE ESTIMATES + LIFECYCLE RPCs
-- ============================================================
-- service_estimates table; admin_set_service_status(), admin_create_estimate(),
-- customer_decide_estimate(), customer_cancel_service(), customer_reschedule_service().
--
-- Requires 001_service_status.sql to already be applied (uses
-- service_status_history, service_requests.cancelled_at/cancel_reason/
-- approved_estimate_total, and relies on the service_requests_guard_status
-- trigger to block any UPDATE of status/schedule/approved_estimate_total
-- that does not go through one of these functions).
--
-- Affects: adds one new table (service_estimates) and five new functions.
-- Touches no existing data by itself (every data change happens later,
-- when a caller invokes one of the functions).
--
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS, CREATE OR REPLACE
-- FUNCTION, and REVOKE/GRANT EXECUTE statements are safe to repeat.
-- ============================================================

-- ------------------------------------------------------------
-- service_estimates
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS service_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_request_id uuid NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  version int NOT NULL,
  -- array of {description: text, amount: numeric >= 0}, 1 to 30 items; validated by admin_create_estimate(), not by a CHECK,
  -- because a CHECK over jsonb array contents is awkward to express and the RPC is the only writer anyway.
  items jsonb NOT NULL,
  total numeric NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid,
  decision_note text
);

CREATE INDEX IF NOT EXISTS service_estimates_request_id_created_at_idx
  ON service_estimates (service_request_id, created_at);

-- At most one pending estimate per request (admin_create_estimate()
-- supersedes any existing pending estimate before inserting a new one, so
-- this should never actually be hit, but it is the real invariant guard).
CREATE UNIQUE INDEX IF NOT EXISTS service_estimates_one_pending_idx
  ON service_estimates (service_request_id) WHERE status = 'pending';

ALTER TABLE service_estimates ENABLE ROW LEVEL SECURITY;

-- SELECT by the request's owner or admin. No INSERT/UPDATE/DELETE policy:
-- written exclusively by the SECURITY DEFINER RPCs below.
DROP POLICY IF EXISTS "service_estimates_select" ON service_estimates;
CREATE POLICY "service_estimates_select" ON service_estimates
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM service_requests sr WHERE sr.id = service_estimates.service_request_id AND sr.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_previous text;
  v_allowed boolean;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_status NOT IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  -- "awaiting-approval" is reached only via admin_create_estimate(), never set directly.
  IF p_new_status = 'awaiting-approval' THEN
    RAISE EXCEPTION 'use_estimate' USING ERRCODE = 'P0001';
  END IF;

  v_previous := v_req.status;

  v_allowed := CASE v_previous
    WHEN 'received' THEN p_new_status IN ('diagnosing', 'in-service', 'denied', 'cancelled')
    WHEN 'diagnosing' THEN p_new_status IN ('in-service', 'denied', 'cancelled')
    WHEN 'awaiting-approval' THEN p_new_status IN ('in-service', 'cancelled')
    WHEN 'in-service' THEN p_new_status = 'ready'
    WHEN 'ready' THEN p_new_status = 'delivered'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_new_status = 'cancelled' THEN
    UPDATE service_requests
    SET status = p_new_status, cancelled_at = now(), cancel_reason = p_note
    WHERE id = p_request_id;
  ELSE
    UPDATE service_requests SET status = p_new_status WHERE id = p_request_id;
  END IF;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_request_id, 'status', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('request_id', p_request_id, 'previous_status', v_previous, 'status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) TO anon, authenticated;
-- Granted broadly (like is_admin() itself); is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_create_estimate(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_create_estimate(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_item jsonb;
  v_desc text;
  v_amount numeric;
  v_total numeric := 0;
  v_count int;
  v_version int;
  v_estimate_id uuid;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.status NOT IN ('received', 'diagnosing', 'awaiting-approval') THEN
    RAISE EXCEPTION 'invalid_transition:%->estimate', v_req.status USING ERRCODE = 'P0001';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
  END IF;

  v_count := jsonb_array_length(p_items);
  IF v_count < 1 OR v_count > 30 THEN
    RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    v_desc := btrim(coalesce(v_item ->> 'description', ''));
    IF v_desc = '' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    IF jsonb_typeof(v_item -> 'amount') <> 'number' THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;
    v_amount := (v_item ->> 'amount')::numeric;
    IF v_amount < 0 THEN
      RAISE EXCEPTION 'invalid_estimate' USING ERRCODE = 'P0001';
    END IF;

    v_total := v_total + v_amount;
  END LOOP;

  -- Supersede any pending estimate for this request before inserting the new one.
  UPDATE service_estimates SET status = 'superseded' WHERE service_request_id = p_request_id AND status = 'pending';

  SELECT coalesce(max(version), 0) + 1 INTO v_version FROM service_estimates WHERE service_request_id = p_request_id;

  INSERT INTO service_estimates (service_request_id, version, items, total, note, status, created_by)
  VALUES (p_request_id, v_version, p_items, v_total, p_note, 'pending', auth.uid())
  RETURNING id INTO v_estimate_id;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests SET status = 'awaiting-approval' WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    p_request_id, 'estimate', v_req.status, 'awaiting-approval', 'admin', auth.uid(),
    coalesce(p_note, 'estimate v' || v_version || ' created, total ' || v_total)
  );

  RETURN jsonb_build_object('estimate_id', v_estimate_id, 'version', v_version, 'total', v_total);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) TO anon, authenticated;

-- ------------------------------------------------------------
-- customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_estimate service_estimates;
  v_req service_requests;
  v_new_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  -- Matching ownership in the same lookup means a wrong-owner estimate and a missing one produce the exact same
  -- NOT FOUND path below, the same way customer_cancel_order() hides another customer's order (Phase 3).
  SELECT e.* INTO v_estimate
  FROM service_estimates e
  JOIN service_requests sr ON sr.id = e.service_request_id
  WHERE e.id = p_estimate_id AND sr.user_id = v_uid
  FOR UPDATE OF e;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_estimate.status <> 'pending' THEN
    RAISE EXCEPTION 'estimate_not_pending' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = v_estimate.service_request_id FOR UPDATE;

  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_decision = 'approve' THEN
    UPDATE service_estimates
    SET status = 'approved', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    UPDATE service_requests SET status = 'in-service', approved_estimate_total = v_estimate.total WHERE id = v_req.id;
    v_new_status := 'in-service';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'approved', 'customer', v_uid, p_note);
  ELSE
    UPDATE service_estimates
    SET status = 'rejected', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    -- "estimate rejected - bike ready for collection" is an ORCH assumption (contract's Phase 6 section), flagged
    -- for the owner: a rejected estimate means the customer declined the proposed work, so the bike goes back to
    -- them as-is rather than staying in the workshop queue.
    UPDATE service_requests SET status = 'ready' WHERE id = v_req.id;
    v_new_status := 'ready';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'rejected', 'customer', v_uid, p_note);
  END IF;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    v_req.id, 'status', v_req.status, v_new_status, 'customer', v_uid,
    CASE WHEN p_decision = 'reject' THEN 'estimate rejected - bike ready for collection' ELSE NULL END
  );

  RETURN jsonb_build_object('estimate_id', p_estimate_id, 'decision', p_decision, 'status', v_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) TO anon, authenticated;
-- anon is granted on purpose, same reasoning as Phase 3's customer_cancel_order(): an anon call always has
-- auth.uid() IS NULL and hits the not_authenticated branch above immediately.

-- ------------------------------------------------------------
-- customer_cancel_service(p_request_id uuid, p_reason text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_cancel_service(p_request_id uuid, p_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req service_requests;
  v_slot service_slots;
  v_slot_start timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.status NOT IN ('received', 'diagnosing') THEN
    RAISE EXCEPTION 'cannot_cancel:%', v_req.status USING ERRCODE = 'P0001';
  END IF;

  -- Legacy rows booked before Phase 2's scheduled_date column (or any row whose slot has since been removed)
  -- can't have their slot start computed, so they are always "too late to change" -- the contract's instruction.
  IF v_req.scheduled_date IS NULL THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_slot FROM service_slots WHERE id = v_req.service_time_slot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  v_slot_start := (v_req.scheduled_date + v_slot.start_time) AT TIME ZONE 'Asia/Kolkata';
  IF v_slot_start - now() < interval '24 hours' THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests SET status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_request_id, 'status', v_req.status, 'cancelled', 'customer', v_uid, p_reason);

  RETURN jsonb_build_object('request_id', p_request_id, 'status', 'cancelled');
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_cancel_service(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_cancel_service(uuid, text) TO anon, authenticated;

-- ------------------------------------------------------------
-- customer_reschedule_service(p_request_id uuid, p_date date, p_slot_id text) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_reschedule_service(p_request_id uuid, p_date date, p_slot_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req service_requests;
  v_old_slot service_slots;
  v_old_slot_start timestamptz;
  v_dow int;
  v_new_slot service_slots;
  v_lock_key bigint;
  v_taken int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Reschedule is allowed only from `received` (the contract's Phase 6 table has no reschedule row for
  -- `diagnosing`, unlike cancel). `cannot_reschedule:<status>` is an ORCH-style assumption: the contract names the
  -- condition but not its error code, so this mirrors `cannot_cancel:<status>`'s shape; flagged in the handoff.
  IF v_req.status <> 'received' THEN
    RAISE EXCEPTION 'cannot_reschedule:%', v_req.status USING ERRCODE = 'P0001';
  END IF;

  IF v_req.scheduled_date IS NULL THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_old_slot FROM service_slots WHERE id = v_req.service_time_slot;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  v_old_slot_start := (v_req.scheduled_date + v_old_slot.start_time) AT TIME ZONE 'Asia/Kolkata';
  IF v_old_slot_start - now() < interval '24 hours' THEN
    RAISE EXCEPTION 'too_late_to_change' USING ERRCODE = 'P0001';
  END IF;

  -- New-slot validation mirrors create_service_request() (Phase 2) exactly, including the error codes.
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;
  v_dow := extract(isodow FROM p_date)::int; -- 1=Mon ... 5=Fri, 6=Sat, 7=Sun
  IF p_date < (now() AT TIME ZONE 'Asia/Kolkata')::date OR v_dow > 5 THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_new_slot FROM service_slots WHERE id = p_slot_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = 'P0001';
  END IF;

  -- Same advisory-lock key format as Phase 2's create_service_request(), scoped to (date, slot), so two
  -- concurrent reschedules into the last place can't both pass the count below before either has committed.
  v_lock_key := hashtext(p_date::text || p_slot_id)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  SELECT count(*) INTO v_taken
  FROM service_requests
  WHERE scheduled_date = p_date
    AND service_time_slot = p_slot_id
    AND status NOT IN ('denied', 'cancelled')
    AND id <> p_request_id; -- this request's own (old) slot row must not count against the new slot

  IF v_taken >= v_new_slot.capacity THEN
    RAISE EXCEPTION 'slot_full:%', p_slot_id USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_service_change', 'on', true);
  UPDATE service_requests
  SET scheduled_date = p_date, service_date = p_date::text, service_time_slot = p_slot_id
  WHERE id = p_request_id;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    p_request_id, 'schedule',
    v_req.scheduled_date::text || ' ' || v_req.service_time_slot,
    p_date::text || ' ' || p_slot_id,
    'customer', v_uid, NULL
  );

  RETURN jsonb_build_object('request_id', p_request_id, 'scheduled_date', p_date, 'slot_id', p_slot_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 6 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION customer_reschedule_service(uuid, date, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_reschedule_service(uuid, date, text);
-- REVOKE EXECUTE ON FUNCTION customer_cancel_service(uuid, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_cancel_service(uuid, text);
-- REVOKE EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS customer_decide_estimate(uuid, text, text);
-- REVOKE EXECUTE ON FUNCTION admin_create_estimate(uuid, jsonb, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_create_estimate(uuid, jsonb, text);
-- REVOKE EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_service_status(uuid, text, text);
-- DROP POLICY IF EXISTS "service_estimates_select" ON service_estimates;
-- DROP TABLE IF EXISTS service_estimates;
-- -- Run this file's rollback BEFORE 001's rollback: these objects reference columns and the table 001 adds.
