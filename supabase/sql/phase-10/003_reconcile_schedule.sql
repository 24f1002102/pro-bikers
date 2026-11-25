-- ============================================================
-- Phase 10 - 003: schedule razorpay-reconcile (owner-applied, separately, in the Supabase SQL editor)
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it.
--
-- What it does
--   Every 10 minutes, calls the razorpay-reconcile Edge Function, which asks Razorpay (server-side, with the
--   API key) about every online order from the last 7 days whose payment is still pending/failed, and
--   records what Razorpay reports: captured -> paid, every attempt failed -> failed. This is the safety net
--   for delayed and abandoned payments that does NOT need the Razorpay webhook. Once the webhook is
--   configured it keeps running harmlessly (all razorpay_* RPCs are idempotent).
--
-- Not provable in PGlite (no pg_cron / pg_net), so it is kept to a few reviewable lines, like
-- phase-05/003_schedule.sql.
--
-- Prerequisites
--   1. 001_razorpay_payments.sql applied.
--   2. `supabase functions deploy razorpay-reconcile --no-verify-jwt`.
--   3. Function secrets RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET (already set) and CRON_SECRET (already set for
--      send-notifications). The Vault secret `cron_secret` (already created for send-notifications) holds
--      the same CRON_SECRET value, so no secret appears in this file.
--   4. Replace <project-ref> below in YOUR LOCAL COPY only.
--
-- Data affected: none by this file. The function only ever calls razorpay_mark_paid / razorpay_mark_failed.
-- Idempotent: cron.schedule() with an existing job name replaces that job.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.schedule(
  'razorpay-reconcile',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/razorpay-reconcile',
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
-- ROLLBACK
-- ------------------------------------------------------------
-- SELECT cron.unschedule('razorpay-reconcile');
