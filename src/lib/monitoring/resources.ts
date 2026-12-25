import 'server-only';

type Sample = { total: number; idle: number; time: number };
let previous: Sample | undefined;

function parseMetrics(body: string) {
  const values = new Map<string, number>();
  const current = { total: 0, idle: 0, time: Date.now() };
  for (const line of body.split('\n')) {
    const match = line.match(/^(node_(?:memory|filesystem|cpu)_\w+)\{([^}]*)\}\s+(\S+)/);
    if (!match) continue;
    const [, name, labels, raw] = match;
    const value = Number(raw);
    if (!Number.isFinite(value) || !labels.includes('service_type="db"')) continue;
    if (name === 'node_cpu_seconds_total') {
      current.total += value;
      if (labels.includes('mode="idle"')) current.idle += value;
    } else if (!name.startsWith('node_filesystem') || labels.includes('mountpoint="/data"')) {
      values.set(name, value);
    }
  }
  const used = (total: string, available: string) => {
    const size = values.get(total);
    const free = values.get(available);
    return size && free !== undefined ? size - free : undefined;
  };
  let cpu: number | undefined;
  if (previous && current.time - previous.time < 180000) {
    const elapsed = current.total - previous.total;
    const idle = current.idle - previous.idle;
    if (elapsed > 0 && idle >= 0 && idle <= elapsed) cpu = 100 * (1 - idle / elapsed);
  }
  previous = current;
  return {
    cpu,
    ram: used('node_memory_MemTotal_bytes', 'node_memory_MemAvailable_bytes'),
    ramTotal: values.get('node_memory_MemTotal_bytes'),
    committed: values.get('node_memory_Committed_AS_bytes'),
    limit: values.get('node_memory_CommitLimit_bytes'),
    disk: used('node_filesystem_size_bytes', 'node_filesystem_avail_bytes'),
    diskTotal: values.get('node_filesystem_size_bytes'),
  };
}

let cached: { expires: number; data: Promise<ReturnType<typeof parseMetrics> | null> } | undefined;

export function getResources() {
  if (cached && cached.expires > Date.now()) return cached.data;
  const data = (async () => {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!key || !url) return null;
    const response = await fetch(new URL('/customer/v1/privileged/metrics', url), {
      headers: { Authorization: 'Basic ' + Buffer.from('service_role:' + key).toString('base64') },
      cache: 'no-store', signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    return response.ok ? parseMetrics(await response.text()) : null;
  })().catch(() => null);
  cached = { expires: Date.now() + 60000, data };
  return data;
}
