'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Mail, ShieldCheck, Globe, ArrowUpRight, Cookie } from 'lucide-react';
import { LegalModal } from '@/components/modals/LegalModal';

export function Footer() {
  const pathname = usePathname();
  const [legalModalType, setLegalModalType] = useState<'terms' | 'privacy' | 'cookie' | null>(null);

  if (pathname.startsWith('/dashboard') || pathname.startsWith('/site-admin') || pathname.startsWith('/admin')) {
    return null;
  }

  return (
    <footer className="bg-[#050F1F] text-[#C8D4E6] border-t border-white/10">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 py-16 lg:py-20">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-12">
          {/* Brand & Registry Info */}
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-block bg-white rounded-2xl p-3 shadow-sm">
              <Link href="/" className="block">
                <Image
                  src="/b2b-link-logo-tight.png"
                  alt="B2B LINK OÜ"
                  width={150}
                  height={44}
                  className="h-8 w-auto object-contain"
                  style={{ width: 'auto' }}
                />
              </Link>
            </div>

            <p className="text-[15px] sm:text-[16px] text-[#DCE6F5] leading-relaxed max-w-md font-medium">
              The verified global B2B wholesale trading and Want-To-Buy demand network. Connect directly with vetted suppliers and buyers with 0% transaction commission.
            </p>

            <div className="space-y-1.5 text-[14.5px] text-[#B7C4D8] leading-relaxed">
              <p className="font-bold text-white">B2B LINK OÜ</p>
              <p>Registered in the Republic of Estonia &bull; Registry Code EE-10293845</p>
              <p>Sepapaja 6, Tallinn 15551, Harjumaa, Estonia</p>
            </div>

            <div className="pt-1">
              <a
                href="mailto:support@b2blink.eu"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[14.5px] font-semibold text-[#38BDF8] transition-colors"
              >
                <Mail className="w-4 h-4 shrink-0" />
                <span>support@b2blink.eu</span>
              </a>
            </div>
          </div>

          {/* Marketplace Links */}
          <div className="lg:col-span-2 space-y-4">
            <h5 className="text-[13.5px] font-extrabold uppercase tracking-[0.14em] text-white">
              Marketplace
            </h5>
            <ul className="space-y-3 text-[15px] font-medium">
              <li>
                <Link href="/marketplace" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Browse Listings
                </Link>
              </li>
              <li>
                <Link href="/requests" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Buyer Requests
                </Link>
              </li>
              <li>
                <Link href="/#membership" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Membership
                </Link>
              </li>
              <li>
                <Link href="/about-us" className="text-[#CBD6E6] hover:text-white transition-colors">
                  About Network
                </Link>
              </li>
              <li>
                <Link href="/contact" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Contact Desk
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal & Compliance Links */}
          <div className="lg:col-span-3 space-y-4">
            <h5 className="text-[13.5px] font-extrabold uppercase tracking-[0.14em] text-white">
              Legal &amp; Compliance
            </h5>
            <ul className="space-y-3 text-[15px] font-medium">
              <li className="flex items-center justify-between gap-2">
                <Link href="/terms-and-conditions" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Terms &amp; Conditions
                </Link>
                <button
                  type="button"
                  onClick={() => setLegalModalType('terms')}
                  className="text-[12.5px] font-semibold text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                >
                  Quick view
                </button>
              </li>
              <li className="flex items-center justify-between gap-2">
                <Link href="/privacy-policy" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Privacy Policy
                </Link>
                <button
                  type="button"
                  onClick={() => setLegalModalType('privacy')}
                  className="text-[12.5px] font-semibold text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                >
                  Quick view
                </button>
              </li>
              <li className="flex items-center justify-between gap-2">
                <Link href="/cookie-policy" className="text-[#CBD6E6] hover:text-white transition-colors">
                  Cookie Policy
                </Link>
                <button
                  type="button"
                  onClick={() => setLegalModalType('cookie')}
                  className="text-[12.5px] font-semibold text-[#38BDF8] hover:underline cursor-pointer shrink-0"
                >
                  Quick view
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new CustomEvent('b2b_open_cookie_preferences'));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[#38BDF8] hover:underline text-left cursor-pointer font-semibold"
                >
                  <Cookie className="w-4 h-4" />
                  <span>Cookie Settings</span>
                </button>
              </li>
            </ul>
          </div>

          {/* Trust & Verification Card */}
          <div className="lg:col-span-2">
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3.5">
              <div className="inline-flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wider text-[#38BDF8]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Verified Trade</span>
              </div>
              <p className="text-[14px] text-[#CBD6E6] leading-relaxed">
                EU-registered platform with KYB vetting and GDPR-compliant data protection.
              </p>
              <Link
                href="/register"
                className="inline-flex items-center gap-1.5 text-[14px] font-bold text-white hover:text-[#38BDF8] transition-colors"
              >
                <Globe className="w-4 h-4" />
                <span>Join Network</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="mt-14 pt-8 border-t border-white/10 text-[14px] text-[#A8B8CF] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <p>
            &copy; 2026 B2B LINK OÜ. All rights reserved. Parties conduct their own due diligence.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] font-medium text-[#C8D4E6]">
            <Link href="/terms-and-conditions" className="hover:text-white transition-colors">
              Terms &amp; Conditions
            </Link>
            <span className="text-white/30">&bull;</span>
            <Link href="/privacy-policy" className="hover:text-white transition-colors">
              Privacy Policy
            </Link>
            <span className="text-white/30">&bull;</span>
            <Link href="/cookie-policy" className="hover:text-white transition-colors">
              Cookie Policy
            </Link>
            <span className="text-white/30">&bull;</span>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('b2b_open_cookie_preferences'));
                }
              }}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Cookie Settings
            </button>
          </div>
        </div>
      </div>

      <LegalModal
        isOpen={Boolean(legalModalType)}
        type={legalModalType}
        onClose={() => setLegalModalType(null)}
      />
    </footer>
  );
}
