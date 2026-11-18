-- ============================================================
-- PRO-BIKERS COMPLETE SUPABASE DATABASE SCHEMA & STORAGE SETUP
-- Run this entire script in your Supabase SQL Editor:
-- Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================
--
-- !! SUPERSEDED - DO NOT RUN THIS FILE ANY MORE (Phase 2, 2026-11-18) !!
-- Every "Allow public all on <table>" and "Allow public ... product-images"
-- policy below is `USING (true)` / `WITH CHECK (true)` - i.e. open to
-- anyone with the anon key, including writes to orders, prices, stock and
-- admin logs. This file is kept only as a historical reference for which
-- tables/columns exist. The reviewed, least-privilege replacement is
-- `supabase/sql/phase-02/` (001-005, apply in that order; see its
-- README.md). Only the project owner applies SQL to any database.
-- ============================================================

-- 1. ENQUIRIES TABLE
CREATE TABLE IF NOT EXISTS enquiries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  subject text,
  message text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  status text DEFAULT 'pending'
);

ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='enquiries' AND policyname='Allow public all on enquiries') THEN
    CREATE POLICY "Allow public all on enquiries" ON enquiries FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 2. DB_PRODUCTS TABLE
CREATE TABLE IF NOT EXISTS db_products (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  brand text NOT NULL,
  category text NOT NULL,
  type text NOT NULL,                      -- 'bike' | 'apparel' | 'accessory' | 'component'
  price numeric NOT NULL,
  original_price numeric,
  description text,
  images text[] DEFAULT '{}',
  specifications jsonb DEFAULT '{}',
  stock_quantity integer DEFAULT 0,
  stock_status text DEFAULT 'In Stock',   -- 'In Stock' | 'Limited Stock' | 'Out of Stock' | etc.
  tag text,                               -- 'New Arrival' | 'Sale' | null
  size text,
  color text,
  variant_stock jsonb DEFAULT '{}',
  is_active boolean DEFAULT true,
  on_sale boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE db_products ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='db_products' AND policyname='Allow public all on db_products') THEN
    CREATE POLICY "Allow public all on db_products" ON db_products FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 3. SALES / PROMOTIONS TABLE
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

ALTER TABLE sales ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='sales' AND policyname='Allow public all on sales') THEN
    CREATE POLICY "Allow public all on sales" ON sales FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 4. ORDERS TABLE
CREATE TABLE IF NOT EXISTS orders (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid REFERENCES auth.users ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_email text,
  customer_phone text NOT NULL,
  delivery_address text NOT NULL,
  items jsonb NOT NULL,                   -- array of { name, brand, image, color, size, quantity, price }
  total_amount numeric NOT NULL,
  payment_method text NOT NULL,           -- 'cod' | 'upi'
  order_status text DEFAULT 'order placed',
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='orders' AND policyname='Allow public all on orders') THEN
    CREATE POLICY "Allow public all on orders" ON orders FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 5. PRODUCT QUERIES TABLE
CREATE TABLE IF NOT EXISTS product_queries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id text NOT NULL,
  product_name text NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  query_message text NOT NULL,
  admin_reply text,
  replied_at timestamp with time zone,
  status text DEFAULT 'pending',          -- 'pending' | 'replied'
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE product_queries ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='product_queries' AND policyname='Allow public all on product_queries') THEN
    CREATE POLICY "Allow public all on product_queries" ON product_queries FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 6. PRODUCT REVIEWS TABLE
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

ALTER TABLE product_reviews ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='product_reviews' AND policyname='Allow public all on product_reviews') THEN
    CREATE POLICY "Allow public all on product_reviews" ON product_reviews FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 7. USER PROFILES TABLE
CREATE TABLE IF NOT EXISTS profiles (
  id uuid REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
  email text,
  full_name text,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='profiles' AND policyname='Users can view own profile') THEN
    CREATE POLICY "Users can view own profile" ON profiles FOR SELECT USING (auth.uid() = id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='profiles' AND policyname='Users can update own profile') THEN
    CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='profiles' AND policyname='Users can insert own profile') THEN
    CREATE POLICY "Users can insert own profile" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
  END IF;
END $$;


-- 8. BIKE SERVICING REQUESTS TABLE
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
  status text DEFAULT 'received',          -- 'received' | 'diagnosing' | 'awaiting-approval' | 'in-service' | 'ready' | 'delivered' | 'denied'
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='service_requests' AND policyname='Allow public all on service_requests') THEN
    CREATE POLICY "Allow public all on service_requests" ON service_requests FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 9. COMMUNITY EVENTS TABLE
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

ALTER TABLE community_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='community_events' AND policyname='Allow public all on community_events') THEN
    CREATE POLICY "Allow public all on community_events" ON community_events FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;


-- 10. SUPABASE STORAGE BUCKET & POLICIES
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  10485760, -- 10MB limit
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET public = true;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='Allow public read product-images') THEN
    CREATE POLICY "Allow public read product-images" ON storage.objects FOR SELECT USING (bucket_id = 'product-images');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='Allow public insert product-images') THEN
    CREATE POLICY "Allow public insert product-images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'product-images');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='Allow public update product-images') THEN
    CREATE POLICY "Allow public update product-images" ON storage.objects FOR UPDATE USING (bucket_id = 'product-images');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='objects' AND policyname='Allow public delete product-images') THEN
    CREATE POLICY "Allow public delete product-images" ON storage.objects FOR DELETE USING (bucket_id = 'product-images');
  END IF;
END $$;

-- 11. ADMIN ACTIVITY LOGS TABLE
CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  details text NOT NULL,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE admin_activity_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='admin_activity_logs' AND policyname='Allow public all on admin_activity_logs') THEN
    CREATE POLICY "Allow public all on admin_activity_logs" ON admin_activity_logs FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;
