import type { SupabaseClient } from '@supabase/supabase-js';
import { TIER_LIMITS, type MembershipTier } from '@/types/database';
import { isValidUuid, quotePostgrestValue } from '@/lib/supabase/filter-utils';

export interface CombinedQuotaResult {
  allowed: boolean;
  tier: MembershipTier;
  limit: number;
  activeWtsCount: number;
  openWtbCount: number;
  combinedCount: number;
  errorMessage?: string;
}

/**
 * Enforces the combined active listing cap (WTS products + open WTB requests)
 * against the company's membership tier:
 * - Bronze: 15 combined
 * - Silver: 50 combined
 * - Gold: Unlimited
 */
export async function checkCombinedListingQuota(
  admin: SupabaseClient,
  params: {
    companyId?: string | null;
    userId?: string | null;
    email?: string | null;
    tier?: MembershipTier | string | null;
  }
): Promise<CombinedQuotaResult> {
  const rawTier = (params.tier || 'bronze').toString().toLowerCase();
  const tier: MembershipTier =
    rawTier === 'gold' ? 'gold' : rawTier === 'silver' ? 'silver' : 'bronze';
  const limit = TIER_LIMITS[tier]?.maxActiveProducts ?? 15;

  if (limit === Infinity) {
    return {
      allowed: true,
      tier,
      limit,
      activeWtsCount: 0,
      openWtbCount: 0,
      combinedCount: 0,
    };
  }

  let activeWtsCount = 0;
  let openWtbCount = 0;

  if (params.companyId) {
    const { count, error } = await admin
      .from('products')
      .select('*', { count: 'exact', head: true })
      .eq('company_id', params.companyId)
      .eq('status', 'active');
    if (error) throw error;
    activeWtsCount = count ?? 0;
  }

  const normalizedEmail = params.email?.toLowerCase().trim() || '';
  if (params.userId || normalizedEmail) {
    let wtbQuery = admin
      .from('wtb_requests')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'open');

    const validUserId = isValidUuid(params.userId) ? params.userId : null;
    if (validUserId && normalizedEmail) {
      wtbQuery = wtbQuery.or(
        `buyer_user_id.eq.${validUserId},buyer_email.ilike.${quotePostgrestValue(normalizedEmail)}`
      );
    } else if (validUserId) {
      wtbQuery = wtbQuery.eq('buyer_user_id', validUserId);
    } else {
      wtbQuery = wtbQuery.ilike('buyer_email', normalizedEmail);
    }

    const { count, error } = await wtbQuery;
    if (error) throw error;
    openWtbCount = count ?? 0;
  }

  const combinedCount = activeWtsCount + openWtbCount;
  if (combinedCount >= limit) {
    return {
      allowed: false,
      tier,
      limit,
      activeWtsCount,
      openWtbCount,
      combinedCount,
      errorMessage: `Active listing limit reached (${combinedCount}/${limit} combined WTS + WTB on ${tier.toUpperCase()} plan). Please upgrade your plan or unpublish existing listings.`,
    };
  }

  return {
    allowed: true,
    tier,
    limit,
    activeWtsCount,
    openWtbCount,
    combinedCount,
  };
}
