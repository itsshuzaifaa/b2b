import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import {
  Activity, AlertTriangle, ArrowUpRight, Bug, CheckCircle2, CircleHelp,
  Clock3, Database, ShieldCheck, type LucideIcon,
} from 'lucide-react';
import { requireAdmin } from '@/lib/auth/guards';
import { getHealthSnapshot } from '@/lib/monitoring/health';
import { getRecentIssues } from '@/lib/monitoring/sentry-issues';
import { RefreshHealth } from './RefreshHealth';
import { getResources } from '@/lib/monitoring/resources';

export const instant = false;

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});

const statusStyles = {
  ok: { label: 'Operational', icon: CheckCircle2, className: 'border-emerald-200 bg-emerald-50 text-emerald-800', dot: 'bg-emerald-500' },
  unavailable: { label: 'Unavailable', icon: AlertTriangle, className: 'border-rose-200 bg-rose-50 text-rose-800', dot: 'bg-rose-500' },
  unconfigured: { label: 'Not configured', icon: CircleHelp, className: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
} as const;

function ServiceCard({ label, description, icon: Icon, check }: {
  label: string;
  description: string;
  icon: LucideIcon;
  check: { status: keyof typeof statusStyles; durationMs: number };
}) {
  const status = statusStyles[check.status];
  return (
    <article className="rounded-2xl border border-[#E3E9F2] bg-white p-5 shadow-[0_4px_16px_rgba(11,31,58,0.04)] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#0A60DB]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold ${status.className}`}>
          <span className={`h-2 w-2 rounded-full ${status.dot}`} aria-hidden="true" />
          {status.label}
        </span>
      </div>
      <h3 className="mt-5 text-lg font-extrabold tracking-tight text-[#0B1F3A]">{label}</h3>
      <p className="mt-1 text-sm leading-relaxed text-[#5B6B82]">{description}</p>
      <div className="mt-5 flex items-center gap-2 border-t border-[#EAEFF6] pt-4 text-sm text-[#41536D]">
        <Clock3 className="h-4 w-4 text-[#5B6B82]" aria-hidden="true" />
        <span>Response time</span>
        <span className="ml-auto font-bold tabular-nums text-[#0B1F3A]">
          {check.status === 'unconfigured' ? '—' : `${check.durationMs} ms`}
        </span>
      </div>
    </article>
  );
}

function Usage({ label, used, total }: { label: string; used?: number; total?: number }) {
  const percent = total && used !== undefined ? used / total * 100 : undefined;
  const size = (bytes: number) => bytes >= 1e9 ? (bytes / 1e9).toFixed(2) + ' GB' : Math.round(bytes / 1e6) + ' MB';
  const high = percent !== undefined && percent >= 90;
  return (
    <div className="rounded-2xl border border-hairline p-4">
      <h3 className="text-sm font-bold">{label}</h3>
      <p className={`mt-2 text-2xl font-extrabold tabular-nums ${high ? 'text-rose-700' : 'text-navy'}`}>
        {percent === undefined ? '—' : percent.toFixed(1) + '%'}
      </p>
      <div className="my-3 h-2 overflow-hidden rounded-full bg-soft-bg">
        <div className={`h-full rounded-full ${high ? 'bg-rose-600' : 'bg-brand-blue'}`} style={{ width: Math.min(percent ?? 0, 100) + '%' }} />
      </div>
      <p className="text-xs text-caption">
        {total === 100 ? 'Between readings' : total && used !== undefined ? size(used) + ' of ' + size(total) : 'Unavailable'}
      </p>
    </div>
  );
}

export default async function SystemHealthPage() {
  await connection();
  const auth = await requireAdmin();
  if (auth.errorResponse || auth.adminContext.role !== 'super_admin') notFound();
  const [health, sentry, resources] = await Promise.all([getHealthSnapshot(), getRecentIssues(), getResources()]);
  const allHealthy = health.auth.status === 'ok' && health.database.status === 'ok';
  const healthyCount = [health.auth, health.database].filter((check) => check.status === 'ok').length;

  return (
    <section className="mx-auto w-full max-w-6xl space-y-7 text-[#0B1F3A]">
      <header className="relative overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0B1F3A] via-[#10376B] to-[#0753B8] p-6 text-white shadow-[0_12px_30px_rgba(10,60,125,0.16)] sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-28 h-64 w-64 rounded-full border-[28px] border-white/[0.06]" />
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#A9D8FF]">
              <Activity className="h-4 w-4" aria-hidden="true" /> Platform monitoring
            </p>
            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">System Health</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#D6E7FF] sm:text-base">
              Monitor service availability and investigate recent application errors.
            </p>
          </div>
          <RefreshHealth />
        </div>
        <div className="relative mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-white/20 pt-5">
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold ${allHealthy ? 'bg-emerald-300/15 text-emerald-100' : 'bg-amber-300/20 text-amber-100'}`}>
            {allHealthy ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <AlertTriangle className="h-4 w-4" aria-hidden="true" />}
            {allHealthy ? 'All checked services operational' : 'Service checks need attention'}
          </span>
          <span className="text-sm text-[#D6E7FF]">{healthyCount} of 2 services operational</span>
        </div>
      </header>

      <section aria-labelledby="resources-heading">
        <h2 id="resources-heading" className="mb-4 text-xl font-extrabold tracking-tight">Supabase resources</h2>
        {resources ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Usage label="RAM used" used={resources.ram} total={resources.ramTotal} />
            <Usage label="Memory commitment" used={resources.committed} total={resources.limit} />
            <Usage label="CPU usage" used={resources.cpu} total={100} />
            <Usage label="Database disk" used={resources.disk} total={resources.diskTotal} />
          </div>
        ) : <p className="text-amber-800">Supabase metrics unavailable. Try refreshing in a minute.</p>}
        {resources && resources.cpu === undefined && <p className="mt-2 text-sm text-caption">CPU usage needs two readings. Keep this page open for the next check.</p>}
      </section>

      <section aria-labelledby="service-checks-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="service-checks-heading" className="text-xl font-extrabold tracking-tight">Service checks</h2>
            <p className="mt-1 text-sm text-[#5B6B82]">Current availability of connected services.</p>
          </div>
          <p className="text-xs font-medium text-[#5B6B82]">
            Checked {dateFormatter.format(new Date(health.checkedAt))} UTC
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ServiceCard label="Supabase Auth" description="Sign-in and authentication service" icon={ShieldCheck} check={health.auth} />
          <ServiceCard label="Database API" description="Database access through the Supabase API" icon={Database} check={health.database} />
        </div>
      </section>

      <section aria-labelledby="recent-errors-heading" className="rounded-2xl border border-[#E3E9F2] bg-white p-5 shadow-[0_4px_16px_rgba(11,31,58,0.04)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#0A60DB]">
              <Bug className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="recent-errors-heading" className="text-xl font-extrabold tracking-tight">Recent unresolved errors</h2>
              <p className="mt-1 text-sm text-[#5B6B82]">Sentry errors and outages · Last 14 days · All environments</p>
            </div>
          </div>
          <a
            href={sentry.state === 'ready' ? sentry.dashboardUrl : 'https://upshift-creative.sentry.io/issues/?project=4512657768775760'}
            target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE6F3] px-3.5 py-2 text-sm font-bold text-[#0753B8] transition hover:bg-[#F0F6FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A6CFF]"
          >
            Open Sentry <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        {sentry.state === 'unconfigured' && (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <CircleHelp className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold">Issue feed not connected</p>
              <p className="mt-1 text-sm leading-relaxed">Add the Sentry read token and project settings to display issues here.</p>
            </div>
          </div>
        )}
        {sentry.state === 'unavailable' && (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="text-sm">Sentry could not be reached. Refresh the checks to try again.</p>
          </div>
        )}
        {sentry.state === 'ready' && (sentry.issues.length === 0 ? (
          <div className="mt-5 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="text-sm font-semibold">No recent unresolved errors returned.</p>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-[#EAEFF6] rounded-xl border border-[#E3E9F2]">
            {sentry.issues.map((issue) => (
              <li key={issue.id} className="p-4">
                <a className="break-words font-bold text-[#0753B8] hover:underline" href={issue.url} target="_blank" rel="noreferrer">
                  {issue.shortId} · {issue.title}
                </a>
                <p className="mt-1 text-xs text-[#5B6B82]">{issue.count} events · {issue.users} users · <span className="capitalize">{issue.priority}</span> priority · Last seen {dateFormatter.format(new Date(issue.lastSeen))} UTC</p>
              </li>
            ))}
          </ul>
        ))}
      </section>
      <p className="flex items-start gap-2 text-xs leading-relaxed text-[#5B6B82]">
        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Checks refresh every minute while this page is visible. External uptime monitoring is needed for alerts when the website is down.
      </p>
    </section>
  );
}
