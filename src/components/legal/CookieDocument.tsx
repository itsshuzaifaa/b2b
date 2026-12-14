'use client';

import React from 'react';
import { Cookie, ShieldCheck, SlidersHorizontal, CheckCircle2 } from 'lucide-react';

export function CookieDocument() {
  return (
    <div className="space-y-8 text-[#334155] leading-relaxed">
      {/* Header Title */}
      <div className="border-b border-slate-100 pb-6 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#0A6CFF]/10 text-[#0A6CFF] flex items-center justify-center shrink-0">
            <Cookie className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-extrabold uppercase tracking-[0.15em] text-[#0A6CFF]">
              B2B LINK OÜ &bull; Cookie Notice
            </span>
            <h1 className="text-[24px] sm:text-[30px] font-black text-[#0B1F3A] tracking-tight leading-tight">
              Cookie Policy
            </h1>
          </div>
        </div>

        <p className="text-[15px] text-[#475569] leading-relaxed pt-1">
          B2B LINK OÜ uses a minimal set of cookies and browser storage to keep your account secure, remember your preferences, and operate the trading platform reliably.
        </p>
      </div>

      {/* Section 1 */}
      <section className="space-y-3">
        <h2 className="text-[18px] sm:text-[19px] font-extrabold text-[#0B1F3A] tracking-tight flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#EBF3FF] text-[#0A6CFF] text-[13px] flex items-center justify-center font-black">
            1
          </span>
          <span>Types of Cookies We Use</span>
        </h2>

        <div className="grid grid-cols-1 gap-3 pl-0 sm:pl-9">
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200">
            <div className="flex items-center gap-2 font-bold text-[15px] text-[#0B1F3A]">
              <ShieldCheck className="w-4 h-4 text-[#0A6CFF]" />
              <span>Strictly Necessary (Always Active)</span>
            </div>
            <p className="text-[14px] text-[#475569] mt-1">
              Required for sign-in sessions, account security, CSRF protection, and saving your cookie consent choice. The platform cannot function without these.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200">
            <div className="flex items-center gap-2 font-bold text-[15px] text-[#0B1F3A]">
              <SlidersHorizontal className="w-4 h-4 text-[#0A6CFF]" />
              <span>Functional Preferences</span>
            </div>
            <p className="text-[14px] text-[#475569] mt-1">
              Remembers interface settings such as dashboard sidebar layout and pinned admin chats so your workspace stays organized across visits.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-slate-200">
            <div className="flex items-center gap-2 font-bold text-[15px] text-[#0B1F3A]">
              <CheckCircle2 className="w-4 h-4 text-[#0A6CFF]" />
              <span>Optional Analytics &amp; Marketing (Off by Default)</span>
            </div>
            <p className="text-[14px] text-[#475569] mt-1">
              Used only if you explicitly choose <strong>Accept All</strong> in Cookie Settings. We do not sell your data or run third-party ad networks.
            </p>
          </div>
        </div>
      </section>

      {/* Section 2 */}
      <section className="space-y-2.5">
        <h2 className="text-[18px] sm:text-[19px] font-extrabold text-[#0B1F3A] tracking-tight flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#EBF3FF] text-[#0A6CFF] text-[13px] flex items-center justify-center font-black">
            2
          </span>
          <span>Your Consent &amp; Control</span>
        </h2>
        <ul className="space-y-2 text-[14.5px] text-[#475569] pl-4 sm:pl-9 list-disc list-inside">
          <li>No optional cookies or tracking scripts load before you make a choice.</li>
          <li>Clicking <strong>Reject Non-Essential</strong> keeps only strictly necessary cookies active.</li>
          <li>You can update or withdraw your consent anytime via <strong>Cookie Settings</strong> in the footer or through your browser settings.</li>
        </ul>
      </section>

      {/* Section 3 */}
      <section className="space-y-2">
        <h2 className="text-[18px] sm:text-[19px] font-extrabold text-[#0B1F3A] tracking-tight flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#EBF3FF] text-[#0A6CFF] text-[13px] flex items-center justify-center font-black">
            3
          </span>
          <span>Questions</span>
        </h2>
        <p className="text-[14.5px] text-[#475569] pl-0 sm:pl-9">
          For any privacy or cookie inquiries, contact{' '}
          <a href="mailto:support@b2blink.eu" className="text-[#0A6CFF] font-semibold hover:underline">
            support@b2blink.eu
          </a>
          .
        </p>
      </section>
    </div>
  );
}
