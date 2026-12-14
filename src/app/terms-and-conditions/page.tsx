import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { TermsDocument } from '@/components/legal/TermsDocument';

export const metadata: Metadata = {
  title: 'Terms & Conditions | B2B LINK OÜ',
  description:
    'Commercial Terms and Conditions governing access to and use of the B2B LINK OÜ wholesale trading platform.',
};

export default function TermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-[#F3F6FB] py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="bg-white rounded-[28px] p-7 sm:p-12 border border-[#EAEFF6] shadow-[0_4px_24px_rgba(11,31,58,0.03)]">
          <TermsDocument />

          <div className="mt-10 pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0A6CFF] hover:text-[#0857CF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Homepage</span>
            </Link>
            <div className="flex items-center gap-5 text-sm font-semibold text-[#475569]">
              <Link href="/privacy-policy" className="hover:text-[#0A6CFF] transition-colors">
                Privacy Policy
              </Link>
              <Link href="/cookie-policy" className="hover:text-[#0A6CFF] transition-colors">
                Cookie Policy
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
