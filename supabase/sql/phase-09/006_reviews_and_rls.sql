-- ============================================================
-- Phase 9 - 006: REVIEW MODERATION (P9-09), ENQUIRIES RLS (P9-07), VERIFIED REGISTRATION EMAIL (P9-10)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (auth_confirmed_email()) and Phase 2
-- (supabase/sql/phase-02/005_rls_lockdown.sql) / Phase 8 (supabase/sql/phase-08/001_event_registrations.sql)
-- to already be applied.
--
-- P9-09: product_reviews gains is_approved boolean NOT NULL DEFAULT false. Existing rows are backfilled
-- to true (so reviews already live stay visible) the FIRST time this file runs only - the backfill is
-- guarded by "did the column already exist", so a later re-run (idempotency, or the owner re-applying
-- this file) never re-approves a review an admin has since hidden. product_reviews_public now shows
-- only approved rows; the admin approves/hides through the EXISTING admin UPDATE policy on the base
-- table (no new RPC needed - product_reviews_update is already is_admin()-only).
--
-- P9-07: enquiries_select now checks auth_confirmed_email() (SECURITY DEFINER, only returns an email
-- when email_confirmed_at IS NOT NULL) instead of trusting the raw auth.jwt() ->> 'email' claim, which
-- says nothing about whether that email was ever confirmed.
--
-- P9-10: admin_event_registrations returns auth.users.email (the verified login email) instead of
-- preferring the client-writable profiles.email, which anyone can set to any string.
--
-- Affects: adds one column + one CHECK-free backfill to product_reviews (first run only); replaces one
-- view; replaces two policies (DROP POLICY IF EXISTS + CREATE POLICY, same names); CREATE OR REPLACEs
-- one function. Touches no existing orders/service data.
--
-- Idempotent: the column-add + backfill is wrapped in a DO block that only runs once (see above);
-- everything else (CREATE OR REPLACE VIEW/FUNCTION, DROP POLICY IF EXISTS + CREATE POLICY) is safe to
-- repeat as written.
-- ============================================================

-- ------------------------------------------------------------
-- product_reviews.is_approved (+ one-time backfill) and product_reviews_public
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_reviews' AND column_name = 'is_approved'
  ) THEN
    ALTER TABLE product_reviews ADD COLUMN is_approved boolean NOT NULL DEFAULT false;
    -- One-time backfill: reviews that were already live before this migration stay visible. Guarded by
    -- the IF above so a later re-run of this file never re-approves a review an admin has since hidden.
    UPDATE product_reviews SET is_approved = true;
  END IF;
END $$;

CREATE OR REPLACE VIEW product_reviews_public WITH (security_invoker = false) AS
SELECT id, product_id, product_name, customer_name, rating, review_text,
       admin_reply, replied_at, created_at
FROM product_reviews
WHERE is_approved = true;

GRANT SELECT ON product_reviews_public TO anon, authenticated;

-- ------------------------------------------------------------
-- enquiries_select (P9-07)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
CREATE POLICY "enquiries_select" ON enquiries
  FOR SELECT
  USING (lower(email) = lower(coalesce(auth_confirmed_email(), '')) OR is_admin());

-- ------------------------------------------------------------
-- admin_event_registrations(p_event_id uuid) - CREATE OR REPLACE from phase-08/001 (P9-10)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_event_registrations(p_event_id uuid)
RETURNS TABLE (
  registration_id uuid,
  user_id uuid,
  full_name text,
  email text,
  status text,
  registered_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT r.id, r.user_id, p.full_name, u.email, r.status, r.created_at
  FROM event_registrations r
  LEFT JOIN profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  WHERE r.event_id = p_event_id
  ORDER BY r.created_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_event_registrations(uuid) TO anon, authenticated;
-- Granted broadly (like every other admin_* RPC in this codebase); is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted)
-- ============================================================
-- -- Restores the Phase 8 body (profiles.email preferred over auth.users.email):
-- -- re-run supabase/sql/phase-08/001_event_registrations.sql's admin_event_registrations() definition.
-- DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
-- CREATE POLICY "enquiries_select" ON enquiries
--   FOR SELECT
--   USING (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) OR is_admin());
-- CREATE OR REPLACE VIEW product_reviews_public WITH (security_invoker = false) AS
-- SELECT id, product_id, product_name, customer_name, rating, review_text,
--        admin_reply, replied_at, created_at
-- FROM product_reviews;
-- -- Leaves is_approved in place (dropping it is a separate, deliberate decision - existing reviews
-- -- would otherwise all need re-backfilling to stay visible under the restored, unfiltered view):
-- -- ALTER TABLE product_reviews DROP COLUMN IF EXISTS is_approved;
