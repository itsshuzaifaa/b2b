'use client';

import React from 'react';
import { Sliders } from 'lucide-react';
import { openCookiePreferences } from '@/lib/cookies/consent';

export function OpenCookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={openCookiePreferences}
      className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0A6CFF] hover:bg-[#0857CF] text-white text-xs font-bold transition shadow-xs cursor-pointer shrink-0"
    >
      <Sliders className="w-3.5 h-3.5" />
      <span>Open Cookie Settings</span>
    </button>
  );
}
