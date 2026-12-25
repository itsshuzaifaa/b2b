import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchAllRows } from '@/lib/supabase/paginate';
import { requireUser, requireApprovedUser, requireAdmin } from '@/lib/auth/guards';
import type { Product } from '@/types/database';
import { processMatchesForNewProduct } from '@/lib/matching/match-service';
import { checkCombinedListingQuota } from '@/lib/listings/quota';
import { enforceRateLimit } from '@/lib/rate-limit';
import { quotePostgrestValue } from '@/lib/supabase/filter-utils';

/**
 * GET /api/products
 * Public endpoint for retrieving wholesale products.
 * SECURITY: Restricted to whitelisted public fields only.
 * Private fields (contact_phone, vat_number, company_number, kyc documents) are never exposed.
 */
export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams;
    const productId = searchParams.get('id');
    const companyId = searchParams.get('companyId');
    const categorySlug = searchParams.get('category')?.trim();
    const statusFilter = searchParams.get('status')?.trim().toLowerCase();
    const countOnly = searchParams.get('countOnly') === 'true';
    const rawQuery = searchParams.get('q')?.trim() || '';

    const admin = createAdminClient();

    const showAll = searchParams.get('all') === 'true' || searchParams.get('admin') === 'true';

    let canViewNonPublic = false;
    if (showAll) {
      const adminAuth = await requireAdmin('listings.view');
      if (adminAuth.errorResponse) return adminAuth.errorResponse;
      canViewNonPublic = true;
    } else if (companyId && statusFilter !== 'active') {
      const auth = await requireUser();
      canViewNonPublic = !auth.errorResponse && auth.company?.id === companyId;
    }

    let resolvedFilterCategoryId: string | null = null;
    if (categorySlug && categorySlug.toLowerCase() !== 'all' && categorySlug.toLowerCase() !== 'all categories') {
      const categories = await getCategoriesCached(admin);
      const normCat = categorySlug.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const matched = categories.find(
        (c: { id: string; slug: string }) =>
          c.slug?.toLowerCase() === categorySlug.toLowerCase() ||
          c.slug?.toLowerCase() === normCat ||
          c.id === categorySlug
      );
      if (matched?.id) {
        resolvedFilterCategoryId = matched.id;
      }
    }

function normalizeProductStatus(raw?: string | null): 'active' | 'draft' | 'out_of_stock' | 'archived' | 'suspended' | null {
  const s = (raw || '').toLowerCase().trim();
  if (!s) return null;
  if (s === 'active' || s === 'hot') return 'active';
  if (s === 'draft') return 'draft';
  if (s === 'out_of_stock' || s === 'sold_out') return 'out_of_stock';
  if (s === 'suspended') return 'suspended';
  if (s === 'archived' || s === 'inactive' || s === 'unpublished') return 'archived';
  return null;
}

    const applyCommonFilters = (q: any) => {
      let next = q.neq('id', '00000000-0000-4000-a000-000000000001');
      if (productId) {
        next = next.eq('id', productId);
      }
      if (companyId) {
        next = next.eq('company_id', companyId);
      }
      const normalizedStatusFilter = normalizeProductStatus(statusFilter);
      if (!canViewNonPublic) {
        next = next.eq('status', 'active');
      }
      if (normalizedStatusFilter && (canViewNonPublic || normalizedStatusFilter !== 'active')) {
        next = next.eq('status', normalizedStatusFilter);
      }
      if (resolvedFilterCategoryId) {
        next = next.eq('category_id', resolvedFilterCategoryId);
      }
      if (rawQuery) {
        const pattern = quotePostgrestValue(`%${rawQuery}%`);
        next = next.or(`title.ilike.${pattern},barcode_or_sku.ilike.${pattern},description.ilike.${pattern}`);
      }
      return next;
    };

    if (countOnly) {
      const countQuery = applyCommonFilters(
        admin.from('products').select('id', { count: 'exact', head: true })
      );
      const { count, error: countErr } = await countQuery;
      if (countErr) {
        console.error('[GET PRODUCTS COUNT ERROR]', countErr.message);
        return NextResponse.json({ success: false, error: 'Failed to count products' }, { status: 500 });
      }
      return NextResponse.json({
        success: true,
        totalCount: count ?? 0,
        products: [],
      });
    }

    const pageParam = searchParams.get('page');
    const limitParam = searchParams.get('limit');
    const hasPagination = Boolean(pageParam || limitParam);
    const parsedLimit = limitParam
      ? Math.min(Math.max(1, parseInt(limitParam, 10) || 20), 100)
      : pageParam
      ? 20
      : 0;
    const parsedPage = pageParam ? Math.max(1, parseInt(pageParam, 10) || 1) : 1;

    let rows: any[] = [];
    let totalCount: number | null = null;

    if (hasPagination && parsedLimit > 0) {
      const from = (parsedPage - 1) * parsedLimit;
      const to = from + parsedLimit - 1;
      const dbQuery = applyCommonFilters(
        admin
          .from('products')
          .select(
            `
            *,
            company:companies(id, company_name, tier, niches, created_at),
            category:categories(id, name, slug)
          `,
            { count: 'exact' }
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
      );
      const { data, count, error } = await dbQuery.range(from, to);
      if (error) {
        console.error('[GET PRODUCTS ERROR]', error.message);
        return NextResponse.json({ success: false, error: 'Failed to fetch products' }, { status: 500 });
      }
      rows = data || [];
      totalCount = count ?? rows.length;
    } else {
      rows = await fetchAllRows<any>((from, to) => {
        const pageQ = applyCommonFilters(
          admin
            .from('products')
            .select(`
              *,
              company:companies(id, company_name, tier, niches, created_at),
              category:categories(id, name, slug)
            `)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
        );
        return pageQ.range(from, to);
      });
      totalCount = rows.length;
    }

    const products: Product[] = (rows || []).map((row: any) => ({
      id: row.id,
      company_id: row.company_id,
      category_id: row.category_id,
      category_slug: row.category?.slug || 'electronics',
      title: row.title,
      description: row.description || '',
      barcode_or_sku: row.barcode_or_sku || null,
      unit_price: Number(row.unit_price) || 0,
      quantity_available: Number(row.quantity_available) || 0,
      moq: Number(row.moq) || 1,
      status: (row.status || 'active') as any,
      is_hot: Boolean(row.is_hot),
      images: row.image_urls && row.image_urls.length > 0 ? row.image_urls : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800'],
      created_at: row.created_at,
      updated_at: row.updated_at,
      company: row.company
        ? {
            id: row.company.id,
            name: row.company.company_name || 'Verified Supplier',
            role: 'seller' as const,
            membership_tier: row.company.tier || 'bronze',
            categories: row.company.niches || [],
            created_at: row.company.created_at,
          }
        : undefined,
    }));

    return NextResponse.json({
      success: true,
      product: products[0] || null,
      products,
      totalCount: totalCount ?? products.length,
      page: parsedPage,
      limit: parsedLimit || products.length,
      totalPages: parsedLimit > 0 ? Math.max(1, Math.ceil((totalCount ?? products.length) / parsedLimit)) : 1,
    });
  } catch (err) {
    console.error('[GET PRODUCTS EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

let cachedCategories: { data: { id: string; slug: string }[]; expiresAt: number } | null = null;
async function getCategoriesCached(admin: any) {
  const now = Date.now();
  if (cachedCategories && cachedCategories.expiresAt > now) {
    return cachedCategories.data;
  }
  const { data: dbCategories } = await admin.from('categories').select('id, slug');
  if (dbCategories && dbCategories.length > 0) {
    cachedCategories = { data: dbCategories, expiresAt: now + 5 * 60 * 1000 };
    return dbCategories;
  }
  return cachedCategories?.data || [];
}

/**
 * POST /api/products
 * Creates or updates a product.
 * SECURITY:
 * 1. Requires authenticated user session via requireApprovedUser().
 * 2. Non-admins can only create/update products for their own verified company.
 * 3. Admins can create/update products on behalf of any company.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rateLimitRes = await enforceRateLimit(req, 'products', auth.company?.id || auth.user.id);
  if (rateLimitRes) return rateLimitRes;

  if (!auth.isAdmin && !auth.company) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: No registered company found for your user account.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const admin = createAdminClient();

    const {
      id,
      title,
      description,
      barcodeOrSku,
      categorySlug,
      categoryId,
      unitPrice,
      quantityAvailable,
      moq,
      isHot,
      status = 'active',
      images = [],
    } = body;

    if (!title?.trim()) {
      return NextResponse.json({ success: false, error: 'Product title is required' }, { status: 400 });
    }

    // Determine target company:
    // If admin: can use body.companyId or fallback to auth.company?.id (requires listings.moderate when targeting another company)
    // If non-admin: MUST use auth.company!.id (ignore any companyId passed from client)
    if (auth.isAdmin && body.companyId && body.companyId !== auth.company?.id) {
      const modAuth = await requireAdmin('listings.moderate');
      if (modAuth.errorResponse) return modAuth.errorResponse;
    }
    const effectiveCompanyId = auth.isAdmin
      ? (body.companyId || auth.company?.id)
      : auth.company!.id;

    if (!effectiveCompanyId) {
      return NextResponse.json({ success: false, error: 'Seller company ID is required' }, { status: 400 });
    }

    // Resolve category id
    let resolvedCategoryId = categoryId;
    if (!resolvedCategoryId && categorySlug) {
      const dbCategories = await getCategoriesCached(admin);
      const match = dbCategories?.find(
        (c: any) => c.slug === categorySlug || categorySlug.includes(c.slug) || c.slug.includes(categorySlug)
      );
      if (match) resolvedCategoryId = match.id;
    }
    if (!resolvedCategoryId) {
      const { data: firstCat } = await admin.from('categories').select('id').limit(1).single();
      resolvedCategoryId = firstCat?.id;
    }

    const rowCondition = (body.condition || '').trim();
    let descBase = description?.trim() || null;
    if (rowCondition && (!descBase || !descBase.toLowerCase().includes('condition:'))) {
      descBase = descBase ? `${descBase} | Condition: ${rowCondition}` : `Condition: ${rowCondition}`;
    }

    let safeBarcode =
      barcodeOrSku?.trim() && barcodeOrSku.trim().toLowerCase() !== 'n/a'
        ? barcodeOrSku.trim()
        : `SKU-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    if (!id && safeBarcode) {
      // Check if this seller already has a product with this exact barcode_or_sku
      const { data: existing } = await admin
        .from('products')
        .select('id, barcode_or_sku')
        .eq('company_id', effectiveCompanyId)
        .eq('barcode_or_sku', safeBarcode)
        .maybeSingle();

      if (existing) {
        const conditionTag = rowCondition ? rowCondition.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        safeBarcode = `${safeBarcode}-${conditionTag || Date.now().toString().slice(-4)}`;
      }
    }

    const payload: any = {
      company_id: effectiveCompanyId,
      category_id: resolvedCategoryId,
      title: title.trim(),
      description: descBase,
      barcode_or_sku: safeBarcode,
      unit_price: Number(unitPrice) || 0,
      quantity_available: Number(quantityAvailable) || 0,
      moq: Number(moq) || 1,
      is_hot: Boolean(isHot),
      status,
      image_urls: Array.isArray(images) && images.length > 0 ? images : ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800'],
      updated_at: new Date().toISOString(),
    };

    if (id) {
      // 1. Updating existing product -> Verify ownership
      const { data: existingProduct, error: fetchErr } = await admin
        .from('products')
        .select('id, company_id, status')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr || !existingProduct) {
        return NextResponse.json({ success: false, error: 'Product listing not found.' }, { status: 404 });
      }

      // Non-admin can only update products owned by their own company
      if (existingProduct.company_id !== auth.company?.id) {
        if (!auth.isAdmin) {
          return NextResponse.json(
            { success: false, error: 'Forbidden: You cannot modify products belonging to another company.' },
            { status: 403 }
          );
        }
        const modAuth = await requireAdmin('listings.moderate');
        if (modAuth.errorResponse) return modAuth.errorResponse;
      }

      if (existingProduct.status === 'suspended' || status === 'suspended') {
        return NextResponse.json({ error: 'Suspended listings require administrator review.' }, { status: 403 });
      }
      if (!auth.isAdmin && status === 'active' && existingProduct.status !== 'active') {
        const quota = await checkCombinedListingQuota(admin, {
          companyId: effectiveCompanyId, userId: auth.user.id,
          email: auth.company?.contact_email || auth.user.email, tier: auth.company?.tier || 'bronze',
        });
        if (!quota.allowed) return NextResponse.json({ success: false, error: quota.errorMessage }, { status: 403 });
      }
      payload.company_id = existingProduct.company_id;
      if (!body.images) Reflect.deleteProperty(payload, 'image_urls');

      const { data, error } = await admin
        .from('products')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single();

      if (error) throw error;

      // Trigger automatic matching with open WTB requests
      try {
        void processMatchesForNewProduct({
          id: data.id,
          company_id: payload.company_id,
          title: payload.title,
          brand: body.brand || null,
          barcode_or_sku: payload.barcode_or_sku,
          unit_price: payload.unit_price,
          quantity_available: payload.quantity_available,
          condition: body.condition || 'New',
          description: payload.description,
        });
      } catch (matchErr) {
        console.warn('[MATCH NOTIFICATION NOTICE]', matchErr);
      }

      return NextResponse.json({ success: true, product: data });
    } else {
      if (status === 'suspended') return NextResponse.json({ error: 'Invalid initial status.' }, { status: 400 });
      // 2. Creating new product -> Enforce combined active listing quota for non-admins
      if (!auth.isAdmin) {
        const quota = await checkCombinedListingQuota(admin, {
          companyId: effectiveCompanyId,
          userId: auth.user?.id,
          email: auth.company?.contact_email || auth.user?.email,
          tier: auth.company?.tier || auth.company?.membership_tier || 'bronze',
        });
        if (!quota.allowed) {
          return NextResponse.json(
            {
              success: false,
              code: 'LISTING_LIMIT_EXCEEDED',
              error: quota.errorMessage,
            },
            { status: 403 }
          );
        }
      }

      payload.created_at = new Date().toISOString();
      const { data, error } = await admin
        .from('products')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      // Trigger automatic matching with open WTB requests
      try {
        void processMatchesForNewProduct({
          id: data.id,
          company_id: payload.company_id,
          title: payload.title,
          brand: body.brand || null,
          barcode_or_sku: payload.barcode_or_sku,
          unit_price: payload.unit_price,
          quantity_available: payload.quantity_available,
          condition: body.condition || 'New',
          description: payload.description,
        });
      } catch (matchErr) {
        console.warn('[MATCH NOTIFICATION NOTICE]', matchErr);
      }

      return NextResponse.json({ success: true, product: data });
    }
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P0001' &&
        'message' in err && /^Product listing limit reached/i.test(String(err.message))) {
      return NextResponse.json({
        success: false, code: 'LISTING_LIMIT_EXCEEDED', error: String(err.message),
      }, { status: 403 });
    }
    console.error('[POST PRODUCT EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to save product' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/products
 * Updates status of products.
 * SECURITY:
 * 1. Requires authenticated user session via requireApprovedUser().
 * 2. Non-admins can only update products belonging to their own company.
 */
export async function PATCH(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rateLimitRes = await enforceRateLimit(req, 'products', auth.company?.id || auth.user.id);
  if (rateLimitRes) return rateLimitRes;

  if (!auth.isAdmin && !auth.company) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: No registered company found for your user account.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const { ids, id, status: rawStatus = 'archived' } = body || {};
    const rawStatusLower = String(rawStatus || 'archived').toLowerCase().trim();
    const status =
      rawStatusLower === 'suspended' ? 'suspended' :
      rawStatusLower === 'active' || rawStatusLower === 'hot'
        ? 'active'
        : rawStatusLower === 'draft'
        ? 'draft'
        : rawStatusLower === 'out_of_stock' || rawStatusLower === 'sold_out'
        ? 'out_of_stock'
        : 'archived';

    let targetIds: string[] = [];
    if (Array.isArray(ids)) {
      targetIds = ids.map((s: any) => String(s).trim()).filter(Boolean);
    } else if (id) {
      targetIds = [String(id).trim()];
    }

    if (!targetIds.length) {
      return NextResponse.json({ success: false, error: 'Product ID or IDs required' }, { status: 400 });
    }

    const admin = createAdminClient();

    // Verify ownership (non-admin) or listings.moderate permission (admin moderating other companies)
    const { data: targetProducts, error: checkErr } = await admin
      .from('products')
      .select('id, company_id, status')
      .in('id', targetIds);

    if (checkErr) throw checkErr;

    const hasOtherCompanyProduct = (targetProducts || []).some(
      (p) => p.company_id !== auth.company?.id
    );

    if (!auth.isAdmin) {
      if (hasOtherCompanyProduct || (targetProducts || []).length !== targetIds.length) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You cannot modify products belonging to another company.' },
          { status: 403 }
        );
      }
    } else if (hasOtherCompanyProduct || !auth.company) {
      const modAuth = await requireAdmin('listings.moderate');
      if (modAuth.errorResponse) return modAuth.errorResponse;
    }

    if (status === 'suspended' || targetProducts?.some(row => row.status === 'suspended')) {
      const moderator = await requireAdmin('listings.moderate');
      if (moderator.errorResponse) return moderator.errorResponse;
    }
    const updatePayload: any = {
      status,
      updated_at: new Date().toISOString(),
    };
    if (status === 'active') {
      const additions = (targetProducts || []).filter(row => row.status !== 'active').length;
      if (!auth.isAdmin && additions) {
        const quota = await checkCombinedListingQuota(admin, {
          companyId: auth.company!.id, userId: auth.user.id,
          email: auth.company?.contact_email || auth.user.email, tier: auth.company?.tier || 'bronze',
        });
        if (!quota.allowed || quota.combinedCount + additions > quota.limit) {
          return NextResponse.json({ success: false, error: quota.errorMessage || 'Active listing limit exceeded.' }, { status: 403 });
        }
      }
      // Republished: reset active timer
      updatePayload.created_at = new Date().toISOString();
    }

    let updateQuery = admin.from('products').update(updatePayload).in('id', targetIds);
    if (!auth.isAdmin) {
      updateQuery = updateQuery.eq('company_id', auth.company!.id);
    }

    const { data: changed, error } = await updateQuery.select('id');
    if (error) throw error;

    return NextResponse.json({ success: true, count: changed?.length ?? 0 });
  } catch (err) {
    console.error('[PATCH PRODUCTS EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update products' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/products
 * Updates an existing product.
 * SECURITY:
 * Requires verified, approved user session via requireApprovedUser().
 */
export async function PUT(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;
  return POST(req);
}

/**
 * DELETE /api/products
 * Deletes products by ID(s) or company ID.
 * SECURITY:
 * 1. Requires authenticated user session via requireApprovedUser().
 * 2. Non-admins can only delete products belonging to their own company.
 * 3. Bypassing company_id via query or payload is blocked.
 */
export async function DELETE(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rateLimitRes = await enforceRateLimit(req, 'products', auth.company?.id || auth.user.id);
  if (rateLimitRes) return rateLimitRes;

  if (!auth.isAdmin && !auth.company) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: No registered company found for your user account.' },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const idsParam = searchParams.get('ids');
    const companyIdParam = searchParams.get('companyId');

    let body: any = null;
    try {
      body = await req.json();
    } catch {}

    const admin = createAdminClient();

    // 1. Bulk delete by company ID
    const targetCompanyId = companyIdParam || body?.companyId;
    if (targetCompanyId) {
      // Non-admins can NEVER target another company's products
      if (!auth.isAdmin && targetCompanyId !== auth.company!.id) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You cannot delete products belonging to another company.' },
          { status: 403 }
        );
      }
      if (auth.isAdmin && targetCompanyId !== auth.company?.id) {
        const modAuth = await requireAdmin('listings.moderate');
        if (modAuth.errorResponse) return modAuth.errorResponse;
      }

      const effectiveCompId = auth.isAdmin ? targetCompanyId : auth.company!.id;
      const { error, count } = await admin
        .from('products')
        .delete()
        .eq('company_id', effectiveCompId);

      if (error) throw error;
      return NextResponse.json({ success: true, count });
    }

    // 2. Delete by specific product ID(s)
    let idsToDelete: string[] = [];
    if (idsParam) {
      idsToDelete = idsParam.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (id) {
      idsToDelete = [id.trim()];
    } else if (Array.isArray(body?.ids)) {
      idsToDelete = body.ids.map((s: any) => String(s).trim()).filter(Boolean);
    } else if (body?.id) {
      idsToDelete = [String(body.id).trim()];
    }

    if (!idsToDelete.length) {
      return NextResponse.json({ success: false, error: 'Product ID or IDs required' }, { status: 400 });
    }

    // Verify ownership (non-admin) or listings.moderate permission (admin moderating other companies)
    const { data: targetProducts, error: fetchErr } = await admin
      .from('products')
      .select('id, company_id')
      .in('id', idsToDelete);

    if (fetchErr) throw fetchErr;

    const hasOtherCompanyProduct = (targetProducts || []).some(
      (p) => p.company_id !== auth.company?.id
    );

    if (!auth.isAdmin) {
      if (hasOtherCompanyProduct || (targetProducts || []).length === 0) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You cannot delete products belonging to another company.' },
          { status: 403 }
        );
      }
    } else if (hasOtherCompanyProduct || !auth.company) {
      const modAuth = await requireAdmin('listings.moderate');
      if (modAuth.errorResponse) return modAuth.errorResponse;
    }

    let deleteQuery = admin.from('products').delete().in('id', idsToDelete);
    if (!auth.isAdmin) {
      deleteQuery = deleteQuery.eq('company_id', auth.company!.id);
    }

    const { error, count } = await deleteQuery;
    if (error) throw error;

    return NextResponse.json({ success: true, count: count ?? idsToDelete.length });
  } catch (err) {
    console.error('[DELETE PRODUCT EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete product' },
      { status: 500 }
    );
  }
}
