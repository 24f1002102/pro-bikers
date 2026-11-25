-- ============================================================
-- Email delivery - 006: scheduler lock, interrupted-run protection, 60 s scheduler timeout
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner approval (single transaction; held rows verified unchanged).
-- ============================================================
-- Why
--   1. pg_net's default HTTP timeout is 5 s. A busy batch (600 ms pacing x up to 20 rows) outlives it, so every busy
--      tick logs a timeout in net._http_response. The timeout only abandons the CLIENT side of the request; the Edge
--      Function keeps running and records results through complete_notification(), so no sent row is ever marked failed
--      because of it. Raising the timeout to 60 s removes the noise. The function enforces a 50 s time budget
--      (SEND_BUDGET_MS in index.ts), so a batch always ends inside the 60 s window.
--   2. Two overlapping ticks (a slow tick plus the next minute's tick, a manual invocation, a retried request) could
--      both run a sender batch. claim_notifications() already uses FOR UPDATE SKIP LOCKED so rows are never claimed
--      twice, but nothing stopped two batches running together and splitting the Resend rate limit. A single-row
--      lease lock now makes sure only one sender batch runs at a time.
--   3. A run killed mid-batch leaves its rows in 'sending'. claim_notifications() reclaimed them after the 10 minute
--      lease, and charged an attempt for a send that may never have happened. Now the FIRST TWO reclaims of an
--      abandoned 'sending' row are free (counted in interrupted_count); the third charges an attempt as before, so a
--      row that keeps crashing the worker still ends in 'failed' instead of looping forever.
--
-- What it does
--   a. notification_scheduler_lock: one row (id = 1), holder uuid, lease expiry. RLS on, no client grants.
--   b. acquire_scheduler_lock(holder, ttl_seconds): atomic; true only if the lock is free or its lease expired.
--      release_scheduler_lock(holder): releases only if the caller still holds it.
--      A lock abandoned by a crash expires on its own after ttl (default 120 s) - no manual cleanup.
--   c. notification_outbox.interrupted_count (int NOT NULL DEFAULT 0) - metadata-only ALTER, no table rewrite.
--   d. claim_notifications(int): identical to 003 except stale 'sending' reclaims are free (see 3 above).
--   e. Reschedules the 'send-notifications' cron job with timeout_milliseconds := 60000 (cron.schedule replaces the
--      job of the same name). The Authorization header still reads the Vault secret `cron_secret`; no secret in this file.
--
-- Data affected: one new table (empty until the first run), one new column on notification_outbox with DEFAULT 0
--   (existing rows, including the 7 held historical rows, are NOT updated - the default is a catalog value), two new
--   functions, one replaced function, one cron job command replaced. No outbox row is updated or deleted. The hold
--   table is untouched; the 7 held rows stay held and byte-for-byte unchanged.
-- Requires: email-delivery/003 (hold table + current claim_notifications), pg_cron + pg_net (already enabled live).
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE / cron.schedule by name.
-- ============================================================

-- ---------- a. lock table ----------
CREATE TABLE IF NOT EXISTS notification_scheduler_lock (
  id int PRIMARY KEY CHECK (id = 1),
  holder uuid,
  locked_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT '-infinity'
);
INSERT INTO notification_scheduler_lock (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE notification_scheduler_lock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notification_scheduler_lock FROM PUBLIC, anon, authenticated;

-- ---------- b. acquire / release ----------
CREATE OR REPLACE FUNCTION acquire_scheduler_lock(p_holder uuid, p_ttl_seconds int DEFAULT 120)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ttl int := least(greatest(coalesce(p_ttl_seconds, 120), 10), 900);
  v_got uuid;
BEGIN
  IF p_holder IS NULL THEN
    RAISE EXCEPTION 'holder_required' USING ERRCODE = 'P0001';
  END IF;
  -- One atomic statement: the row lock taken by UPDATE serialises concurrent callers; the loser re-evaluates the
  -- WHERE clause against the winner's new expires_at and updates nothing.
  UPDATE notification_scheduler_lock
  SET holder = p_holder, locked_at = now(), expires_at = now() + make_interval(secs => v_ttl)
  WHERE id = 1 AND expires_at <= now()
  RETURNING holder INTO v_got;
  RETURN v_got IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION acquire_scheduler_lock(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION acquire_scheduler_lock(uuid, int) TO service_role;

CREATE OR REPLACE FUNCTION release_scheduler_lock(p_holder uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n int;
BEGIN
  -- Only the current holder can release: a run whose lease already expired and was taken over cannot free the
  -- new holder's lock.
  UPDATE notification_scheduler_lock
  SET holder = NULL, expires_at = '-infinity'
  WHERE id = 1 AND holder = p_holder;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n > 0;
END;
$$;
REVOKE EXECUTE ON FUNCTION release_scheduler_lock(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION release_scheduler_lock(uuid) TO service_role;

-- ---------- c. interrupted_count ----------
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS interrupted_count int NOT NULL DEFAULT 0;

-- ---------- d. claim_notifications ----------
CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- R-05 safety net (phase-09/008) and hold (email-delivery/003), unchanged.
  UPDATE notification_outbox
  SET status = 'failed',
      last_error = coalesce(nullif(btrim(last_error), ''), 'max_attempts_exceeded')
  WHERE status IN ('pending', 'sending') AND attempts >= 5 AND next_attempt_at <= now()
    AND NOT EXISTS (SELECT 1 FROM notification_outbox_hold h WHERE h.outbox_id = notification_outbox.id);

  RETURN QUERY
  UPDATE notification_outbox o
  SET -- A row still 'sending' here had its lease expire: the run that claimed it died before completing it. The
      -- attempt that run consumed is not charged again for the first two interruptions.
      attempts = CASE WHEN o.status = 'sending' AND o.interrupted_count < 2 THEN o.attempts ELSE o.attempts + 1 END,
      interrupted_count = CASE WHEN o.status = 'sending' THEN o.interrupted_count + 1 ELSE o.interrupted_count END,
      status = 'sending',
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

-- ---------- e. scheduler: 60 s HTTP timeout ----------
-- Reschedules the existing job (same name => replaced, not duplicated). Same URL, same Vault secret, same body;
-- the only change is timeout_milliseconds := 60000. If your live job uses a different project ref, check
-- `SELECT command FROM cron.job WHERE jobname = 'send-notifications'` first (it is backed up before this runs).
SELECT cron.schedule(
  'send-notifications',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := 'https://yeejxvxyabrmnpdnziek.supabase.co/functions/v1/send-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- ------------------------------------------------------------
-- ROLLBACK (run manually, in this order)
-- ------------------------------------------------------------
-- 1. Restore the previous job command from the backup taken before applying (cron.schedule('send-notifications', '* * * * *', '<old command>')).
-- 2. Re-apply email-delivery/003_outbox_hold.sql's claim_notifications() definition (restores the old claim; it does not reference interrupted_count).
-- 3. DROP FUNCTION IF EXISTS release_scheduler_lock(uuid);
--    DROP FUNCTION IF EXISTS acquire_scheduler_lock(uuid, int);
--    DROP TABLE IF EXISTS notification_scheduler_lock;
--    ALTER TABLE notification_outbox DROP COLUMN IF EXISTS interrupted_count;
