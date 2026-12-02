import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Cookie } from 'lucide-react';
import { OpenCookieSettingsButton } from '@/components/cookies/OpenCookieSettingsButton';

export const metadata: Metadata = {
  title: 'Cookie Policy | B2B LINK OÜ',
  description:
    'Live cookie & browser storage inventory and GDPR consent behaviour for B2B LINK OÜ.',
};

export default function CookiePolicyPage() {
  const inventory = [
    {
      name: 'sb-*-auth-token',
      provider: 'Supabase Auth (First-party)',
      domain: 'b2blink.eu',
      purpose: 'Maintains authenticated user session and CSRF-safe SSR auth state.',
      category: 'Strictly Necessary',
      expiry: 'Session / Refresh token (7 days)',
      thirdParty: 'No (Auth server only)',
    },
    {
      name: 'b2b_cookie_consent / b2b_cookie_consent_v1',
      provider: 'B2B LINK (Cookie & localStorage)',
      domain: 'b2blink.eu',
      purpose: 'Stores your cookie consent preferences (necessary, functional, analytics, marketing) and timestamp.',
      category: 'Strictly Necessary',
      expiry: '365 days',
      thirdParty: 'No',
    },
    {
      name: 'b2b_seller_sidebar_collapsed / b2b_site_admin_sidebar_collapsed',
      provider: 'B2B LINK (localStorage)',
      domain: 'b2blink.eu',
      purpose: 'Remembers dashboard/admin sidebar collapse UI preference.',
      category: 'Functional',
      expiry: 'Persistent until cleared',
      thirdParty: 'No',
    },
    {
      name: 'b2b_unlocked_leads_<companyId>',
      provider: 'B2B LINK (localStorage)',
      domain: 'b2blink.eu',
      purpose: 'Caches which match/lead contacts your company has unlocked in the UI.',
      category: 'Strictly Necessary (App State)',
      expiry: 'Persistent until cleared',
      thirdParty: 'No',
    },
    {
      name: 'b2b_seller_listings_v3 / b2b_user_wtb_requests_v2 / b2b_sent_quotes_<id>',
      provider: 'B2B LINK (localStorage)',
      domain: 'b2blink.eu',
      purpose: 'Client-side cache for active listings, WTB drafts, and sent quotes scoped to the active account.',
      category: 'Strictly Necessary (App State)',
      expiry: 'Persistent until cleared',
      thirdParty: 'No',
    },
    {
      name: 'b2b_pending_signup_* / b2b_registered_tier',
      provider: 'B2B LINK (localStorage)',
      domain: 'b2blink.eu',
      purpose: 'Temporarily preserves registration step & email verification state during onboarding.',
      category: 'Strictly Necessary',
      expiry: 'Cleared after onboarding / until cleared',
      thirdParty: 'No',
    },
    {
      name: 'gtag (Google Consent Mode)',
      provider: 'Google (Optional — only if configured)',
      domain: 'googletagmanager.com',
      purpose: 'Traffic & conversion analytics; disabled by default until Analytics/Marketing consent is granted.',
      category: 'Analytics / Marketing',
      expiry: 'Up to 2 years (only when consented)',
      thirdParty: 'Yes (only after explicit consent)',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F3F6FB] py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <div className="bg-white rounded-[28px] p-7 sm:p-12 border border-[#EAEFF6] shadow-[0_4px_24px_rgba(11,31,58,0.03)] space-y-10">
          {/* Header */}
          <div className="border-b border-slate-100 pb-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#0A6CFF]/10 text-[#0A6CFF] flex items-center justify-center shrink-0">
                  <Cookie className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.15em] text-[#0A6CFF]">
                    B2B LINK OÜ &bull; ePrivacy &amp; GDPR Specification
                  </span>
                  <h1 className="text-[24px] sm:text-[30px] font-black text-[#0B1F3A] tracking-tight leading-tight">
                    Cookie Policy &amp; Storage Inventory
                  </h1>
                </div>
              </div>
              <OpenCookieSettingsButton />
            </div>

            <p className="text-[14.5px] text-[#475569] leading-relaxed">
              This Cookie Policy explains every cookie and browser storage key used on B2B LINK across public pages, registration, and signed-in member dashboards, as well as how your consent choices are enforced.
            </p>
          </div>

          {/* 7. Live Inventory */}
          <section className="space-y-3">
            <h2 className="text-[18px] font-extrabold text-[#0B1F3A]">
              1. Live Cookie &amp; Browser Storage Inventory
            </h2>
            <p className="text-[13.5px] text-[#475569]">
              B2B LINK does <strong>not</strong> load advertising pixels or third-party tracking scripts on public, registration, or signed-in pages without explicit consent.
            </p>
            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="bg-[#0B1F3A] text-white">
                  <tr>
                    <th className="py-2.5 px-3 font-bold">Name</th>
                    <th className="py-2.5 px-3 font-bold">Provider</th>
                    <th className="py-2.5 px-3 font-bold">Domain</th>
                    <th className="py-2.5 px-3 font-bold">Purpose</th>
                    <th className="py-2.5 px-3 font-bold">Category</th>
                    <th className="py-2.5 px-3 font-bold">Expiry</th>
                    <th className="py-2.5 px-3 font-bold">3rd Party Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {inventory.map((row) => (
                    <tr key={row.name} className="odd:bg-white even:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0B1F3A]">{row.name}</td>
                      <td className="py-2.5 px-3">{row.provider}</td>
                      <td className="py-2.5 px-3">{row.domain}</td>
                      <td className="py-2.5 px-3">{row.purpose}</td>
                      <td className="py-2.5 px-3 font-semibold">{row.category}</td>
                      <td className="py-2.5 px-3">{row.expiry}</td>
                      <td className="py-2.5 px-3">{row.thirdParty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 8. Consent Behaviour */}
          <section className="space-y-3">
            <h2 className="text-[18px] font-extrabold text-[#0B1F3A]">
              2. Consent Behaviour &amp; Withdrawal
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px] text-[#475569]">
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-1.5">
                <div className="font-extrabold text-[#0B1F3A]">Before a Choice is Made</div>
                <p>Only strictly necessary authentication and security state operates. All optional categories (<code>functional</code>, <code>analytics</code>, <code>marketing</code>) default to <code>false</code> (denied).</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-1.5">
                <div className="font-extrabold text-[#0B1F3A]">After &ldquo;Reject Non-Essential&rdquo;</div>
                <p>Saves <code>{`{ necessary: true, functional: false, analytics: false, marketing: false }`}</code> and syncs <code>denied</code> to Google Consent Mode (<code>gtag</code> if loaded).</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-1.5">
                <div className="font-extrabold text-[#0B1F3A]">After &ldquo;Accept All&rdquo;</div>
                <p>Saves <code>true</code> for functional, analytics, and marketing categories, persists for 365 days across refreshes, and dispatches <code>b2b_cookie_consent_update</code>.</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200 space-y-1.5">
                <div className="font-extrabold text-[#0B1F3A]">Changing or Withdrawing Consent</div>
                <p>Click <strong>Cookie Settings</strong> in the footer (or above) at any time. Updating or withdrawing consent immediately updates <code>localStorage</code>, the <code>b2b_cookie_consent</code> cookie, and revokes optional <code>gtag</code> consent flags, persisting across refreshes.</p>
              </div>
            </div>
          </section>

          {/* Footer Navigation */}
          <div className="pt-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0A6CFF] hover:text-[#0857CF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Homepage</span>
            </Link>
            <div className="flex items-center gap-4 text-xs font-bold text-[#5B6B82]">
              <Link href="/privacy-policy" className="text-[#0A6CFF] hover:underline">
                Privacy Policy
              </Link>
              <span>&bull;</span>
              <Link href="/terms-and-conditions" className="text-[#0A6CFF] hover:underline">
                Terms &amp; Conditions
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
