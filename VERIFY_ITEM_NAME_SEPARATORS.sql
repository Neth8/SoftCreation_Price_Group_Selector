-- Read-only status check after migrating; counts rows with visible separator patterns.
SELECT 'spgs_entities' AS source,count(*) FILTER (WHERE payload::text LIKE '% | %') AS rows_containing_spaced_pipe FROM public.spgs_entities
UNION ALL SELECT 'spgs_entities_history',count(*) FILTER (WHERE payload::text LIKE '% | %') FROM public.spgs_entities_history
UNION ALL SELECT 'spgs_sales_orders',count(*) FILTER (WHERE payload::text LIKE '% | %') FROM public.spgs_sales_orders
UNION ALL SELECT 'spgs_production_requests',count(*) FILTER (WHERE payload::text LIKE '% | %') FROM public.spgs_production_requests;
-- NOTE: Nonzero counts can be unrelated comments / deliberately formatted strings;
-- this migration only changes item-name fields and leaves internal keys intact.
