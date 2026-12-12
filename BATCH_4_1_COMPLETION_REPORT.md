# B2B LINK — Batch 4.1 Completion Report
## Contact Disclosure & Broadcast Authorization Hardening

**Date:** 2026-12-12  
**Scope:** Remediation of Batch 4 security verification findings (broadcast inquiry tier authorization & `/api/matches` pre-unlock contact disclosure)  
**Status:** Implemented and statically verified (`tsc`, `eslint`, `next build`, `git diff --check`)

---

## 1. Files Changed

- `src/app/api/unlocks/route.ts` — Added broadcast audience and membership-tier authorization enforcement for `targetType === 'inquiry'`.
- `src/app/api/matches/route.ts` — Added batched `contact_unlocks` lookup (`1` query per `GET`) and redacted `buyerEmail`, `buyerPhone`, `sellerEmail`, `sellerPhone` on locked matches (plus `distinctPairs` emails for non-admins).
- `src/app/dashboard/matches/page.tsx` — Populated `res.contact` returned by `POST /api/unlocks` into `matches` state immediately after a successful unlock.
- `BATCH_4_1_COMPLETION_REPORT.md` — This report.

*(No migrations, billing/Stripe logic, client tier handling, Terms & Conditions, or Vercel hostname configuration were modified.)*

---

## 2. Broadcast Authorization Rules Discovered & Implemented

Inspected `src/app/api/inquiries/route.ts` (`:95-118`, `:350-371`). Existing broadcast `product_inquiries.status` values map to audiences as follows:

- `broadcast_all`, `broadcast`, `broadcast_wtb`, `broadcast_wts`: Any approved member.
- `broadcast_seller`: Members with `company.role === 'seller'`.
- `broadcast_buyer`: Members with `company.role === 'buyer'`.
- `broadcast_free` / `broadcast_bronze`: Members with `company.tier === 'bronze'` or `'free'`.
- `broadcast_silver`: Members with `company.tier === 'silver'`.
- `broadcast_gold`: Members with `company.tier === 'gold'`.
- Unknown `broadcast_*` statuses: Denied unless the caller is an admin or a direct participant (`seller_company_id`, `buyer_email`, or `seller_company.contact_email`).

In `src/app/api/unlocks/route.ts`, `callerTier` and `callerRole` are derived strictly from `auth.company` (never from client input). Unauthorized requests receive HTTP `403` before `unlock_contact_atomic()` is called and receive no contact details.

---

## 3. Before / After `/api/matches` Contact Disclosure Behavior

- **Before:** `GET /api/matches` returned `buyerEmail`, `buyerPhone`, `sellerEmail`, and `sellerPhone` for every matched record (and `buyerEmail` / `sellerEmail` in `distinctPairs`), relying on the frontend to hide them behind `checkIsUnlocked(match)`.
- **After:**
  - `GET /api/matches` queries `public.contact_unlocks` once in parallel (`Promise.all`) for `callerCompanyId` (failing closed to an empty set on DB error).
  - For non-admins, counterparty contact fields (`buyerEmail`, `buyerPhone`, `sellerEmail`, `sellerPhone`) are set to `null` unless `unlockedTargetIds` contains `matchId`, `prod.id`, or `wtb.id`.
  - For non-admins, `distinctPairs` sets `buyerEmail: ''` and `sellerEmail: ''`.
  - When a user unlocks a match in `src/app/dashboard/matches/page.tsx`, `res.contact` from `POST /api/unlocks` immediately populates the unlocked match's email/phone in React state; subsequent page reloads receive the persisted contact details from `GET /api/matches`.

---

## 4. RPC Defence-in-Depth Decision

- **Decision:** Kept the database-level `v_owner_user_id IS DISTINCT FROM p_user_id` check implemented inside `public.unlock_contact_atomic()` (`supabase/migrations/20261212_create_contact_unlocks.sql`).
- **Evidence:** `src/lib/auth/guards.ts` (`:88-96`, `:169-176`) confirms a 1:1 `public.companies.user_id = auth.users.id` model. Checking `v_owner_user_id IS DISTINCT FROM p_user_id` under the `FOR UPDATE` company row lock is safe under `service_role` execution and prevents mismatched `(company_id, user_id)` pairs even if a future server caller passes an incorrect pair.

---

## 5. Target ID Collision Decision & Evidence

- **Decision:** Retained `UNIQUE (company_id, target_type, target_id)` in `public.contact_unlocks` (from Batch 4 SQL corrections) and kept `target_id`-based matching (`matchId`, `prod.id`, `wtb.id`) in `checkIsUnlocked()` / `GET /api/matches`.
- **Evidence:** `src/app/api/unlocks/route.ts` allows `targetId === prod.id` or `wtb.id` for `targetType: 'match'`, while `product` uses `prod.id`, `wtb` uses `wtb.id`, and `lead` uses either. Scoping the DB unique constraint to `(company_id, target_type, target_id)` prevents schema collisions across types, while `isUnlocked` checks in `matches` allow an already-unlocked product or WTB ID to reveal the corresponding counterparty match without extra friction.

---

## 6. Tests & Actual Results

| Check | Command / Method | Actual Result |
|---|---|---|
| Diff Hygiene | `git diff --check` | **PASS** (exit code `0`) |
| TypeScript | `npx tsc --noEmit` | **PASS** (exit code `0`) |
| ESLint | `npm run lint` | **PASS** (exit code `0`, 0 errors, 553 pre-existing warnings) |
| Production Build | `npm run build` | **PASS** (exit code `0`; 72/72 routes built) |
| Broadcast Auth Matrix | Node script (10 cases: Bronze/Silver/Gold on `broadcast_gold`, `broadcast_silver`, `broadcast_seller`, `broadcast_all`, non-broadcast stranger/participant) | **PASS** (`bronzeOnGold: false`, `silverOnGold: false`, `goldOnGold: true`, `bronzeOnSilver: false`, `silverOnSilver: true`, `buyerOnSeller: false`, `sellerOnSeller: true`, `bronzeOnAll: true`, `nonBcastStranger: false`, `nonBcastParticipant: true`) |

---

## 7. Outstanding Limitations

- Live end-to-end HTTP/database tests against Supabase (with `20261212_create_contact_unlocks.sql` applied) were not executed in this environment because applying migrations and modifying live DB state were out of scope.
- **No `git commit`, `git push`, deployment, or Batch 5 work was performed.**
