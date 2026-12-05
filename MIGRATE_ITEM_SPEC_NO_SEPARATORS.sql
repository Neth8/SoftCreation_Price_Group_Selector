-- SPGS: clean visible item specification separators (pipe and slash).
-- Execute only after backup and deployment; stop other clients first.
-- Keeps internal labelKey, paths, URLs, dates, and unit descriptions intact.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.sc_item_sep_clean(j jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE k text; v jsonb; outj jsonb; val text;
BEGIN
 IF j IS NULL THEN RETURN NULL; END IF;
 CASE jsonb_typeof(j)
  WHEN 'object' THEN
   outj := '{}'::jsonb;
   FOR k,v IN SELECT key,value FROM jsonb_each(j) LOOP
    IF k IN ('name','itemName','item_name','itemDescription','item_description','productName','product_name','displayName','itemLabel','item_label','description','desc','title','spec','specification','sizeMaterial') AND jsonb_typeof(v)='string' THEN
      val := v #>> '{}';
      -- A slash is only removed between components of a recognizable item specification.
      IF val ~* '[0-9]+([.][0-9]+)?[[:space:]]*mm[[:space:]]*[x×][[:space:]]*[0-9]+([.][0-9]+)?[[:space:]]*mm' OR val ~* '(DT ECO|DT TOP|ELP HYBRID|TT|PVC|HIGHSTICK)[[:space:]]*/[[:space:]]*[0-9]+[[:space:]]*UP' THEN
        val := regexp_replace(val, '[[:space:]]+[|][[:space:]]+', ' ', 'g');
        val := regexp_replace(val, '[[:space:]]+/[[:space:]]+(DT ECO|DT TOP|ELP HYBRID|TT|PVC|HIGHSTICK|[0-9]+[[:space:]]*UP|[0-9]+[[:space:]]*(PCS|LABELS))', ' \1', 'gi');
      ELSIF val ~ '[[:space:]]+[|][[:space:]]+' THEN
        val := regexp_replace(val, '[[:space:]]+[|][[:space:]]+', ' ', 'g');
      END IF;
      v := to_jsonb(val);
    ELSE
      v := pg_temp.sc_item_sep_clean(v);
    END IF;
    outj := outj || jsonb_build_object(k,v);
   END LOOP;
   RETURN outj;
  WHEN 'array' THEN
   SELECT coalesce(jsonb_agg(pg_temp.sc_item_sep_clean(e) ORDER BY n),'[]'::jsonb)
   INTO outj FROM jsonb_array_elements(j) WITH ORDINALITY a(e,n);
   RETURN outj;
  ELSE RETURN j;
 END CASE;
END $fn$;
DO $do$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY[
  'spgs_entities','spgs_entities_history','spgs_app_state','spgs_app_state_history',
  'spgs_app_state_recovery','spgs_state_history','spgs_factory_inventory_state',
  'spgs_order_fulfilments','spgs_prod_control_releases','spgs_production_requests',
  'spgs_purchase_orders','spgs_quote_requests','spgs_sales_orders'
 ] LOOP
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tab AND column_name='payload' AND data_type='jsonb') THEN
    EXECUTE format('UPDATE public.%I SET payload=pg_temp.sc_item_sep_clean(payload) WHERE payload::text LIKE %L OR payload::text LIKE %L',tab,'% / %','% | %');
  END IF;
 END LOOP;
END $do$;
UPDATE public.softcreation_orders SET source_document_snapshot=pg_temp.sc_item_sep_clean(source_document_snapshot)
WHERE source_document_snapshot::text LIKE '% / %' OR source_document_snapshot::text LIKE '% | %';
UPDATE public.softcreation_sales_orders SET source_snapshot=pg_temp.sc_item_sep_clean(source_snapshot)
WHERE source_snapshot::text LIKE '% / %' OR source_snapshot::text LIKE '% | %';
-- Verify before COMMIT by testing on a staging copy.
COMMIT;
