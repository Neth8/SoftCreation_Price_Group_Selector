-- SoftCreation SPGS - legacy item name separators cleanup
-- IMPORTANT: Review, back up all affected tables, close active SPGS sessions.
-- This updates human-readable item-name fields ONLY, including active/history JSON.
-- It does NOT modify labelKey, key, ID, source hashes, price fields, or pipe-delimited technical keys.
-- WARNING: Editing historical payloads changes the stored audit evidence. Retain an offline backup.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.sc_clean_item_names(j jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE k text; v jsonb; result jsonb; val text;
BEGIN
  IF j IS NULL THEN RETURN NULL; END IF;
  CASE jsonb_typeof(j)
    WHEN 'object' THEN
      result:='{}'::jsonb;
      FOR k,v IN SELECT key,value FROM jsonb_each(j) LOOP
        IF k IN ('name','itemName','item_name','itemDescription','item_description','productName','product_name','displayName','itemLabel','item_label','description','desc','title')
           AND jsonb_typeof(v)='string' THEN
           val := v #>> '{}';
           -- Restrict to spaced separators: key encodings such as 50|25|dt top|1 remain untouched.
           IF val ~ '[[:space:]]+[|][[:space:]]+' THEN
             v := to_jsonb(regexp_replace(val,'[[:space:]]+[|][[:space:]]+',' ','g'));
           END IF;
        ELSE
           v := pg_temp.sc_clean_item_names(v);
        END IF;
        result := result || jsonb_build_object(k,v);
      END LOOP;
      RETURN result;
    WHEN 'array' THEN
      SELECT coalesce(jsonb_agg(pg_temp.sc_clean_item_names(x) ORDER BY n),'[]'::jsonb)
      INTO result FROM jsonb_array_elements(j) WITH ORDINALITY AS a(x,n);
      RETURN result;
    ELSE RETURN j;
  END CASE;
END $fn$;

-- Data-bearing operational tables AND requested database history/recovery.
-- Only rows with spaced pipe separators are candidates; nested item/name fields only.
DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'spgs_entities','spgs_entities_history','spgs_app_state','spgs_app_state_history',
    'spgs_app_state_recovery','spgs_state_history','spgs_factory_inventory_state',
    'spgs_order_fulfilments','spgs_prod_control_releases','spgs_production_requests',
    'spgs_purchase_orders','spgs_quote_requests','spgs_sales_orders',
    'softcreation_orders','softcreation_sales_orders', 'softcreation_order_lines'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name=t AND column_name='payload' AND data_type='jsonb') THEN
      EXECUTE format('UPDATE public.%I SET payload=pg_temp.sc_clean_item_names(payload) WHERE payload::text LIKE %L',t,'% | %');
    END IF;
  END LOOP;
END $do$;

-- Order snapshots contain historical item names; update only nested name-like keys.
UPDATE public.softcreation_orders
SET source_document_snapshot=pg_temp.sc_clean_item_names(source_document_snapshot)
WHERE source_document_snapshot::text LIKE '% | %';
UPDATE public.softcreation_sales_orders
SET source_snapshot=pg_temp.sc_clean_item_names(source_snapshot)
WHERE source_snapshot::text LIKE '% | %';
UPDATE public.softcreation_order_lines
SET cost_snapshot=pg_temp.sc_clean_item_names(cost_snapshot)
WHERE cost_snapshot::text LIKE '% | %';

-- Clean selected standalone human-readable text columns, when they exist.
DO $do$
DECLARE r record;
BEGIN
 FOR r IN
   SELECT table_name,column_name FROM information_schema.columns
   WHERE table_schema='public' AND data_type IN ('text','character varying')
     AND column_name IN ('item_name','itemName','product_name','productName','description','item_description','itemDescription')
     AND (table_name LIKE 'spgs_%' OR table_name LIKE 'softcreation_%')
 LOOP
   EXECUTE format('UPDATE public.%I SET %I=regexp_replace(%I,%L,%L,%L) WHERE %I LIKE %L',
       r.table_name,r.column_name,r.column_name,'[[:space:]]+[|][[:space:]]+',' ','g',r.column_name,'% | %');
 END LOOP;
END $do$;
COMMIT;
