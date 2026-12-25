import { NextRequest, NextResponse } from 'next/server';
import { reportServiceFailure } from '@/lib/monitoring/report-failure';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchAllRows } from '@/lib/supabase/paginate';
import { quotePostgrestValue } from '@/lib/supabase/filter-utils';
import { createMatchCandidateIndex } from '@/lib/matching/candidate-index';
import { requireApprovedUser, requireApprovedReadUser } from '@/lib/auth/guards';
import { enforceRateLimit } from '@/lib/rate-limit';
import {
  areItemsMatching,
  normalizeBarcode,
  type TradeMatch,
  processMatchesForNewProduct,
  processMatchesForNewWtb,
} from '@/lib/matching/match-service';

/**
 * GET /api/matches
 * Retrieves trade matches between active WTS products and open WTB requests.
 * 
 * SECURITY MANDATE:
 * 1. Requires authenticated and approved user session via requireApprovedUser().
 * 2. Never accepts company ID or email from query parameters for non-admins.
 * 3. Results are strictly filtered to only matches involving the caller's company.
 * 4. Admins can view all matches platform-wide.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApprovedReadUser();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const admin = createAdminClient();

    // Enforce session identity strictly
    const callerCompanyId = auth.company?.id;
    const callerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();

    // Optional query params
    const { searchParams } = new URL(req.url);
    const filterType = searchParams.get('type'); // 'exact_barcode' | 'title_keyword' | null
    const filterPair = searchParams.get('pair'); // pairKey filter

    const loadProducts = (companyIds?: string[]) => fetchAllRows<any>((from, to) => {
      let query =
        admin.from('products')
          .select('id, company_id, title, barcode_or_sku, unit_price, quantity_available, created_at, company:companies(company_name, contact_email, phone)')
          .eq('status', 'active');
      if (companyIds) query = query.in('company_id', companyIds);
      return query.order('id').range(from, to);
    }, 1000, 2);
    const loadWtbs = (ownOnly = false) => fetchAllRows<any>((from, to) => {
      let query = admin.from('wtb_requests')
        .select('id, buyer_user_id, buyer_name, buyer_email, buyer_phone, buyer_company, product_name, barcode_or_sku, target_price, target_quantity, created_at')
        .eq('status', 'open');
      if (ownOnly) {
        const filters = [`buyer_user_id.eq.${auth.user.id}`];
        if (callerEmail) filters.push(`buyer_email.ilike.${quotePostgrestValue(callerEmail)}`);
        query = query.or(filters.join(','));
      }
      return query.order('id').range(from, to);
    }, 1000, 2);

    const unlockPromise =
      !auth.isAdmin && callerCompanyId
        ? (admin.from('contact_unlocks') as any)
            .select('target_id')
            .eq('company_id', callerCompanyId)
            .then((res: any) => (res?.error ? [] : res?.data || []))
            .catch(() => [])
        : Promise.resolve([]);

    let products: any[];
    let wtbs: any[];
    if (auth.isAdmin) {
      [products, wtbs] = await Promise.all([loadProducts(), loadWtbs()]);
    } else {
      // Find the caller's inventory first. Only load the opposite marketplace
      // side when there is something belonging to the caller to match.
      const companyIds = new Set<string>(callerCompanyId ? [callerCompanyId] : []);
      if (callerEmail) {
        const { data, error } = await admin.from('companies').select('id, contact_email').ilike('contact_email', callerEmail);
        if (error) throw error;
        for (const row of data || []) {
          if (row.contact_email?.toLowerCase().trim() === callerEmail) companyIds.add(row.id);
        }
      }
      const [ownProducts, ownWtbs] = await Promise.all([
        companyIds.size ? loadProducts([...companyIds]) : Promise.resolve([]),
        loadWtbs(true),
      ]);
      [products, wtbs] = await Promise.all([
        ownWtbs.length ? loadProducts() : Promise.resolve(ownProducts),
        ownProducts.length ? loadWtbs() : Promise.resolve(ownWtbs),
      ]);
    }
    const unlockRows = await unlockPromise;

    const unlockedTargetIds = new Set<string>(
      Array.isArray(unlockRows) ? unlockRows.map((r: any) => String(r.target_id)) : []
    );

    if (!products.length || !wtbs.length) {
      return NextResponse.json({
        success: true,
        matches: [],
        totalCount: 0,
        distinctPairs: [],
        distinctPairCount: 0,
        exactBarcodeCount: 0,
        specMatchCount: 0,
      });
    }

    const matches: TradeMatch[] = [];
    const pairMap = new Map<string, {
      pairKey: string;
      buyerCompanyName: string;
      buyerEmail: string;
      sellerCompanyName: string;
      sellerEmail: string;
      sellerCompanyId: string;
      buyerCompanyId?: string | null;
      totalMatches: number;
      exactBarcodeMatches: number;
      specMatches: number;
    }>();

    let exactBarcodeCount = 0;
    let specMatchCount = 0;

    // Helper to check if a product/wtb belongs to the current caller
    const isProdCaller = (prod: any) => {
      const prodSellerEmail = (prod.company?.email || prod.company?.contact_email || '').toLowerCase();
      return Boolean(
        (callerCompanyId && prod.company_id === callerCompanyId) ||
        (callerEmail && prodSellerEmail === callerEmail)
      );
    };

    const isWtbCaller = (wtb: any) => {
      const wtbBuyerEmail = (wtb.buyer_email || '').toLowerCase();
      return Boolean(
        wtb.buyer_user_id === auth.user.id ||
        (callerCompanyId && wtb.buyer_company_id === callerCompanyId) ||
        (callerEmail && wtbBuyerEmail === callerEmail)
      );
    };

    const evalPair = (prod: any, wtb: any) => {
      const prodSellerEmail = (prod.company?.email || prod.company?.contact_email || '').toLowerCase();
      const sellerName = prod.company?.company_name || prod.company?.name || 'Verified Supplier';
      const wtbBuyerEmail = (wtb.buyer_email || '').toLowerCase();
      const buyerName = wtb.buyer_company || wtb.buyer_name || 'Verified Buyer';

      const isSelf =
        (wtb.buyer_user_id && prod.company_id === wtb.buyer_user_id) ||
        (wtb.buyer_company_id && prod.company_id === wtb.buyer_company_id) ||
        (prodSellerEmail && wtbBuyerEmail && prodSellerEmail === wtbBuyerEmail);

      if (isSelf) return;

      const evalResult = areItemsMatching(
        {
          title: prod.title,
          brand: prod.brand,
          barcode_or_sku: prod.barcode_or_sku,
          unit_price: Number(prod.unit_price),
        },
        {
          product_name: wtb.product_name,
          barcode_or_sku: wtb.barcode_or_sku,
          target_price: Number(wtb.target_price),
        }
      );

      if (evalResult.isMatch) {
        const buyerCompanyId = (!auth.isAdmin && isWtbCaller(wtb) ? callerCompanyId : null)
          || wtb.buyer_company_id || wtb.buyer_user_id;
        if (evalResult.matchType === 'exact_barcode') {
          exactBarcodeCount++;
        } else {
          specMatchCount++;
        }

        const pairKey = `${buyerName} <-> ${sellerName}`;
        const existingPair = pairMap.get(pairKey) || {
          pairKey,
          buyerCompanyName: buyerName,
          buyerEmail: auth.isAdmin ? wtb.buyer_email : '',
          sellerCompanyName: sellerName,
          sellerEmail: auth.isAdmin ? (prod.company?.email || prodSellerEmail) : '',
          sellerCompanyId: prod.company_id,
          buyerCompanyId,
          totalMatches: 0,
          exactBarcodeMatches: 0,
          specMatches: 0,
        };
        existingPair.totalMatches++;
        if (evalResult.matchType === 'exact_barcode') {
          existingPair.exactBarcodeMatches++;
        } else {
          existingPair.specMatches++;
        }
        pairMap.set(pairKey, existingPair);

        if (filterType && filterType !== 'all' && evalResult.matchType !== filterType) {
          return;
        }
        if (filterPair && pairKey !== filterPair) {
          return;
        }

        const matchId = `match-${prod.id.slice(0, 8)}-${wtb.id.slice(0, 8)}`;
        const isUnlocked =
          auth.isAdmin ||
          unlockedTargetIds.has(matchId) ||
          unlockedTargetIds.has(prod.id) ||
          unlockedTargetIds.has(wtb.id);

        matches.push({
          id: matchId,
          matchType: evalResult.matchType,
          triggerDirection: 'wts_created',
          confidence: evalResult.confidence,
          createdAt: prod.created_at || wtb.created_at || new Date().toISOString(),

          wtbId: wtb.id,
          wtbProductName: wtb.product_name,
          wtbBarcode: wtb.barcode_or_sku,
          wtbTargetPrice: Number(wtb.target_price) || 0,
          wtbTargetQuantity: Number(wtb.target_quantity) || 1,
          buyerCompanyId,
          buyerCompanyName: buyerName,
          buyerEmail: isUnlocked ? wtb.buyer_email : null,
          buyerPhone: isUnlocked ? wtb.buyer_phone : null,

          wtsProductId: prod.id,
          wtsTitle: prod.title,
          wtsBarcode: prod.barcode_or_sku,
          wtsUnitPrice: Number(prod.unit_price) || 0,
          wtsQuantityAvailable: Number(prod.quantity_available ?? 0),
          wtsCondition: prod.condition || 'New',
          wtsLocation: 'EU Central Depot',
          sellerCompanyId: prod.company_id,
          sellerCompanyName: sellerName,
          sellerEmail: isUnlocked ? (prod.company?.email || prod.company?.contact_email || null) : null,
          sellerPhone: isUnlocked ? (prod.company?.phone || null) : null,

          readByBuyer: false,
          readBySeller: false,
        });
      }
    };

    const candidatesFor = createMatchCandidateIndex(wtbs);
    for (const prod of products) {
      const ownProduct = isProdCaller(prod);
      for (const wtb of candidatesFor(prod)) {
        if (!auth.isAdmin && ownProduct === isWtbCaller(wtb)) continue;
        evalPair(prod, wtb);
      }
    }

    const distinctPairs = Array.from(pairMap.values());

    return NextResponse.json({
      success: true,
      matches,
      totalCount: matches.length,
      distinctPairs,
      distinctPairCount: distinctPairs.length,
      exactBarcodeCount,
      specMatchCount,
    });
  } catch (err) {
    console.error('[GET MATCHES ERROR]', err);
    reportServiceFailure('matches.read');
    return NextResponse.json(
      { success: false, error: 'Failed to fetch matches' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/matches
 * Processes on-demand match evaluation for new products or WTB requests.
 * 
 * SECURITY MANDATE:
 * 1. Requires authenticated and approved user session via requireApprovedUser().
 * 2. Non-admins cannot process matches for other companies.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const rateLimitRes = await enforceRateLimit(req, 'matches', auth.company?.id || auth.user.id);
  if (rateLimitRes) return rateLimitRes;

  try {
    const body = await req.json();
    const { action, product, wtb } = body;

    const callerCompanyId = auth.company?.id;

    if (action === 'process_product' && product) {
      // Non-admins can only match their own company's products
      const effectiveProduct = {
        ...product,
        company_id: auth.isAdmin ? (product.company_id || callerCompanyId) : callerCompanyId,
      };

      const matches = await processMatchesForNewProduct(effectiveProduct);
      return NextResponse.json({ success: true, matches });
    }

    if (action === 'process_wtb' && wtb) {
      // Non-admins can only match their own company's WTB requests
      const effectiveWtb = {
        ...wtb,
        buyer_user_id: auth.isAdmin ? (wtb.buyer_user_id || auth.user.id) : auth.user.id,
        buyer_company_id: auth.isAdmin ? (wtb.buyer_company_id || callerCompanyId) : callerCompanyId,
        buyer_email: auth.isAdmin ? (wtb.buyer_email || auth.user.email) : (auth.company?.contact_email || auth.user.email),
      };

      const matches = await processMatchesForNewWtb(effectiveWtb);
      return NextResponse.json({ success: true, matches });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[POST MATCHES ERROR]', err);
    reportServiceFailure('matches.process');
    return NextResponse.json(
      { success: false, error: 'Failed to process match action' },
      { status: 500 }
    );
  }
}
