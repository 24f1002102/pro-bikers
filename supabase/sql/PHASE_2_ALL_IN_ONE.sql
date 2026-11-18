
-- ============================================================
-- BASE TABLES (Created only IF NOT EXISTS so nothing is overwritten)
-- ============================================================

CREATE TABLE IF NOT EXISTS enquiries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  subject text,
  message text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  status text DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS db_products (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  brand text NOT NULL,
  category text NOT NULL,
  type text NOT NULL,
  price numeric NOT NULL,
  original_price numeric,
  description text,
  images text[] DEFAULT '{}',
  specifications jsonb DEFAULT '{}',
  stock_quantity integer DEFAULT 0,
  stock_status text DEFAULT 'In Stock',
  tag text,
  size text,
  color text,
  variant_stock jsonb DEFAULT '{}',
  is_active boolean DEFAULT true,
  on_sale boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sales (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  title text NOT NULL,
  description text,
  discount_percentage integer,
  banner_image text,
  valid_from timestamp with time zone DEFAULT now(),
  valid_until timestamp with time zone,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES auth.users ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_email text,
  customer_phone text NOT NULL,
  delivery_address text NOT NULL,
  items jsonb NOT NULL,
  total_amount numeric NOT NULL,
  payment_method text NOT NULL,
  order_status text DEFAULT 'order placed',
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_queries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id text NOT NULL,
  product_name text NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  query_message text NOT NULL,
  admin_reply text,
  replied_at timestamp with time zone,
  status text DEFAULT 'pending',
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_reviews (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id text NOT NULL,
  product_name text NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  rating integer NOT NULL DEFAULT 5,
  review_text text NOT NULL,
  admin_reply text,
  replied_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS profiles (
  id uuid REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
  email text,
  full_name text,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS service_requests (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_phone text NOT NULL,
  package_id text NOT NULL,
  package_name text NOT NULL,
  service_date text NOT NULL,
  service_time_slot text NOT NULL,
  priority_booking boolean DEFAULT false,
  pickup_delivery boolean DEFAULT false,
  total_price numeric NOT NULL,
  bike_brand text,
  bike_model text,
  problem_description text NOT NULL,
  bike_photos text[] DEFAULT '{}',
  invoice_url text,
  status text DEFAULT 'received',
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS community_events (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL,
  banner_image text NOT NULL,
  faqs text NOT NULL,
  register_details text NOT NULL,
  rules text NOT NULL,
  event_count text,
  date_range text,
  location text,
  reward text,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  details text NOT NULL,
  created_at timestamp with time zone DEFAULT now()
);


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


-- ============================================================

-- ============================================================
-- Phase 2 - 002: ORDERS COLUMNS, order_items, create_order(), claim_guest_orders()
-- ============================================================
-- Fixes A3 (prices trusted from the browser), A4 (stock decremented
-- non-atomically, variant_stock never touched), and the "order can't be
-- traced to a product" half of A6 (order_items stores product_id uuid).
--
-- Assumes the `orders` and `db_products` tables already exist (created by
-- either supabase_schema.sql or scripts/migration.sql; 000_preflight_readonly.sql
-- tells us which). This file only adds columns to `orders` and creates the
-- new `order_items` table, the order number sequence, and the two RPCs.
--
-- Affects: adds columns to `orders` (all nullable or defaulted, so existing
-- rows are unaffected); adds a new `order_items` table (empty until new
-- orders are placed); adds a sequence and two functions.
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
-- CREATE SEQUENCE IF NOT EXISTS, CREATE OR REPLACE FUNCTION, and
-- DROP POLICY IF EXISTS before every CREATE POLICY.
-- ============================================================

-- ------------------------------------------------------------
-- orders: new columns
-- ------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key uuid;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal numeric;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at timestamptz;

-- Backfill + constraints applied as separate statements (not inline on
-- ADD COLUMN) so re-running this file after a partial apply is still safe.
UPDATE orders SET payment_status = 'pending' WHERE payment_status IS NULL;
ALTER TABLE orders ALTER COLUMN payment_status SET DEFAULT 'pending';
ALTER TABLE orders ALTER COLUMN payment_status SET NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_payment_status_check'
  ) THEN
    ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
      CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded'));
  END IF;
END $$;

UPDATE orders SET updated_at = created_at WHERE updated_at IS NULL;
ALTER TABLE orders ALTER COLUMN updated_at SET DEFAULT now();

-- UNIQUE via index, not a table constraint, per the task's SQL conventions.
-- Postgres unique indexes already treat NULL <> NULL, so the many existing
-- rows with order_number/idempotency_key = NULL do not collide with each
-- other or with future rows.
CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_key ON orders (order_number);
CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_key_key ON orders (idempotency_key);

CREATE SEQUENCE IF NOT EXISTS order_number_seq;

-- ------------------------------------------------------------
-- order_items
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id uuid REFERENCES db_products (id) ON DELETE SET NULL,
  product_name text,
  brand text,
  image text,
  size text,
  color text,
  variant_key text,
  unit_price numeric NOT NULL,
  quantity int NOT NULL CHECK (quantity > 0),
  line_total numeric NOT NULL,
  backorder boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON order_items (order_id);

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

-- SELECT only, and only via the parent order: either the order belongs to
-- the caller, or the caller is an admin. There is no INSERT/UPDATE/DELETE
-- policy: order_items is written exclusively by create_order(), which runs
-- SECURITY DEFINER and so is not subject to RLS.
DROP POLICY IF EXISTS "order_items_select" ON order_items;
CREATE POLICY "order_items_select" ON order_items
  FOR SELECT
  USING (
    is_admin()
    OR EXISTS (
      SELECT 1 FROM orders o WHERE o.id = order_items.order_id AND o.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- create_order()
-- ------------------------------------------------------------
-- One SECURITY DEFINER transaction: validates, locks the affected
-- db_products rows (ORDER BY id, to avoid deadlocking against a second
-- concurrent checkout that touches the same two products in the opposite
-- order), decrements stock_quantity and variant_stock atomically, prices
-- every line from the database (never from the client), and inserts the
-- order + order_items snapshot.
CREATE OR REPLACE FUNCTION create_order(
  p_items jsonb,
  p_customer jsonb,
  p_payment_method text,
  p_idempotency_key uuid,
  p_expected_total numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing orders;
  v_name text;
  v_phone text;
  v_address text;
  v_email text;
  v_item jsonb;
  v_pid_text text;
  v_pid uuid;
  v_qty int;
  v_variant_key text;
  v_product_ids uuid[];
  v_missing_id uuid;
  v_inactive_id uuid;
  v_line record;
  v_product record;
  v_variant_stock jsonb;
  v_current_variant_qty int;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
  v_backorder boolean;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_order_id uuid;
  v_order_number text;
  v_items_snapshot jsonb;
BEGIN
  -- Step 1: idempotency replay. If this key was already used, return the
  -- order that was created then, and do not touch stock a second time.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'total_amount', v_existing.total_amount,
        'created', false
      );
    END IF;
  END IF;

  -- Step 2: validate the customer.
  v_name := btrim(coalesce(p_customer->>'name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_customer:name' USING ERRCODE = 'P0001';
  END IF;

  v_phone := regexp_replace(coalesce(p_customer->>'phone', ''), '\D', '', 'g');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_customer:phone' USING ERRCODE = 'P0001';
  END IF;

  v_address := btrim(coalesce(p_customer->>'address', ''));
  IF length(v_address) < 10 OR length(v_address) > 500 THEN
    RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
  END IF;

  v_email := btrim(coalesce(p_customer->>'email', ''));
  IF v_email <> '' THEN
    IF v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
      RAISE EXCEPTION 'invalid_customer:email' USING ERRCODE = 'P0001';
    END IF;
  ELSIF auth.uid() IS NOT NULL THEN
    -- auth.jwt() is '{}'::jsonb for anon (never null itself), so ->> on a
    -- missing key returns NULL, which is what we want when there is no
    -- session-derived email either.
    v_email := auth.jwt() ->> 'email';
  ELSE
    v_email := NULL;
  END IF;

  -- Step 3: payment method.
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = 'P0001';
  END IF;

  -- Step 4: validate the item list shape, then merge duplicate
  -- (product_id, variant_key) lines into a temp table.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  -- Defensive: a plain RPC call is its own transaction, so these never
  -- exist yet. But a test harness (or any other caller) that invokes
  -- create_order() more than once inside one BEGIN/ROLLBACK transaction
  -- would otherwise hit "relation already exists", since ON COMMIT DROP
  -- only fires at transaction end, not at function return.
  DROP TABLE IF EXISTS _order_lines;
  DROP TABLE IF EXISTS _locked_products;

  CREATE TEMP TABLE _order_lines (
    product_id uuid NOT NULL,
    variant_key text NOT NULL DEFAULT '', -- '' is the "no variant" sentinel; never a real variant key
    size text,
    color text,
    quantity int NOT NULL,
    unit_price numeric,
    line_total numeric,
    backorder boolean NOT NULL DEFAULT false,
    product_name text,
    brand text,
    image text,
    PRIMARY KEY (product_id, variant_key)
  ) ON COMMIT DROP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid_text := v_item ->> 'product_id';
    IF v_pid_text IS NULL OR v_pid_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'product_unavailable:%', coalesce(v_pid_text, 'null') USING ERRCODE = 'P0001';
    END IF;
    v_pid := v_pid_text::uuid;

    IF (v_item ->> 'quantity') IS NULL OR (v_item ->> 'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;
    v_qty := (v_item ->> 'quantity')::int;
    IF v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    v_variant_key := coalesce(v_item ->> 'variant_key', '');

    INSERT INTO _order_lines (product_id, variant_key, size, color, quantity)
    VALUES (v_pid, v_variant_key, v_item ->> 'size', v_item ->> 'color', v_qty)
    ON CONFLICT (product_id, variant_key) DO UPDATE
      SET quantity = _order_lines.quantity + EXCLUDED.quantity,
          size = EXCLUDED.size,
          color = EXCLUDED.color;
  END LOOP;

  -- Step 5: lock the affected product rows, ordered by id, in one
  -- statement, before any per-line work. PERFORM-ing a SELECT ... FOR
  -- UPDATE acquires the locks (in id order) without needing to shape its
  -- result; the rows are then (already locked) read into the temp table
  -- by a second, ordinary SELECT. This two-step form is used instead of
  -- `CREATE TABLE ... AS SELECT ... FOR UPDATE` because the locking
  -- clause's interaction with CTAS is not something that can be verified
  -- without a live database, while PERFORM + a plain SELECT is a
  -- well-documented plpgsql idiom.
  SELECT array_agg(DISTINCT product_id) INTO v_product_ids FROM _order_lines;

  PERFORM 1 FROM db_products WHERE id = ANY (v_product_ids) ORDER BY id FOR UPDATE;

  CREATE TEMP TABLE _locked_products ON COMMIT DROP AS
  SELECT p.id, p.name, p.brand, p.images, p.price, p.stock_quantity, p.stock_status,
         coalesce(p.variant_stock, '{}'::jsonb) AS variant_stock, p.is_active
  FROM db_products p
  WHERE p.id = ANY (v_product_ids);

  IF (SELECT count(*) FROM _locked_products) < coalesce(array_length(v_product_ids, 1), 0) THEN
    SELECT ol.product_id INTO v_missing_id
    FROM _order_lines ol
    LEFT JOIN _locked_products lp ON lp.id = ol.product_id
    WHERE lp.id IS NULL
    LIMIT 1;
    RAISE EXCEPTION 'product_unavailable:%', v_missing_id USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_inactive_id FROM _locked_products WHERE is_active IS NOT TRUE LIMIT 1;
  IF v_inactive_id IS NOT NULL THEN
    RAISE EXCEPTION 'product_unavailable:%', v_inactive_id USING ERRCODE = 'P0001';
  END IF;

  -- Step 6 + 7: variant handling, stock decrement, stock_status recompute.
  -- Lines are processed in a stable order so that two lines for the same
  -- product (two different variants) both see the other's effect on
  -- stock_quantity via _locked_products, which we update after each line.
  FOR v_line IN SELECT * FROM _order_lines ORDER BY product_id, variant_key
  LOOP
    SELECT * INTO v_product FROM _locked_products WHERE id = v_line.product_id;

    v_unit_price := v_product.price;
    v_variant_stock := v_product.variant_stock;

    IF v_variant_stock IS NOT NULL AND v_variant_stock <> '{}'::jsonb THEN
      IF v_line.variant_key = '' THEN
        RAISE EXCEPTION 'variant_required:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;
      IF NOT (v_variant_stock ? v_line.variant_key) THEN
        RAISE EXCEPTION 'invalid_variant:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;

      v_current_variant_qty := (v_variant_stock ->> v_line.variant_key)::int;

      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_variant_stock := v_variant_stock;
        v_new_stock_qty := v_product.stock_quantity;
      ELSE
        IF v_current_variant_qty < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_variant_stock := jsonb_set(
          v_variant_stock,
          ARRAY[v_line.variant_key],
          to_jsonb(greatest(v_current_variant_qty - v_line.quantity, 0))
        );
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
      END IF;
    ELSE
      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_stock_qty := v_product.stock_quantity;
        v_new_variant_stock := v_variant_stock;
      ELSE
        IF v_product.stock_quantity < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
        v_new_variant_stock := v_variant_stock;
      END IF;
    END IF;

    -- Only recompute stock_status when the current value is one of the
    -- machine-managed ones. Anything else ('Arriving Soon', ...) is left
    -- exactly as it was, even if stock_quantity just hit 0.
    IF v_product.stock_status IN ('In Stock', 'Limited Stock', 'Out of Stock')
       OR v_product.stock_status ~ '^[0-9]+ left$' THEN
      v_new_stock_status := CASE
        WHEN v_new_stock_qty = 0 THEN 'Out of Stock'
        WHEN v_new_stock_qty <= 5 THEN 'Limited Stock'
        ELSE 'In Stock'
      END;
    ELSE
      v_new_stock_status := v_product.stock_status;
    END IF;

    UPDATE _locked_products
    SET stock_quantity = v_new_stock_qty,
        variant_stock = v_new_variant_stock,
        stock_status = v_new_stock_status
    WHERE id = v_line.product_id;

    v_line_total := v_unit_price * v_line.quantity;
    v_subtotal := v_subtotal + v_line_total;

    UPDATE _order_lines
    SET unit_price = v_unit_price,
        line_total = v_line_total,
        backorder = v_backorder,
        product_name = v_product.name,
        brand = v_product.brand,
        image = CASE WHEN v_product.images IS NOT NULL AND array_length(v_product.images, 1) > 0
                     THEN v_product.images[1] ELSE NULL END
    WHERE product_id = v_line.product_id AND variant_key = v_line.variant_key;
  END LOOP;

  -- Step 9/10: totals, and the price-tamper check.
  IF p_expected_total IS NOT NULL AND abs(p_expected_total - v_subtotal) > 0.01 THEN
    RAISE EXCEPTION 'price_changed' USING ERRCODE = 'P0001';
  END IF;

  -- Write the decremented stock back to db_products.
  UPDATE db_products p
  SET stock_quantity = lp.stock_quantity,
      variant_stock = lp.variant_stock,
      stock_status = lp.stock_status
  FROM _locked_products lp
  WHERE p.id = lp.id;

  -- Step 11: insert the order + order_items, in this same transaction.
  v_order_number := 'PB-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                    || '-' || lpad(nextval('order_number_seq')::text, 5, '0');

  SELECT jsonb_agg(jsonb_build_object(
    'product_id', product_id,
    'name', product_name,
    'brand', brand,
    'image', image,
    'size', size,
    'color', color,
    'variant_key', nullif(variant_key, ''),
    'quantity', quantity,
    'price', unit_price,
    'line_total', line_total
  )) INTO v_items_snapshot
  FROM _order_lines;

  INSERT INTO orders (
    user_id, customer_name, customer_email, customer_phone, delivery_address,
    items, total_amount, subtotal, payment_method, payment_status, order_status,
    order_number, idempotency_key, created_at, updated_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone, v_address,
    v_items_snapshot, v_subtotal, v_subtotal, p_payment_method, 'pending', 'order placed',
    v_order_number, p_idempotency_key, now(), now()
  )
  RETURNING id INTO v_order_id;

  INSERT INTO order_items (
    order_id, product_id, product_name, brand, image, size, color,
    variant_key, unit_price, quantity, line_total, backorder
  )
  SELECT v_order_id, product_id, product_name, brand, image, size, color,
         nullif(variant_key, ''), unit_price, quantity, line_total, backorder
  FROM _order_lines;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_subtotal,
    'created', true
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Covers a second, concurrent call with the same idempotency_key that
    -- raced past the Step-1 check before either had committed.
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'order_id', v_existing.id,
          'order_number', v_existing.order_number,
          'total_amount', v_existing.total_amount,
          'created', false
        );
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) TO anon, authenticated;

-- ------------------------------------------------------------
-- claim_guest_orders()
-- ------------------------------------------------------------
-- Links earlier guest orders (and, once 003 adds the column, service
-- requests) made with the same email to the now-authenticated account,
-- but only once that account's email is confirmed (so an attacker can't
-- sign up with someone else's email and immediately harvest their orders).
CREATE OR REPLACE FUNCTION claim_guest_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_orders_claimed int := 0;
  v_services_claimed int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  SELECT email, email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users WHERE id = v_uid;

  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE orders
  SET user_id = v_uid
  WHERE user_id IS NULL AND customer_email IS NOT NULL AND lower(customer_email) = lower(v_email);
  GET DIAGNOSTICS v_orders_claimed = ROW_COUNT;

  -- service_requests.user_id is added in 003_service_requests_rpc.sql. If
  -- 003 has not been applied yet, this UPDATE fails with undefined_column
  -- and the whole function aborts without having claimed any orders either
  -- (it's one transaction). That is intentional: partial claiming would be
  -- confusing. Apply 001-005 in order and this branch never fires.
  UPDATE service_requests
  SET user_id = v_uid
  WHERE user_id IS NULL AND customer_email IS NOT NULL AND lower(customer_email) = lower(v_email);
  GET DIAGNOSTICS v_services_claimed = ROW_COUNT;

  RETURN v_orders_claimed + v_services_claimed;
END;
$$;

REVOKE EXECUTE ON FUNCTION claim_guest_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_guest_orders() TO authenticated;
-- Not granted to anon: auth.uid() is always NULL for anon, so the function
-- would just return 0, but there is no reason to let a logged-out request
-- call it at all.

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION claim_guest_orders() FROM authenticated;
-- DROP FUNCTION IF EXISTS claim_guest_orders();
-- REVOKE EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS create_order(jsonb, jsonb, text, uuid, numeric);
-- DROP POLICY IF EXISTS "order_items_select" ON order_items;
-- DROP TABLE IF EXISTS order_items;
-- DROP SEQUENCE IF EXISTS order_number_seq;
-- DROP INDEX IF EXISTS orders_order_number_key;
-- DROP INDEX IF EXISTS orders_idempotency_key_key;
-- ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
-- ALTER TABLE orders DROP COLUMN IF EXISTS updated_at;
-- ALTER TABLE orders DROP COLUMN IF EXISTS subtotal;
-- ALTER TABLE orders DROP COLUMN IF EXISTS idempotency_key;
-- ALTER TABLE orders DROP COLUMN IF EXISTS payment_status;
-- ALTER TABLE orders DROP COLUMN IF EXISTS order_number;
-- -- orders.user_id is left in place even on rollback: supabase_schema.sql
-- -- already defines it, and dropping it would silently orphan any order
-- -- that create_order() had already linked to an account.


-- ============================================================

-- ============================================================
-- Phase 2 - 003: SERVICE BOOKING (packages/addons/slots, service_requests
-- columns, create_service_request(), get_slot_availability())
-- ============================================================
-- Pulls forward the same P0 class of fix for the service-booking flow:
-- total_price is currently computed and trusted on the client
-- (ScheduleAppointment.tsx), bookings aren't linked to user_id, and every
-- slot is hardcoded available:true with no capacity check.
--
-- Assumes `service_requests` already exists (created by supabase_schema.sql;
-- it is one of the 4 tables scripts/migration.sql does not define at all).
-- This file only adds columns to it. service_packages, service_addons and
-- service_slots are new tables.
--
-- Affects: adds columns to service_requests (nullable, so existing rows
-- are unaffected); adds and seeds 3 new reference tables; adds a sequence
-- and two functions.
-- ============================================================

-- ------------------------------------------------------------
-- service_requests: new columns
-- ------------------------------------------------------------
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS scheduled_date date;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS idempotency_key uuid;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS reference text;

CREATE UNIQUE INDEX IF NOT EXISTS service_requests_idempotency_key_key ON service_requests (idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS service_requests_reference_key ON service_requests (reference);

CREATE SEQUENCE IF NOT EXISTS service_reference_seq;
-- The contract specifies the reference FORMAT ('SR-'||YYMMDD||'-'||5 digits)
-- but not how the 5 digits are generated. A monotonic sequence is used
-- instead of random digits so two bookings on the same day can never
-- collide and retry; this is an implementation detail, not a contract
-- deviation (the shape returned to the client is identical either way).

-- ------------------------------------------------------------
-- service_packages / service_addons / service_slots
-- ------------------------------------------------------------
-- Readable by everyone (visitors need prices before they sign in); only
-- admins can write. Self-contained here because the tables themselves are
-- introduced in this file, unlike the pre-existing tables whose legacy
-- "public all" policies are dropped in 005_rls_lockdown.sql.
CREATE TABLE IF NOT EXISTS service_packages (
  id text PRIMARY KEY,
  name text NOT NULL,
  price numeric NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE service_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_packages_select" ON service_packages;
CREATE POLICY "service_packages_select" ON service_packages FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_packages_insert" ON service_packages;
CREATE POLICY "service_packages_insert" ON service_packages FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_packages_update" ON service_packages;
CREATE POLICY "service_packages_update" ON service_packages FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_packages_delete" ON service_packages;
CREATE POLICY "service_packages_delete" ON service_packages FOR DELETE USING (is_admin());

CREATE TABLE IF NOT EXISTS service_addons (
  id text PRIMARY KEY,
  price numeric NOT NULL
);
ALTER TABLE service_addons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_addons_select" ON service_addons;
CREATE POLICY "service_addons_select" ON service_addons FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_addons_insert" ON service_addons;
CREATE POLICY "service_addons_insert" ON service_addons FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_addons_update" ON service_addons;
CREATE POLICY "service_addons_update" ON service_addons FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_addons_delete" ON service_addons;
CREATE POLICY "service_addons_delete" ON service_addons FOR DELETE USING (is_admin());

CREATE TABLE IF NOT EXISTS service_slots (
  id text PRIMARY KEY,
  start_time time NOT NULL,
  label text NOT NULL,
  capacity int NOT NULL DEFAULT 2,
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE service_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_slots_select" ON service_slots;
CREATE POLICY "service_slots_select" ON service_slots FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_slots_insert" ON service_slots;
CREATE POLICY "service_slots_insert" ON service_slots FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_slots_update" ON service_slots;
CREATE POLICY "service_slots_update" ON service_slots FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_slots_delete" ON service_slots;
CREATE POLICY "service_slots_delete" ON service_slots FOR DELETE USING (is_admin());

-- Seed from src/data/services.ts (7 packages, 2026-11-18). On reconflict we
-- refresh name/price/is_active so re-running this file after a catalogue
-- edit in services.ts keeps the DB in sync; it does not touch any row an
-- admin added that isn't one of these 7 ids.
INSERT INTO service_packages (id, name, price, is_active) VALUES
  ('hybrid-safety-check', 'Safety Check (Hybrid / MTB)', 500, true),
  ('hybrid-performance-tune', 'Performance Tune (Hybrid / MTB)', 1000, true),
  ('hybrid-complete-overhaul', 'Complete Overhaul (Hybrid / MTB)', 2500, true),
  ('road-safety-check', 'Safety Check (Road)', 500, true),
  ('road-performance-tune', 'Performance Tune (Road)', 1200, true),
  ('road-precision-overhaul-alloy', 'Precision Overhaul - Alloy (Road)', 3500, true),
  ('road-precision-overhaul-carbon', 'Precision Overhaul - Carbon (Road)', 5000, true)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  price = EXCLUDED.price,
  is_active = true;

-- Pricing from BookingCalendar.tsx ("+ Rs.199" priority) and
-- ScheduleAppointment.tsx (Rs.299 pickup/delivery).
INSERT INTO service_addons (id, price) VALUES
  ('pickup_delivery', 299),
  ('priority', 199)
ON CONFLICT (id) DO UPDATE SET price = EXCLUDED.price;

-- From TimeSlotSelector.tsx's defaultTimeSlots. capacity defaults to 2 per
-- slot per day; this is an ORCH assumption pending the owner's
-- confirmation (master doc §12 Q10 - see README's open items). On
-- reconflict we refresh start_time/label only, so an admin's manual
-- capacity change for a specific slot survives re-running this file.
INSERT INTO service_slots (id, start_time, label, capacity, is_active) VALUES
  ('slot-1', '09:00', '9:00 AM', 2, true),
  ('slot-2', '11:00', '11:00 AM', 2, true),
  ('slot-3', '13:00', '1:00 PM', 2, true),
  ('slot-4', '15:00', '3:00 PM', 2, true),
  ('slot-5', '17:00', '5:00 PM', 2, true)
ON CONFLICT (id) DO UPDATE SET
  start_time = EXCLUDED.start_time,
  label = EXCLUDED.label;

-- ------------------------------------------------------------
-- create_service_request()
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_service_request(
  p_request jsonb,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing service_requests;
  v_name text;
  v_email text;
  v_phone text;
  v_package_id text;
  v_package service_packages;
  v_date date;
  v_dow int;
  v_slot_id text;
  v_slot service_slots;
  v_priority boolean;
  v_pickup boolean;
  v_bike_brand text;
  v_bike_model text;
  v_problem text;
  v_photos text[];
  v_photo text;
  v_invoice text;
  v_total numeric;
  v_addon_price numeric;
  v_lock_key bigint;
  v_taken int;
  v_id uuid;
  v_reference text;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM service_requests WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'reference', v_existing.reference,
        'total_price', v_existing.total_price,
        'created', false
      );
    END IF;
  END IF;

  v_name := btrim(coalesce(p_request ->> 'customer_name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_request:customer_name' USING ERRCODE = 'P0001';
  END IF;

  v_email := btrim(coalesce(p_request ->> 'customer_email', ''));
  IF v_email = '' OR v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_request:customer_email' USING ERRCODE = 'P0001';
  END IF;

  v_phone := regexp_replace(coalesce(p_request ->> 'customer_phone', ''), '\D', '', 'g');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_request:customer_phone' USING ERRCODE = 'P0001';
  END IF;

  v_package_id := p_request ->> 'package_id';
  SELECT * INTO v_package FROM service_packages WHERE id = v_package_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_package' USING ERRCODE = 'P0001';
  END IF;

  IF (p_request ->> 'date') IS NULL OR (p_request ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;
  v_date := (p_request ->> 'date')::date;
  v_dow := extract(isodow FROM v_date)::int; -- 1=Mon ... 5=Fri, 6=Sat, 7=Sun
  IF v_date < (now() AT TIME ZONE 'Asia/Kolkata')::date OR v_dow > 5 THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;

  v_slot_id := p_request ->> 'slot_id';
  SELECT * INTO v_slot FROM service_slots WHERE id = v_slot_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = 'P0001';
  END IF;

  v_priority := coalesce((p_request ->> 'priority_booking')::boolean, false);
  v_pickup := coalesce((p_request ->> 'pickup_delivery')::boolean, false);
  v_bike_brand := p_request ->> 'bike_brand';
  v_bike_model := p_request ->> 'bike_model';

  v_problem := btrim(coalesce(p_request ->> 'problem_description', ''));
  IF v_problem = '' THEN
    RAISE EXCEPTION 'invalid_request:problem_description' USING ERRCODE = 'P0001';
  END IF;

  IF p_request -> 'bike_photos' IS NOT NULL AND jsonb_typeof(p_request -> 'bike_photos') = 'array' THEN
    SELECT array_agg(value) INTO v_photos FROM jsonb_array_elements_text(p_request -> 'bike_photos');
  END IF;
  IF v_photos IS NOT NULL THEN
    IF array_length(v_photos, 1) > 5 THEN
      RAISE EXCEPTION 'invalid_request:bike_photos' USING ERRCODE = 'P0001';
    END IF;
    FOREACH v_photo IN ARRAY v_photos LOOP
      IF v_photo NOT LIKE 'incoming/%' THEN
        RAISE EXCEPTION 'invalid_request:bike_photos' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  v_invoice := p_request ->> 'invoice_path';
  IF v_invoice IS NOT NULL AND v_invoice <> '' AND v_invoice NOT LIKE 'incoming/%' THEN
    RAISE EXCEPTION 'invalid_request:invoice_path' USING ERRCODE = 'P0001';
  END IF;

  -- Capacity check: take an advisory lock scoped to (date, slot) so two
  -- concurrent requests for the last place can't both pass the count
  -- below before either has inserted its row.
  v_lock_key := hashtext(v_date::text || v_slot_id)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  SELECT count(*) INTO v_taken
  FROM service_requests
  WHERE scheduled_date = v_date
    AND service_time_slot = v_slot_id
    AND status NOT IN ('denied', 'cancelled');

  IF v_taken >= v_slot.capacity THEN
    RAISE EXCEPTION 'slot_full:%', v_slot_id USING ERRCODE = 'P0001';
  END IF;

  v_total := v_package.price;
  IF v_pickup THEN
    SELECT price INTO v_addon_price FROM service_addons WHERE id = 'pickup_delivery';
    v_total := v_total + coalesce(v_addon_price, 0);
  END IF;
  IF v_priority THEN
    SELECT price INTO v_addon_price FROM service_addons WHERE id = 'priority';
    v_total := v_total + coalesce(v_addon_price, 0);
  END IF;

  v_reference := 'SR-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                 || '-' || lpad(nextval('service_reference_seq')::text, 5, '0');

  INSERT INTO service_requests (
    user_id, customer_name, customer_email, customer_phone,
    package_id, package_name, service_date, service_time_slot, scheduled_date,
    priority_booking, pickup_delivery, total_price, bike_brand, bike_model,
    problem_description, bike_photos, invoice_url, status, reference,
    idempotency_key, created_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone,
    v_package_id, v_package.name, v_date::text, v_slot_id, v_date,
    v_priority, v_pickup, v_total, v_bike_brand, v_bike_model,
    v_problem, coalesce(v_photos, '{}'::text[]), v_invoice, 'received', v_reference,
    p_idempotency_key, now()
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id', v_id,
    'reference', v_reference,
    'total_price', v_total,
    'created', true
  );
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM service_requests WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        RETURN jsonb_build_object(
          'id', v_existing.id,
          'reference', v_existing.reference,
          'total_price', v_existing.total_price,
          'created', false
        );
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_service_request(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_service_request(jsonb, uuid) TO anon, authenticated;

-- ------------------------------------------------------------
-- get_slot_availability()
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_slot_availability(p_date date)
RETURNS TABLE (slot_id text, label text, remaining int)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT s.id AS slot_id, s.label,
         greatest(s.capacity - coalesce(t.taken, 0), 0) AS remaining
  FROM service_slots s
  LEFT JOIN (
    SELECT service_time_slot, count(*)::int AS taken
    FROM service_requests
    WHERE scheduled_date = p_date AND status NOT IN ('denied', 'cancelled')
    GROUP BY service_time_slot
  ) t ON t.service_time_slot = s.id
  WHERE s.is_active
  ORDER BY s.start_time;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_slot_availability(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_slot_availability(date) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION get_slot_availability(date) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS get_slot_availability(date);
-- REVOKE EXECUTE ON FUNCTION create_service_request(jsonb, uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS create_service_request(jsonb, uuid);
-- DROP SEQUENCE IF EXISTS service_reference_seq;
-- DROP POLICY IF EXISTS "service_slots_delete" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_update" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_insert" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_select" ON service_slots;
-- DROP TABLE IF EXISTS service_slots;
-- DROP POLICY IF EXISTS "service_addons_delete" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_update" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_insert" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_select" ON service_addons;
-- DROP TABLE IF EXISTS service_addons;
-- DROP POLICY IF EXISTS "service_packages_delete" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_update" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_insert" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_select" ON service_packages;
-- DROP TABLE IF EXISTS service_packages;
-- DROP INDEX IF EXISTS service_requests_reference_key;
-- DROP INDEX IF EXISTS service_requests_idempotency_key_key;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS reference;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS idempotency_key;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS scheduled_date;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS user_id;


-- ============================================================

-- ============================================================
-- Phase 2 - 004: STORAGE (private service-uploads, locked-down product-images)
-- ============================================================
-- Fixes A7 (bike photos and purchase invoices go to a public bucket with
-- guessable names, upsert:true, and public UPDATE/DELETE) and removes the
-- SVG stored-XSS risk on product-images.
--
-- Affects: upserts 2 bucket rows in storage.buckets; drops every legacy
-- storage policy (both naming schemes, from supabase_schema.sql and
-- scripts/setup-storage.sql) and recreates least-privilege ones.
--
-- Note: existing objects already sitting in the public `product-images`
-- bucket under `services/*` (customer uploads made before this file was
-- applied) stay exactly where they are and stay public. Moving them to
-- `service-uploads` is an owner/ops follow-up (see README "open items"),
-- not something this SQL file can safely do blind.
-- ============================================================

-- ------------------------------------------------------------
-- service-uploads: new, PRIVATE bucket
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'service-uploads',
  'service-uploads',
  false,
  10485760, -- 10 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- ------------------------------------------------------------
-- product-images: stays public-read, but writes become admin-only and
-- SVG/PDF are removed from the allowed types
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- ------------------------------------------------------------
-- Drop every legacy policy on storage.objects, both naming schemes
-- ------------------------------------------------------------
-- From supabase_schema.sql:
DROP POLICY IF EXISTS "Allow public read product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public insert product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public update product-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public delete product-images" ON storage.objects;
-- From scripts/setup-storage.sql (same 4 names, plus these 2):
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Allow all storage access" ON storage.objects;

-- ------------------------------------------------------------
-- product-images: new least-privilege policies
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "product_images_select" ON storage.objects;
CREATE POLICY "product_images_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "product_images_insert" ON storage.objects;
CREATE POLICY "product_images_insert" ON storage.objects
  FOR INSERT
  WITH CHECK (bucket_id = 'product-images' AND is_admin());

DROP POLICY IF EXISTS "product_images_update" ON storage.objects;
CREATE POLICY "product_images_update" ON storage.objects
  FOR UPDATE
  USING (bucket_id = 'product-images' AND is_admin());

DROP POLICY IF EXISTS "product_images_delete" ON storage.objects;
CREATE POLICY "product_images_delete" ON storage.objects
  FOR DELETE
  USING (bucket_id = 'product-images' AND is_admin());

-- ------------------------------------------------------------
-- service-uploads: new least-privilege policies
-- ------------------------------------------------------------
-- anon and authenticated may INSERT, but only under incoming/, and there
-- is no UPDATE policy at all, so an uploaded file can never be
-- overwritten (the client must pick a new path to replace one).
DROP POLICY IF EXISTS "service_uploads_insert" ON storage.objects;
CREATE POLICY "service_uploads_insert" ON storage.objects
  FOR INSERT
  WITH CHECK (bucket_id = 'service-uploads' AND name LIKE 'incoming/%');

DROP POLICY IF EXISTS "service_uploads_select" ON storage.objects;
CREATE POLICY "service_uploads_select" ON storage.objects
  FOR SELECT
  USING (bucket_id = 'service-uploads' AND is_admin());

DROP POLICY IF EXISTS "service_uploads_delete" ON storage.objects;
CREATE POLICY "service_uploads_delete" ON storage.objects
  FOR DELETE
  USING (bucket_id = 'service-uploads' AND is_admin());

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- DROP POLICY IF EXISTS "service_uploads_delete" ON storage.objects;
-- DROP POLICY IF EXISTS "service_uploads_select" ON storage.objects;
-- DROP POLICY IF EXISTS "service_uploads_insert" ON storage.objects;
-- DROP POLICY IF EXISTS "product_images_delete" ON storage.objects;
-- DROP POLICY IF EXISTS "product_images_update" ON storage.objects;
-- DROP POLICY IF EXISTS "product_images_insert" ON storage.objects;
-- DROP POLICY IF EXISTS "product_images_select" ON storage.objects;
-- -- Re-create the old public policies only if you are deliberately going
-- -- back to the pre-Phase-2 (insecure) state:
-- -- CREATE POLICY "Allow public read product-images" ON storage.objects FOR SELECT USING (bucket_id = 'product-images');
-- -- CREATE POLICY "Allow public insert product-images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'product-images');
-- -- CREATE POLICY "Allow public update product-images" ON storage.objects FOR UPDATE USING (bucket_id = 'product-images');
-- -- CREATE POLICY "Allow public delete product-images" ON storage.objects FOR DELETE USING (bucket_id = 'product-images');
-- ALTER TABLE storage.buckets ... -- bucket rows are left in place; delete
-- -- manually with: DELETE FROM storage.buckets WHERE id = 'service-uploads';
-- -- (only if it is empty - storage.buckets has no ON DELETE CASCADE for
-- -- its objects by default in some Supabase versions, check first)


-- ============================================================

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
