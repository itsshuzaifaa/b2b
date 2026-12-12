# B2B LINK — Batch 4 SQL Review & Corrections Report

**Date:** 2026-12-12  
**Target Migration:** `supabase/migrations/20261212_create_contact_unlocks.sql`  
**Status:** Corrected and statically verified (migration not applied to Supabase)

---

## 1. Target ID Uniqueness Findings

Inspection of `src/app/api/unlocks/route.ts` and the application data model across all five `target_type` values showed that target IDs are **not** guaranteed to be globally unique across types:

- `product`: `public.products.id` (UUID)
- `wtb`: `public.wtb_requests.id` (UUID)
- `inquiry`: `public.product_inquiries.id` (UUID)
- `lead`: either `public.products.id` or `public.wtb_requests.id` (UUID)
- `match`: `match-${prod.id.slice(0, 8)}-${wtb.id.slice(0, 8)}`, `prod.id`, or `wtb.id` (`src/app/api/unlocks/route.ts:299`)

Because `product`, `wtb`, `lead`, and `match` can share the same underlying UUID `target_id`, the unique constraint, duplicate check, and conflict clause were updated to `(company_id, target_type, target_id)`:
- `CONSTRAINT uq_contact_unlocks_company_type_target UNIQUE (company_id, target_type, target_id)`
- Duplicate check: `WHERE company_id = p_company_id AND target_type = p_target_type AND target_id = v_clean_target`
- Insert conflict target: `ON CONFLICT (company_id, target_type, target_id) DO NOTHING`

---

## 2. Company Membership Model & Defense-in-Depth Authorization

- Inspection of `src/lib/auth/guards.ts` (`resolveCompanyForUser` and `requireApprovedUser`, lines `88-96` and `169-176`) confirms a strict 1:1 relationship between `auth.users.id` and `public.companies.user_id` (`WHERE user_id = auth.user.id`). There is no multi-user company membership table.
- In `src/app/api/unlocks/route.ts`, both `auth.user.id` and `auth.company.id` are derived exclusively from `requireApprovedUser()` (client-supplied company/user IDs are ignored).
- **RPC Defense-in-Depth Added:** `public.unlock_contact_atomic()` now requires `p_user_id IS NOT NULL`, selects `user_id` alongside `tier` under the `FOR UPDATE` company-row lock, and rejects mismatches with `UNAUTHORIZED_COMPANY` (`IF v_owner_user_id IS DISTINCT FROM p_user_id`).

---

## 3. RLS Decisions

- Inspection of the codebase confirmed that zero client components query `public.contact_unlocks` directly via the Supabase browser client; all reads and writes go through `/api/unlocks` (`createAdminClient()` / `service_role`).
- Following the repository's `public.payments` security convention (`supabase/migrations/20261110_create_payments.sql`), the direct `authenticated` `SELECT` policy was removed. `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` remain enabled with **zero** policies for `public`, `anon`, or `authenticated`, preventing unnecessary direct table access.

---

## 4. Tier Configuration Evidence

Verified against `TIER_LIMITS` in `src/types/database.ts:34-55`:
- `bronze`: `contactUnlocks: 2`
- `silver`: `contactUnlocks: 20`
- `gold`: `contactUnlocks: Infinity`

In `public.unlock_contact_atomic()`:
- `NULL` or empty `tier` values safely normalize to `'bronze'` (`2`).
- `'bronze'` -> `2`, `'silver'` -> `20`, `'gold'` -> `-1` (unlimited).
- Any unexpected non-empty tier value returns `{ success: false, code: 'INVALID_TIER' }` instead of silently defaulting to Bronze.

---

## 5. RPC Security & Atomicity

- `SELECT ... FROM public.companies WHERE id = p_company_id FOR UPDATE` serializes concurrent unlock requests for the same company.
- Existing `(company_id, target_type, target_id)` unlocks return `already_unlocked: true` without consuming quota.
- Total `v_used` is counted across `public.contact_unlocks WHERE company_id = p_company_id` before insert and recounted after `ON CONFLICT (company_id, target_type, target_id) DO NOTHING`.
- `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, and `GRANT EXECUTE ... TO service_role` remain enforced.
- `POST /api/unlocks` returns `contact` only when `rpcData.success === true`.

---

## 6. Migration Safety

- Uses `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP POLICY IF EXISTS`, and `CREATE OR REPLACE FUNCTION`.
- Because `20261212_create_contact_unlocks.sql` has not been applied to a live Supabase database yet, updating the table constraint directly in the migration creates no conflict with existing live rows, deletes no existing records, and fabricates no unlock history.

---

## 7. Tests Performed & Limitations

| Check | Result |
|---|---|
| `git diff --check` | **PASS** (exit code `0`) |
| `npx tsc --noEmit` | **PASS** (exit code `0`) |
| `npm run lint` | **PASS** (exit code `0`, 0 errors, 550 pre-existing warnings) |
| `npm run build` | **PASS** (exit code `0`, 72/72 routes built) |

- **Limitation:** The SQL migration was **not** applied to Supabase in this environment; live PostgreSQL execution, concurrency locking, and quota exhaustion tests remain pending deployment to staging/test Supabase.
- **Git Status:** No commits, pushes, deployments, or Batch 5 work were performed.
