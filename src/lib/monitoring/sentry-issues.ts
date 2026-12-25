import 'server-only';

type Issue = { id: string; shortId: string; title: string; count: string; lastSeen: string; users: number; priority: string; url: string };

export async function getRecentIssues(): Promise<
  { state: 'ready'; issues: Issue[]; dashboardUrl: string } | { state: 'unconfigured' | 'unavailable' }
> {
  const org = process.env.SENTRY_ORG;
  const project = process.env.SENTRY_PROJECT_ID;
  const token = process.env.SENTRY_READ_TOKEN;
  if (!org || !/^[a-z0-9-]+$/i.test(org) || !project || !/^\d+$/.test(project) || !token) {
    return { state: 'unconfigured' };
  }
  try {
    const params = new URLSearchParams({ project, query: 'is:unresolved issue.category:[error,outage]', statsPeriod: '14d', limit: '100', sort: 'date' });
    const response = await fetch(`https://de.sentry.io/api/0/organizations/${org}/issues/?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { state: 'unavailable' };
    const rows = await response.json();
    if (!Array.isArray(rows)) return { state: 'unavailable' };
    const issues = rows.filter((row) => /^\d+$/.test(String(row.id))).map((row) => ({
      url: `https://${org}.sentry.io/issues/${row.id}/`,
      users: Number(row.userCount || 0), priority: String(row.priority || 'Unknown'),
      id: String(row.id), shortId: String(row.shortId || ''),
      title: String(row.title || 'Reported error').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]').slice(0, 200),
      count: String(row.count || '0'), lastSeen: String(row.lastSeen || ''),
    }));
    return { state: 'ready', issues, dashboardUrl: `https://${org}.sentry.io/issues/?project=${project}` };
  } catch {
    return { state: 'unavailable' };
  }
}
