import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { CookieDocument } from '@/components/legal/CookieDocument';
import { OpenCookieSettingsButton } from '@/components/cookies/OpenCookieSettingsButton';

export const metadata: Metadata = {
  title: 'Cookie Policy | B2B LINK OÜ',
  description:
    'Cookie Policy and consent preferences for the B2B LINK OÜ wholesale trading platform.',
};

export default function CookiePolicyPage() {
  return (
    <div className="min-h-screen bg-[#F3F6FB] py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="bg-white rounded-[28px] p-7 sm:p-12 border border-[#EAEFF6] shadow-[0_4px_24px_rgba(11,31,58,0.03)]">
          <CookieDocument />

          <div className="mt-8 p-5 rounded-2xl bg-[#F8FAFC] border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-[15px] font-bold text-[#0B1F3A]">Manage Cookie Preferences</h3>
              <p className="text-[13.5px] text-[#475569] mt-0.5">
                Review or update your optional cookie preferences at any time.
              </p>
            </div>
            <OpenCookieSettingsButton />
          </div>

          <div className="mt-10 pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0A6CFF] hover:text-[#0857CF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Homepage</span>
            </Link>
            <div className="flex items-center gap-5 text-sm font-semibold text-[#475569]">
              <Link href="/terms-and-conditions" className="hover:text-[#0A6CFF] transition-colors">
                Terms &amp; Conditions
              </Link>
              <Link href="/privacy-policy" className="hover:text-[#0A6CFF] transition-colors">
                Privacy Policy
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
