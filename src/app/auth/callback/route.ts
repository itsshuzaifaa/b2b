import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getDynamicAppUrl } from '@/lib/utils/app-url';
import { dispatchKycForAuthenticatedUser } from '@/lib/auth/kyc-dispatch';

/**
 * Validates the `next` redirect parameter to prevent open redirects.
 * Only allows same-origin relative paths starting with a single `/`.
 */
function getSafeRedirectPath(rawNext: string | null, appUrl: string): string {
  if (!rawNext) return '/dashboard';
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/dashboard';
  }
  try {
    const base = new URL(appUrl);
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base.origin) {
      return '/dashboard';
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return '/dashboard';
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type');

  const appUrl = await getDynamicAppUrl(request);
  const safeNext = getSafeRedirectPath(searchParams.get('next'), appUrl);
  const supabase = await createClient();

  if (code) {
    const { error, data } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (data?.user) {
        try {
          await dispatchKycForAuthenticatedUser({
            authUser: data.user,
            isAdmin: false,
          });
        } catch {}
      }
      return NextResponse.redirect(`${appUrl}${safeNext}`);
    }
  }

  if (tokenHash && type) {
    const { error, data } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as 'signup' | 'recovery' | 'magiclink' | 'invite' | 'email_change',
    });
    if (!error) {
      if (type === 'recovery') {
        return NextResponse.redirect(`${appUrl}/reset-password?verified=1`);
      }
      if (data?.user) {
        try {
          await dispatchKycForAuthenticatedUser({
            authUser: data.user,
            isAdmin: false,
          });
        } catch {}
      }
      return NextResponse.redirect(`${appUrl}${safeNext}`);
    }
  }

  // Redirect to safe destination
  return NextResponse.redirect(`${appUrl}${safeNext}`);
}
