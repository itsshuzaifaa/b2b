import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchAllRows } from '@/lib/supabase/paginate';

type CountRow = { kind: string; owner_key: string; listing_count: number | string };

export async function getListingCountTotals() {
  const admin = createAdminClient();
  const rows = await fetchAllRows<CountRow>((from, to) =>
    (admin.rpc as any)('listing_count_totals')
      .order('kind').order('owner_key').range(from, to)
  );
  const wts: Record<string, number> = {};
  const wtb: Record<string, number> = {};
  for (const row of rows) {
    if (row.kind === 'wts') wts[row.owner_key] = Number(row.listing_count);
    if (row.kind === 'wtb_user' || row.kind === 'wtb_email') wtb[row.owner_key] = Number(row.listing_count);
  }
  return { wts, wtb };
}
