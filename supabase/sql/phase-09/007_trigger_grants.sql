-- ============================================================
-- Phase 9 - 007: TRIGGER FUNCTION GRANTS (P9-14)
-- ============================================================
-- Requires supabase/sql/phase-04/002_stock_triggers.sql to already be applied.
--
-- stock_movements_sale_fn() and db_products_opening_fn() are trigger functions (RETURNS trigger), so
-- Postgres refuses to call them directly outside a trigger context - they are not exploitable as-is,
-- and functionGrants.test.ts's allowlist already excludes every trigger-return-type function for
-- exactly that reason. They were only ever REVOKEd FROM PUBLIC (phase-04/002_stock_triggers.sql), not
-- also from anon/authenticated directly, which is the same gap the 2026-11-18 hotfix closed for
-- _release_order_stock(): Supabase's default privileges grant EXECUTE on a new function to anon and
-- authenticated directly, so revoking from PUBLIC alone is not enough. This file closes that gap for
-- these two, for defense-in-depth/consistency with every other function in this codebase.
--
-- Affects: revokes two EXECUTE grants. Touches no data, no behaviour (the triggers still fire exactly
-- as before - this only removes a privilege nothing could ever legitimately use).
--
-- Idempotent: REVOKE is safe to repeat.
-- ============================================================

REVOKE EXECUTE ON FUNCTION stock_movements_sale_fn() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION db_products_opening_fn() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, if this file must be reverted - restores the phase-04 grant state)
-- ============================================================
-- GRANT EXECUTE ON FUNCTION stock_movements_sale_fn() TO anon, authenticated;
-- GRANT EXECUTE ON FUNCTION db_products_opening_fn() TO anon, authenticated;
