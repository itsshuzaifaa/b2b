# B2B LINK — Batch 4 Independent Security Verification

**Date:** 2026-12-12  
**Reviewer Role:** Independent Application Security Engineer (Read-Only)  
**Scope:** Batch 4 — Server-Side Contact Unlock Persistence & Atomic Quota Enforcement (**V07**)  
**Overall Verdict:** **PASS WITH CONCERNS**

---

## 1. Executive Assessment

- **Migration Safety:** `supabase/migrations/20261212_create_contact_unlocks.sql` is safe to apply and consistent with existing migrations (`FORCE ROW LEVEL SECURITY`, `SECURITY DEFINER`, restricted `search_path`, `REVOKE ALL` / `GRANT EXECUTE ... TO service_role`).
- **Atomicity:** Quota enforcement is genuinely atomic. `public.unlock_contact_atomic()` locks the `public.companies` row `FOR UPDATE` before checking `contact_unlocks`, counting `v_used`, and inserting with `ON CONFLICT (company_id, target_id) DO NOTHING`. Concurrent unlock requests for the same company are serialized at the database row lock.
- **Company Membership & Target Authorization:** `requireApprovedUser()` (`src/lib/auth/guards.ts:143-176`) resolves `company` strictly by `user_id = auth.user.id`, matching the RLS `SELECT` policy (`company_id IN (SELECT id FROM public.companies WHERE user_id = auth.uid())`). `POST /api/unlocks` validates target existence and caller authorization before invoking the RPC.
- **Target-Type Collision:** `uq_contact_unlocks_company_target` is `UNIQUE (company_id, target_id)` without `target_type` (Low severity — see Findings).
- **Read-Only Compliance:** No source files, SQL migrations, configuration, or database schemas were modified, applied, committed, pushed, or deployed.

---

## 2. Findings by Severity

### Critical / High / Medium
None identified in Batch 4.

### Low
1. **`uq_contact_unlocks_company_target` omits `target_type` (`supabase/migrations/20261212_create_contact_unlocks.sql:14`):**
   - The unique constraint is `(company_id, target_id)` rather than `(company_id, target_id, target_type)`. While UUIDs from separate tables (`products`, `wtb_requests`, `product_inquiries`) do not collide in practice, `POST /api/unlocks` (`targetType === 'match'`) accepts `targetId === prod.id` or `targetId === wtb.id` (`src/app/api/unlocks/route.ts:299`). If a `product` and a `match` are unlocked using the same `prod.id`, the second unlock is treated as `already_unlocked: true` without consuming a second quota slot (though both represent the same underlying seller/product).
2. **`POST /api/unlocks` allows any approved member to unlock any `broadcast*` inquiry UUID (`src/app/api/unlocks/route.ts:255-261`):**
   - `isBroadcast` checks `inq.status?.startsWith('broadcast')`, which permits a Bronze user who guesses a `broadcast_gold` or `broadcast_silver` UUID to unlock that broadcast's contact (still subject to their Bronze quota of 2).
3. **`unlock_contact_atomic()` does not re-verify `p_user_id` against `companies.user_id` inside SQL (`supabase/migrations/20261212_create_contact_unlocks.sql:78-82`):**
   - Safe today because `unlock_contact_atomic` is `GRANT EXECUTE ... TO service_role` only and `/api/unlocks` passes `auth.company.id` and `auth.user.id` from `requireApprovedUser()`. Checking `AND user_id = p_user_id` inside the `FOR UPDATE` query would provide defense-in-depth if `service_role` callers ever diverged.
4. **Pre-existing `/api/matches` response includes contact fields (`src/app/api/matches/route.ts:172-185`):**
   - Outside Batch 4's scope, `GET /api/matches` returns `buyerEmail`, `buyerPhone`, `sellerEmail`, and `sellerPhone` in the JSON payload; the Batch 4 UI (`src/app/dashboard/matches/page.tsx`) hides them until `checkIsUnlocked(match)` is true, but network-tab inspection can see them prior to unlock.

---

## 3. Verification of Required Security Scenarios

*(Static code/SQL inspection unless noted otherwise; live Supabase/browser E2E execution was not run because the migration has not been applied to a live DB.)*

| # | Scenario | Verification Result (Static) | Evidence |
|---|---|---|---|
| 1 | Bronze company attempts 3rd new unlock | **Protected** (`403 QUOTA_EXHAUSTED`, no `contact`) | `unlock_contact_atomic` (`v_limit := 2`, `v_used >= v_limit`); `POST /api/unlocks:344-357` |
| 2 | Silver company attempts 21st new unlock | **Protected** (`403 QUOTA_EXHAUSTED`, no `contact`) | `unlock_contact_atomic` (`v_limit := 20`, `v_used >= v_limit`) |
| 3 | Gold company unlocks beyond 20 | **Allowed** (`v_limit := -1`, persisted in `contact_unlocks`) | `unlock_contact_atomic:93-95, 140-142` |
| 4 | Two simultaneous requests for final unlock | **Serialized** by `FOR UPDATE` lock on `companies` row | `unlock_contact_atomic:78-82` |
| 5 | Two duplicate requests for same target | **Idempotent** (`already_unlocked: true`, 1 DB row, 1 quota) | `inFlightUnlocks` dedupe + `v_already_unlocked` check + `UNIQUE (company_id, target_id)` |
| 6 | Two different target types use same `target_id` | **Collision handled as same target** (`Low` finding) | `uq_contact_unlocks_company_target (company_id, target_id)` |
| 7 | User submits another company's ID | **Ignored** (session `auth.company.id` used exclusively) | `GET`/`POST /api/unlocks` never read `companyId` from query/body |
| 8 | User submits another user's ID | **Ignored** (`auth.user.id` used exclusively) | `POST /api/unlocks:330` |
| 9 | Unapproved user attempts unlock | **Rejected** (`401`/`403`) | `requireApprovedUser()` at `GET /api/unlocks:42` & `POST /api/unlocks:93` |
| 10 | User unlocks unrelated company's inquiry/product | **Rejected** (`403`/`404`) | `POST /api/unlocks:136-325` verifies product/WTB/inquiry/match ownership |
| 11 | API/DB failure after clicking unlock | **Fail-closed** (no `contact`, UI stays locked) | `POST /api/unlocks:335-341`; `unlockLeadOnServer()` returns `success: false` |
| 12 | Previously unlocked target becomes ineligible/deleted | **`POST` returns `404`/`403`**; `GET` retains `target_id` | `POST /api/unlocks` validates target before calling RPC |
| 13 | Non-owner attempts to read unlock history | **Blocked** (`403` / RLS `USING (user_id = auth.uid())`) | `GET /api/unlocks` + `contact_unlocks` RLS policy `:31-39` |

---

## 4. Regression & Build Checks (Executed)

| Command | Exit Code | Outcome | Notes |
|---|---|---|---|
| `git diff --check` | `0` | **PASS** | Clean whitespace/diff hygiene. |
| `npx tsc --noEmit` | `0` | **PASS** | 0 TypeScript errors. |
| `npm run lint` | `0` | **PASS** | 0 errors, 550 pre-existing warnings (`@typescript-eslint/no-explicit-any` / unused vars). |
| `npm run build` | `0` | **PASS** | 72/72 routes compiled and built (`ƒ /api/unlocks` included). |

### Tests Not Executed & Why
- **Live PostgreSQL concurrency, RLS, and Browser E2E tests:** Not executed because `supabase/migrations/20261212_create_contact_unlocks.sql` has not been applied to a live Supabase instance and no destructive/live DB writes were permitted during this review.

---

## 5. Recommendations Before / After Approval

1. **Required before live testing:** Apply `supabase/migrations/20261212_create_contact_unlocks.sql` to staging/production Supabase.
2. **Optional hardening (non-blocking):**
   - Consider scoping `uq_contact_unlocks_company_target` to `(company_id, target_id, target_type)` (and tracking `target_type` in `unlock-store.ts`) if cross-type ID collisions ever become possible.
   - Consider enforcing broadcast tier/audience checks in `POST /api/unlocks` when `targetType === 'inquiry'` and `inq.status?.startsWith('broadcast')`.
   - Strip pre-unlock email/phone fields from `GET /api/matches` in a future hardening pass so contact details are never present in the network payload prior to unlock.
