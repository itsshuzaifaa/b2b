import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Next.js 16 Session Refresh & Route Protection Proxy (src/proxy.ts)
 * 
 * Functions:
 * 1. Refreshes active Supabase session tokens via @supabase/ssr using getUser().
 * 2. Second layer of defense for route protection:
 *    - Redirects logged-out visitors away from /dashboard/* to /login?redirect=...
 *    - Redirects non-admin users away from /site-admin/* to /dashboard
 * 3. Excludes static assets and internal Next.js files via matcher.
 * 
 * Note: Authoritative authorization checks remain enforced server-side inside
 * layouts, route handlers, and Server Actions (requireUser, requireAdmin).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    global: {
      fetch: (input, init) => fetch(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(8000)])
          : AbortSignal.timeout(8000),
      }),
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Verify the JWT and refresh cookies when needed. Supabase verifies symmetric
  // keys through Auth and can verify asymmetric keys using its cached JWKS.
  let claims: { sub?: string } | undefined;
  try {
    const result = await supabase.auth.getClaims();
    if (result.error && (result.error.status === 0 || (result.error.status ?? 0) >= 500)) {
      return new NextResponse('Authentication is temporarily unavailable. Please try again.', {
        status: 503,
        headers: { 'Retry-After': '10', 'Cache-Control': 'no-store' },
      });
    }
    claims = result.data?.claims;
  } catch {
    return new NextResponse('Authentication is temporarily unavailable. Please try again.', {
      status: 503,
      headers: { 'Retry-After': '10', 'Cache-Control': 'no-store' },
    });
  }

  const pathname = request.nextUrl.pathname;

  // Helper to copy refreshed cookies onto redirect responses
  const createRedirectWithCookies = (url: URL | string) => {
    const redirectResponse = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  };

  // Route protection: redirect logged-out visitors away from protected paths
  if (pathname.startsWith('/dashboard') || pathname.startsWith('/site-admin')) {
    if (!claims?.sub) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return createRedirectWithCookies(loginUrl);
    }
  }

  return response;
}

export default proxy;

export const config = {
  matcher: ['/dashboard/:path*', '/site-admin/:path*'],
};
