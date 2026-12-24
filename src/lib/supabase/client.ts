import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/types/database';

/**
 * Creates a browser-side Supabase client using `@supabase/ssr`.
 * Automatically manages session tokens in document cookies.
 */
export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in environment variables.'
    );
  }

  return createBrowserClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: {
      fetch: (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        // Bound password sign-in requests so a stalled Auth service cannot
        // leave the login form waiting indefinitely. Other requests retain
        // their existing behavior, including file uploads.
        if (url.includes('/auth/v1/token') && url.includes('grant_type=password')) {
          const timeout = AbortSignal.timeout(15000);
          return fetch(input, {
            ...init,
            signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
          });
        }
        return fetch(input, init);
      },
    },
  });
}
