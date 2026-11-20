-- ============================================================
-- Phase 9 - 003: SCHEDULING (owner-applied, separately, in the Supabase SQL editor)
-- ============================================================
-- NOT run by src/test/sql/phase09.test.ts and NOT included in supabase/sql/PHASE_9_ALL_IN_ONE.sql,
-- for the same reason as supabase/sql/phase-05/003_schedule.sql: PGlite does not ship pg_cron, so this
-- file cannot be proved against PGlite at all. Kept to a few short, directly reviewable lines instead.
--
-- Apply this AFTER 004_orders.sql (it calls public.expire_unconfirmed_orders(), defined there), and
-- after pg_cron is already enabled (phase-05/003_schedule.sql enables it, if this is the first
-- schedule in the project; CREATE EXTENSION IF NOT EXISTS below is harmless either way).
--
-- P9-03(b): auto-expire guest orders that were never confirmed, releasing the stock they reserved,
-- instead of letting them hold inventory indefinitely until an admin notices and cancels them by hand.
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Runs once an hour. expire_unconfirmed_orders() is its own transaction and is safe to run
-- concurrently with normal traffic: it only ever touches orders still in 'placed' older than
-- app_settings.unconfirmed_order_ttl_hours (default 24), and _release_order_stock() is exactly-once
-- per order (stock_released_at guard), the same way admin/customer cancellation already is.
SELECT cron.schedule(
  'expire-unconfirmed-orders',
  '0 * * * *',
  $$ SELECT public.expire_unconfirmed_orders(); $$
);

-- ============================================================
-- ROLLBACK (run manually, in the Supabase SQL editor, if the schedule must be removed)
-- ============================================================
-- SELECT cron.unschedule('expire-unconfirmed-orders');
-- -- Does not disable pg_cron (other schedules, e.g. phase-05's, may depend on it).
