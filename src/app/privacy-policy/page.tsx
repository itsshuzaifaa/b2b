import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PrivacyDocument } from '@/components/legal/PrivacyDocument';

export const metadata: Metadata = {
  title: 'Privacy Policy | B2B LINK OÜ',
  description:
    'GDPR-compliant Privacy Policy for B2B LINK OÜ: data collected, verification & payments, visibility matrix, service providers, retention, and automated decisions.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#F3F6FB] py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="bg-white rounded-[28px] p-7 sm:p-12 border border-[#EAEFF6] shadow-[0_4px_24px_rgba(11,31,58,0.03)]">
          <PrivacyDocument />

          {/* Platform Data, Security & Transparency Appendix */}
          <div className="mt-12 pt-10 border-t border-slate-200 space-y-10 text-[#334155]">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-[0.15em] text-[#0A6CFF]">
                Platform Transparency Schedules
              </span>
              <h2 className="text-[22px] sm:text-[26px] font-black text-[#0B1F3A] mt-1">
                Detailed Data Processing Schedules
              </h2>
            </div>

            {/* 1. Data Collected */}
            <section className="space-y-3">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                1. Personal Data Collected Across Platform Flows
              </h3>
              <p className="text-[13.5px] text-[#475569]">
                Required fields (marked <code>*</code> in forms) must be provided to create an account, pass business vetting, or publish listings. If required fields are left blank, form submission is blocked and account activation or listing publication cannot proceed.
              </p>
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead className="bg-[#0B1F3A] text-white">
                    <tr>
                      <th className="py-2.5 px-3.5 font-bold">Flow</th>
                      <th className="py-2.5 px-3.5 font-bold">Data Collected</th>
                      <th className="py-2.5 px-3.5 font-bold">Required vs. Optional</th>
                      <th className="py-2.5 px-3.5 font-bold">External Sources</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Registration &amp; Auth</td>
                      <td className="py-2.5 px-3.5">Contact name, business email, password hash, company name, country, selected tier.</td>
                      <td className="py-2.5 px-3.5">Name, email, password, company name, and Legal/Privacy consent are required.</td>
                      <td className="py-2.5 px-3.5">None (user-supplied).</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Business Verification</td>
                      <td className="py-2.5 px-3.5">Company registration number, VAT number, business address, telephone, trading categories.</td>
                      <td className="py-2.5 px-3.5">Registration/VAT &amp; contact phone required for seller/buyer approval.</td>
                      <td className="py-2.5 px-3.5">Public national company &amp; EU VIES VAT registries (cross-checked by Admin).</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Profiles &amp; Listings</td>
                      <td className="py-2.5 px-3.5">Company profile, product titles, EAN/SKU codes, pricing, quantities, condition, WTB requests.</td>
                      <td className="py-2.5 px-3.5">Title, quantity, and price/pricing type required; website/notes optional.</td>
                      <td className="py-2.5 px-3.5">None.</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Matching, Quotes &amp; Messages</td>
                      <td className="py-2.5 px-3.5">Match records, unlock events, quotation prices/terms, in-app inquiry threads.</td>
                      <td className="py-2.5 px-3.5">Quote price/quantity and message body required when submitting.</td>
                      <td className="py-2.5 px-3.5">Generated automatically from member listings &amp; WTB requests.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Billing, Support &amp; Logs</td>
                      <td className="py-2.5 px-3.5">Subscription tier, Wise payment references, invoice records, support queries, IP/rate-limit &amp; auth logs.</td>
                      <td className="py-2.5 px-3.5">Billing details required for paid Silver/Gold plans; IP/auth logs automatic.</td>
                      <td className="py-2.5 px-3.5">Wise Business transfer confirmations.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* 2. Verification & Payments */}
            <section className="space-y-2.5">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                2. Verification Documents &amp; Payment Processing
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-[13.5px] text-[#475569]">
                <li>
                  <strong>Verification Access &amp; Storage:</strong> Company registration numbers, VAT numbers, and compliance records are stored in our PostgreSQL database (Supabase) with strict Row-Level Security and are accessible only to the account owner and authorized B2B LINK Administrators during vetting.
                </li>
                <li>
                  <strong>Payment Processing:</strong> Paid memberships (Silver &euro;79/mo, Gold &euro;179/mo) are settled via Wise Business bank transfer or configured checkout. B2B LINK <strong>never stores full card numbers or CVC codes</strong> on its servers—only subscription status, plan tier, card brand/last-4 display label (where applicable in UI), invoice numbers, and Wise payment references.
                </li>
              </ul>
            </section>

            {/* 3. Who Can See What */}
            <section className="space-y-3">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                3. Visibility Matrix (Who Can See What)
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead className="bg-[#0B1F3A] text-white">
                    <tr>
                      <th className="py-2.5 px-3.5 font-bold">Data Category</th>
                      <th className="py-2.5 px-3.5 font-bold">Public Visitors</th>
                      <th className="py-2.5 px-3.5 font-bold">Signed-In Members</th>
                      <th className="py-2.5 px-3.5 font-bold">After Match &amp; Unlock</th>
                      <th className="py-2.5 px-3.5 font-bold">Admin Only</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Public Board Listings (WTS/WTB)</td>
                      <td className="py-2.5 px-3.5">Product title, price, qty, condition</td>
                      <td className="py-2.5 px-3.5">Full listing specs &amp; inquiry trigger</td>
                      <td className="py-2.5 px-3.5">Full listing + counterparty link</td>
                      <td className="py-2.5 px-3.5">Moderation &amp; all statuses</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Smart Trade Matches</td>
                      <td className="py-2.5 px-3.5">Not visible</td>
                      <td className="py-2.5 px-3.5">Only your own match previews (product/SKU hidden until unlocked)</td>
                      <td className="py-2.5 px-3.5">Full product title, EAN/SKU, buyer/seller contact details</td>
                      <td className="py-2.5 px-3.5">Platform-wide match oversight</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Company Contact &amp; Credentials</td>
                      <td className="py-2.5 px-3.5">Hidden</td>
                      <td className="py-2.5 px-3.5">Hidden (anonymised label)</td>
                      <td className="py-2.5 px-3.5">Company name, contact email &amp; phone revealed to paired trader</td>
                      <td className="py-2.5 px-3.5">Full profile, VAT, registration #, approval status</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Messages &amp; Quotations</td>
                      <td className="py-2.5 px-3.5">Not visible</td>
                      <td className="py-2.5 px-3.5">Only threads you participate in</td>
                      <td className="py-2.5 px-3.5">Direct messaging &amp; binding quote exchange</td>
                      <td className="py-2.5 px-3.5">Support / dispute review</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* 4. Service Providers & Hosting */}
            <section className="space-y-3">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                4. Service Providers, Hosting &amp; International Transfers
              </h3>
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead className="bg-[#0B1F3A] text-white">
                    <tr>
                      <th className="py-2.5 px-3.5 font-bold">Provider</th>
                      <th className="py-2.5 px-3.5 font-bold">Purpose</th>
                      <th className="py-2.5 px-3.5 font-bold">Data Received</th>
                      <th className="py-2.5 px-3.5 font-bold">Region &amp; Safeguards</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Vercel</td>
                      <td className="py-2.5 px-3.5">Web hosting &amp; serverless API</td>
                      <td className="py-2.5 px-3.5">HTTP requests, session cookies, IP headers</td>
                      <td className="py-2.5 px-3.5">Global Edge / EU &amp; US (EU-US DPF &amp; SCCs)</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Supabase</td>
                      <td className="py-2.5 px-3.5">PostgreSQL database, Auth &amp; Storage</td>
                      <td className="py-2.5 px-3.5">Accounts, profiles, listings, WTBs, quotes, messages, invoices</td>
                      <td className="py-2.5 px-3.5">EU/Cloud region with TLS/AES-256 &amp; DPA/SCCs</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Upstash Redis</td>
                      <td className="py-2.5 px-3.5">Rate limiting &amp; short-lived OTP codes</td>
                      <td className="py-2.5 px-3.5">IP/user rate-limit keys, temporary email verification codes</td>
                      <td className="py-2.5 px-3.5">Serverless Redis with TLS &amp; DPA/SCCs</td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold">Resend</td>
                      <td className="py-2.5 px-3.5">Transactional &amp; match alert emails</td>
                      <td className="py-2.5 px-3.5">Recipient email, contact name, match/OTP/quote email body</td>
                      <td className="py-2.5 px-3.5">TLS transport &amp; GDPR DPA/SCCs</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-semibold">Wise Business</td>
                      <td className="py-2.5 px-3.5">Bank transfer membership settlement</td>
                      <td className="py-2.5 px-3.5">Company name, IBAN/payment reference, EUR/GBP amount</td>
                      <td className="py-2.5 px-3.5">EEA/UK regulated financial institution</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* 5. Retention & Deletion */}
            <section className="space-y-2.5">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                5. Retention &amp; Account Deletion
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-[13.5px] text-[#475569]">
                <li><strong>Accounts &amp; Verification Data:</strong> Retained while your account is active. When you delete your account via Dashboard Settings, your user account, company profile, listings, WTB requests, and messages are purged immediately, except records required by statutory accounting law.</li>
                <li><strong>Listings Lifecycle:</strong> Active WTS listings run for <strong>14 days</strong> before moving to Unpublished status, with a <strong>30-day recovery window</strong> before permanent deletion.</li>
                <li><strong>Invoices &amp; Financial Records:</strong> Tax and payment records are retained for <strong>7 years</strong> in accordance with Estonian Accounting Act obligations.</li>
                <li><strong>OTP &amp; Security Logs:</strong> Verification OTPs expire automatically within minutes in Redis; infrastructure logs rotate on standard provider schedules.</li>
              </ul>
            </section>

            {/* 6. Emails & Automated Decisions */}
            <section className="space-y-2.5">
              <h3 className="text-[17px] font-extrabold text-[#0B1F3A]">
                6. Emails &amp; Automated Decisions
              </h3>
              <ul className="list-disc pl-5 space-y-1.5 text-[13.5px] text-[#475569]">
                <li><strong>Transactional &amp; Match Emails:</strong> Verification codes, password resets, account approval notices, listing expiry alerts, and Buyer-Seller match notifications are sent as core service communications.</li>
                <li><strong>Marketing &amp; Campaigns:</strong> Promotional emails are sent only where permitted and include an unsubscribe option or preference control.</li>
                <li><strong>No Solely Automated Account Rejections:</strong> All company vetting, approvals, rejections, and suspensions are reviewed by a human Administrator. Automated systems are limited to barcode/keyword trade matching, rate-limit abuse protection, and the 14-day/30-day listing lifecycle timer.</li>
              </ul>
            </section>
          </div>

          {/* Footer Navigation */}
          <div className="mt-10 pt-6 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0A6CFF] hover:text-[#0857CF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Homepage</span>
            </Link>
            <div className="flex items-center gap-4 text-xs font-bold text-[#5B6B82]">
              <Link href="/cookie-policy" className="text-[#0A6CFF] hover:underline">
                Cookie Policy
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
