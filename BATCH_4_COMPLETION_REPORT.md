# B2B LINK — Batch 4 Completion Report

**Date:** 2026-12-12  
**Scope:** Server-Side Contact Unlock Persistence & Atomic Quota Enforcement (**V07**)  
**Status:** Implemented and statically verified (`tsc`, `eslint`, `next build`, `git diff --check`)

---

## 1. Executive Summary

Batch 4 migrated contact unlock persistence and quota enforcement from browser `localStorage` (`b2b_unlocked_leads_<companyId>`) to PostgreSQL (`public.contact_unlocks`), enforced atomically via `public.unlock_contact_atomic()` and exposed through `/api/unlocks`. All client consumers (`unlock-store.ts`, `matches`, `inquiries`, `dashboard`, `dashboard/layout`, `marketplace/[id]`, `TradingBoardDetailModal`, `TradingMatchesWidget`, and `auth-context.tsx`) now synchronize against server state and fail closed if the server is unavailable.

---

## 2. Original V07 Issue & Resolution

- **Original Issue:** `src/lib/leads/unlock-store.ts` and `src/app/dashboard/layout.tsx` stored unlocked lead IDs in `localStorage` (`b2b_unlocked_leads_<companyId>`), allowing users to reset their Bronze (`2`) or Silver (`20`) unlock quotas by clearing browser storage, opening an incognito window, or switching devices.
- **Resolution:** Created `public.contact_unlocks`, `public.unlock_contact_atomic()`, `/api/unlocks` (`GET` & `POST`), and refactored `unlock-store.ts` + all 7 UI callers so the server and PostgreSQL are the sole authority for unlock history and quota enforcement.

---

## 3. Modified & Newly Created Files

### Newly Created in Batch 4
- `supabase/migrations/20261212_create_contact_unlocks.sql`
- `src/app/api/unlocks/route.ts`
- `BATCH_4_COMPLETION_REPORT.md` (this report)

### Modified in Batch 4
- `src/lib/rate-limit.ts` (added `'unlocks'` limiter: `30` / `1 m`)
- `src/lib/leads/unlock-store.ts`
- `src/app/dashboard/matches/page.tsx`
- `src/app/dashboard/inquiries/page.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/dashboard/layout.tsx`
- `src/app/marketplace/[id]/page.tsx`
- `src/components/modals/TradingBoardDetailModal.tsx`
- `src/components/dashboard/TradingMatchesWidget.tsx`
- `src/lib/auth/auth-context.tsx`

---

## 4. Database Migration Details

- **Migration File:** `supabase/migrations/20261212_create_contact_unlocks.sql`
- **Status:** Created in `supabase/migrations/` and reviewed; **not yet applied to a live/remote Supabase database** in this environment.
- **Existing Data Limitation:** Historical unlocks that existed only in end-user browser `localStorage` cannot be automatically recovered from the server; no fabricated unlock records or bonus quotas were generated.

---

## 5. Table Structure & Relationships

`public.contact_unlocks`:
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE`
- `unlocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL`
- `target_id text NOT NULL CHECK (char_length(trim(target_id)) > 0 AND char_length(target_id) <= 200)` (supports both UUID targets and composite match IDs such as `match-<prod8>-<wtb8>`)
- `target_type text NOT NULL CHECK (target_type IN ('match', 'inquiry', 'product', 'wtb', 'lead'))`
- `created_at timestamptz NOT NULL DEFAULT now()`
- `CONSTRAINT uq_contact_unlocks_company_type_target UNIQUE (company_id, target_type, target_id)`
- Indexes: `idx_contact_unlocks_company_created (company_id, created_at DESC)` and `idx_contact_unlocks_target_id (target_id)`.

---

## 6. RLS Policies & RPC Security

- **RLS:** `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on `public.contact_unlocks`.
- **Direct Table Access:** Following the project's `public.payments` convention (`20261110_create_payments.sql`), `public`, `anon`, and `authenticated` roles have zero direct table policies/access; all reads and mutations go strictly through `/api/unlocks` via `service_role`.
- **RPC Security (`public.unlock_contact_atomic`):**
  - `SECURITY DEFINER` with `SET search_path = public, pg_temp`.
  - Verifies `v_owner_user_id IS DISTINCT FROM p_user_id` against `public.companies.user_id` inside the `FOR UPDATE` lock as defense-in-depth.
  - Explicitly rejects unexpected non-empty `tier` values (`INVALID_TIER`) instead of silently downgrading them to Bronze.
  - `REVOKE ALL ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;`
  - `GRANT EXECUTE ON FUNCTION public.unlock_contact_atomic(uuid, uuid, text, text) TO service_role;`

---

## 7. Atomic Quota Enforcement

Inside `public.unlock_contact_atomic(p_company_id, p_user_id, p_target_id, p_target_type)`:
1. Acquires a row-level lock on `public.companies` (`SELECT ... FROM public.companies WHERE id = p_company_id FOR UPDATE`), serializing concurrent unlock requests for the same company.
2. Checks whether `(p_company_id, v_clean_target)` already exists in `public.contact_unlocks`. If so, returns `already_unlocked: true` without consuming quota.
3. Computes quota strictly from `public.companies.tier`.
4. Counts existing rows in `public.contact_unlocks` for `p_company_id`; if `v_limit >= 0 AND v_used >= v_limit`, returns `QUOTA_EXHAUSTED` without inserting.
5. Inserts with `ON CONFLICT (company_id, target_id) DO NOTHING` and returns the updated `used` and `remaining` counts.

---

## 8. Bronze & Silver Quota Behavior

- **Bronze (`tier = 'bronze'` or default):** `2` contact unlocks (`TIER_LIMITS.bronze.contactUnlocks = 2`). Third new unlock is rejected with HTTP `403` (`QUOTA_EXHAUSTED`).
- **Silver (`tier = 'silver'`):** `20` contact unlocks (`TIER_LIMITS.silver.contactUnlocks = 20`). Twenty-first new unlock is rejected with HTTP `403` (`QUOTA_EXHAUSTED`).

---

## 9. Other Membership-Tier Behavior

- **Gold (`tier = 'gold'`):** `TIER_LIMITS.gold.contactUnlocks = Infinity` (represented as `-1` in SQL and `unlimited: true, limit: null, remaining: null` in JSON). Unlocks are still persisted in `public.contact_unlocks` for cross-device history and auditability without blocking on quota.

---

## 10. API Endpoint Documentation (`/api/unlocks`)

### `GET /api/unlocks`
- Auth: `requireApprovedUser()` (session-derived `auth.company.id`).
- Response (`200`): `{ success: true, unlockedIds, unlocks, tier, used, limit, remaining, unlimited }`.
- Errors: `401`/`403` (auth/missing company), `500` (generic DB error).

### `POST /api/unlocks`
- Auth & Rate Limit: `requireApprovedUser()`, `enforceRateLimit(req, 'unlocks', companyId)` (`30` / `1 m`).
- Body: `{ targetId, targetType, wtbId?, wtsProductId? }`.
- Authorization: Verifies target existence and marketplace/participant access for `product`, `wtb`, `inquiry`, `match` (`wtbId` + `wtsProductId` ownership & composite ID check), and `lead` before calling `unlock_contact_atomic`.
- Responses: `200` (unlocked + `contact`), `400` (invalid target), `403` (`QUOTA_EXHAUSTED` or unauthorized target, without `contact`), `404` (target not found), `429` (rate limit), `500` (generic DB/RPC error, without `contact`).

---

## 11. Changes to `src/lib/leads/unlock-store.ts`

- Removed all `localStorage` reads/writes for unlock state and quota.
- Added `fetchUnlockState(companyId, force?)` (deduplicated via `inFlightFetch`, failing closed on error).
- Added `unlockLeadOnServer({ companyId, targetId, targetType, wtbId, wtsProductId })` (deduplicated per `${companyId}:${targetId}` via `inFlightUnlocks`, broadcasting `UNLOCK_EVENT_NAME` on update).
- Kept `getUnlockedLeadIds()`, `isLeadUnlocked()`, `getRemainingUnlocks()`, and `hasExhaustedUnlocks()` reading strictly from the fail-closed server-synchronized state, plus `clearUnlockCache()` on logout.

---

## 12. UI Changes

Updated all unlock-store consumers without altering layout or styling:
- `src/app/dashboard/matches/page.tsx`: Syncs `fetchUnlockState(companyId)` on mount, subscribes to `UNLOCK_EVENT_NAME`, and awaits `unlockLeadOnServer(..., targetType: 'match', wtbId, wtsProductId)`.
- `src/app/dashboard/inquiries/page.tsx`: Syncs `fetchUnlockState(companyId)` on mount and awaits `unlockLeadOnServer(..., targetType: 'inquiry')`.
- `src/app/dashboard/page.tsx`: Queries `fetchUnlockState(company.id, true)` for dashboard unlock stats.
- `src/app/dashboard/layout.tsx`: Replaced `localStorage.getItem('b2b_unlocked_leads_...')` with `fetchUnlockState(company.id)` + `UNLOCK_EVENT_NAME`.
- `src/app/marketplace/[id]/page.tsx`: Syncs `fetchUnlockState(company.id)` and awaits `unlockLeadOnServer(..., targetType: 'product')`.
- `src/components/modals/TradingBoardDetailModal.tsx`: Syncs `fetchUnlockState(company.id)` and awaits `unlockLeadOnServer(..., targetType: isBuy ? 'wtb' : 'product')`.
- `src/components/dashboard/TradingMatchesWidget.tsx`: Syncs `fetchUnlockState(company.id)` and re-renders on `UNLOCK_EVENT_NAME`.
- `src/lib/auth/auth-context.tsx`: Calls `clearUnlockCache()` on logout.

---

## 13. Security Checks Performed

- Verified `Select-String` across `src/` for `b2b_unlocked_leads_` and `unlockLead(`: 0 remaining `unlockLead(` calls; `b2b_unlocked_leads_` only appears in `cookie-policy/page.tsx` and logout cleanup in `auth-context.tsx`.
- Verified `POST /api/unlocks` ignores client-supplied company IDs, tiers, or quotas, validates target ownership before RPC execution, and never returns `contact` on `403`/`500`.

---

## 14. Test Commands & Actual Results

| Check | Command | Actual Result |
|---|---|---|
| Diff Hygiene | `git diff --check` | **PASS** (exit code `0`) |
| TypeScript | `npx tsc --noEmit` | **PASS** (exit code `0`) |
| ESLint | `npm run lint` | **PASS** (exit code `0`, 0 errors, 550 pre-existing warnings) |
| Production Build | `npm run build` | **PASS** (exit code `0`; 72/72 routes compiled including `ƒ /api/unlocks`) |
| Legacy Usage Scan | `Select-String` on `b2b_unlocked_leads_` / `unlockLead(` | **PASS** (0 active callers remaining) |

---

## 15. Tests Not Executed & Why

- **Live Supabase / Browser E2E Tests:** Applying `20261212_create_contact_unlocks.sql` to a live database, testing Bronze (2) / Silver (20) / Gold (unlimited) flows, concurrent `POST /api/unlocks` race-condition stress tests, and browser refresh/`localStorage` clear tests were not executed because no live migration or destructive DB testing was run in this environment.

---

## 16. Remaining Risks or Concerns

- **Migration Deployment Required:** `supabase/migrations/20261212_create_contact_unlocks.sql` must be applied to Supabase before `/api/unlocks` is called in staging/production; until applied, `/api/unlocks` will fail closed (`500` on `GET`/`POST`).

---

## 17. Git Diff Summary

- **Tracked files modified (`git diff --stat`):** 39 files across Batches 1–4 (`1276 insertions(+), 656 deletions(-)`).
- **Untracked new files:** `supabase/migrations/20261212_create_contact_unlocks.sql`, `src/app/api/unlocks/route.ts`, `BATCH_4_COMPLETION_REPORT.md` (plus prior `20261212_atomic_account_deletion.sql`, `kyc-dispatch.ts`, `filter-utils.ts`, `image-upload.ts`, and prior batch reports).

---

## 18. Commit / Push / Deploy Confirmation

**No `git commit`, `git push`, or deployment was executed.** All changes remain in the local working tree for independent security verification and review.
