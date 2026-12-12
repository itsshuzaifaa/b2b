# B2B LINK — Batch 2.1 Security Corrections Completion Report

**Date:** 2026-12-12  
**Scope:** Targeted remediation of concerns identified in the Batch 2 Independent Security Verification (**V21, V14, V15, V11**)  
**Status:** Implemented and statically verified (`tsc`, `eslint`, `next build`, `git diff --check`, and Node logic tests passed)

---

## 1. Summary

Batch 2.1 resolved the four remaining security concerns from the Batch 2 independent security verification without touching Batch 3 scope or excluded areas (Stripe/billing placeholder, client-controlled membership tiers, Terms & Conditions, and Batch 1 Vercel hostname configuration):

1. **V21:** Removed all remaining raw database, cron, and mail-provider `.message` leaks returned to clients across five API routes while preserving server-side `console.error` / `console.warn` diagnostics.
2. **V14:** Hardened `sanitizeHref()` in `src/lib/email/templates.ts` to reject protocol-relative URLs (`//...` and `/\...`) while preserving valid relative paths and `http(s):` URLs.
3. **V15:** Added rate limiting (`20` requests / `1 m`) to `POST /api/matches` and keyed authenticated `matches`, `products`, and `inquiries` rate-limit buckets by `auth.company?.id || auth.user.id` so legitimate users behind a shared corporate NAT do not share a single IP bucket, while keeping unauthenticated traffic protected.
4. **V11:** Enforced `bcastRow.status?.startsWith('broadcast')` validation inside `fork_broadcast_reply` in `src/app/api/inquiries/route.ts` so ordinary inquiries or unrelated records cannot be forked as broadcasts.

---

## 2. Findings Addressed

### V21 — Remaining Server Error Leaks
- **Before:** Six error responses in `src/app/api/inquiries/route.ts` returned `insertErr?.message` or `upErr?.message` to the client. Four additional routes (`listings/lifecycle`, `listings/notify-inactivated`, `cron/inactivity-reminders`, and `admin/queries`) returned raw `err instanceof Error ? err.message` or `mailErr.message` to clients.
- **After:** All affected endpoints log full errors server-side (`console.error` / `console.warn`) and return generic, safe error strings (`Failed to create thread`, `Broadcast update failed`, `Broadcast creation failed`, `Failed to fork broadcast conversation`, `Contact admin failed`, `Failed to record inquiry`, `Lifecycle processing failed`, `Cron lifecycle check failed`, `Failed to send inactivation notification`, `Internal server error while processing inactivity reminders`, and `Email delivery failed`) with appropriate HTTP `500` status codes.

### V14 — Protocol-Relative Email URLs
- **Before:** `sanitizeHref()` in `src/lib/email/templates.ts` accepted any string starting with `/`, which allowed protocol-relative URLs such as `//evil.com/phish`.
- **After:** `sanitizeHref()` requires `trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')`, rejecting protocol-relative and backslash-prefixed paths to the trusted `https://b2blink.eu` fallback while keeping HTML attribute escaping via `escapeHtml()`.

### V15 — Match Evaluation & User-Keyed Rate Limiting
- **Before:** `POST /api/matches` had no rate limiting. `POST /api/inquiries` and `POST/PATCH/DELETE /api/products` ran `enforceRateLimit(req, ...)` by IP only before auth, causing shared-NAT corporate users to share one rate-limit bucket.
- **After:**
  - Added `'matches'` limiter (`20` requests / `1 m`, prefix `rl:matches`) in `src/lib/rate-limit.ts` (fail-open on Redis outage, consistent with non-auth operational routes).
  - `POST /api/matches` checks `requireApprovedUser()` first (returning `401` for unauthenticated requests) and then enforces `enforceRateLimit(req, 'matches', auth.company?.id || auth.user.id)`.
  - `POST`, `PATCH`, and `DELETE` in `src/app/api/products/route.ts` check `requireApprovedUser()` first and then enforce `enforceRateLimit(req, 'products', auth.company?.id || auth.user.id)`.
  - `POST` in `src/app/api/inquiries/route.ts` enforces `enforceRateLimit(req, 'inquiries', auth.company?.id || auth.user.id)` (or `auth.user.id` for admin actions) right after `requireAdmin` / `requireApprovedUser` in every action branch, and keeps an IP-based `enforceRateLimit(req, 'inquiries')` check on the fallback unknown-action path.

### V11 — Broadcast Record Type Validation
- **Before:** `fork_broadcast_reply` in `src/app/api/inquiries/route.ts` verified that `bcastRow` existed by `id` but did not verify that `bcastRow.status` represented a broadcast record.
- **After:** `fork_broadcast_reply` checks `if (!bcastRow.status?.startsWith('broadcast'))` and returns HTTP `400` (`Referenced record is not a broadcast.`), while also removing unused `targetOwnerCompanyId` and `targetOwnerEmail` destructuring.

---

## 3. Files Changed

### Modified in Batch 2.1
- `src/app/api/inquiries/route.ts`
- `src/app/api/listings/lifecycle/route.ts`
- `src/app/api/listings/notify-inactivated/route.ts`
- `src/app/api/cron/inactivity-reminders/route.ts`
- `src/app/api/admin/queries/route.ts`
- `src/lib/email/templates.ts`
- `src/lib/rate-limit.ts`
- `src/app/api/matches/route.ts`
- `src/app/api/products/route.ts`

### Newly Created in Batch 2.1
- `BATCH_2_1_COMPLETION_REPORT.md` (this report)

*(All prior Batch 1 and Batch 2 changes remain intact in the working tree.)*

---

## 4. Implementation Details

- **`src/app/api/inquiries/route.ts`:**
  - Replaced `insertErr?.message` / `upErr?.message` at lines ~929, ~1235, ~1278, ~1706, ~1777, and ~1879 with `console.error(...)` + generic `500` JSON messages.
  - Added `bcastRow.status?.startsWith('broadcast')` guard in `fork_broadcast_reply` returning `400` for non-broadcast records.
  - Replaced top-level IP-only `enforceRateLimit(req, 'inquiries')` with per-action authenticated `enforceRateLimit(req, 'inquiries', ...)` after auth checks, plus IP-based fallback before `400 Unknown action`.
- **`src/app/api/listings/lifecycle/route.ts`:**
  - Replaced `err instanceof Error ? err.message` in `POST` (`~181`) and `GET` (`~271`) with `console.error(...)` + generic `500` JSON responses.
- **`src/app/api/listings/notify-inactivated/route.ts`:**
  - Replaced `err instanceof Error ? err.message` (`~147`) with generic `500` message (`Failed to send inactivation notification`).
- **`src/app/api/cron/inactivity-reminders/route.ts`:**
  - Replaced `err instanceof Error ? err.message` (`~73`) with generic `500` message (`Internal server error while processing inactivity reminders`).
- **`src/app/api/admin/queries/route.ts`:**
  - Replaced `mailErr instanceof Error ? mailErr.message` (`~77`) with generic `'Email delivery failed'` while preserving `console.warn`.
- **`src/lib/email/templates.ts`:**
  - Updated `sanitizeHref()` to require `trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')`.
- **`src/lib/rate-limit.ts`, `src/app/api/matches/route.ts`, `src/app/api/products/route.ts`:**
  - Added `'matches'` sliding-window rate limiter (`20`, `'1 m'`) and wired `enforceRateLimit(req, ..., auth.company?.id || auth.user.id)` after `requireApprovedUser()`.

---

## 5. Testing Results

| Check | Command / Method | Result | Notes |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** (exit code `0`) | 0 errors. |
| ESLint | `npm run lint` | **PASS** (exit code `0`) | 0 errors, 539 pre-existing warnings. |
| Production Build | `npm run build` | **PASS** (exit code `0`) | Next.js 16.4.6 (Turbopack); 71/71 routes compiled and generated. |
| Diff Hygiene | `git diff --check` | **PASS** (exit code `0`) | No whitespace or conflict-marker errors. |
| Error Leak Scan | `Select-String` on `.message` across the 5 routes | **PASS** | 0 client error-message leaks remaining (only `row.message` / `target.message` data fields and server `console.warn`). |
| Logic Unit Checks | `node` script for V14, V15, V11 | **PASS** | Verified URL sanitization, NAT key isolation, and broadcast status check. |

---

## 6. Security Verification

Executed helper/logic tests in Node:

| Area | Input / Scenario | Expected Behavior | Actual Result |
|---|---|---|---|
| **V14** `sanitizeHref` | `/dashboard/matches` | Accepted and escaped | `"/dashboard/matches"` |
| **V14** `sanitizeHref` | `//evil.com/phish` | Rejected -> fallback | `"https://b2blink.eu"` |
| **V14** `sanitizeHref` | `/\evil.com` | Rejected -> fallback | `"https://b2blink.eu"` |
| **V14** `sanitizeHref` | `https://b2blink.eu/dashboard` | Accepted | `"https://b2blink.eu/dashboard"` |
| **V14** `sanitizeHref` | `javascript:alert(1)` | Rejected -> fallback | `"https://b2blink.eu"` |
| **V14** `sanitizeHref` | `data:text/html,test` | Rejected -> fallback | `"https://b2blink.eu"` |
| **V15** Rate-Limit Key | Shared IP `203.0.113.10` with `user-aaa` vs `user-bbb` | Distinct Redis keys | `"203.0.113.10:user-aaa"` vs `"203.0.113.10:user-bbb"` |
| **V11** Broadcast Guard | `status = 'broadcast_all'`, `'broadcast_wtb'` | Accepted (`true`) | `true`, `true` |
| **V11** Broadcast Guard | `status = 'new'`, `'admin_desk'`, `null` | Rejected (`false` -> HTTP `400`) | `false`, `false`, `false` |

---

## 7. Remaining Concerns

- **Live Service Runtime Testing:** End-to-end HTTP requests against live Supabase Auth/PostgreSQL, Upstash Redis rate-limit counters (`429` enforcement under repeated requests), and Resend email dispatch were not executed against live external services in this step.
- **Unmodified Other Routes:** Routes outside the Batch 2.1 scope (e.g., `admin/accounts` or `billing/*`) were not re-audited beyond the targeted Batch 2.1 scope.

---

## 8. Git Status

- **Diff Summary (`git diff --stat`):** 25 tracked files modified across Batch 1 + Batch 2 + Batch 2.1 (`635 insertions(+), 374 deletions(-)`), plus untracked `src/lib/auth/kyc-dispatch.ts`, `src/lib/supabase/filter-utils.ts`, `src/lib/utils/image-upload.ts`, and `BATCH_2_1_COMPLETION_REPORT.md`.
- **Commit / Push / Deploy Confirmation:** **No `git commit`, `git push`, or deployment was executed.** All changes remain uncommitted in the working tree for review.
