-- ============================================================
-- Phase 9 - 008: claim_notifications() safety net against an endless reclaim loop (R-05)
-- ============================================================
-- docs/testing/phase-09-code-review.md R-05: if complete_notification is ever missing, signature-
-- mismatched, or simply never reached (Edge Function crash, a partial/out-of-order deploy), a row
-- stuck in 'sending' is reclaimed every time its 10-minute lease (next_attempt_at) expires, with
-- `attempts` incremented and NO cap - only complete_notification ever looked at the attempt count, so
-- without it a row can be re-sent forever. This file closes that gap in claim_notifications() itself,
-- independently of whether complete_notification ever runs.
--
-- Requires the full Phase 5 (001, 002, 004) to already be applied - this is a CREATE OR REPLACE of
-- 002's claim_notifications() (untouched by 004) starting from its current body.
--
-- What changes:
--   1. claim_notifications() first marks every row with attempts >= 5 that is still 'pending' or
--      'sending' AND past its next_attempt_at (a stale 'sending' row's 10-minute lease has expired, by
--      construction of the SAME next_attempt_at this function sets) as 'failed', with
--      last_error = 'max_attempts_exceeded' only when last_error is empty (an existing error message
--      from the last real attempt is kept). Such rows are then excluded from the claim below, in the
--      same statement-set, so they can never be reclaimed and re-sent again.
--   2. Idempotently drops the old 4-argument complete_notification(uuid, boolean, text, text)
--      overload if it is still present, alongside the current 5-argument one (defense-in-depth: 004
--      already drops it before (re)creating the 5-argument version, but this re-asserts the invariant
--      at the end of the applied stack too, in case 002 is ever re-applied after 004 on a live
--      project - which would otherwise recreate the 4-argument overload next to the 5-argument one and
--      make PostgREST refuse to pick either, per the review's own note).
--
-- Interaction with complete_notification's own schedule: 004's documented backoff is "1 initial
-- attempt + 5 retries ... 'failed' after the 6th failed attempt" (attempts reaches 6 before
-- complete_notification marks it failed). This file's threshold (attempts >= 5) is reached one retry
-- earlier - a row that failed 5 times (attempts = 5, waiting out its 240-minute backoff) is now failed
-- by claim_notifications itself the next time it would otherwise be reclaimed for a 6th attempt,
-- instead of being handed to the Edge Function one more time. In exchange for closing the unbounded-
-- reclaim gap, this caps the real number of send attempts at 5 rather than 6. Flagged for ORCH/the
-- owner: this is the deliberate trade-off asked for (attempts >= 5), not an accidental one.
--
-- Affects: CREATE OR REPLACEs one function; DROP FUNCTION IF EXISTS on an overload that should already
-- be gone. Touches no existing data by itself - a 'sending' row already past its lease with
-- attempts >= 5 only gets marked 'failed' the next time claim_notifications() runs (the cron-scheduled
-- Edge Function invocation, roughly once a minute), not retroactively on apply.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE, DROP FUNCTION IF EXISTS.
-- ============================================================

CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- R-05 safety net: close out any row that has already used up 5 attempts and is still sitting
  -- 'pending' (waiting out its backoff) or 'sending' (its lease expired - next_attempt_at <= now(),
  -- the same column/comparison this function uses for staleness everywhere else) WITHOUT ever being
  -- completed. This never depends on complete_notification being called at all.
  UPDATE notification_outbox
  SET status = 'failed',
      last_error = coalesce(nullif(btrim(last_error), ''), 'max_attempts_exceeded')
  WHERE status IN ('pending', 'sending') AND attempts >= 5 AND next_attempt_at <= now();

  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT id FROM notification_outbox
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now() AND attempts < 5
    ORDER BY next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

-- Supabase grants EXECUTE on new/replaced public functions to anon and authenticated directly, so
-- revoking from PUBLIC alone is not enough (same 2026-11-18 hotfix gap). service_role only.
REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- Defense-in-depth re-assertion of 004's own drop (see the file header above).
DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);

-- ============================================================
-- ROLLBACK (run manually, if this file must be reverted - restores 002's claim_notifications body)
-- ============================================================
-- -- Re-run supabase/sql/phase-05/002_notification_rpcs.sql's claim_notifications() definition.
