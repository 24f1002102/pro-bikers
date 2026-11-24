-- ============================================================
-- Phase 5 - 003: SCHEDULING (owner-applied, separately, in the Supabase SQL editor)
-- ============================================================
-- NOT run by src/test/sql/phase05.test.ts. PGlite does not ship pg_cron or pg_net (they are
-- Supabase-hosted-Postgres extensions), so this file cannot be proved against PGlite at
-- all - it is kept to a few short, directly reviewable lines instead, per the contract.
--
-- Prerequisites (do these first, in the Supabase dashboard, as the project owner):
--   1. Deploy the function: `supabase functions deploy send-notifications --no-verify-jwt`.
--   2. Set its secrets: `supabase secrets set RESEND_API_KEY=... NOTIFY_FROM="Pro Bikers <...>"`.
--   3. Generate a long random CRON_SECRET and set it as a function secret too:
--      `supabase secrets set CRON_SECRET=...`.
--   4. Store that SAME value in Supabase Vault (Dashboard -> Project Settings -> Vault ->
--      "Add new secret", name it e.g. `cron_secret`) so the SQL below can read it without
--      the value ever appearing in this file or anywhere in the repository.
--
-- Enable the two extensions (idempotent - CREATE EXTENSION IF NOT EXISTS):
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Schedule the sender to run once a minute. Replace <project-ref> with this project's ref
-- (the function URL shown after `supabase functions deploy`). `net.http_post` is
-- fire-and-forget from cron's point of view - failures surface in the function's own logs
-- and as `last_error` on the still-pending/failed outbox rows, not here.
SELECT cron.schedule(
  'send-notifications',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/send-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000 -- pg_net default is 5 s; see email-delivery/006_scheduler_lock.sql
  );
  $$
);

-- Retention (requires 004_notification_events_v2.sql): once a day at 21:00 UTC (02:30 IST),
-- delete sent/skipped/failed outbox rows older than app_settings.notification_retention_days
-- (default 90). Runs inside the database as the cron owner; no HTTP call, no secret needed.
-- cron.schedule() with an existing job name replaces that job, so re-running is safe.
SELECT cron.schedule(
  'purge-notification-outbox',
  '0 21 * * *',
  $$ SELECT public.purge_notification_outbox(); $$
);

-- ============================================================
-- ROLLBACK (run manually, in the Supabase SQL editor, if the schedule must be removed)
-- ============================================================
-- SELECT cron.unschedule('purge-notification-outbox');
-- SELECT cron.unschedule('send-notifications');
-- -- Does not disable pg_cron/pg_net (other schedules may depend on them) and does not
-- -- remove the CRON_SECRET from Vault or from the function's own secrets - do that
-- -- separately if the function itself is also being torn down.
