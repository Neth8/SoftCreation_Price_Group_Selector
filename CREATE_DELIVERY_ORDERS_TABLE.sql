-- ============================================================================
-- SoftCreation SPGS — Dedicated Realtime Delivery Orders Table
-- Version: 1.0.0 (2026-11-13)
-- Workspace: softcreation_main
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.spgs_delivery_orders (
  workspace text NOT NULL,
  id text NOT NULL,
  do_no text,
  customer_name text,
  customer_id text,
  carrier text,
  source_ref text,
  status text DEFAULT 'Pending Invoice',
  total_qty numeric DEFAULT 0,
  created_by text,
  payload jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT now(),
  PRIMARY KEY (workspace, id)
);

-- Indexing for fast search and filtering by workspace, customer, and status
CREATE INDEX IF NOT EXISTS idx_spgs_do_workspace_updated ON public.spgs_delivery_orders (workspace, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_spgs_do_customer ON public.spgs_delivery_orders (workspace, customer_id);
CREATE INDEX IF NOT EXISTS idx_spgs_do_status ON public.spgs_delivery_orders (workspace, status);

-- Enable Row Level Security (RLS)
ALTER TABLE public.spgs_delivery_orders ENABLE ROW LEVEL SECURITY;

-- Full access policy for SPGS authenticated anon/service roles
DROP POLICY IF EXISTS "spgs_delivery_orders_full_access" ON public.spgs_delivery_orders;
CREATE POLICY "spgs_delivery_orders_full_access" 
  ON public.spgs_delivery_orders FOR ALL 
  USING (true) 
  WITH CHECK (true);

-- Enable realtime streaming in Supabase publication if present
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables 
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'spgs_delivery_orders'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.spgs_delivery_orders;
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

