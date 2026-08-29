-- ============================================================
-- PRO-BIKERS: SUPABASE STORAGE SETUP SCRIPT
-- ============================================================
-- Run this script in the Supabase SQL Editor:
-- Dashboard -> SQL Editor -> New Query -> Paste & Run
-- ============================================================

-- 1. Create the 'product-images' bucket if it doesn't already exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  true,
  10485760, -- 10MB file size limit
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg', 'image/avif', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE SET 
  public = true,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/jpg', 'image/avif', 'image/svg+xml'];

-- 2. Drop existing policies on storage.objects for product-images to avoid conflicts
DO $$ BEGIN
  DROP POLICY IF EXISTS "Allow public read product-images" ON storage.objects;
  DROP POLICY IF EXISTS "Allow public insert product-images" ON storage.objects;
  DROP POLICY IF EXISTS "Allow public update product-images" ON storage.objects;
  DROP POLICY IF EXISTS "Allow public delete product-images" ON storage.objects;
  DROP POLICY IF EXISTS "Public Access" ON storage.objects;
  DROP POLICY IF EXISTS "Allow all storage access" ON storage.objects;
END $$;

-- 3. Create Public Access Policies for 'product-images' bucket

-- Allow anyone (public/anon) to read images
CREATE POLICY "Allow public read product-images" 
ON storage.objects FOR SELECT 
USING (bucket_id = 'product-images');

-- Allow anyone (public/anon/admin) to upload images
CREATE POLICY "Allow public insert product-images" 
ON storage.objects FOR INSERT 
WITH CHECK (bucket_id = 'product-images');

-- Allow updating images in the bucket
CREATE POLICY "Allow public update product-images" 
ON storage.objects FOR UPDATE 
USING (bucket_id = 'product-images');

-- Allow deleting images from the bucket
CREATE POLICY "Allow public delete product-images" 
ON storage.objects FOR DELETE 
USING (bucket_id = 'product-images');

-- 4. Verify bucket creation
SELECT id, name, public, created_at FROM storage.buckets WHERE id = 'product-images';
