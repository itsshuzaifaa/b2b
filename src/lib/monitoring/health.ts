import 'server-only';

type Check = { status: 'ok' | 'unavailable' | 'unconfigured'; durationMs: number };
export type HealthSnapshot = { status: 'ok' | 'unavailable'; checkedAt: string; auth: Check; database: Check };

let cached: { until: number; value: HealthSnapshot } | undefined;
let pending: Promise<HealthSnapshot> | undefined;

export async function getHealthSnapshot(): Promise<HealthSnapshot> {
  if (cached && cached.until > Date.now()) return cached.value;
  if (pending) return pending;
  pending = (async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const check = async (path: string): Promise<Check> => {
      const start = Date.now();
      if (!url || !key) return { status: 'unconfigured', durationMs: 0 };
      try {
        const response = await fetch(`${url}${path}`, {
          headers: { apikey: key }, cache: 'no-store', signal: AbortSignal.timeout(3000),
        });
        return { status: response.ok ? 'ok' : 'unavailable', durationMs: Date.now() - start };
      } catch {
        return { status: 'unavailable', durationMs: Date.now() - start };
      }
    };
    const [auth, database] = await Promise.all([
      check('/auth/v1/health'),
      check('/rest/v1/categories?select=id&limit=1'),
    ]);
    const value: HealthSnapshot = {
      status: auth.status === 'ok' && database.status === 'ok' ? 'ok' : 'unavailable',
      checkedAt: new Date().toISOString(), auth, database,
    };
    cached = { value, until: Date.now() + 30000 };
    return value;
  })().finally(() => { pending = undefined; });
  return pending;
}
