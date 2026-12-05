-- SoftCreation SPGS v1.1.31: session-backed Remember Me + read-only Ordexa tracking.
-- Execute in Supabase SQL Editor after backing up. Does not modify existing user accounts.
-- Existing spgs_users.password contains plaintext; this migration does NOT fix legacy login storage.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.spgs_login_sessions_v1131 (
  token_hash text PRIMARY KEY,
  username text NOT NULL,
  password_fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
REVOKE ALL ON public.spgs_login_sessions_v1131 FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.spgs_issue_session_v1131(
  p_username text, p_password text, p_remember boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog AS $$
DECLARE u record; tok text; expiry timestamptz;
BEGIN
  SELECT username,password,active INTO u FROM public.spgs_users
  WHERE username=p_username LIMIT 1;
  IF NOT FOUND OR u.active IS DISTINCT FROM TRUE OR
     u.password IS DISTINCT FROM p_password THEN
    RAISE EXCEPTION 'Invalid credentials';
  END IF;
  tok:=encode(gen_random_bytes(32),'hex');
  expiry:=now() + CASE WHEN coalesce(p_remember,false) THEN interval '30 days' ELSE interval '12 hours' END;
  INSERT INTO public.spgs_login_sessions_v1131(token_hash,username,password_fingerprint,expires_at)
  VALUES (encode(digest(tok,'sha256'),'hex'), u.username,
          encode(digest(u.password,'sha256'),'hex'),expiry);
  RETURN jsonb_build_object('token',tok,'expires_at',expiry);
END $$;

CREATE OR REPLACE FUNCTION public.spgs_validate_session_v1131(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog AS $$
DECLARE v record;
BEGIN
 IF p_token IS NULL OR length(p_token)<>64 OR p_token !~ '^[0-9a-f]+$' THEN RETURN NULL; END IF;
 SELECT s.username, s.expires_at INTO v
 FROM public.spgs_login_sessions_v1131 s
 JOIN public.spgs_users u ON u.username=s.username
 WHERE s.token_hash=encode(digest(p_token,'sha256'),'hex')
 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active IS TRUE
 AND s.password_fingerprint=encode(digest(u.password,'sha256'),'hex')
 LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('username',v.username,'expires_at',v.expires_at);
END $$;

CREATE OR REPLACE FUNCTION public.spgs_revoke_session_v1131(p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_catalog AS $$
BEGIN
 IF p_token IS NULL OR length(p_token)<>64 OR p_token !~ '^[0-9a-f]+$' THEN RETURN false; END IF;
 UPDATE public.spgs_login_sessions_v1131 SET revoked_at=now()
 WHERE token_hash=encode(digest(p_token,'sha256'),'hex') AND revoked_at IS NULL;
 RETURN FOUND;
END $$;

-- Returns only courier tracking fields needed for fulfilment, not private notes or document contents.
-- Read is gated by a valid SPGS session token. Ordexa dispatch records are not modified.
-- JSON extraction tolerates common note schemas; verify actual mapping with a real dispatch.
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
REVOKE ALL ON FUNCTION public.spgs_issue_session_v1131(text,text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.spgs_validate_session_v1131(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.spgs_revoke_session_v1131(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.spgs_ordexa_tracking_v1131(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.spgs_issue_session_v1131(text,text,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.spgs_validate_session_v1131(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.spgs_revoke_session_v1131(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.spgs_ordexa_tracking_v1131(text) TO anon,authenticated;

-- Verify session table exists and remove expired sessions periodically with an admin job:
-- DELETE FROM public.spgs_login_sessions_v1131 WHERE expires_at < now() - interval '7 days';
