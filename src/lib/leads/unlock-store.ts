'use client';

import type { MembershipTier } from '@/types/database';

export type UnlockTargetType = 'match' | 'inquiry' | 'product' | 'wtb' | 'lead';

export const UNLOCK_EVENT_NAME = 'b2b_lead_unlock_update';

export interface UnlockState {
  companyId: string | null;
  loaded: boolean;
  unlockedIds: string[];
  tier: MembershipTier;
  used: number;
  limit: number | null;
  remaining: number;
  unlimited: boolean;
}

export interface UnlockActionResult {
  success: boolean;
  remaining: number;
  alreadyUnlocked?: boolean;
  code?: string;
  error?: string;
  contact?: {
    companyName?: string | null;
    contactName?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
}

let serverState: UnlockState = {
  companyId: null,
  loaded: false,
  unlockedIds: [],
  tier: 'bronze',
  used: 0,
  limit: 2,
  remaining: 0,
  unlimited: false,
};

let inFlightFetch: Promise<UnlockState> | null = null;
const inFlightUnlocks = new Map<string, Promise<UnlockActionResult>>();

export function broadcastUnlockUpdate(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UNLOCK_EVENT_NAME));
  }
}

export function clearUnlockCache(): void {
  serverState = {
    companyId: null,
    loaded: false,
    unlockedIds: [],
    tier: 'bronze',
    used: 0,
    limit: 2,
    remaining: 0,
    unlimited: false,
  };
  inFlightFetch = null;
  inFlightUnlocks.clear();
  broadcastUnlockUpdate();
}

/**
 * Fetches authoritative contact unlock state & quota from GET /api/unlocks.
 * Fails closed on network or server errors without falling back to browser storage.
 */
export async function fetchUnlockState(companyId: string, force = false): Promise<UnlockState> {
  if (typeof window === 'undefined' || !companyId) {
    return { ...serverState, companyId: companyId || null, loaded: false, unlockedIds: [] };
  }

  if (!force && serverState.loaded && serverState.companyId === companyId) {
    return serverState;
  }

  if (!force && inFlightFetch && serverState.companyId === companyId) {
    return inFlightFetch;
  }

  const targetCompanyId = companyId;
  const reqPromise = (async (): Promise<UnlockState> => {
    try {
      const res = await fetch('/api/unlocks', { cache: 'no-store' });
      if (!res.ok) {
        serverState = {
          companyId: targetCompanyId,
          loaded: false,
          unlockedIds: [],
          tier: serverState.tier,
          used: 0,
          limit: serverState.limit,
          remaining: 0,
          unlimited: false,
        };
        return serverState;
      }

      const data = await res.json();
      const unlimited = Boolean(data?.unlimited);
      const remaining = unlimited ? Infinity : Math.max(0, Number(data?.remaining ?? 0));

      serverState = {
        companyId: targetCompanyId,
        loaded: true,
        unlockedIds: Array.isArray(data?.unlockedIds) ? data.unlockedIds.map(String) : [],
        tier: (data?.tier || 'bronze') as MembershipTier,
        used: Number(data?.used ?? 0),
        limit: unlimited ? null : Number(data?.limit ?? 2),
        remaining,
        unlimited,
      };
      broadcastUnlockUpdate();
      return serverState;
    } catch {
      serverState = {
        companyId: targetCompanyId,
        loaded: false,
        unlockedIds: [],
        tier: serverState.tier,
        used: 0,
        limit: serverState.limit,
        remaining: 0,
        unlimited: false,
      };
      return serverState;
    } finally {
      inFlightFetch = null;
    }
  })();

  serverState.companyId = targetCompanyId;
  inFlightFetch = reqPromise;
  return reqPromise;
}

/**
 * Returns unlocked target IDs from the server-synchronized state (fail-closed).
 */
export function getUnlockedLeadIds(companyId: string): string[] {
  if (!companyId || !serverState.loaded || serverState.companyId !== companyId) {
    return [];
  }
  return serverState.unlockedIds;
}

/**
 * Checks if a specific target ID is unlocked in the server-synchronized state.
 */
export function isLeadUnlocked(companyId: string, leadId: string): boolean {
  if (!companyId || !leadId || !serverState.loaded || serverState.companyId !== companyId) {
    return false;
  }
  return serverState.unlockedIds.includes(leadId);
}

/**
 * Returns whether authoritative unlock state has finished loading from the server for this company.
 */
export function isUnlockStateLoaded(companyId: string): boolean {
  return Boolean(companyId && serverState.loaded && serverState.companyId === companyId);
}

/**
 * Returns remaining unlocks from the server-synchronized state.
 */
export function getRemainingUnlocks(companyId: string, tier: MembershipTier = 'bronze'): number {
  if (!companyId || !serverState.loaded || serverState.companyId !== companyId) {
    return tier === 'gold' ? Infinity : 0;
  }
  return serverState.unlimited ? Infinity : Math.max(0, serverState.remaining);
}

/**
 * Checks whether the company has exhausted its server-side contact unlock quota.
 */
export function hasExhaustedUnlocks(companyId: string, tier: MembershipTier = 'bronze'): boolean {
  const remaining = getRemainingUnlocks(companyId, tier);
  return remaining <= 0;
}

/**
 * Persists a contact unlock via POST /api/unlocks with atomic server-side quota enforcement.
 * Deduplicates concurrent clicks for the same target ID.
 */
export async function unlockLeadOnServer(params: {
  companyId: string;
  targetId: string;
  targetType?: UnlockTargetType;
  wtbId?: string;
  wtsProductId?: string;
}): Promise<UnlockActionResult> {
  const { companyId, targetId, targetType = 'lead', wtbId, wtsProductId } = params;

  if (typeof window === 'undefined') {
    return { success: false, remaining: 0, error: 'Cannot unlock on server' };
  }
  if (!companyId || !targetId) {
    return { success: false, remaining: 0, error: 'Missing company or target identifier.' };
  }

  const dedupeKey = `${companyId}:${targetId}`;
  const existingReq = inFlightUnlocks.get(dedupeKey);
  if (existingReq) {
    return existingReq;
  }

  const reqPromise = (async (): Promise<UnlockActionResult> => {
    try {
      const res = await fetch('/api/unlocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetId,
          targetType,
          wtbId,
          wtsProductId,
        }),
      });

      const data = await res.json().catch(() => null);
      const unlimited = Boolean(data?.unlimited);
      const remaining = unlimited ? Infinity : Math.max(0, Number(data?.remaining ?? 0));

      if (!res.ok || !data?.success) {
        if (typeof data?.used === 'number') {
          serverState = {
            ...serverState,
            companyId,
            loaded: true,
            used: data.used,
            limit: unlimited ? null : Number(data?.limit ?? serverState.limit ?? 2),
            remaining,
            unlimited,
          };
          broadcastUnlockUpdate();
        }

        return {
          success: false,
          remaining,
          code: data?.code,
          error: data?.error || 'Failed to unlock contact. Please try again.',
        };
      }

      const savedId = String(data.targetId || targetId);
      const nextUnlockedIds = serverState.companyId === companyId && serverState.loaded
        ? Array.from(new Set([...serverState.unlockedIds, savedId]))
        : [savedId];

      serverState = {
        companyId,
        loaded: true,
        unlockedIds: nextUnlockedIds,
        tier: (data.tier || serverState.tier || 'bronze') as MembershipTier,
        used: Number(data.used ?? nextUnlockedIds.length),
        limit: unlimited ? null : Number(data.limit ?? serverState.limit ?? 2),
        remaining,
        unlimited,
      };
      broadcastUnlockUpdate();

      return {
        success: true,
        remaining,
        alreadyUnlocked: Boolean(data.alreadyUnlocked),
        contact: data.contact || null,
      };
    } catch {
      return {
        success: false,
        remaining: getRemainingUnlocks(companyId),
        error: 'Unable to reach unlock service. Please try again.',
      };
    } finally {
      inFlightUnlocks.delete(dedupeKey);
    }
  })();

  inFlightUnlocks.set(dedupeKey, reqPromise);
  return reqPromise;
}
