-- ============================================================
-- Phase 11 - 003: drop the four wide-open "Allow public ..." policies on service_requests (CRITICAL, live-only)
-- ============================================================
-- Found 2026-11-26 by the S-DR drift check (000_preflight_readonly.sql) against live project yeejxvxyabrmnpdnziek.
-- These policies exist ONLY on the live database (no repository SQL creates them; most likely left over from the
-- original Lovable scaffold). They are PERMISSIVE for role `public` with USING (true) / WITH CHECK (true), and anon /
-- authenticated hold SELECT, INSERT, UPDATE, DELETE on the table. Policies are OR-ed, so these four override the real
-- ones: ANY visitor with the public anon key could read every service booking (name, email, phone, address, problem
-- description), change status/price, insert rows or delete them.
--
-- The correct policies stay in place (phase-02/005, phase-09/006):
--   service_requests_select  USING (user_id = auth.uid() OR is_admin())
--   service_requests_update  USING (is_admin())
--   service_requests_delete  USING (is_admin())
-- Bookings are created only through create_service_request() and changed only through SECURITY DEFINER RPCs, which
-- RLS does not affect. The app reads service_requests only via SELECT (UserDashboard: own rows; admin: all rows), which
-- the remaining policy covers. Nothing in the app inserts/updates/deletes the table directly.
--
-- Data affected: none (policies only). Idempotent: DROP POLICY IF EXISTS.
-- Apply: any time; independent of every other sprint file. Verify afterwards with the read-only query at the bottom.
-- ============================================================

DROP POLICY IF EXISTS "Allow public select on service_requests" ON public.service_requests;
DROP POLICY IF EXISTS "Allow public insert on service_requests" ON public.service_requests;
DROP POLICY IF EXISTS "Allow public update on service_requests" ON public.service_requests;
DROP POLICY IF EXISTS "Allow public delete on service_requests" ON public.service_requests;

-- ------------------------------------------------------------
-- VERIFY (read-only): must return exactly service_requests_select / _update / _delete
-- ------------------------------------------------------------
-- SELECT policyname, cmd, qual, with_check FROM pg_policies
-- WHERE schemaname = 'public' AND tablename = 'service_requests' ORDER BY policyname;

-- ------------------------------------------------------------
-- ROLLBACK (NOT recommended - this re-opens the hole). Only to restore the exact pre-2026-11-26 live state:
-- ------------------------------------------------------------
-- CREATE POLICY "Allow public select on service_requests" ON public.service_requests FOR SELECT TO public USING (true);
-- CREATE POLICY "Allow public insert on service_requests" ON public.service_requests FOR INSERT TO public WITH CHECK (true);
-- CREATE POLICY "Allow public update on service_requests" ON public.service_requests FOR UPDATE TO public USING (true);
-- CREATE POLICY "Allow public delete on service_requests" ON public.service_requests FOR DELETE TO public USING (true);
