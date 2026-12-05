-- Read-only. Confirms Ordexa SPGS dispatch tracking and order/delivery links.
SELECT s.sales_order_no,
       d.delivery_order_no,
       h.delivery_id,
       h.courier,
       h.tracking,
       COALESCE(h.dispatch_at,h.created_at) AS recorded_at
FROM public.spgs_dispatch_headers h
JOIN public.softcreation_sales_order_deliveries d ON d.id=h.delivery_id
JOIN public.softcreation_sales_orders s
  ON s.id=d.sales_order_id AND s.id=h.sales_order_id
WHERE NULLIF(BTRIM(h.tracking),'') IS NOT NULL
ORDER BY recorded_at DESC
LIMIT 30;
