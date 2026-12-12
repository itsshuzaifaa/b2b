# B2B LINK — Batch 6 Completion Report
## Database Integrity, Schema Baseline & Final Cleanup (V20, V22)

**Date:** 2026-12-12  
**Scope:** **V20** (Missing baseline SQL migrations & `src/types/database.ts` schema drift), **V22** (Remaining dead-code cleanup & final regression test suite)  
**Status:** Implemented and verified locally (`npm test`, `tsc`, `eslint`, `next build`, `git diff --check`)

---

## 1. Executive Summary

Batch 6 established a versioned core schema baseline migration (`supabase/migrations/20261108_baseline_core_schema.sql`), aligned `src/types/database.ts` with the actual query and migration schema (`quotations`, `products`, `admins`, `contact_unlocks`, `delete_account_atomic`, `unlock_contact_atomic`), removed the unused Redis client (`src/lib/redis.ts` and its root barrel `lib/redis.ts`), and added a zero-dependency Node `node:test` regression suite (`tests/security-and-utils.test.ts` and `tests/migrations-and-contracts.test.ts`, wired via `npm test`).

All work remained strictly within Batch 6 scope: no remote Supabase migrations were applied, no commits/pushes/deployments occurred, and billing/Stripe, membership rules, auth/authorization, and Vercel hostname configuration were left untouched.

---

## 2. Original V20 and V22 Findings

- **V20:**
  - `supabase/migrations/` began at `20261109_normalize_company_approval_status.sql` (`ALTER TABLE companies ...`) and lacked `CREATE TABLE` baseline definitions for the 8 core tables: `companies`, `categories`, `products`, `wtb_requests`, `product_inquiries`, `quotations`, `wtb_notifications_queue`, and `admins`.
  - `src/types/database.ts` had schema drift against live codebase queries (`QuoteStatus` missing `'submitted'`, `Quotation` missing `offered_unit_price` / `available_quantity`, `Product` missing `image_urls`, and `Database['public']` missing `admins`, `contact_unlocks`, `delete_account_atomic`, and `unlock_contact_atomic`).
- **V22:**
  - Remaining dead code (`src/lib/redis.ts` with 0 imports, plus its root barrel `lib/redis.ts`).
  - Zero automated regression tests in the repository.

---

## 3. Findings Already Resolved in Previous Batches

- **Batch 5 (V22):** Fixed Navbar `640–767px` overlap, improved Footer text contrast (`#9FB0C7` / `#B7C4D8`), extracted shared `useTradingBoardSync` hook across 3 consumers, and removed 6 unused UI components (`ContactSection`, `FaqSection`, `LiveInventorySection`, `ProductSlider`, `DemoRoleFloatingWidget`, `LiveMessagePopup`).
- **Batch 3 (V09):** Added `supabase/migrations/20261212_atomic_account_deletion.sql`.
- **Batch 4 / 4.1 (V07):** Added `supabase/migrations/20261212_create_contact_unlocks.sql`.

---

## 4. Exact Files Created, Modified, or Removed

### Created
- `supabase/migrations/20261108_baseline_core_schema.sql` — Idempotent baseline `CREATE TABLE IF NOT EXISTS`, constraints (`uq_products_company_barcode`), and RLS setup for the 8 unversioned core tables.
- `tests/security-and-utils.test.ts` — Unit tests for V10 PostgREST filter sanitization, V12 host-header validation, V14 email HTML escaping & URL sanitization, and V04/V07 permission/quota constants.
- `tests/migrations-and-contracts.test.ts` — Contract tests for V20 migration ordering/baseline tables, Batch 3/4 `SECURITY DEFINER` RPC invariants, V06/V17 security gates, and V22 dead-code removal.
- `BATCH_6_COMPLETION_REPORT.md` — This report.

### Modified
- `src/types/database.ts` — Added `'submitted'` to `QuoteStatus`, `offered_unit_price` / `available_quantity` to `Quotation`, `image_urls` to `Product`, `AdminRecord` & `ContactUnlockRecord` types, `admins` & `contact_unlocks` tables, and `delete_account_atomic` & `unlock_contact_atomic` RPC signatures.
- `src/lib/utils/app-url.ts` — Changed `import { NextRequest }` to `import type { NextRequest }` (type-only import) so pure URL logic runs cleanly under Node ESM tests without runtime `next/server` resolution.
- `package.json` — Added `"test": "node --test tests/*.test.ts"`.
- `tsconfig.json` — Added `"tests"` to `"exclude"` (alongside `"scripts"`) so Node-native `.ts` test imports do not conflict with Next.js bundler `tsconfig` rules.

### Removed
- `src/lib/redis.ts` — Unused Upstash Redis client (0 imports across `src/`).
- `lib/redis.ts` — Unused root barrel re-exporting `../src/lib/redis`.

---

## 5. Database Migration Baseline Assessment

- **Confirmed by existing migration files & codebase queries:**
  - `20261109`–`20261212` migrations referenced `companies`, `products`, `wtb_requests`, `product_inquiries`, `quotations`, `wtb_notifications_queue`, and `admins` without any prior `CREATE TABLE` migration.
  - `src/app/api/admin/products/bulk/route.ts` uses `.upsert(..., { onConflict: 'company_id,barcode_or_sku' })`, confirming `UNIQUE (company_id, barcode_or_sku)` on `public.products`.
- **Baseline design:**
  - `20261108_baseline_core_schema.sql` sits chronologically before `20261109_normalize_company_approval_status.sql` and uses `CREATE TABLE IF NOT EXISTS` plus `DO $$ IF NOT EXISTS ... END $$` policy guards so it is safe on both a fresh database and an existing database where core tables already exist.
  - Columns added by later migrations (`rejection_reason` in `20261109`, `address`/`country` in `20261119`, staff columns in `20261127`) remain in their original forward migrations to avoid duplication.
- **Not verified against live database:** Because live Supabase introspection/execution is out of bounds for this offline/non-destructive batch, any manual column defaults, triggers, or policies present only in the remote Supabase dashboard could not be independently verified.

---

## 6. Migration Ordering and Compatibility Findings

Ordered chain in `supabase/migrations/`:
1. `20261108_baseline_core_schema.sql` (new baseline: 8 core tables + RLS)
2. `20261109_normalize_company_approval_status.sql` (`companies.rejection_reason`)
3. `20261110_create_customer_queries.sql` (`customer_queries`)
4. `20261110_create_payments.sql` (`payments` -> FK `companies`)
5. `20261111_create_subscriptions.sql` (`subscriptions` -> FK `companies`, alters `payments`)
6. `20261119_add_company_address_and_country.sql` (`companies.address`, `companies.country`)
7. `20261127_add_admin_staff_permissions.sql` (`admins` staff columns + indexes)
8. `20261127_add_scale_indexes.sql` (indexes on `products`, `wtb_requests`, `product_inquiries`, `companies`)
9. `20261212_atomic_account_deletion.sql` (`delete_account_atomic` RPC)
10. `20261212_create_contact_unlocks.sql` (`contact_unlocks` + `unlock_contact_atomic` RPC)

No duplicate filenames or foreign-key ordering conflicts exist in the local chain.

---

## 7. Batch 3 and Batch 4 Migration Compatibility Review

- **`20261212_atomic_account_deletion.sql`:** Preserved untouched. Retains `SECURITY DEFINER`, `SET search_path = public, pg_temp`, admin-deletion guard, dynamic column checks for `buyer_company_id`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, and `GRANT EXECUTE ... TO service_role`.
- **`20261212_create_contact_unlocks.sql`:** Preserved untouched. Retains `UNIQUE (company_id, target_type, target_id)`, `FORCE ROW LEVEL SECURITY`, `FOR UPDATE` company-row lock, explicit tier validation (`gold`=-1, `silver`=20, `bronze`=2), `SECURITY DEFINER`, `SET search_path = public, pg_temp`, and `service_role`-only execution grants.

---

## 8. TypeScript Database Schema Drift Findings

- `QuoteStatus` was missing `'submitted'` (actively written by `src/lib/actions/quotations.ts`).
- `Quotation` typed `unit_price` / `quantity_offered`, while `quotations` table writes `offered_unit_price` / `available_quantity`.
- `Product` typed `images`, while `products` table stores `image_urls`.
- `Database['public']['Tables']` was missing `admins` and `contact_unlocks`.
- `Database['public']['Functions']` was missing `delete_account_atomic` and `unlock_contact_atomic` (while `fn_get_seller_monthly_quote_usage` remains unused in `src/`).

---

## 9. Updated Database Types

Updated `src/types/database.ts` while preserving existing application-facing optional fields (`images`, `unit_price`, `quantity_offered`) so no existing UI or API code breaks.

---

## 10. Remaining V22 Cleanup

- Removed unused `src/lib/redis.ts` and its root barrel `lib/redis.ts` after verifying zero remaining references across `src/`, `app/`, and `lib/`.
- Retained `src/lib/mock-data.ts` because `admin.ts`, `inquiries.ts`, `quotations.ts`, and `auth-context.tsx` still import its fallback constants.

---

## 11. Tests Added and Executed

- **Unit tests (`tests/security-and-utils.test.ts` — 5 tests):**
  - `isValidUuid` & `quotePostgrestValue` (V10)
  - `getDynamicAppUrl` host-header spoofing & subdomain allowlist (V12)
  - `newInquiryEmail` & `passwordResetEmail` HTML escaping + `//`, `javascript:`, `data:` URL blocking (V14)
  - `ADMIN_PERMISSION_GROUPS` key uniqueness & `TIER_LIMITS` quotas (`bronze=2`, `silver=20`, `gold=Infinity`) (V04/V07)
- **Contract/migration tests (`tests/migrations-and-contracts.test.ts` — 4 tests):**
  - Migration ordering & baseline core tables (V20)
  - Batch 3 & Batch 4 `SECURITY DEFINER` / `search_path` / `service_role` / `FOR UPDATE` SQL contracts (V07/V09)
  - OAuth redirect guard (`//`, `/\`) & DashboardLayout profile/avatar gates (V06/V17)
  - Removal of `src/lib/redis.ts` & 6 dead components, plus `useTradingBoardSync` cleanup (V22)

---

## 12. Exact Command Results

| Check | Command | Exit Code | Actual Result |
|---|---|---|---|
| Regression tests | `npm test` (`node --test tests/*.test.ts`) | `0` | **9/9 passed**, 0 failed |
| TypeScript | `npx tsc --noEmit` | `0` | Passed with 0 errors |
| ESLint | `npm run lint` | `0` | Passed (`0 errors, 542 warnings`) |
| Production build | `npm run build` | `0` | Passed (`72/72` pages compiled/generated) |
| Git diff check | `git diff --check` | `0` | Passed (CRLF/LF warnings only, 0 whitespace/conflict errors) |

---

## 13. Database Testing Limitations

- **No live Supabase execution:** Migrations were not applied to a live/remote PostgreSQL instance; SQL syntax and ordering were verified statically, not executed against a running Postgres/Supabase container.
- **Mock/live parity:** Database queries, RPC concurrency (`FOR UPDATE`), and RLS enforcement were not runtime-tested against a live Supabase project.

---

## 14. Status Breakdown (Completed / Partially Completed / Not Completed / Manual Verification)

- **Completed:** Baseline migration file creation (`20261108_baseline_core_schema.sql`), `src/types/database.ts` alignment, removal of `src/lib/redis.ts` & `lib/redis.ts`, `npm test` regression suite (9/9 passing), `tsc`, `lint`, `build`, and `git diff --check`.
- **Partially Completed:** Schema parity verification (reconciled against all repository queries and migrations; live remote schema introspection not performed).
- **Not Completed:** Live end-to-end Playwright browser tests and live PostgreSQL migration execution (`supabase db reset` / `supabase db push` intentionally not run).
- **Requires Manual Verification:** Confirming `20261108_baseline_core_schema.sql`, `20261212_atomic_account_deletion.sql`, and `20261212_create_contact_unlocks.sql` against a staging Supabase project before production rollout.

---

## 15. Confirmations

- **No remote migration was applied.**
- **No `git commit`, `git push`, or deployment was executed.**
