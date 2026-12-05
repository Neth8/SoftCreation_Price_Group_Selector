-- =====================================================================
-- SoftCreation SPGS - Scalable Architecture Migration
-- 1. Storage Buckets: sales-order-payment-receipts, item-images
-- 2. Structured Table: spgs_sales_order_receipts
-- 3. Structured Table: spgs_item_images
-- =====================================================================

-- 1. Create Storage Buckets if not exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('sales-order-payment-receipts', 'sales-order-payment-receipts', true, 15728640, ARRAY['application/pdf','image/png','image/jpeg','image/webp','image/gif']),
  ('item-images', 'item-images', true, 10485760, ARRAY['image/png','image/jpeg','image/webp','image/svg+xml','image/gif'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage Policies for sales-order-payment-receipts
DROP POLICY IF EXISTS "Public Read SO Receipts" ON storage.objects;
CREATE POLICY "Public Read SO Receipts" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'sales-order-payment-receipts');

DROP POLICY IF EXISTS "Allow Upload SO Receipts" ON storage.objects;
CREATE POLICY "Allow Upload SO Receipts" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'sales-order-payment-receipts');

DROP POLICY IF EXISTS "Allow Update SO Receipts" ON storage.objects;
CREATE POLICY "Allow Update SO Receipts" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'sales-order-payment-receipts');

DROP POLICY IF EXISTS "Allow Delete SO Receipts" ON storage.objects;
CREATE POLICY "Allow Delete SO Receipts" ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'sales-order-payment-receipts');

-- 3. Storage Policies for item-images
DROP POLICY IF EXISTS "Public Read Item Images" ON storage.objects;
CREATE POLICY "Public Read Item Images" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'item-images');

DROP POLICY IF EXISTS "Allow Upload Item Images" ON storage.objects;
CREATE POLICY "Allow Upload Item Images" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'item-images');

DROP POLICY IF EXISTS "Allow Update Item Images" ON storage.objects;
CREATE POLICY "Allow Update Item Images" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'item-images');

DROP POLICY IF EXISTS "Allow Delete Item Images" ON storage.objects;
CREATE POLICY "Allow Delete Item Images" ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'item-images');

-- 4. Separate Table for Sales Order Payment Receipts
CREATE TABLE IF NOT EXISTS public.spgs_sales_order_receipts (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL,
  so_no TEXT,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'sales-order-payment-receipts',
  mime_type TEXT,
  file_bytes BIGINT DEFAULT 0,
  public_url TEXT,
  note TEXT,
  attached_by TEXT,
  attached_by_username TEXT,
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_spgs_so_receipts_so_id ON public.spgs_sales_order_receipts(so_id);
CREATE INDEX IF NOT EXISTS idx_spgs_so_receipts_so_no ON public.spgs_sales_order_receipts(so_no);
CREATE INDEX IF NOT EXISTS idx_spgs_so_receipts_created_at ON public.spgs_sales_order_receipts(created_at DESC);

ALTER TABLE public.spgs_sales_order_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow Read SO Receipts Table" ON public.spgs_sales_order_receipts;
CREATE POLICY "Allow Read SO Receipts Table" ON public.spgs_sales_order_receipts
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow Insert SO Receipts Table" ON public.spgs_sales_order_receipts;
CREATE POLICY "Allow Insert SO Receipts Table" ON public.spgs_sales_order_receipts
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Update SO Receipts Table" ON public.spgs_sales_order_receipts;
CREATE POLICY "Allow Update SO Receipts Table" ON public.spgs_sales_order_receipts
  FOR UPDATE TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow Delete SO Receipts Table" ON public.spgs_sales_order_receipts;
CREATE POLICY "Allow Delete SO Receipts Table" ON public.spgs_sales_order_receipts
  FOR DELETE TO anon, authenticated
  USING (true);

-- 5. Separate Table for Item Master Images (Scaling)
CREATE TABLE IF NOT EXISTS public.spgs_item_images (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  item_type TEXT DEFAULT 'label', -- 'label', 'product', 'device'
  item_name TEXT,
  file_name TEXT,
  file_path TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'item-images',
  mime_type TEXT,
  file_bytes BIGINT DEFAULT 0,
  public_url TEXT,
  uploaded_by TEXT,
  uploaded_by_username TEXT,
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS idx_spgs_item_images_item_id ON public.spgs_item_images(item_id);
CREATE INDEX IF NOT EXISTS idx_spgs_item_images_type ON public.spgs_item_images(item_type);

ALTER TABLE public.spgs_item_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow Read Item Images Table" ON public.spgs_item_images;
CREATE POLICY "Allow Read Item Images Table" ON public.spgs_item_images
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow Insert Item Images Table" ON public.spgs_item_images;
CREATE POLICY "Allow Insert Item Images Table" ON public.spgs_item_images
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Update Item Images Table" ON public.spgs_item_images;
CREATE POLICY "Allow Update Item Images Table" ON public.spgs_item_images
  FOR UPDATE TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow Delete Item Images Table" ON public.spgs_item_images;
CREATE POLICY "Allow Delete Item Images Table" ON public.spgs_item_images
  FOR DELETE TO anon, authenticated
  USING (true);

