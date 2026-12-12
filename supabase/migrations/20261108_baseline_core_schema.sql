-- ==============================================================================
-- Migration: Baseline Core Schema for B2B LINK (V20)
-- File: supabase/migrations/20261108_baseline_core_schema.sql
--
-- Purpose:
--   Version-controls the 8 core platform tables that predated incremental
--   migrations (`20261109` onward): companies, categories, products,
--   wtb_requests, product_inquiries, quotations, wtb_notifications_queue, admins.
--
-- Safety:
--   - Uses CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS so it is safe
--     and non-destructive on databases where these tables already exist.
--   - Columns added by later migrations (`rejection_reason` in 20261109,
--     `address`/`country` in 20261119, staff fields in 20261127) remain in
--     their respective migrations to preserve clean forward history.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. companies
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  company_name text NOT NULL,
  company_number text,
  vat_number text,
  contact_name text,
  contact_email text NOT NULL,
  phone text,
  role text NOT NULL DEFAULT 'buyer' CHECK (role IN ('admin', 'seller', 'buyer')),
  tier text NOT NULL DEFAULT 'bronze' CHECK (tier IN ('bronze', 'silver', 'gold')),
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  niches text[] NOT NULL DEFAULT '{}'::text[],
  website text,
  unlocks_used integer NOT NULL DEFAULT 0 CHECK (unlocks_used >= 0),
  last_login_at timestamptz,
  last_active_at timestamptz,
  last_inactivity_reminder_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'companies' AND policyname = 'Public can read approved companies'
  ) THEN
    CREATE POLICY "Public can read approved companies"
      ON public.companies FOR SELECT
      USING (approval_status = 'approved' OR auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'companies' AND policyname = 'Users can update own company profile'
  ) THEN
    CREATE POLICY "Users can update own company profile"
      ON public.companies FOR UPDATE
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. categories
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'categories' AND policyname = 'Public can read categories'
  ) THEN
    CREATE POLICY "Public can read categories"
      ON public.categories FOR SELECT
      USING (true);
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. products
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  barcode_or_sku text,
  unit_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  quantity_available integer NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  moq integer NOT NULL DEFAULT 1 CHECK (moq >= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'sold_out', 'draft', 'unpublished')),
  is_hot boolean NOT NULL DEFAULT false,
  image_urls text[] NOT NULL DEFAULT '{}'::text[],
  activated_at timestamptz,
  expires_at timestamptz,
  unpublished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_products_company_barcode UNIQUE (company_id, barcode_or_sku)
);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'products' AND policyname = 'Public can read active products'
  ) THEN
    CREATE POLICY "Public can read active products"
      ON public.products FOR SELECT
      USING (
        status = 'active'
        OR company_id IN (SELECT id FROM public.companies WHERE user_id = auth.uid())
      );
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. wtb_requests
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wtb_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  buyer_company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  buyer_name text NOT NULL,
  buyer_email text NOT NULL,
  buyer_phone text,
  buyer_company text,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  barcode_or_sku text,
  target_quantity integer NOT NULL DEFAULT 1 CHECK (target_quantity >= 1),
  target_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (target_price >= 0),
  delivery_deadline text,
  notes text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'closed', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.wtb_requests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'wtb_requests' AND policyname = 'Public can read open WTB requests'
  ) THEN
    CREATE POLICY "Public can read open WTB requests"
      ON public.wtb_requests FOR SELECT
      USING (status = 'open' OR buyer_user_id = auth.uid());
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 5. product_inquiries
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  seller_company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  buyer_company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  buyer_name text NOT NULL,
  buyer_email text NOT NULL,
  buyer_phone text,
  buyer_company text,
  requested_quantity integer NOT NULL DEFAULT 1 CHECK (requested_quantity >= 1),
  target_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (target_price >= 0),
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.product_inquiries ENABLE ROW LEVEL SECURITY;
-- Access is mediated via server-side API routes using service_role and session ownership checks.

-- ------------------------------------------------------------------------------
-- 6. quotations
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wtb_request_id uuid NOT NULL REFERENCES public.wtb_requests(id) ON DELETE CASCADE,
  seller_company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  offered_unit_price numeric(12, 2) NOT NULL CHECK (offered_unit_price >= 0),
  available_quantity integer NOT NULL CHECK (available_quantity >= 1),
  lead_time_days integer DEFAULT 3 CHECK (lead_time_days >= 0),
  notes text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('pending', 'submitted', 'accepted', 'rejected', 'expired', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 7. wtb_notifications_queue
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wtb_notifications_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wtb_request_id uuid NOT NULL REFERENCES public.wtb_requests(id) ON DELETE CASCADE,
  seller_company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (notification_type IN ('niche_alert', 'barcode_match')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  sent_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.wtb_notifications_queue ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 8. admins
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins FORCE ROW LEVEL SECURITY;
-- Strictly restricted to service_role; no public/authenticated direct policies.
