-- ==============================================================================
-- Migration: Atomic transactional account deletion RPC (V09)
-- File: supabase/migrations/20261212_atomic_account_deletion.sql
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.delete_account_atomic(
  p_company_ids uuid[] DEFAULT '{}',
  p_user_ids uuid[] DEFAULT '{}',
  p_emails text[] DEFAULT '{}'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_company_ids uuid[] := COALESCE(p_company_ids, '{}');
  v_user_ids uuid[] := COALESCE(p_user_ids, '{}');
  v_clean_emails text[];
  v_wtb_ids uuid[] := '{}';
  v_product_ids uuid[] := '{}';
  v_has_inq_buyer_company_id boolean;
  v_has_wtb_buyer_company_id boolean;
  v_deleted_companies integer := 0;
  v_deleted_products integer := 0;
  v_deleted_wtbs integer := 0;
  v_deleted_inquiries integer := 0;
  v_deleted_quotations integer := 0;
  v_deleted_queue integer := 0;
BEGIN
  -- Normalize emails
  SELECT COALESCE(array_agg(DISTINCT lower(trim(e))), '{}')
  INTO v_clean_emails
  FROM unnest(COALESCE(p_emails, '{}')) AS e
  WHERE e IS NOT NULL AND trim(e) <> '';

  -- Expand company IDs and user IDs from matching companies
  SELECT
    COALESCE(array_agg(DISTINCT c.id), '{}'),
    COALESCE(array_agg(DISTINCT c.user_id) FILTER (WHERE c.user_id IS NOT NULL), '{}')
  INTO v_company_ids, v_user_ids
  FROM (
    SELECT id, user_id
    FROM public.companies
    WHERE id = ANY(v_company_ids)
       OR user_id = ANY(v_user_ids)
    UNION ALL
    SELECT unnest(v_company_ids) AS id, unnest(v_user_ids) AS user_id
  ) AS c
  WHERE c.id IS NOT NULL OR c.user_id IS NOT NULL;

  -- Guard: Never delete admin accounts
  IF EXISTS (
    SELECT 1
    FROM public.companies
    WHERE (id = ANY(v_company_ids) OR user_id = ANY(v_user_ids))
      AND (role = 'admin' OR lower(trim(contact_email)) = 'admin@b2blink.eu')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_DELETE';
  END IF;

  -- Check optional foreign-key columns dynamically
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_inquiries' AND column_name = 'buyer_company_id'
  ) INTO v_has_inq_buyer_company_id;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'wtb_requests' AND column_name = 'buyer_company_id'
  ) INTO v_has_wtb_buyer_company_id;

  -- Collect all product IDs owned by target companies
  SELECT COALESCE(array_agg(id), '{}')
  INTO v_product_ids
  FROM public.products
  WHERE company_id = ANY(v_company_ids);

  -- Collect all WTB request IDs owned by target users, emails, or companies
  IF v_has_wtb_buyer_company_id THEN
    SELECT COALESCE(array_agg(id), '{}')
    INTO v_wtb_ids
    FROM public.wtb_requests
    WHERE buyer_user_id = ANY(v_user_ids)
       OR lower(trim(buyer_email)) = ANY(v_clean_emails)
       OR buyer_company_id = ANY(v_company_ids);
  ELSE
    SELECT COALESCE(array_agg(id), '{}')
    INTO v_wtb_ids
    FROM public.wtb_requests
    WHERE buyer_user_id = ANY(v_user_ids)
       OR lower(trim(buyer_email)) = ANY(v_clean_emails);
  END IF;

  -- 1. Delete WTB notification queue entries
  DELETE FROM public.wtb_notifications_queue
  WHERE seller_company_id = ANY(v_company_ids)
     OR wtb_request_id = ANY(v_wtb_ids);
  GET DIAGNOSTICS v_deleted_queue = ROW_COUNT;

  -- 2. Delete quotations (both submitted by seller and targeting user's WTBs)
  DELETE FROM public.quotations
  WHERE seller_company_id = ANY(v_company_ids)
     OR wtb_request_id = ANY(v_wtb_ids);
  GET DIAGNOSTICS v_deleted_quotations = ROW_COUNT;

  -- 3. Delete product inquiries (seller, buyer company, buyer email, or referencing deleted products)
  IF v_has_inq_buyer_company_id THEN
    DELETE FROM public.product_inquiries
    WHERE seller_company_id = ANY(v_company_ids)
       OR buyer_company_id = ANY(v_company_ids)
       OR product_id = ANY(v_product_ids)
       OR lower(trim(buyer_email)) = ANY(v_clean_emails);
  ELSE
    DELETE FROM public.product_inquiries
    WHERE seller_company_id = ANY(v_company_ids)
       OR product_id = ANY(v_product_ids)
       OR lower(trim(buyer_email)) = ANY(v_clean_emails);
  END IF;
  GET DIAGNOSTICS v_deleted_inquiries = ROW_COUNT;

  -- 4. Delete products
  DELETE FROM public.products
  WHERE id = ANY(v_product_ids);
  GET DIAGNOSTICS v_deleted_products = ROW_COUNT;

  -- 5. Delete WTB requests
  DELETE FROM public.wtb_requests
  WHERE id = ANY(v_wtb_ids);
  GET DIAGNOSTICS v_deleted_wtbs = ROW_COUNT;

  -- 6. Delete companies (payments ON DELETE SET NULL and subscriptions ON DELETE CASCADE apply automatically)
  DELETE FROM public.companies
  WHERE id = ANY(v_company_ids)
     OR user_id = ANY(v_user_ids);
  GET DIAGNOSTICS v_deleted_companies = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_companies', v_deleted_companies,
    'deleted_products', v_deleted_products,
    'deleted_wtb_requests', v_deleted_wtbs,
    'deleted_inquiries', v_deleted_inquiries,
    'deleted_quotations', v_deleted_quotations,
    'deleted_notifications', v_deleted_queue
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_account_atomic(uuid[], uuid[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_atomic(uuid[], uuid[], text[]) TO service_role;
