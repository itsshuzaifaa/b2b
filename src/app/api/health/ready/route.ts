import { connection } from 'next/server';
import { getHealthSnapshot } from '@/lib/monitoring/health';

export async function GET() {
  await connection();
  const health = await getHealthSnapshot();
  return Response.json({ status: health.status }, {
    status: health.status === 'ok' ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
