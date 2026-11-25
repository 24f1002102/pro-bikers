-- ============================================================
-- Email delivery - 003: outbox HOLD list (quarantine without touching the rows)
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner authorization (7 rows held).
-- ============================================================
-- Why
--   On the live project, 7 historical customer rows (order_placed / order_status, 2026-11-19 to 2026-11-23) are
--   stuck in status 'sending' with an expired lease. claim_notifications() reclaims expired 'sending' rows and
--   orders by next_attempt_at, so the very first run of send-notifications would pick them up FIRST. The owner
--   has not yet decided what to do with them (retry, mark failed, delete), and they must not be processed by
--   accident in the meantime.
--
-- What it does
--   1. notification_outbox_hold: a list of outbox ids that claim_notifications() must never claim.
--      Holding a row changes NOTHING on the row itself (status, attempts, lease, recipient all untouched).
--   2. claim_notifications(int) is redefined: identical to supabase/sql/phase-09/008_notification_claim.sql
--      (the version verified live on 2026-11-24) plus "AND the row is not held" in BOTH statements.
--   3. Seeds the hold list with the rows that are 'sending' with an expired lease at the moment this file is
--      applied (on live: exactly the 7 historical rows). A row that is genuinely in flight has an unexpired
--      lease and is not held.
--
-- Releasing a row later (owner decision, not done here): DELETE FROM notification_outbox_hold WHERE outbox_id = '...';
--   The next claim then picks it up as normal (in EMAIL_MODE=test it is redirected to the test inbox).
--
-- Data affected: one new table (RLS on, no policies, no client grants) and one replaced function. No outbox row
--   is updated or deleted.
-- Requires: phase-05/001 (notification_outbox), phase-09/008 (current claim_notifications).
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE / ON CONFLICT DO NOTHING.
-- ============================================================

CREATE TABLE IF NOT EXISTS notification_outbox_hold (
  outbox_id uuid PRIMARY KEY REFERENCES notification_outbox(id) ON DELETE CASCADE,
  reason text NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE notification_outbox_hold ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notification_outbox_hold FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- R-05 safety net (phase-09/008), unchanged except that held rows are left alone.
  UPDATE notification_outbox
  SET status = 'failed',
      last_error = coalesce(nullif(btrim(last_error), ''), 'max_attempts_exceeded')
  WHERE status IN ('pending', 'sending') AND attempts >= 5 AND next_attempt_at <= now()
    AND NOT EXISTS (SELECT 1 FROM notification_outbox_hold h WHERE h.outbox_id = notification_outbox.id);

  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT n.id FROM notification_outbox n
    WHERE n.status IN ('pending', 'sending') AND n.next_attempt_at <= now() AND n.attempts < 5
      AND NOT EXISTS (SELECT 1 FROM notification_outbox_hold h WHERE h.outbox_id = n.id)
    ORDER BY n.next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- Seed: every row stuck in 'sending' with an expired lease right now (on live: the 7 historical rows).
INSERT INTO notification_outbox_hold (outbox_id, reason)
SELECT id, 'historical stuck sending row, held 2026-11-24 pending owner decision'
FROM notification_outbox
WHERE status = 'sending' AND next_attempt_at <= now()
ON CONFLICT (outbox_id) DO NOTHING;

-- ------------------------------------------------------------
-- ROLLBACK (run manually, in this order). WARNING: rolling back releases every held row to the next claim.
-- ------------------------------------------------------------
-- Re-apply supabase/sql/phase-09/008_notification_claim.sql (restores claim_notifications without the hold), then:
-- DROP TABLE IF EXISTS notification_outbox_hold;
