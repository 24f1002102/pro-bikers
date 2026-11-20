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
