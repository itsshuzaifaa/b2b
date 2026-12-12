# B2B LINK — Batch 6 Independent Verification Report

**Date:** 2026-12-12  
**Scope:** Batch 6 (`V20` Baseline Migration & TypeScript Schema Drift, `V22` Cleanup & Regression Test Suite, plus Batch 3/4 Migration Compatibility)  
**Mode:** Read-only independent verification (no application code, SQL, types, configs, or tests modified)

---

## 1. Overall Verdict

**PASS WITH CONCERNS**

Batch 6's TypeScript type alignment, dead-code removal, and regression tests are clean and pass all local static gates (`npm test` 9/9, `tsc`, `eslint`, `next build`, `git diff --check`). However, **Medium** deployment/compatibility concerns exist for `supabase/migrations/20261108_baseline_core_schema.sql` when applied to an *existing* Supabase database or via Supabase CLI (`supabase db push`), and no live PostgreSQL execution was performed.

---

## 2. V20 Baseline Migration Findings

Inspected `supabase/migrations/20261108_baseline_core_schema.sql` (`215` lines):
- **All 8 core tables present:** `companies`, `categories`, `products`, `wtb_requests`, `product_inquiries`, `quotations`, `wtb_notifications_queue`, and `admins`.
- **Keys, constraints & RLS:** Primary keys (`uuid DEFAULT gen_random_uuid()`), foreign keys (`companies.user_id -> auth.users`, `products.company_id -> companies`, `wtb_requests.buyer_company_id -> companies`, `product_inquiries.product_id -> products`, `quotations.wtb_request_id -> wtb_requests`, `wtb_notifications_queue.*`), check constraints (`role`, `tier`, `approval_status`, `status`, `notification_type`), and `UNIQUE (company_id, barcode_or_sku)` (`uq_products_company_barcode`) match codebase queries. `ENABLE ROW LEVEL SECURITY` is enabled on all 8 tables (`FORCE ROW LEVEL SECURITY` on `admins`).
- **Forward-migration separation:** `rejection_reason` (`20261109`), `address`/`country` (`20261119`), and `admins` staff columns (`20261127`) remain in their respective forward migrations without duplication.

---

## 3. Fresh Database Compatibility

- **Static assessment:** **Compatible.**
- All 8 tables are created in valid foreign-key dependency order (`companies` -> `categories` -> `products` -> `wtb_requests` -> `product_inquiries` -> `quotations` -> `wtb_notifications_queue`; `admins` independent), followed cleanly by `20261109`–`20261212`.
- **Limitation:** Not executed against a live PostgreSQL instance in this verification.

---

## 4. Existing Database Compatibility

- **Medium — `CREATE TABLE IF NOT EXISTS` does not alter existing tables (`supabase/migrations/20261108_baseline_core_schema.sql`):**
  - **Evidence:** All 8 `CREATE TABLE IF NOT EXISTS` statements skip DDL if the table already exists.
  - **Impact:**
    - If **all 8 tables already exist** and match the expected columns/constraints, the migration is a safe no-op (and `DO $$ IF NOT EXISTS (SELECT 1 FROM pg_policies ...) $$` avoids duplicate policy errors).
    - If **existing manually created tables lack columns or constraints** (for example, `products` lacking `uq_products_company_barcode`, or `product_inquiries` lacking `buyer_company_id`), `20261108` will **not** add them. (Note: `20261212_atomic_account_deletion.sql` lines `63-71` mitigate `buyer_company_id` dynamically via `information_schema.columns`, but `api/admin/products/bulk/route.ts:199` assumes `uq_products_company_barcode` exists.)
    - If **only some tables exist**, missing tables are created provided referenced PK columns (`companies.id`, `products.id`, `wtb_requests.id`, `categories.id`) already exist.

---

## 5. Migration Ordering and Deployment Risks

- **Medium — Out-of-order timestamp & duplicate 8-digit date prefixes (`supabase/migrations/`):**
  - **Evidence:**
    - `20261108_baseline_core_schema.sql` (`20261108`) precedes already-present `20261109`–`20261212` migrations.
    - Existing repo uses 8-digit `YYYYMMDD` prefixes with collisions on `20261110` (`create_customer_queries`, `create_payments`), `20261127` (`add_admin_staff_permissions`, `add_scale_indexes`), and `20261212` (`atomic_account_deletion`, `create_contact_unlocks`).
  - **Impact:** On a remote database where `20261109`+ are already recorded in `supabase_migrations.schema_migrations`, `supabase db push` will reject an earlier `20261108` migration unless `--include-all` or `supabase migration repair` is used. Manual SQL Editor execution is unaffected by CLI version ordering.

---

## 6. Batch 3 Migration Findings (`20261212_atomic_account_deletion.sql`)

- **Verified intact:**
  - Signature `public.delete_account_atomic(p_company_ids uuid[] DEFAULT '{}', p_user_ids uuid[] DEFAULT '{}', p_emails text[] DEFAULT '{}') RETURNS jsonb`.
  - `SECURITY DEFINER` with `SET search_path = public, pg_temp`.
  - Admin guard raises `FORBIDDEN_ADMIN_DELETE` when `role = 'admin'` or `lower(trim(contact_email)) = 'admin@b2blink.eu'`.
  - Valid FK deletion order (`wtb_notifications_queue` -> `quotations` -> `product_inquiries` -> `products` -> `wtb_requests` -> `companies`), with dynamic `information_schema.columns` check for `buyer_company_id`.
  - `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role`.
  - Caller in `src/app/api/admin/accounts/route.ts:863-867` passes `{ p_company_ids, p_user_ids, p_emails }`, matching SQL parameters.
- **Informational — External Auth consistency boundary:** Supabase Auth user deletion (`auth.admin.deleteUser`) executes outside the PostgreSQL transaction; if Postgres deletion succeeds and Auth deletion fails (or vice versa), Auth and Postgres state can diverge.

---

## 7. Batch 4 Migration Findings (`20261212_create_contact_unlocks.sql`)

- **Verified intact:**
  - Table `public.contact_unlocks` with `CONSTRAINT uq_contact_unlocks_company_type_target UNIQUE (company_id, target_type, target_id)` and indexes `idx_contact_unlocks_company_created`, `idx_contact_unlocks_target_id`.
  - `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, with no `anon`/`authenticated` policies.
  - RPC `public.unlock_contact_atomic(p_company_id uuid, p_user_id uuid, p_target_id text, p_target_type text) RETURNS jsonb` with `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `FOR UPDATE` company row lock, `v_owner_user_id IS DISTINCT FROM p_user_id` ownership check, `gold = -1` (unlimited), `silver = 20`, `bronze = 2`, explicit rejection of unknown tiers (`INVALID_TIER`) and invalid `target_type` (`INVALID_TARGET_TYPE`), duplicate idempotency (`already_unlocked: true`), and `service_role`-only execution grant.
  - Caller in `src/app/api/unlocks/route.ts:362-367` passes `{ p_company_id, p_user_id, p_target_id, p_target_type }`, matching SQL parameters.
- **Low — Explicit `service_role` table grants (`20261212_create_contact_unlocks.sql:25-32`):**
  - **Evidence:** Like `payments` (`20261110_create_payments.sql`), `contact_unlocks` relies on Supabase's default `service_role` schema privileges and `BYPASSRLS` without explicit `GRANT SELECT, INSERT, DELETE ON public.contact_unlocks TO service_role;`. Works in standard Supabase environments; explicit grants would harden non-default setups.

---

## 8. Explicit Database Permission and RLS Findings

- `admins` (`20261108`), `customer_queries` (`20261110`), `payments` (`20261110`), and `contact_unlocks` (`20261212`) enforce RLS with zero `anon`/`authenticated` policies (all access mediated via `service_role` API handlers).
- `delete_account_atomic` and `unlock_contact_atomic` explicitly `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role`.

---

## 9. TypeScript Schema Parity Findings (`src/types/database.ts`)

- **Verified additions:**
  - `QuoteStatus` includes `'submitted'`.
  - `Quotation` includes `offered_unit_price?: number` and `available_quantity?: number` while retaining optional `unit_price?: number` and `quantity_offered?: number` for UI compatibility.
  - `Product` includes `image_urls?: string[] | null` while retaining optional `images?: string[]`.
  - `Database['public']['Tables']` includes `admins` (`AdminRecord`) and `contact_unlocks` (`ContactUnlockRecord`).
  - `Database['public']['Functions']` includes `delete_account_atomic` and `unlock_contact_atomic`.
- **Low — Remaining intentional/legacy drift (`src/types/database.ts`):**
  - `Company` (`lines 58-85`) retains application-facing aliases (`name`, `email`, `membership_tier`, `categories`) alongside DB columns (`company_name`, `contact_email`, `tier`, `niches`), and `fn_get_seller_monthly_quote_usage` (`lines 356-361`) remains in `Functions` despite having no SQL migration or caller in `src/`.
- **Distinction:** Schema parity is **migration-confirmed and codebase-confirmed**, **not** live-database-confirmed.

---

## 10. V22 Cleanup Findings

- **Verified removed:** `src/lib/redis.ts` and `lib/redis.ts` no longer exist (`Test-Path` = `False`).
- **Reference scan:** `Select-String` across `src`, `app`, `lib`, and `tests` found zero production or build references to `lib/redis` (only the existence check in `tests/migrations-and-contracts.test.ts:83-85`).
- `tsconfig.json` excludes `"tests"` alongside `"scripts"`, keeping `src/**` under full `tsc` checking.

---

## 11. Regression Test Quality and Coverage Gaps

- **Tests inspected:** `tests/security-and-utils.test.ts` (5 unit tests) and `tests/migrations-and-contracts.test.ts` (4 static contract tests).
- **Quality:** `security-and-utils.test.ts` tests real runtime behavior (`isValidUuid`, `quotePostgrestValue`, `getDynamicAppUrl`, `newInquiryEmail`, `passwordResetEmail`, `ADMIN_PERMISSION_GROUPS`, `TIER_LIMITS`). `migrations-and-contracts.test.ts` checks SQL/file invariants and deleted-file assertions (note: string-matching contract tests cannot catch runtime SQL or Postgres logic bugs).
- **Low — Coverage gaps:** No live PostgreSQL/Supabase migration or RPC concurrency tests, no Next.js API route handler integration tests (`/api/unlocks`, `/api/inquiries`, `/api/matches`, `/api/admin/accounts`), and no headless browser E2E tests.

---

## 12. Exact Files and SQL Functions Inspected

- `supabase/migrations/20261108_baseline_core_schema.sql`
- `supabase/migrations/20261212_atomic_account_deletion.sql` (`public.delete_account_atomic`)
- `supabase/migrations/20261212_create_contact_unlocks.sql` (`public.unlock_contact_atomic`)
- `src/types/database.ts`
- `src/app/api/admin/accounts/route.ts` (RPC call lines `863-871`)
- `src/app/api/unlocks/route.ts` (RPC call lines `362-370`)
- `tests/security-and-utils.test.ts`
- `tests/migrations-and-contracts.test.ts`
- `package.json`, `tsconfig.json`

---

## 13. Commands Executed and Actual Results

| Check | Command | Exit Code | Actual Result |
|---|---|---|---|
| Regression suite | `npm test` (`node --test tests/*.test.ts`) | `0` | **9/9 passed**, 0 failed |
| TypeScript | `npx tsc --noEmit` | `0` | Passed (`0` errors) |
| ESLint | `npm run lint` | `0` | Passed (`0` errors, `542` warnings) |
| Production build | `npm run build` | `0` | Passed (`72/72` pages compiled/generated) |
| Diff hygiene | `git diff --check` | `0` | Passed (CRLF/LF warnings only, `0` errors) |

*(Static verification only; no live PostgreSQL/Supabase instance was modified or queried.)*

---

## 14. Unresolved Risks and Blockers

- Existing remote Supabase projects with `20261109`+ already applied will need `supabase migration repair` / `--include-all` (or manual SQL Editor execution) for `20261108_baseline_core_schema.sql`.
- Remote table parity (especially `products` unique constraint `uq_products_company_barcode` and `buyer_company_id` columns) has not been verified against the live Supabase project.

---

## 15. Approval Safety

**Safe to approve** as the final code/migration/test baseline for this audit cycle, provided the operator follows the manual staging verification steps below before running `supabase db push` against an already-initialized environment.

---

## 16. Recommended Corrections (Optional / Pre-Rollout)

1. Verify on staging Supabase that `public.products` has `UNIQUE (company_id, barcode_or_sku)` and record `20261108` in `supabase_migrations.schema_migrations` if core tables already exist.
2. Optionally remove the unused `fn_get_seller_monthly_quote_usage` entry from `src/types/database.ts` and add explicit `GRANT SELECT, INSERT, DELETE ON public.contact_unlocks TO service_role;` in a future forward migration.
