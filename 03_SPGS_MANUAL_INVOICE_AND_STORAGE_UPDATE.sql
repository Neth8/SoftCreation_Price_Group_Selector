-- ============================================================================
-- SoftCreation SPGS — Manual Invoices & Storage Update
-- Workspace: softcreation_main
-- Run in Supabase SQL Editor (Project: qyxgamverzdmhtvezbft)
-- ============================================================================

-- 1. Add dedicated 'company' and 'routex_sale_id' columns to spgs_manual_invoices
ALTER TABLE public.spgs_manual_invoices
  ADD COLUMN IF NOT EXISTS company TEXT DEFAULT 'softcreation',
  ADD COLUMN IF NOT EXISTS routex_sale_id TEXT;

-- Index for instant filtering between SoftCreation & Translanka Nexus
CREATE INDEX IF NOT EXISTS idx_spgs_manual_invoices_company 
  ON public.spgs_manual_invoices (workspace, company);

-- Backfill company column for existing records from internal_note tag
UPDATE public.spgs_manual_invoices
SET company = 'translanka'
WHERE (company IS NULL OR company = 'softcreation')
  AND (internal_note ILIKE '%[COMPANY:translanka]%' OR internal_note ILIKE '%translanka%');

UPDATE public.spgs_manual_invoices
SET company = 'softcreation'
WHERE company IS NULL;

-- 2. Storage Buckets (for Sales Order Payment Receipts & Item Master Images)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('sales-order-payment-receipts', 'sales-order-payment-receipts', true, 15728640, ARRAY['application/pdf','image/png','image/jpeg','image/webp','image/gif']),
  ('item-images', 'item-images', true, 10485760, ARRAY['image/png','image/jpeg','image/webp','image/svg+xml','image/gif'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Storage Policies (Allow public read and uploads)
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

