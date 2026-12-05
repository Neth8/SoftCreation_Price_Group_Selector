-- ============================================================================
-- SoftCreation SPGS — Introducer Commission Columns for Sales Orders (Optional)
-- Version: 1.0.0 (2026-11-13)
-- Workspace: softcreation_main
-- ============================================================================

-- Note: The system already stores all commission payment fields inside 
-- the 'payload' jsonb column of public.spgs_sales_orders automatically.
-- This script adds dedicated indexed columns for direct SQL reporting.

ALTER TABLE public.spgs_sales_orders
  ADD COLUMN IF NOT EXISTS commission_paid boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS commission_paid_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS commission_paid_by text,
  ADD COLUMN IF NOT EXISTS commission_paid_ref text;

-- Index for filtering commission-paid vs unpaid orders
CREATE INDEX IF NOT EXISTS idx_spgs_so_commission_paid 
  ON public.spgs_sales_orders (workspace, commission_paid);

-- Index for linking customers to sales orders
CREATE INDEX IF NOT EXISTS idx_spgs_so_customer 
  ON public.spgs_sales_orders (workspace, (payload->>'customerId'));

