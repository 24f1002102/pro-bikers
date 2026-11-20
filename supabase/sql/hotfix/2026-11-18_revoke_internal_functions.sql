-- ============================================================
-- HOTFIX 2026-11-18: internal SECURITY DEFINER functions were callable by anon and authenticated
-- ============================================================
-- Cause: Supabase grants EXECUTE on new public functions to anon and authenticated directly (default
-- privileges). The phase files only did `REVOKE ... FROM PUBLIC`, which does not remove those grants.
-- Impact: anyone could call _release_order_stock(<order id>) and add an order's quantities back to stock
-- (inventory inflation). It doesn't check the caller or the order status.
--
-- Safe to run now, at any point, any number of times. It changes privileges only, not data.
-- It applies to whichever of these functions exist (Phase 3 creates the first; Phase 5 creates the other two).
-- Run it in the Supabase SQL editor.
-- ============================================================

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._release_order_stock(uuid)',
    'public._notification_store_name()',
    'public._notification_order_payload(public.orders)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
      RAISE NOTICE 'revoked client EXECUTE on %', f;
    END IF;
  END LOOP;
END $$;

-- Verify: every row must show false / false.
SELECT p.oid::regprocedure AS function,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname LIKE '\_%';

-- Optional audit: each stock movement whose order is still active, i.e. a release the app didn't make.
-- Only meaningful if Phase 4 (stock_movements) is applied; otherwise check stock_released_at on active orders:
SELECT id, order_number, order_status, stock_released_at
FROM public.orders
WHERE stock_released_at IS NOT NULL AND order_status NOT IN ('cancelled', 'returned');

-- ROLLBACK: none. Do not re-grant these functions to client roles.
