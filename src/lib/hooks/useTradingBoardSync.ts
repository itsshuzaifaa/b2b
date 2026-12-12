'use client';

import { useEffect, useRef } from 'react';

const BOARD_SYNC_EVENTS = [
  'b2b_wtb_created',
  'b2b_listing_created',
  'b2b_listings_updated',
  'b2b_admin_update',
  'storage',
] as const;

/**
 * Shared hook to synchronize trading board views on listing/admin/storage events.
 * Coalesces rapid bursts of events to prevent duplicate /api/products fetches.
 */
export function useTradingBoardSync(onRefresh: () => void | Promise<void>, deps: readonly unknown[] = []): void {
  const callbackRef = useRef(onRefresh);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    callbackRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    void callbackRef.current();

    const handleSync = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void callbackRef.current();
      }, 100);
    };

    for (const evt of BOARD_SYNC_EVENTS) {
      window.addEventListener(evt, handleSync);
    }

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      for (const evt of BOARD_SYNC_EVENTS) {
        window.removeEventListener(evt, handleSync);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
