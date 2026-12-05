-- SoftCreation SPGS — Optional Sales Order invoice PDF storage
-- Run in Supabase SQL Editor before deploying the frontend.
-- WARNING: SPGS uses its own user table instead of Supabase Auth.
-- The INSERT policy below allows anyone with the publishable/anon key to upload
-- PDFs into this bucket. It is NOT per-user authorization. For sensitive invoices,
-- use an authenticated server-side upload endpoint instead and REMOVE this policy.
-- No anonymous SELECT/UPDATE/DELETE policy is created: invoice files stay private.

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('sales-order-invoice-pdfs','sales-order-invoice-pdfs',false,10485760,ARRAY['application/pdf']::text[])
ON CONFLICT(id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM pg_policies
   WHERE schemaname='storage' AND tablename='objects'
     AND policyname='spgs_so_invoice_pdf_insert_v20261104'
 ) THEN
   EXECUTE $sql$
     CREATE POLICY spgs_so_invoice_pdf_insert_v20261104
     ON storage.objects FOR INSERT TO anon, authenticated
     WITH CHECK (
       bucket_id='sales-order-invoice-pdfs'
       AND (storage.extension(name) = 'pdf')
       AND name LIKE 'sales-orders/%'
     )
   $sql$;
 END IF;
END $$;

SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id='sales-order-invoice-pdfs';
