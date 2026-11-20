-- ============================================================
-- Phase 2 - 000: PREFLIGHT (READ-ONLY)
-- ============================================================
-- Purpose: export the live schema state before any Phase 2 file is applied.
-- This file performs ONLY SELECT statements. It writes nothing, creates
-- nothing, and drops nothing. It is safe to run on the LIVE project.
--
-- Owner instructions: run this on LIVE first (the SQL Editor's "Results"
-- grid can be exported as CSV/JSON per query), and send every result set
-- to ORCH before any other file in this directory is applied anywhere,
-- including staging. This confirms which schema source (supabase_schema.sql
-- vs scripts/migration.sql) is actually live, and whether the columns the
-- later files assume already exist (orders.user_id, db_products.variant_stock)
-- are really there.
--
-- Affects: nothing. No rollback section is needed.
-- ============================================================

-- 1. Tables present in the public schema
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 2. Columns of every table this project cares about
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'enquiries', 'db_products', 'sales', 'orders', 'order_items',
    'product_queries', 'product_reviews', 'profiles', 'service_requests',
    'community_events', 'admin_activity_logs', 'user_roles',
    'service_packages', 'service_addons', 'service_slots'
  )
ORDER BY table_name, ordinal_position;

-- 3. Specifically: does orders.user_id exist, and what is order_status's default?
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'orders'
ORDER BY ordinal_position;

-- 4. Specifically: does db_products.variant_stock exist, and db_products.on_sale?
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'db_products'
ORDER BY ordinal_position;

-- 5. Every RLS policy currently defined on public tables
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 6. Every RLS policy currently defined on storage.objects / storage.buckets
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage'
ORDER BY tablename, policyname;

-- 7. Which tables have RLS enabled at all
SELECT n.nspname AS schema, c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'storage') AND c.relkind = 'r'
ORDER BY schema, table_name;

-- 8. Storage buckets and their current config
SELECT id, name, public, file_size_limit, allowed_mime_types, created_at, updated_at
FROM storage.buckets
ORDER BY id;

-- 9. Functions already defined in public schema (so we know what we would replace)
SELECT p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS args,
       p.prosecdef AS security_definer, p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

-- 10. Does a sequence already exist that would collide with order_number_seq /
--     service_reference_seq?
SELECT sequence_name
FROM information_schema.sequences
WHERE sequence_schema = 'public'
  AND sequence_name IN ('order_number_seq', 'service_reference_seq');

-- 11. Row counts, so ORCH can judge blast radius before anything is applied
SELECT 'orders' AS table_name, count(*) FROM orders
UNION ALL SELECT 'db_products', count(*) FROM db_products
UNION ALL SELECT 'service_requests', count(*) FROM service_requests
UNION ALL SELECT 'product_reviews', count(*) FROM product_reviews;

-- 12. Sample of orders.user_id / orders.customer_email, to see how many
--     existing orders would be claimable by claim_guest_orders() once a
--     customer confirms their email (no PII beyond what admins already see
--     in the live orders table; this is a read against the live admin data,
--     not a new disclosure)
SELECT count(*) AS orders_without_user_id,
       count(*) FILTER (WHERE customer_email IS NOT NULL) AS of_which_have_email
FROM orders
WHERE user_id IS NULL;
