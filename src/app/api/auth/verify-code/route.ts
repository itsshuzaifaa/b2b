import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import {
  validateVerificationCode,
  consumeVerificationCode,
} from '@/lib/auth/verification-store';
import { enforceRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  const rateLimitRes = await enforceRateLimit(request, 'verify-code');
  if (rateLimitRes) return rateLimitRes;
  try {
    const body = await request.json();
    const rawEmail = (body.email || '').trim().toLowerCase();
    const code = (body.code || '').trim().replace(/[\s-]+/g, '');

    if (!rawEmail || !rawEmail.includes('@')) {
      return NextResponse.json(
        { error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    if (!code) {
      return NextResponse.json(
        { error: 'Please enter the verification code.' },
        { status: 400 }
      );
    }

    // 1. Enforce 15-minute timer, single use, max 5 attempts, and latest-code rule
    const validation = await validateVerificationCode(rawEmail, code);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error || 'Verification code has expired or is invalid.' },
        { status: 400 }
      );
    }

    // 2. Locate user and confirm email in Supabase
    const admin = createAdminClient();
    const confirmedUserId = validation.userId;
    if (!confirmedUserId) return NextResponse.json({ error: 'Request a new code.' }, { status: 400 });
    const { data, error } = await admin.auth.admin.getUserById(confirmedUserId);
    if (error || data.user?.email?.toLowerCase() !== rawEmail) {
      return NextResponse.json({ error: 'Verification account unavailable.' }, { status: 400 });
    }
    const result = await admin.auth.admin.updateUserById(confirmedUserId, { email_confirm: true });
    if (result.error || !result.data.user?.email_confirmed_at) {
      return NextResponse.json({ error: 'Email confirmation failed. Request a new code.' }, { status: 503 });
    }

    // 3. Consume the code so it cannot be reused
    consumeVerificationCode(rawEmail);

    return NextResponse.json({
      success: true,
      message: 'Verification code validated successfully.',
      userId: confirmedUserId,
    });
  } catch (err) {
    console.error('[VERIFY CODE EXCEPTION]', err);
    return NextResponse.json(
      { error: 'An unexpected error occurred while verifying code.' },
      { status: 500 }
    );
  }
}
