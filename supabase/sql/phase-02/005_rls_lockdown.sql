-- ============================================================
-- Phase 2 - 005: RLS LOCKDOWN (drops every open policy, applies the
-- contract's least-privilege matrix, creates product_reviews_public)
-- ============================================================
-- Fixes A2 (`FOR ALL USING(true)` on 9 tables) and A8 (product_reviews
-- exposes customer_email to every visitor).
--
-- Must run AFTER 001_roles.sql (uses is_admin()) and AFTER 002/003 (the
-- orders/service_requests policies below reference user_id columns those
-- files add). order_items and user_roles already got their own policies
-- in 002/003/001 respectively and are not touched again here.
--
-- Affects: no data. Only pg_policies (and one view) on 9 pre-existing
-- tables: db_products, sales, orders, enquiries, product_queries,
-- product_reviews, service_requests, community_events,
-- admin_activity_logs, plus profiles.
--
-- Idempotent: every CREATE POLICY is preceded by DROP POLICY IF EXISTS
-- for that exact name, and every legacy policy (both naming schemes) is
-- dropped with DROP POLICY IF EXISTS, which never errors if the policy is
-- already gone.
-- ============================================================

-- ------------------------------------------------------------
-- db_products
-- ------------------------------------------------------------
ALTER TABLE db_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on db_products" ON db_products;          -- supabase_schema.sql
DROP POLICY IF EXISTS "Allow public read on db_products" ON db_products;         -- scripts/migration.sql
DROP POLICY IF EXISTS "Allow public insert on db_products" ON db_products;       -- scripts/migration.sql
DROP POLICY IF EXISTS "Allow public update on db_products" ON db_products;       -- scripts/migration.sql
DROP POLICY IF EXISTS "Allow public delete on db_products" ON db_products;       -- scripts/migration.sql

DROP POLICY IF EXISTS "db_products_select" ON db_products;
CREATE POLICY "db_products_select" ON db_products FOR SELECT USING (is_active OR is_admin());
DROP POLICY IF EXISTS "db_products_insert" ON db_products;
CREATE POLICY "db_products_insert" ON db_products FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "db_products_update" ON db_products;
CREATE POLICY "db_products_update" ON db_products FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "db_products_delete" ON db_products;
CREATE POLICY "db_products_delete" ON db_products FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- sales
-- ------------------------------------------------------------
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on sales" ON sales;
DROP POLICY IF EXISTS "Allow public read on sales" ON sales;
DROP POLICY IF EXISTS "Allow public insert on sales" ON sales;
DROP POLICY IF EXISTS "Allow public update on sales" ON sales;
DROP POLICY IF EXISTS "Allow public delete on sales" ON sales;

DROP POLICY IF EXISTS "sales_select" ON sales;
CREATE POLICY "sales_select" ON sales FOR SELECT USING (is_active OR is_admin());
DROP POLICY IF EXISTS "sales_insert" ON sales;
CREATE POLICY "sales_insert" ON sales FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "sales_update" ON sales;
CREATE POLICY "sales_update" ON sales FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "sales_delete" ON sales;
CREATE POLICY "sales_delete" ON sales FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- orders
-- ------------------------------------------------------------
-- No INSERT policy exists for any role: orders are written exclusively by
-- create_order() (002_orders_rpc.sql), which is SECURITY DEFINER and so is
-- not itself subject to RLS. A client-side `.from('orders').insert(...)`
-- now fails with "new row violates row-level security policy".
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on orders" ON orders;
DROP POLICY IF EXISTS "Allow public insert on orders" ON orders;
DROP POLICY IF EXISTS "Allow public select on orders" ON orders;
DROP POLICY IF EXISTS "Allow public update on orders" ON orders;
DROP POLICY IF EXISTS "Allow public delete on orders" ON orders;

DROP POLICY IF EXISTS "orders_select" ON orders;
CREATE POLICY "orders_select" ON orders FOR SELECT USING (user_id = auth.uid() OR is_admin());
DROP POLICY IF EXISTS "orders_update" ON orders;
CREATE POLICY "orders_update" ON orders FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "orders_delete" ON orders;
CREATE POLICY "orders_delete" ON orders FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- enquiries
-- ------------------------------------------------------------
ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on enquiries" ON enquiries;
DROP POLICY IF EXISTS "Allow public insert on enquiries" ON enquiries;
DROP POLICY IF EXISTS "Allow public select on enquiries" ON enquiries;
DROP POLICY IF EXISTS "Allow public update on enquiries" ON enquiries;
DROP POLICY IF EXISTS "Allow public delete on enquiries" ON enquiries;

DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
CREATE POLICY "enquiries_select" ON enquiries
  FOR SELECT
  USING (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) OR is_admin());
DROP POLICY IF EXISTS "enquiries_insert" ON enquiries;
CREATE POLICY "enquiries_insert" ON enquiries
  FOR INSERT
  WITH CHECK (status IS NULL OR status = 'pending');
DROP POLICY IF EXISTS "enquiries_update" ON enquiries;
CREATE POLICY "enquiries_update" ON enquiries FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "enquiries_delete" ON enquiries;
CREATE POLICY "enquiries_delete" ON enquiries FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- product_queries
-- ------------------------------------------------------------
ALTER TABLE product_queries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on product_queries" ON product_queries;
DROP POLICY IF EXISTS "Allow public insert on product_queries" ON product_queries;
DROP POLICY IF EXISTS "Allow public select on product_queries" ON product_queries;
DROP POLICY IF EXISTS "Allow public update on product_queries" ON product_queries;
DROP POLICY IF EXISTS "Allow public delete on product_queries" ON product_queries;

DROP POLICY IF EXISTS "product_queries_select" ON product_queries;
CREATE POLICY "product_queries_select" ON product_queries FOR SELECT USING (is_admin());
DROP POLICY IF EXISTS "product_queries_insert" ON product_queries;
CREATE POLICY "product_queries_insert" ON product_queries
  FOR INSERT
  WITH CHECK (admin_reply IS NULL AND (status IS NULL OR status = 'pending'));
DROP POLICY IF EXISTS "product_queries_update" ON product_queries;
CREATE POLICY "product_queries_update" ON product_queries FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "product_queries_delete" ON product_queries;
CREATE POLICY "product_queries_delete" ON product_queries FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- product_reviews (+ product_reviews_public view)
-- ------------------------------------------------------------
ALTER TABLE product_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "Allow public insert on product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "Allow public select on product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "Allow public update on product_reviews" ON product_reviews;
DROP POLICY IF EXISTS "Allow public delete on product_reviews" ON product_reviews;

-- The base table is admin-only for SELECT. The public never queries
-- product_reviews directly any more; they query the view below instead.
DROP POLICY IF EXISTS "product_reviews_select" ON product_reviews;
CREATE POLICY "product_reviews_select" ON product_reviews FOR SELECT USING (is_admin());
DROP POLICY IF EXISTS "product_reviews_insert" ON product_reviews;
CREATE POLICY "product_reviews_insert" ON product_reviews
  FOR INSERT
  WITH CHECK (rating BETWEEN 1 AND 5 AND admin_reply IS NULL);
DROP POLICY IF EXISTS "product_reviews_update" ON product_reviews;
CREATE POLICY "product_reviews_update" ON product_reviews FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "product_reviews_delete" ON product_reviews;
CREATE POLICY "product_reviews_delete" ON product_reviews FOR DELETE USING (is_admin());

-- security_invoker = false is the default for views (PG15), spelled out
-- here on purpose: the view runs with the OWNER's rights (whichever role
-- ran this file, normally `postgres`), not the caller's, which is exactly
-- why it can return rows even though the base table's SELECT policy above
-- is admin-only. It exposes every column except customer_email.
CREATE OR REPLACE VIEW product_reviews_public WITH (security_invoker = false) AS
SELECT id, product_id, product_name, customer_name, rating, review_text,
       admin_reply, replied_at, created_at
FROM product_reviews;

GRANT SELECT ON product_reviews_public TO anon, authenticated;

-- ------------------------------------------------------------
-- service_requests
-- ------------------------------------------------------------
-- No INSERT policy: written exclusively by create_service_request()
-- (003_service_requests_rpc.sql), SECURITY DEFINER, not subject to RLS.
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on service_requests" ON service_requests;

DROP POLICY IF EXISTS "service_requests_select" ON service_requests;
CREATE POLICY "service_requests_select" ON service_requests
  FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
DROP POLICY IF EXISTS "service_requests_update" ON service_requests;
CREATE POLICY "service_requests_update" ON service_requests FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_requests_delete" ON service_requests;
CREATE POLICY "service_requests_delete" ON service_requests FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- community_events
-- ------------------------------------------------------------
ALTER TABLE community_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on community_events" ON community_events;

DROP POLICY IF EXISTS "community_events_select" ON community_events;
CREATE POLICY "community_events_select" ON community_events FOR SELECT USING (true);
DROP POLICY IF EXISTS "community_events_insert" ON community_events;
CREATE POLICY "community_events_insert" ON community_events FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "community_events_update" ON community_events;
CREATE POLICY "community_events_update" ON community_events FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "community_events_delete" ON community_events;
CREATE POLICY "community_events_delete" ON community_events FOR DELETE USING (is_admin());

-- ------------------------------------------------------------
-- admin_activity_logs (append-only: no UPDATE or DELETE policy at all)
-- ------------------------------------------------------------
ALTER TABLE admin_activity_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all on admin_activity_logs" ON admin_activity_logs;

DROP POLICY IF EXISTS "admin_activity_logs_select" ON admin_activity_logs;
CREATE POLICY "admin_activity_logs_select" ON admin_activity_logs FOR SELECT USING (is_admin());
DROP POLICY IF EXISTS "admin_activity_logs_insert" ON admin_activity_logs;
CREATE POLICY "admin_activity_logs_insert" ON admin_activity_logs
  FOR INSERT
  WITH CHECK (is_admin() AND admin_email = (auth.jwt() ->> 'email'));
-- Deliberately no UPDATE or DELETE policy: logs are append-only. With RLS
-- enabled and no policy for those commands, every attempt (including an
-- admin's) is rejected by Postgres itself.

-- ------------------------------------------------------------
-- profiles
-- ------------------------------------------------------------
-- The 3 policies already defined by supabase_schema.sql are own-scoped,
-- not "open", but they lack the admin SELECT the contract's matrix wants
-- and use different names, so they are replaced rather than left in place.
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own profile" ON profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON profiles;

DROP POLICY IF EXISTS "profiles_select" ON profiles;
CREATE POLICY "profiles_select" ON profiles FOR SELECT USING (auth.uid() = id OR is_admin());
DROP POLICY IF EXISTS "profiles_insert" ON profiles;
CREATE POLICY "profiles_insert" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_update" ON profiles;
CREATE POLICY "profiles_update" ON profiles FOR UPDATE USING (auth.uid() = id);
-- No DELETE policy: matches the matrix ("none").

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- Re-creates the ORIGINAL (insecure) "public all" policies. Only do this
-- if you are deliberately reverting to the pre-Phase-2 state.
-- DROP POLICY IF EXISTS "profiles_update" ON profiles;
-- DROP POLICY IF EXISTS "profiles_insert" ON profiles;
-- DROP POLICY IF EXISTS "profiles_select" ON profiles;
-- CREATE POLICY "Users can view own profile" ON profiles FOR SELECT USING (auth.uid() = id);
-- CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
-- CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
-- DROP POLICY IF EXISTS "admin_activity_logs_insert" ON admin_activity_logs;
-- DROP POLICY IF EXISTS "admin_activity_logs_select" ON admin_activity_logs;
-- CREATE POLICY "Allow public all on admin_activity_logs" ON admin_activity_logs FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "community_events_delete" ON community_events;
-- DROP POLICY IF EXISTS "community_events_update" ON community_events;
-- DROP POLICY IF EXISTS "community_events_insert" ON community_events;
-- DROP POLICY IF EXISTS "community_events_select" ON community_events;
-- CREATE POLICY "Allow public all on community_events" ON community_events FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "service_requests_delete" ON service_requests;
-- DROP POLICY IF EXISTS "service_requests_update" ON service_requests;
-- DROP POLICY IF EXISTS "service_requests_select" ON service_requests;
-- CREATE POLICY "Allow public all on service_requests" ON service_requests FOR ALL USING (true) WITH CHECK (true);
-- GRANT SELECT ON product_reviews_public FROM anon, authenticated; -- (syntax: REVOKE, not GRANT, to undo)
-- REVOKE SELECT ON product_reviews_public FROM anon, authenticated;
-- DROP VIEW IF EXISTS product_reviews_public;
-- DROP POLICY IF EXISTS "product_reviews_delete" ON product_reviews;
-- DROP POLICY IF EXISTS "product_reviews_update" ON product_reviews;
-- DROP POLICY IF EXISTS "product_reviews_insert" ON product_reviews;
-- DROP POLICY IF EXISTS "product_reviews_select" ON product_reviews;
-- CREATE POLICY "Allow public all on product_reviews" ON product_reviews FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "product_queries_delete" ON product_queries;
-- DROP POLICY IF EXISTS "product_queries_update" ON product_queries;
-- DROP POLICY IF EXISTS "product_queries_insert" ON product_queries;
-- DROP POLICY IF EXISTS "product_queries_select" ON product_queries;
-- CREATE POLICY "Allow public all on product_queries" ON product_queries FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "enquiries_delete" ON enquiries;
-- DROP POLICY IF EXISTS "enquiries_update" ON enquiries;
-- DROP POLICY IF EXISTS "enquiries_insert" ON enquiries;
-- DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
-- CREATE POLICY "Allow public all on enquiries" ON enquiries FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "orders_delete" ON orders;
-- DROP POLICY IF EXISTS "orders_update" ON orders;
-- DROP POLICY IF EXISTS "orders_select" ON orders;
-- CREATE POLICY "Allow public all on orders" ON orders FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "sales_delete" ON sales;
-- DROP POLICY IF EXISTS "sales_update" ON sales;
-- DROP POLICY IF EXISTS "sales_insert" ON sales;
-- DROP POLICY IF EXISTS "sales_select" ON sales;
-- CREATE POLICY "Allow public all on sales" ON sales FOR ALL USING (true) WITH CHECK (true);
-- DROP POLICY IF EXISTS "db_products_delete" ON db_products;
-- DROP POLICY IF EXISTS "db_products_update" ON db_products;
-- DROP POLICY IF EXISTS "db_products_insert" ON db_products;
-- DROP POLICY IF EXISTS "db_products_select" ON db_products;
-- CREATE POLICY "Allow public all on db_products" ON db_products FOR ALL USING (true) WITH CHECK (true);
