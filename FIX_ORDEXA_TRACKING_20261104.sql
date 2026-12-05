-- SoftCreation SPGS: correct Ordexa tracking reader for the live schema.
-- Read-only over dispatch data. Requires INSTALL_SESSION_TRACKING_20261104.sql
-- to have already created spgs_validate_session_v1131 and session table.
-- Tracking is attached by the actual delivery UUID, never customer name.
BEGIN;
CREATE OR REPLACE FUNCTION public.spgs_ordexa_tracking_v1131(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE v_result jsonb;
BEGIN
  IF public.spgs_validate_session_v1131(p_token) IS NULL THEN
    RAISE EXCEPTION 'Valid SPGS session required';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'delivery_id', x.delivery_id,
    'delivery_order_no', x.delivery_order_no,
    'sales_order_no', x.sales_order_no,
    'courier', x.courier,
    'tracking', x.tracking,
    'updated_at', x.recorded_at
  ) ORDER BY x.recorded_at DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    -- An order may have multiple delivery customers. Return the newest
    -- nonblank tracking record for each delivery, not a random order-level match.
    SELECT DISTINCT ON (h.delivery_id)
      h.delivery_id::text AS delivery_id,
      d.delivery_order_no,
      s.sales_order_no,
      COALESCE(h.courier, '') AS courier,
      BTRIM(h.tracking) AS tracking,
      COALESCE(h.dispatch_at, h.created_at) AS recorded_at
    FROM public.spgs_dispatch_headers h
    JOIN public.softcreation_sales_order_deliveries d ON d.id = h.delivery_id
    JOIN public.softcreation_sales_orders s
      ON s.id = d.sales_order_id AND s.id = h.sales_order_id
    WHERE h.tracking IS NOT NULL AND BTRIM(h.tracking) <> ''
    ORDER BY h.delivery_id, COALESCE(h.dispatch_at, h.created_at) DESC, h.created_at DESC, h.id DESC
  ) x;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.spgs_ordexa_tracking_v1131(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.spgs_ordexa_tracking_v1131(text) TO anon, authenticated;
COMMIT;

-- Read-only verification (execute separately if desired; no session token needed in SQL Editor):
SELECT s.sales_order_no, d.delivery_order_no,
       h.courier, h.tracking,
       COALESCE(h.dispatch_at, h.created_at) AS recorded_at
FROM public.spgs_dispatch_headers h
JOIN public.softcreation_sales_order_deliveries d ON d.id=h.delivery_id
JOIN public.softcreation_sales_orders s
  ON s.id=d.sales_order_id AND s.id=h.sales_order_id
WHERE NULLIF(BTRIM(h.tracking), '') IS NOT NULL
ORDER BY recorded_at DESC
LIMIT 20;
