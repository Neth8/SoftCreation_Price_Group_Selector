-- CUSTOMER PO DOCUMENTS - PRIVATE SUPABASE STORAGE
-- Run once in Supabase SQL Editor, after reviewing the security note below.
-- This application currently uses its own account table (NOT Supabase Auth).
-- A browser publishable key is not per-user authorization. The policy below
-- permits uploads by an anon-key holder. It does not grant downloads or listing.
-- For strictly private customer POs, replace direct browser upload with an
-- authenticated server-side endpoint before production rollout.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('customer-po-documents', 'customer-po-documents', false, 10485760,
        ARRAY['application/pdf','image/jpeg','image/png','image/webp']::text[])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Enables upload with the current browser's Supabase key, but is NOT secure
-- user-based access control. Any holder of the public/publishable key can upload.
-- Keep bucket private and monitor usage; do NOT grant anonymous SELECT.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'spgs_customer_po_anon_insert_nov3'
  ) THEN
    EXECUTE $policy$
      CREATE POLICY spgs_customer_po_anon_insert_nov3
      ON storage.objects FOR INSERT TO anon, authenticated
      WITH CHECK (
        bucket_id = 'customer-po-documents'
        AND (storage.extension(name) IN ('pdf','jpg','png','webp'))
      )
    $policy$;
  END IF;
END $$;

-- Verification
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets WHERE id = 'customer-po-documents';
