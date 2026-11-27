-- ============================================================
-- Phase 12 - 002: run expire_online_checkout_drafts() every 5 minutes
-- ============================================================
-- Owner-approved 2026-11-27. Apply AFTER 001_online_order_drafts.sql.
-- Not provable in PGlite (no pg_cron), so it is kept to a few reviewable lines, like phase-09/003_schedule.sql.
-- A draft is therefore cancelled between 30 and 35 minutes after its last checkout window was opened.
-- Data affected: see 001 (open drafts older than 30 min are cancelled silently and their stock is released).
-- Idempotent: cron.schedule() with an existing job name replaces that job (pg_cron >= 1.4; live is 1.6.4).
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'expire-online-checkout-drafts',
  '*/5 * * * *',
  $$ SELECT public.expire_online_checkout_drafts(); $$
);

-- ------------------------------------------------------------
-- ROLLBACK
-- ------------------------------------------------------------
-- SELECT cron.unschedule('expire-online-checkout-drafts');
