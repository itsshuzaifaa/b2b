-- ==============================================================================
-- Migration: Server-side contact unlock persistence & atomic quota RPC (V07)
-- File: supabase/migrations/20261212_create_contact_unlocks.sql
-- ==============================================================================

-- 1. Create contact_unlocks table
CREATE TABLE IF NOT EXISTS public.contact_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  unlocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_id text NOT NULL CHECK (char_length(trim(target_id)) > 0 AND char_length(target_id) <= 200),
  target_type text NOT NULL CHECK (target_type IN ('match', 'inquiry', 'product', 'wtb', 'lead')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_contact_unlocks_company_type_target UNIQUE (company_id, target_type, target_id)
);

-- 2. Performance indexes
CREATE INDEX IF NOT EXISTS idx_contact_unlocks_company_created
  ON public.contact_unlocks (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contact_unlocks_target_id
  ON public.contact_unlocks (target_id);

-- 3. Enable and Force Row Level Security (RLS)
-- Following the project's payments table convention (20261110_create_payments.sql):
-- public, anon, and authenticated roles have ZERO direct table access.
-- All reads and mutations execute strictly through /api/unlocks via service_role.
ALTER TABLE public.contact_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_unlocks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can read own company contact unlocks" ON public.contact_unlocks;

-- 4. Atomic quota-enforcing unlock RPC
CREATE OR REPLACE FUNCTION public.unlock_contact_atomic(
  p_company_id uuid,
  p_user_id uuid,
  p_target_id text,
  p_target_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_target text := trim(COALESCE(p_target_id, ''));
  v_tier text;
  v_owner_user_id uuid;
  v_limit integer;
  v_used integer := 0;
  v_already_unlocked boolean := false;
  v_remaining integer;
BEGIN
  IF p_company_id IS NULL OR p_user_id IS NULL OR v_clean_target = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INPUT',
      'error', 'Company ID, user ID, and target ID are required.'
    );
  END IF;

  IF p_target_type NOT IN ('match', 'inquiry', 'product', 'wtb', 'lead') THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_TARGET_TYPE',
      'error', 'Invalid target type.'
    );
  END IF;

  -- Lock the company row FOR UPDATE to serialize concurrent unlock attempts for this company
  SELECT lower(COALESCE(NULLIF(trim(tier::text), ''), 'bronze')), user_id
  INTO v_tier, v_owner_user_id
  FROM public.companies
  WHERE id = p_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'COMPANY_NOT_FOUND',
      'error', 'Company record not found.'
    );
  END IF;

  -- Defense in depth: verify caller user owns this company record
  IF v_owner_user_id IS DISTINCT FROM p_user_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHORIZED_COMPANY',
      'error', 'User is not authorized for this company.'
    );
  END IF;

  -- Resolve authoritative quota from server-side company tier (-1 = unlimited)
  -- Explicit handling: do not silently downgrade unexpected tier values to bronze.
  IF v_tier = 'gold' THEN
    v_limit := -1;
  ELSIF v_tier = 'silver' THEN
    v_limit := 20;
  ELSIF v_tier = 'bronze' THEN
    v_limit := 2;
  ELSE
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_TIER',
      'error', 'Invalid company membership tier configuration.'
    );
  END IF;

  -- Check if (company_id, target_type, target_id) is already unlocked
  SELECT EXISTS (
    SELECT 1
    FROM public.contact_unlocks
    WHERE company_id = p_company_id
      AND target_type = p_target_type
      AND target_id = v_clean_target
  ) INTO v_already_unlocked;

  SELECT count(*)::integer
  INTO v_used
  FROM public.contact_unlocks
  WHERE company_id = p_company_id;

  IF v_already_unlocked THEN
    v_remaining := CASE WHEN v_limit < 0 THEN -1 ELSE GREATEST(0, v_limit - v_used) END;
    RETURN jsonb_build_object(
      'success', true,
      'already_unlocked', true,
      'tier', v_tier,
      'used', v_used,
      'limit', v_limit,
      'remaining', v_remaining
    );
  END IF;

  -- Enforce quota before inserting
  IF v_limit >= 0 AND v_used >= v_limit THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'QUOTA_EXHAUSTED',
      'tier', v_tier,
      'used', v_used,
      'limit', v_limit,
      'remaining', 0,
      'error', format('You have reached your limit of %s contact unlocks on the %s plan. Please upgrade to unlock more.', v_limit, upper(v_tier))
    );
  END IF;

  INSERT INTO public.contact_unlocks (company_id, unlocked_by, target_id, target_type)
  VALUES (p_company_id, p_user_id, v_clean_target, p_target_type)
  ON CONFLICT (company_id, target_type, target_id) DO NOTHING;

  SELECT count(*)::integer
  INTO v_used
  FROM public.contact_unlocks
  WHERE company_id = p_company_id;

  v_remaining := CASE WHEN v_limit < 0 THEN -1 ELSE GREATEST(0, v_limit - v_used) END;

  RETURN jsonb_build_object(
    'success', true,
    'already_unlocked', false,
    'tier', v_tier,
    'used', v_used,
    'limit', v_limit,
    'remaining', v_remaining
  );
END;
$$;

REVOKE ALL ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) TO service_role;
