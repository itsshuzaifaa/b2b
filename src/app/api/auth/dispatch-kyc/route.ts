import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/guards';
import { dispatchKycForAuthenticatedUser } from '@/lib/auth/kyc-dispatch';
import { enforceRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const rateLimitRes = await enforceRateLimit(request, 'dispatch-kyc');
  if (rateLimitRes) return rateLimitRes;

  // SECURITY MANDATE: Require authenticated user session.
  const auth = await requireUser();
  if (auth.errorResponse || !auth.user) {
    return (
      auth.errorResponse ||
      NextResponse.json({ error: 'Unauthorized: Authentication required.' }, { status: 401 })
    );
  }

  try {
    let body: { companyId?: string; email?: string } = {};
    try {
      body = await request.json();
    } catch {}

    const result = await dispatchKycForAuthenticatedUser({
      authUser: auth.user,
      isAdmin: auth.isAdmin,
      targetCompanyId: body.companyId,
      targetEmail: body.email,
    });

    if (result.status !== 200) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      success: result.success,
      alreadyDispatched: result.alreadyDispatched,
      message: result.message,
      messageId: result.messageId,
      error: result.error,
    });
  } catch (err) {
    console.error('[/api/auth/dispatch-kyc EXCEPTION]', err);
    return NextResponse.json(
      { error: 'Failed to dispatch KYC verification email.' },
      { status: 500 }
    );
  }
}
