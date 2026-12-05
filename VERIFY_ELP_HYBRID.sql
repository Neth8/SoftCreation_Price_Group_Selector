-- READ-ONLY post-migration verification
SELECT entity_type,COUNT(*) AS still_containing_old_term FROM public.spgs_entities
WHERE payload::text ILIKE '%DT TOP%' GROUP BY entity_type ORDER BY entity_type;
SELECT 'softcreation_order_lines' AS source,COUNT(*) AS remaining FROM public.softcreation_order_lines WHERE upper(trim(material))='DT TOP'
UNION ALL SELECT 'softcreation_sales_order_delivery_lines',COUNT(*) FROM public.softcreation_sales_order_delivery_lines WHERE upper(trim(material))='DT TOP'
UNION ALL SELECT 'spgs_prod_control_request_lines',COUNT(*) FROM public.spgs_prod_control_request_lines WHERE upper(trim(material))='DT TOP';
SELECT payload #>> '{pricing,materialRates,ELP HYBRID}' AS elp_hybrid_rate,
       payload #>> '{pricing,materialRates,DT TOP}' AS old_rate
FROM public.spgs_entities WHERE entity_type='settings';
