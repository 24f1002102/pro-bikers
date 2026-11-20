-- ============================================================
-- Phase 2 - tests/phase02_checks.sql
-- ============================================================
-- Self-checking script for STAGING ONLY. Never run this against live -
-- it inserts fixture rows into auth.users, db_products, orders, etc.
-- Everything happens inside one transaction that ends in ROLLBACK, so
-- nothing is left behind even if every check passes, but there is no
-- reason to take that risk against production data.
--
-- Run this AFTER 001_roles.sql, 002_orders_rpc.sql, 003_service_requests_rpc.sql,
-- 004_storage.sql and 005_rls_lockdown.sql have all been applied to the
-- same staging database. Run it as the `postgres` role (the default role
-- in the Supabase SQL editor), which is what lets the fixture section
-- bypass RLS to set up rows directly.
--
-- Each check is a DO block that RAISEs EXCEPTION on a failed expectation
-- (which aborts the whole script loudly - look at the last NOTICE before
-- the error to see which check failed) and RAISE NOTICE 'PASS: ...' when
-- it holds.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- Fixtures (as postgres, which bypasses RLS)
-- ------------------------------------------------------------

-- Three auth.users rows: a customer, an admin-to-be, and a second
-- customer (used only to prove order isolation between customers).
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, is_super_admin
) VALUES
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111',
   'authenticated', 'authenticated', 'phase02-test-customer@example.com', 'x',
   now(), now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222',
   'authenticated', 'authenticated', 'phase02-test-admin@example.com', 'x',
   now(), now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false),
  ('00000000-0000-0000-0000-000000000000', '33333333-3333-3333-3333-333333333333',
   'authenticated', 'authenticated', 'phase02-test-other@example.com', 'x',
   now(), now(), now(), '', '', '', '', '{}'::jsonb, '{}'::jsonb, false)
ON CONFLICT (id) DO NOTHING;

-- Grant the admin role to the second fixture user. This is the ONLY way
-- user_roles is ever written, per 001_roles.sql - direct SQL as postgres.
INSERT INTO user_roles (user_id, role) VALUES
  ('22222222-2222-2222-2222-222222222222', 'admin')
ON CONFLICT (user_id) DO NOTHING;

-- Test products: an ordinary one, a variant one, an inactive one, and a
-- low-stock one.
INSERT INTO db_products (id, name, brand, category, type, price, stock_quantity, stock_status, variant_stock, is_active) VALUES
  ('a1111111-1111-1111-1111-111111111111', 'Phase02 Test Bike', 'TestBrand', 'bike', 'bike', 1000, 10, 'In Stock', '{}'::jsonb, true),
  ('a2222222-2222-2222-2222-222222222222', 'Phase02 Test Apparel', 'TestBrand', 'apparel', 'apparel', 500, 5, 'In Stock', '{"M": 2, "L": 3}'::jsonb, true),
  ('a3333333-3333-3333-3333-333333333333', 'Phase02 Test Inactive', 'TestBrand', 'accessory', 'accessory', 100, 10, 'In Stock', '{}'::jsonb, false),
  ('a4444444-4444-4444-4444-444444444444', 'Phase02 Test LowStock', 'TestBrand', 'component', 'component', 200, 1, 'Limited Stock', '{}'::jsonb, true)
ON CONFLICT (id) DO NOTHING;

-- Two orders inserted directly (bypassing create_order on purpose: this
-- is fixture data for the "customer sees only their own orders" and the
-- anon-denial checks, not a test of create_order itself).
INSERT INTO orders (id, user_id, customer_name, customer_email, customer_phone, delivery_address, items, total_amount, payment_method, order_status, payment_status) VALUES
  ('b1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Cust One', 'phase02-test-customer@example.com', '9999999999', 'Fixture address', '[]'::jsonb, 100, 'cod', 'order placed', 'pending'),
  ('b2222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', 'Cust Other', 'phase02-test-other@example.com', '9999999998', 'Fixture address', '[]'::jsonb, 200, 'cod', 'order placed', 'pending')
ON CONFLICT (id) DO NOTHING;

-- A review with a customer_email, to prove anon cannot read it directly.
INSERT INTO product_reviews (id, product_id, product_name, customer_name, customer_email, rating, review_text) VALUES
  ('c1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'Phase02 Test Bike', 'Jane', 'jane-reviewer@example.com', 5, 'Great bike')
ON CONFLICT (id) DO NOTHING;

-- A reusable future weekday date for the service-booking checks.
CREATE TEMP TABLE _test_vars (test_date date) ON COMMIT DROP;
GRANT SELECT ON _test_vars TO anon, authenticated; -- read by checks that run under SET ROLE
DO $$
DECLARE
  v_test_date date := current_date + 1;
BEGIN
  WHILE extract(isodow FROM v_test_date) > 5 LOOP
    v_test_date := v_test_date + 1;
  END LOOP;
  INSERT INTO _test_vars VALUES (v_test_date);
END $$;

-- ------------------------------------------------------------
-- ANON: denial checks
-- ------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true);

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM orders;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon selected % order row(s), expected 0', v_count;
  END IF;
  RAISE NOTICE 'PASS: anon cannot select orders';
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM product_reviews;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon selected % product_reviews row(s) directly, expected 0 (customer_email must not be readable)', v_count;
  END IF;
  RAISE NOTICE 'PASS: anon cannot read product_reviews directly (customer_email is protected)';
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM product_reviews_public;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'FAIL: anon could not read product_reviews_public, expected it to be readable';
  END IF;
  RAISE NOTICE 'PASS: anon can read product_reviews_public (% row(s), no customer_email column)', v_count;
END $$;

-- Writes below are expected to silently affect 0 rows (RLS UPDATE denial
-- filters rows, it does not raise). Verified after RESET ROLE.
UPDATE orders SET order_status = 'delivered' WHERE id = 'b1111111-1111-1111-1111-111111111111';
UPDATE db_products SET price = 1 WHERE id = 'a1111111-1111-1111-1111-111111111111';

-- Storage INSERT, unlike UPDATE, raises when RLS's WITH CHECK fails
-- outright (there is no "0 rows" case for an INSERT of exactly one row).
DO $$
BEGIN
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('product-images', 'phase02-test-anon-upload.jpg');
    RAISE EXCEPTION 'FAIL: anon was able to insert into storage.objects for product-images';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: anon cannot write to product-images (%)', SQLERRM;
  END;
END $$;

RESET ROLE;

DO $$
DECLARE v_status text; v_price numeric;
BEGIN
  SELECT order_status INTO v_status FROM orders WHERE id = 'b1111111-1111-1111-1111-111111111111';
  IF v_status <> 'order placed' THEN
    RAISE EXCEPTION 'FAIL: anon UPDATE on orders took effect (order_status=%)', v_status;
  END IF;

  SELECT price INTO v_price FROM db_products WHERE id = 'a1111111-1111-1111-1111-111111111111';
  IF v_price <> 1000 THEN
    RAISE EXCEPTION 'FAIL: anon UPDATE on db_products took effect (price=%)', v_price;
  END IF;

  RAISE NOTICE 'PASS: anon cannot update orders or db_products (writes silently affected 0 rows)';
END $$;

-- ------------------------------------------------------------
-- CUSTOMER: isolation, user_roles, create_order validation
-- ------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'email', 'phase02-test-customer@example.com', 'role', 'authenticated')::text,
  true
);

DO $$
DECLARE v_own int; v_other int;
BEGIN
  SELECT count(*) INTO v_own FROM orders WHERE id = 'b1111111-1111-1111-1111-111111111111';
  IF v_own <> 1 THEN
    RAISE EXCEPTION 'FAIL: customer cannot see their own order';
  END IF;

  SELECT count(*) INTO v_other FROM orders WHERE id = 'b2222222-2222-2222-2222-222222222222';
  IF v_other <> 0 THEN
    RAISE EXCEPTION 'FAIL: customer could see another customer''s order';
  END IF;

  RAISE NOTICE 'PASS: a customer sees only their own orders';
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO user_roles (user_id, role) VALUES ('11111111-1111-1111-1111-111111111111', 'admin');
    RAISE EXCEPTION 'FAIL: a non-admin was able to insert into user_roles';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: a non-admin cannot insert into user_roles (%)', SQLERRM;
  END;
END $$;

-- create_order: bad quantity
DO $$
BEGIN
  BEGIN
    PERFORM create_order(
      '[{"product_id":"a1111111-1111-1111-1111-111111111111","quantity":0}]'::jsonb,
      '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
      'cod', gen_random_uuid(), NULL
    );
    RAISE EXCEPTION 'FAIL: create_order accepted quantity=0';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM <> 'invalid_quantity' THEN
      RAISE EXCEPTION 'FAIL: expected invalid_quantity, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_order rejects quantity=0 (invalid_quantity)';
  END;
END $$;

-- create_order: inactive product
DO $$
BEGIN
  BEGIN
    PERFORM create_order(
      '[{"product_id":"a3333333-3333-3333-3333-333333333333","quantity":1}]'::jsonb,
      '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
      'cod', gen_random_uuid(), NULL
    );
    RAISE EXCEPTION 'FAIL: create_order accepted an inactive product';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE 'product_unavailable:%' THEN
      RAISE EXCEPTION 'FAIL: expected product_unavailable:<id>, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_order rejects an inactive product (%)', SQLERRM;
  END;
END $$;

-- create_order: insufficient stock
DO $$
BEGIN
  BEGIN
    PERFORM create_order(
      '[{"product_id":"a4444444-4444-4444-4444-444444444444","quantity":5}]'::jsonb,
      '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
      'cod', gen_random_uuid(), NULL
    );
    RAISE EXCEPTION 'FAIL: create_order accepted a quantity beyond available stock';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE 'insufficient_stock:%' THEN
      RAISE EXCEPTION 'FAIL: expected insufficient_stock:<id>, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_order rejects insufficient stock (%)', SQLERRM;
  END;
END $$;

-- create_order: invalid variant key
DO $$
BEGIN
  BEGIN
    PERFORM create_order(
      '[{"product_id":"a2222222-2222-2222-2222-222222222222","variant_key":"XL","quantity":1}]'::jsonb,
      '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
      'cod', gen_random_uuid(), NULL
    );
    RAISE EXCEPTION 'FAIL: create_order accepted an unknown variant_key';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE 'invalid_variant:%' THEN
      RAISE EXCEPTION 'FAIL: expected invalid_variant:<id>, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_order rejects an unknown variant_key (%)', SQLERRM;
  END;
END $$;

-- create_order: tampered p_expected_total
DO $$
BEGIN
  BEGIN
    PERFORM create_order(
      '[{"product_id":"a1111111-1111-1111-1111-111111111111","quantity":1}]'::jsonb,
      '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
      'cod', gen_random_uuid(), 1
    );
    RAISE EXCEPTION 'FAIL: create_order accepted a tampered p_expected_total';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM <> 'price_changed' THEN
      RAISE EXCEPTION 'FAIL: expected price_changed, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_order rejects a tampered p_expected_total (%)', SQLERRM;
  END;
END $$;

-- create_order: successful order, verifies stock_quantity AND
-- variant_stock are decremented together, and stock_status is recomputed.
DO $$
DECLARE
  v_result jsonb;
  v_stock int;
  v_variant jsonb;
  v_status text;
BEGIN
  v_result := create_order(
    '[{"product_id":"a2222222-2222-2222-2222-222222222222","variant_key":"M","quantity":2}]'::jsonb,
    '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
    'cod', gen_random_uuid(), NULL
  );

  IF (v_result ->> 'created')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: create_order did not report created=true for a valid order';
  END IF;
  IF (v_result ->> 'total_amount')::numeric <> 1000 THEN
    RAISE EXCEPTION 'FAIL: expected total_amount=1000 (500 x 2), got %', v_result ->> 'total_amount';
  END IF;

  SELECT stock_quantity, variant_stock, stock_status INTO v_stock, v_variant, v_status
  FROM db_products WHERE id = 'a2222222-2222-2222-2222-222222222222';

  IF v_stock <> 3 THEN
    RAISE EXCEPTION 'FAIL: expected stock_quantity=3 (5-2), got %', v_stock;
  END IF;
  IF (v_variant ->> 'M')::int <> 0 THEN
    RAISE EXCEPTION 'FAIL: expected variant_stock.M=0 (2-2), got %', v_variant ->> 'M';
  END IF;
  IF (v_variant ->> 'L')::int <> 3 THEN
    RAISE EXCEPTION 'FAIL: expected variant_stock.L unchanged at 3, got %', v_variant ->> 'L';
  END IF;
  IF v_status <> 'Limited Stock' THEN
    RAISE EXCEPTION 'FAIL: expected stock_status=Limited Stock (3 left), got %', v_status;
  END IF;

  RAISE NOTICE 'PASS: create_order decrements stock_quantity and variant_stock together, and recomputes stock_status';
END $$;

-- create_order: replaying an idempotency key returns the same order and
-- does not decrement stock a second time.
DO $$
DECLARE
  v_key uuid := gen_random_uuid();
  v_result1 jsonb;
  v_result2 jsonb;
  v_stock_before int;
  v_stock_after int;
BEGIN
  SELECT stock_quantity INTO v_stock_before FROM db_products WHERE id = 'a1111111-1111-1111-1111-111111111111';

  v_result1 := create_order(
    '[{"product_id":"a1111111-1111-1111-1111-111111111111","quantity":1}]'::jsonb,
    '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
    'cod', v_key, NULL
  );
  v_result2 := create_order(
    '[{"product_id":"a1111111-1111-1111-1111-111111111111","quantity":1}]'::jsonb,
    '{"name":"Jane Doe","phone":"9876543210","address":"123 Main Street, Chennai"}'::jsonb,
    'cod', v_key, NULL
  );

  IF v_result1 ->> 'order_id' <> v_result2 ->> 'order_id' THEN
    RAISE EXCEPTION 'FAIL: replaying an idempotency key returned a different order_id (% vs %)', v_result1 ->> 'order_id', v_result2 ->> 'order_id';
  END IF;
  IF (v_result2 ->> 'created')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: the replayed call did not report created=false';
  END IF;

  SELECT stock_quantity INTO v_stock_after FROM db_products WHERE id = 'a1111111-1111-1111-1111-111111111111';
  IF v_stock_after <> v_stock_before - 1 THEN
    RAISE EXCEPTION 'FAIL: stock changed by % across two calls with the same idempotency key, expected exactly 1 (before=%, after=%)',
      v_stock_before - v_stock_after, v_stock_before, v_stock_after;
  END IF;

  RAISE NOTICE 'PASS: replaying an idempotency key returns the same order and does not double-decrement stock';
END $$;

-- ------------------------------------------------------------
-- CUSTOMER: service booking (slot capacity, pricing)
-- ------------------------------------------------------------

-- Fill slot-1's capacity (default 2) directly, as postgres would for
-- pre-existing bookings - these are fixture rows, not RPC calls.
RESET ROLE;
INSERT INTO service_requests (
  id, customer_name, customer_email, customer_phone, package_id, package_name,
  service_date, service_time_slot, scheduled_date, total_price, problem_description, status
)
SELECT gen_random_uuid(), 'Filler ' || g, 'filler' || g || '@example.com', '9000000000',
       'hybrid-safety-check', 'Safety Check (Hybrid / MTB)',
       test_date::text, 'slot-1', test_date, 500, 'filler', 'received'
FROM _test_vars, generate_series(1, 2) AS g;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  json_build_object('sub', '11111111-1111-1111-1111-111111111111', 'email', 'phase02-test-customer@example.com', 'role', 'authenticated')::text,
  true
);

DO $$
DECLARE v_date date;
BEGIN
  SELECT test_date INTO v_date FROM _test_vars;
  BEGIN
    PERFORM create_service_request(
      jsonb_build_object(
        'customer_name', 'Jane Doe', 'customer_email', 'phase02-test-customer@example.com',
        'customer_phone', '9876543210', 'package_id', 'hybrid-safety-check',
        'date', v_date::text, 'slot_id', 'slot-1',
        'priority_booking', false, 'pickup_delivery', false,
        'problem_description', 'test problem'
      ),
      gen_random_uuid()
    );
    RAISE EXCEPTION 'FAIL: create_service_request accepted a booking beyond slot capacity';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
    IF SQLERRM <> 'slot_full:slot-1' THEN
      RAISE EXCEPTION 'FAIL: expected slot_full:slot-1, got %', SQLERRM;
    END IF;
    RAISE NOTICE 'PASS: create_service_request raises slot_full at capacity (%)', SQLERRM;
  END;
END $$;

DO $$
DECLARE
  v_date date;
  v_result jsonb;
  v_remaining int;
BEGIN
  SELECT test_date INTO v_date FROM _test_vars;

  v_result := create_service_request(
    jsonb_build_object(
      'customer_name', 'Jane Doe', 'customer_email', 'phase02-test-customer@example.com',
      'customer_phone', '9876543210', 'package_id', 'hybrid-safety-check',
      'date', v_date::text, 'slot_id', 'slot-2',
      'priority_booking', true, 'pickup_delivery', false,
      'problem_description', 'test problem'
    ),
    gen_random_uuid()
  );

  IF (v_result ->> 'total_price')::numeric <> 699 THEN -- 500 package + 199 priority
    RAISE EXCEPTION 'FAIL: expected total_price=699 (500+199 priority), got %', v_result ->> 'total_price';
  END IF;
  IF (v_result ->> 'reference') !~ '^SR-\d{6}-\d{5}$' THEN
    RAISE EXCEPTION 'FAIL: reference "%" does not match SR-YYMMDD-NNNNN', v_result ->> 'reference';
  END IF;

  SELECT remaining INTO v_remaining FROM get_slot_availability(v_date) WHERE slot_id = 'slot-2';
  IF v_remaining <> 1 THEN -- capacity 2, 1 now taken
    RAISE EXCEPTION 'FAIL: expected 1 remaining on slot-2 after one booking, got %', v_remaining;
  END IF;

  RAISE NOTICE 'PASS: create_service_request succeeds, prices add-ons correctly, and get_slot_availability reflects the new booking';
END $$;

-- ------------------------------------------------------------
-- ADMIN
-- ------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  json_build_object('sub', '22222222-2222-2222-2222-222222222222', 'email', 'phase02-test-admin@example.com', 'role', 'authenticated')::text,
  true
);

DO $$
DECLARE v_is_admin boolean; v_count int;
BEGIN
  SELECT is_admin() INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'FAIL: is_admin() returned false for the admin fixture user';
  END IF;

  SELECT count(*) INTO v_count FROM orders;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'FAIL: admin could not see all orders (saw %, expected at least 2)', v_count;
  END IF;

  RAISE NOTICE 'PASS: is_admin() is true for the admin fixture user, and admin sees every order';
END $$;

RESET ROLE;

ROLLBACK;
