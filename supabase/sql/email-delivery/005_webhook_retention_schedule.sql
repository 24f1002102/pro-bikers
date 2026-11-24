-- ============================================================
-- Email delivery - 005: retention schedule for email_webhook_events (audit L2)
-- ============================================================
-- STATUS: APPLIED to live project yeejxvxyabrmnpdnziek on 2026-11-24 with owner approval.
--
-- Retention review
--   email_webhook_events holds one row per Resend webhook delivery: svix id, Resend email id, status, short bounce
--   detail. No recipient address and no message content. It exists only to make webhook replays idempotent.
--   Resend/Svix retry a failed delivery for up to about 1 day and dashboard replays are manual, so 30 days covers any
--   realistic replay with a wide margin. The outbox keeps the delivery outcome itself (delivery_status), so nothing
--   is lost by purging these rows.
--   purge_email_webhook_events(p_days) (001) refuses anything under 7 days.
--
-- What it does: schedules a daily purge (21:30 UTC = 03:00 IST, 30 minutes after the outbox purge slot) of events
--   older than 30 days. Runs inside the database as the cron owner; no HTTP call, no secret.
-- Requires: pg_cron (enabled on live 2026-11-24), email-delivery/001.
-- Not testable in PGlite (no pg_cron); kept to a single reviewable statement.
-- Idempotent: cron.schedule() with an existing job name replaces that job.
-- ============================================================

SELECT cron.schedule(
  'purge-email-webhook-events',
  '30 21 * * *',
  $$ SELECT public.purge_email_webhook_events(30); $$
);

-- ROLLBACK: SELECT cron.unschedule('purge-email-webhook-events');
