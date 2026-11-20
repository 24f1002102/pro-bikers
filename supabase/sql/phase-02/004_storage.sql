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
