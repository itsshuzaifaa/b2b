import type { User } from '@supabase/supabase-js';

/**
 * Fetches all rows from a Supabase query by paginating with `.range(from, to)`
 * in chunks of 1,000 rows, bypassing PostgREST's default 1,000-row hard cap.
 * Use a stable order when fetching more than one page per batch.
 */
export async function fetchAllRows<T = Record<string, unknown>>(
  buildPageQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>,
  pageSize = 1000,
  pagesPerBatch = 1
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const pages = await Promise.allSettled(
      Array.from({ length: pagesPerBatch }, (_, index) => {
        const start = from + index * pageSize;
        return buildPageQuery(start, start + pageSize - 1);
      })
    );
    for (const page of pages) {
      if (page.status === 'rejected') throw page.reason;
      const { data, error } = page.value;
      if (error) throw new Error(error.message || 'Failed to paginate Supabase query');
      const rows = data || [];
      all.push(...rows);
      if (rows.length < pageSize) return all;
    }
    from += pagesPerBatch * pageSize;
  }
}

/**
 * Lists all Supabase Auth users across all pages, avoiding the 100-user cutoff.
 */
export async function listAllAuthUsers(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  adminClient: any,
  maxPages = 50
): Promise<User[]> {
  const users: User[] = [];
  let page = 1;
  const perPage = 1000;

  while (page <= maxPages) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users) break;
    users.push(...data.users);
    if (data.users.length < perPage) break;
    page += 1;
  }

  return users;
}
