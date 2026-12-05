-- SoftCreation SPGS: DT TOP -> ELP HYBRID
-- Run AFTER deploying the matching web app, with other writers/sessions closed.
-- Back up the affected tables first. Supabase SQL Editor executes this as one transaction.
-- Do not run concurrently with another SPGS data migration.
BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.sc_rename_material(value_in jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE k text; v jsonb; result jsonb; str text; new_key text;
BEGIN
  IF value_in IS NULL THEN RETURN NULL; END IF;
  CASE jsonb_typeof(value_in)
  WHEN 'object' THEN
    result := '{}'::jsonb;
    FOR k,v IN SELECT key,value FROM jsonb_each(value_in) LOOP
      new_key := CASE WHEN k = 'DT TOP' THEN 'ELP HYBRID' ELSE k END;
      -- Don't overwrite an existing ELP HYBRID property with a stale DT TOP property.
      IF k = 'DT TOP' AND value_in ? 'ELP HYBRID' THEN CONTINUE; END IF;
      result := result || jsonb_build_object(new_key,pg_temp.sc_rename_material(v));
    END LOOP;
    RETURN result;
  WHEN 'array' THEN
    SELECT COALESCE(jsonb_agg(pg_temp.sc_rename_material(x) ORDER BY ord),'[]'::jsonb)
      INTO result FROM jsonb_array_elements(value_in) WITH ORDINALITY AS t(x,ord);
    RETURN result;
  WHEN 'string' THEN
    str := value_in #>> '{}';
    IF upper(btrim(str)) = 'DT TOP' THEN RETURN to_jsonb('ELP HYBRID'::text); END IF;
    IF strpos(lower(str),'|dt top|')>0 THEN
      RETURN to_jsonb(regexp_replace(str,'\|dt top\|','|elp hybrid|','gi'));
    END IF;
    RETURN value_in;
  ELSE RETURN value_in;
  END CASE;
END $fn$;

-- Target ONLY current/live JSON payloads. Do not modify audit entities or version history.
UPDATE public.spgs_entities
SET payload=pg_temp.sc_rename_material(payload)
WHERE entity_type IN ('settings','items','docs','customers')
  AND payload::text ILIKE '%DT TOP%';

UPDATE public.spgs_sales_orders SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_production_requests SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_purchase_orders SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_quote_requests SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_order_fulfilments SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_prod_control_releases SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';
UPDATE public.spgs_factory_inventory_state SET payload=pg_temp.sc_rename_material(payload)
WHERE payload::text ILIKE '%DT TOP%';

-- Explicit material columns, no change to qty, prices, or cost snapshots.
UPDATE public.softcreation_order_lines SET material='ELP HYBRID'
WHERE upper(btrim(material))='DT TOP';
UPDATE public.softcreation_sales_order_delivery_lines SET material='ELP HYBRID'
WHERE upper(btrim(material))='DT TOP';
UPDATE public.spgs_prod_control_request_lines SET material='ELP HYBRID'
WHERE upper(btrim(material))='DT TOP';
UPDATE public.spgs_product_jbrs SET material='ELP HYBRID'
WHERE upper(btrim(material))='DT TOP';
UPDATE public.spgs_product_packing_batches SET material='ELP HYBRID'
WHERE upper(btrim(material))='DT TOP';

-- Preserve immutable historical snapshots, payload_hash values and previous print jobs.
-- Specifically unchanged: spgs_entities(entity_type='audit'), all *_history,
-- *_recovery, source_document_snapshot, source_snapshot, and cost_snapshot.
COMMIT;
