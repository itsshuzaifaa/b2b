import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { requireApprovedUser } from '@/lib/auth/guards';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isValidUuid } from '@/lib/supabase/filter-utils';
import { TIER_LIMITS, type MembershipTier } from '@/types/database';

type UnlockTargetType = 'match' | 'inquiry' | 'product' | 'wtb' | 'lead';

const VALID_TARGET_TYPES = new Set<UnlockTargetType>([
  'match',
  'inquiry',
  'product',
  'wtb',
  'lead',
]);

interface UnlockedContactDetails {
  companyName?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
}

function resolveTierAndLimit(rawTier?: string | null): {
  tier: MembershipTier;
  limit: number;
  unlimited: boolean;
} {
  const normalized = (rawTier || 'bronze').toString().toLowerCase();
  const tier: MembershipTier =
    normalized === 'gold' ? 'gold' : normalized === 'silver' ? 'silver' : 'bronze';
  const rawLimit = TIER_LIMITS[tier]?.contactUnlocks ?? 2;
  const unlimited = rawLimit === Infinity;
  return {
    tier,
    limit: unlimited ? -1 : rawLimit,
    unlimited,
  };
}

/**
 * GET /api/unlocks
 * Returns the authenticated company's persisted contact unlock state and remaining quota.
 */
export async function GET() {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const companyId = auth.company?.id;
  if (!companyId) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: No registered company found for your user account.' },
      { status: 403 }
    );
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await (admin.from('contact_unlocks') as any)
      .select('id, target_id, target_type, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[GET UNLOCKS ERROR]', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load contact unlock history.' },
        { status: 500 }
      );
    }

    const rows = Array.isArray(data) ? data : [];
    const unlockedIds = rows.map((r: any) => String(r.target_id));
    const { tier, limit, unlimited } = resolveTierAndLimit(auth.company?.tier);
    const used = unlockedIds.length;
    const remaining = unlimited ? null : Math.max(0, limit - used);

    return NextResponse.json({
      success: true,
      unlockedIds,
      unlocks: rows,
      tier,
      used,
      limit: unlimited ? null : limit,
      remaining,
      unlimited,
    });
  } catch (err) {
    console.error('[GET UNLOCKS EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load contact unlock history.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/unlocks
 * Atomically verifies target authorization, enforces server-side tier quota via PostgreSQL RPC,
 * persists the unlock record, and returns counterparty contact details only after persistence succeeds.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApprovedUser();
  if (auth.errorResponse) return auth.errorResponse;

  const companyId = auth.company?.id;
  if (!companyId) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: No registered company found for your user account.' },
      { status: 403 }
    );
  }

  const rateLimitRes = await enforceRateLimit(req, 'unlocks', companyId);
  if (rateLimitRes) return rateLimitRes;

  try {
    const body = await req.json().catch(() => null);
    const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : '';
    const targetType = (typeof body?.targetType === 'string' ? body.targetType.trim() : 'lead') as UnlockTargetType;
    const wtbId = typeof body?.wtbId === 'string' ? body.wtbId.trim() : '';
    const wtsProductId = typeof body?.wtsProductId === 'string' ? body.wtsProductId.trim() : '';

    if (!targetId || targetId.length > 200) {
      return NextResponse.json(
        { success: false, error: 'Valid targetId is required.', code: 'INVALID_TARGET' },
        { status: 400 }
      );
    }

    if (!VALID_TARGET_TYPES.has(targetType)) {
      return NextResponse.json(
        { success: false, error: 'Invalid targetType.', code: 'INVALID_TARGET_TYPE' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const callerEmail = (auth.company?.contact_email || auth.user.email || '').toLowerCase().trim();
    let contact: UnlockedContactDetails | null = null;

    // Verify target exists and caller is authorized to view/unlock it
    if (targetType === 'product' || targetType === 'lead') {
      if (!isValidUuid(targetId)) {
        return NextResponse.json({ success: false, error: 'Invalid target ID.', code: 'INVALID_TARGET' }, { status: 400 });
      }

      const { data: prod } = await admin
        .from('products')
        .select('id, company_id, status, company:companies(id, company_name, contact_name, contact_email, phone)')
        .eq('id', targetId)
        .maybeSingle();

      if (prod) {
        const prodStatus = (prod.status || '').toLowerCase();
        const isAllowed =
          auth.isAdmin ||
          prod.company_id === companyId ||
          prodStatus === 'active' ||
          prodStatus === 'hot';

        if (!isAllowed) {
          return NextResponse.json({ success: false, error: 'Forbidden: Listing is not available for unlocking.' }, { status: 403 });
        }

        const comp = (prod as any).company;
        contact = {
          companyName: comp?.company_name || null,
          contactName: comp?.contact_name || null,
          email: comp?.contact_email || null,
          phone: comp?.phone || null,
        };
      } else if (targetType === 'lead') {
        const { data: wtb } = await admin
          .from('wtb_requests')
          .select('id, buyer_user_id, buyer_company_id, buyer_name, buyer_email, buyer_phone, buyer_company, status')
          .eq('id', targetId)
          .maybeSingle();

        if (!wtb) {
          return NextResponse.json({ success: false, error: 'Target listing not found.', code: 'TARGET_NOT_FOUND' }, { status: 404 });
        }

        const isAllowed =
          auth.isAdmin ||
          wtb.status === 'open' ||
          wtb.buyer_user_id === auth.user.id ||
          wtb.buyer_company_id === companyId ||
          (callerEmail && wtb.buyer_email?.toLowerCase().trim() === callerEmail);

        if (!isAllowed) {
          return NextResponse.json({ success: false, error: 'Forbidden: Request is not available for unlocking.' }, { status: 403 });
        }

        contact = {
          companyName: wtb.buyer_company || null,
          contactName: wtb.buyer_name || null,
          email: wtb.buyer_email || null,
          phone: wtb.buyer_phone || null,
        };
      } else {
        return NextResponse.json({ success: false, error: 'Product not found.', code: 'TARGET_NOT_FOUND' }, { status: 404 });
      }
    } else if (targetType === 'wtb') {
      if (!isValidUuid(targetId)) {
        return NextResponse.json({ success: false, error: 'Invalid WTB request ID.', code: 'INVALID_TARGET' }, { status: 400 });
      }

      const { data: wtb } = await admin
        .from('wtb_requests')
        .select('id, buyer_user_id, buyer_company_id, buyer_name, buyer_email, buyer_phone, buyer_company, status')
        .eq('id', targetId)
        .maybeSingle();

      if (!wtb) {
        return NextResponse.json({ success: false, error: 'WTB request not found.', code: 'TARGET_NOT_FOUND' }, { status: 404 });
      }

      const isAllowed =
        auth.isAdmin ||
        wtb.status === 'open' ||
        wtb.buyer_user_id === auth.user.id ||
        wtb.buyer_company_id === companyId ||
        (callerEmail && wtb.buyer_email?.toLowerCase().trim() === callerEmail);

      if (!isAllowed) {
        return NextResponse.json({ success: false, error: 'Forbidden: WTB request is not available.' }, { status: 403 });
      }

      contact = {
        companyName: wtb.buyer_company || null,
        contactName: wtb.buyer_name || null,
        email: wtb.buyer_email || null,
        phone: wtb.buyer_phone || null,
      };
    } else if (targetType === 'inquiry') {
      if (!isValidUuid(targetId)) {
        return NextResponse.json({ success: false, error: 'Invalid inquiry ID.', code: 'INVALID_TARGET' }, { status: 400 });
      }

      const { data: inq } = await admin
        .from('product_inquiries')
        .select('id, seller_company_id, buyer_name, buyer_email, buyer_phone, buyer_company, status, seller_company:companies!seller_company_id(id, company_name, contact_name, contact_email, phone)')
        .eq('id', targetId)
        .maybeSingle();

      if (!inq) {
        return NextResponse.json({ success: false, error: 'Inquiry not found.', code: 'TARGET_NOT_FOUND' }, { status: 404 });
      }

      const isBroadcast = Boolean(inq.status?.startsWith('broadcast'));
      const sellerComp = (inq as any).seller_company;
      const isParticipant =
        auth.isAdmin ||
        inq.seller_company_id === companyId ||
        (callerEmail && inq.buyer_email?.toLowerCase().trim() === callerEmail) ||
        (callerEmail && sellerComp?.contact_email?.toLowerCase().trim() === callerEmail);

      let isAuthorizedBroadcast = false;
      if (isBroadcast) {
        const bStatus = (inq.status || '').toLowerCase();
        const callerTier = (auth.company?.tier || 'bronze').toString().toLowerCase();
        const callerRole = (auth.company?.role || '').toString().toLowerCase();

        if (bStatus === 'broadcast_all' || bStatus === 'broadcast' || bStatus === 'broadcast_wtb' || bStatus === 'broadcast_wts') {
          isAuthorizedBroadcast = true;
        } else if (bStatus === 'broadcast_seller') {
          isAuthorizedBroadcast = callerRole === 'seller';
        } else if (bStatus === 'broadcast_buyer') {
          isAuthorizedBroadcast = callerRole === 'buyer';
        } else if (bStatus === 'broadcast_free' || bStatus === 'broadcast_bronze') {
          isAuthorizedBroadcast = callerTier === 'bronze' || callerTier === 'free';
        } else if (bStatus === 'broadcast_silver') {
          isAuthorizedBroadcast = callerTier === 'silver';
        } else if (bStatus === 'broadcast_gold') {
          isAuthorizedBroadcast = callerTier === 'gold';
        }
      }

      if (!isParticipant && !isAuthorizedBroadcast) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You are not authorized to access this inquiry or broadcast.' },
          { status: 403 }
        );
      }

      if (inq.seller_company_id === companyId) {
        contact = {
          companyName: inq.buyer_company || null,
          contactName: inq.buyer_name || null,
          email: inq.buyer_email || null,
          phone: inq.buyer_phone || null,
        };
      } else {
        contact = {
          companyName: sellerComp?.company_name || null,
          contactName: sellerComp?.contact_name || null,
          email: sellerComp?.contact_email || null,
          phone: sellerComp?.phone || null,
        };
      }
    } else if (targetType === 'match') {
      if (!isValidUuid(wtbId) || !isValidUuid(wtsProductId)) {
        return NextResponse.json(
          { success: false, error: 'Valid wtbId and wtsProductId are required to unlock a match.', code: 'INVALID_TARGET' },
          { status: 400 }
        );
      }

      const [{ data: prod }, { data: wtb }] = await Promise.all([
        admin
          .from('products')
          .select('id, company_id, company:companies(id, company_name, contact_name, contact_email, phone)')
          .eq('id', wtsProductId)
          .maybeSingle(),
        admin
          .from('wtb_requests')
          .select('id, buyer_user_id, buyer_company_id, buyer_name, buyer_email, buyer_phone, buyer_company')
          .eq('id', wtbId)
          .maybeSingle(),
      ]);

      if (!prod || !wtb) {
        return NextResponse.json({ success: false, error: 'Matched records not found.', code: 'TARGET_NOT_FOUND' }, { status: 404 });
      }

      const expectedCompositeId = `match-${prod.id.slice(0, 8)}-${wtb.id.slice(0, 8)}`;
      if (targetId !== expectedCompositeId && targetId !== prod.id && targetId !== wtb.id) {
        return NextResponse.json({ success: false, error: 'Match target does not correspond to the provided records.', code: 'INVALID_TARGET' }, { status: 400 });
      }

      const isSeller = prod.company_id === companyId;
      const isBuyer =
        wtb.buyer_user_id === auth.user.id ||
        wtb.buyer_company_id === companyId ||
        (callerEmail && wtb.buyer_email?.toLowerCase().trim() === callerEmail);

      if (!auth.isAdmin && !isSeller && !isBuyer) {
        return NextResponse.json({ success: false, error: 'Forbidden: You are not a party to this match.' }, { status: 403 });
      }

      if (isSeller) {
        contact = {
          companyName: wtb.buyer_company || null,
          contactName: wtb.buyer_name || null,
          email: wtb.buyer_email || null,
          phone: wtb.buyer_phone || null,
        };
      } else {
        const sellerComp = (prod as any).company;
        contact = {
          companyName: sellerComp?.company_name || null,
          contactName: sellerComp?.contact_name || null,
          email: sellerComp?.contact_email || null,
          phone: sellerComp?.phone || null,
        };
      }
    }

    // Execute atomic PostgreSQL quota enforcement + insert
    const { data: rpcData, error: rpcErr } = await (admin.rpc as any)('unlock_contact_atomic', {
      p_company_id: companyId,
      p_user_id: auth.user.id,
      p_target_id: targetId,
      p_target_type: targetType,
    });

    if (rpcErr?.code === '42883') {
      // Fallback when live DB has unpatched unlock_contact_atomic (enum btrim cast error 42883)
      console.warn('[UNLOCK CONTACT RPC FALLBACK] Applying server-side unlock persistence due to RPC enum cast error.');
      const { tier, limit, unlimited } = resolveTierAndLimit(auth.company?.tier);

      const { data: existingRows, error: fetchErr } = await (admin.from('contact_unlocks') as any)
        .select('id, target_id, target_type')
        .eq('company_id', companyId);

      if (fetchErr) {
        console.error('[UNLOCK FALLBACK FETCH ERROR]', fetchErr);
        return NextResponse.json(
          { success: false, error: 'Failed to process contact unlock. Please try again.' },
          { status: 500 }
        );
      }

      const rows = Array.isArray(existingRows) ? existingRows : [];
      const alreadyUnlocked = rows.some(
        (r: any) => String(r.target_id) === targetId && String(r.target_type) === targetType
      );
      const currentUsed = rows.length;

      if (alreadyUnlocked) {
        return NextResponse.json({
          success: true,
          alreadyUnlocked: true,
          tier,
          used: currentUsed,
          limit: unlimited ? null : limit,
          remaining: unlimited ? null : Math.max(0, limit - currentUsed),
          unlimited,
          contact,
        });
      }

      if (!unlimited && currentUsed >= limit) {
        return NextResponse.json(
          {
            success: false,
            code: 'QUOTA_EXHAUSTED',
            error: `You have reached your limit of ${limit} contact unlocks on the ${tier.toUpperCase()} plan. Please upgrade to unlock more.`,
            used: currentUsed,
            limit,
            remaining: 0,
            unlimited: false,
          },
          { status: 403 }
        );
      }

      const { error: insertErr } = await (admin.from('contact_unlocks') as any).upsert(
        {
          company_id: companyId,
          unlocked_by: auth.user.id,
          target_id: targetId,
          target_type: targetType,
        },
        { onConflict: 'company_id,target_type,target_id', ignoreDuplicates: true }
      );

      if (insertErr) {
        console.error('[UNLOCK FALLBACK INSERT ERROR]', insertErr);
        return NextResponse.json(
          { success: false, error: 'Failed to save contact unlock. Please try again.' },
          { status: 500 }
        );
      }

      const { count: newCount } = await (admin.from('contact_unlocks') as any)
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId);

      const finalUsed = typeof newCount === 'number' ? newCount : currentUsed + 1;
      return NextResponse.json({
        success: true,
        alreadyUnlocked: false,
        tier,
        used: finalUsed,
        limit: unlimited ? null : limit,
        remaining: unlimited ? null : Math.max(0, limit - finalUsed),
        unlimited,
        contact,
      });
    }

    if (rpcErr || !rpcData) {
      console.error('[UNLOCK CONTACT RPC ERROR]', rpcErr);
      return NextResponse.json(
        { success: false, error: 'Failed to process contact unlock. Please try again.' },
        { status: 500 }
      );
    }

    if (!rpcData.success) {
      const status = rpcData.code === 'QUOTA_EXHAUSTED' ? 403 : 400;
      return NextResponse.json(
        {
          success: false,
          code: rpcData.code || 'UNLOCK_FAILED',
          error: rpcData.error || 'Unable to unlock contact.',
          used: rpcData.used ?? 0,
          limit: typeof rpcData.limit === 'number' && rpcData.limit >= 0 ? rpcData.limit : null,
          remaining: typeof rpcData.remaining === 'number' && rpcData.remaining >= 0 ? rpcData.remaining : null,
          unlimited: rpcData.limit === -1,
        },
        { status }
      );
    }

    const isUnlimited = rpcData.limit === -1;
    return NextResponse.json({
      success: true,
      alreadyUnlocked: Boolean(rpcData.already_unlocked),
      tier: rpcData.tier,
      used: rpcData.used ?? 0,
      limit: isUnlimited ? null : rpcData.limit,
      remaining: isUnlimited ? null : rpcData.remaining,
      unlimited: isUnlimited,
      contact,
    });
  } catch (err) {
    console.error('[POST UNLOCKS EXCEPTION]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to process contact unlock.' },
      { status: 500 }
    );
  }
}
