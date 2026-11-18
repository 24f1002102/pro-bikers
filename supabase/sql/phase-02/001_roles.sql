-- ============================================================
-- Phase 2 - 001: ADMIN IDENTITY (user_roles, is_admin())
-- ============================================================
-- Fixes A1 (admin login has no database identity). Creates the single
-- source of truth for "is this logged-in user an admin?" that every other
-- Phase 2 file (and the frontend) relies on.
--
-- Affects: adds one new table (user_roles) and one new function
-- (is_admin()). Touches no existing data.
--
-- Idempotent: safe to run multiple times. Policies are dropped and
-- recreated; the table and function use IF NOT EXISTS / OR REPLACE.
-- ============================================================

-- ------------------------------------------------------------
-- user_roles
-- ------------------------------------------------------------
-- Deliberately NOT part of `profiles`: profiles has an "update own profile"
-- policy, so storing the role there would let any signed-in user grant
-- themselves admin. user_roles has no INSERT/UPDATE/DELETE policy at all,
-- so a role can only be granted by someone running SQL directly (the
-- project owner, in the Supabase SQL editor).
CREATE TABLE IF NOT EXISTS user_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin')),
  granted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_roles_select" ON user_roles;
CREATE POLICY "user_roles_select" ON user_roles
  FOR SELECT
  USING (user_id = auth.uid());

-- No INSERT / UPDATE / DELETE policy exists on purpose. With RLS enabled
-- and no permissive policy for those commands, every client-side attempt
-- to write this table is rejected by Postgres itself ("new row violates
-- row-level security policy"), regardless of role. Roles are granted only
-- by running, e.g.:
--   insert into user_roles(user_id, role) select id, 'admin' from auth.users where email = '<owner email>';
-- directly in the SQL editor, as the postgres role.

-- ------------------------------------------------------------
-- is_admin()
-- ------------------------------------------------------------
-- STABLE (not VOLATILE) so the planner can evaluate it once per statement
-- rather than once per row when it's used inside an RLS policy.
-- SECURITY DEFINER + SET search_path = public: so it is not vulnerable to
-- a hostile search_path, and so it can read user_roles even from a policy
-- context that itself has no SELECT grant on user_roles (not actually
-- needed here since user_roles grants SELECT of your own row, but the
-- function must still work for every other table's policies, which call
-- is_admin() while evaluating a completely different table's RLS).
CREATE OR REPLACE FUNCTION is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_roles WHERE user_id = auth.uid() AND role = 'admin'
  );
$$;

-- auth.uid() is NULL for the anon role (no JWT / no "sub" claim), so the
-- EXISTS(...) above is simply false for anon. No COALESCE is needed because
-- `user_id = NULL` evaluates to NULL, and EXISTS() over zero matching rows
-- (NULL is never "= " anything) is false, not an error.

REVOKE EXECUTE ON FUNCTION is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_admin() TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION is_admin() FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS is_admin();
-- DROP POLICY IF EXISTS "user_roles_select" ON user_roles;
-- DROP TABLE IF EXISTS user_roles;
-- -- Note: dropping user_roles deletes the admin grant(s). The owner would
-- -- need to re-grant admin after re-creating the table.
