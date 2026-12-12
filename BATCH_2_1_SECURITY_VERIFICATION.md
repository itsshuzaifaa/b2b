# B2B LINK — Batch 2.1 Independent Security Verification

**Date:** 2026-12-12  
**Reviewer Role:** Independent Application Security Engineer (Read-Only)  
**Scope:** Verification of Batch 2.1 corrections (**V21, V14, V15, V11**)  
**Final Verdict:** **PASS**

---

## 1. Git & Scope Integrity

- **`git status --short` & `git diff --check`:** Exited `0` with clean whitespace and diff hygiene.
- **Batch 1 & Batch 2 Preservation:** All Batch 1 files (`src/lib/utils/app-url.ts`, `src/app/auth/callback/route.ts`, `src/lib/auth/kyc-dispatch.ts`, `src/app/api/auth/reset-password/route.ts`, `src/app/api/admin/payments/route.ts`, etc.) and Batch 2 files (`src/lib/supabase/filter-utils.ts`, `src/lib/utils/image-upload.ts`, `next.config.ts`, `src/app/api/auth/me/route.ts`, etc.) remain intact.
- **Exclusions Preserved:** No changes were made to Stripe/billing placeholders, client-controlled membership tier handling, Terms & Conditions, or Batch 1 Vercel hostname configuration.
- **Read-Only Compliance:** Zero application code files were modified, committed, pushed, or deployed during this verification.

---

## 2. Verification by Finding

### V21 — Remaining Server Error Leaks: **PASS**
Inspected all error-returning `NextResponse.json` statements across the five targeted routes:
- `src/app/api/inquiries/route.ts`: All 19 error responses (`:304`, `:642`, `:729`, `:858`, `:933`, `:959`, `:1053`, `:1128`, `:1162`, `:1244`, `:1288`, `:1580`, `:1597`, `:1600`, `:1722`, `:1796`, `:1852`, `:1901`, `:1921`) return static, non-leaking strings; full errors are logged server-side (`console.error` / `console.warn`).
- `src/app/api/listings/lifecycle/route.ts`: `POST` (`~180`) and `GET` (`~271`) return static `500` error strings (`Lifecycle processing failed`, `Cron lifecycle check failed`).
- `src/app/api/listings/notify-inactivated/route.ts`: Catch block (`~147`) returns static `Failed to send inactivation notification` (`500`).
- `src/app/api/cron/inactivity-reminders/route.ts`: Catch block (`~73`) returns static `Internal server error while processing inactivity reminders` (`500`).
- `src/app/api/admin/queries/route.ts`: Mail failure (`~77`) sets `emailResult.error` to `'Email delivery failed'` while logging `mailErr` via `console.warn`.

### V14 — `sanitizeHref()` Behavior & Attribute Escaping: **PASS**
Inspected `src/lib/email/templates.ts:194-218` and executed Node tests against `sanitizeHref()`:

| Input | Expected | Actual Output |
|---|---|---|
| `http://b2blink.eu/test?a=1&b="2"` | Escaped `http:` URL | `http://b2blink.eu/test?a=1&amp;b=%222%22` |
| `https://b2blink.eu/dashboard?q="hello"&x=1` | Escaped `https:` URL | `https://b2blink.eu/dashboard?q=%22hello%22&amp;x=1` |
| `/dashboard/matches` | Relative path preserved | `/dashboard/matches` |
| `   /dashboard/matches  ` | Trimmed relative path | `/dashboard/matches` |
| `//evil.com/phish` | Rejected -> fallback | `https://b2blink.eu` |
| `///evil.com` | Rejected -> fallback | `https://b2blink.eu` |
| `/\evil.com` | Rejected -> fallback | `https://b2blink.eu` |
| `javascript:alert(1)` | Rejected -> fallback | `https://b2blink.eu` |
| `data:text/html,test` | Rejected -> fallback | `https://b2blink.eu` |

`emailWrapper()` (`:217`) passes `ctaUrl` through `sanitizeHref()`, and `new URL()` + `escapeHtml()` neutralizes quotes (`%22`) and ampersands (`&amp;`) inside `href="..."`.

### V15 — Rate Limiting (`matches`, `products`, `inquiries`): **PASS**
Inspected `src/lib/rate-limit.ts:108-160`, `src/app/api/matches/route.ts:246-251`, `src/app/api/products/route.ts:151-156, 376-381, 478-483`, and `src/app/api/inquiries/route.ts:629-1921`:
- **Limiter & Failure Policy:** `matches` (`20 / 1 m`, `rl:matches`) is defined in `limiters` and excluded from `AUTH_AND_OTP_ROUTES`, so Redis outages fail open without blocking legitimate trading, while auth/OTP routes remain fail-closed (`503`).
- **Key Construction & NAT Isolation:** `enforceRateLimit(req, route, extraKey)` builds `${ip}:${extraKey.trim().toLowerCase()}`. In `POST /api/matches`, `POST/PATCH/DELETE /api/products`, and all 9 authenticated `POST /api/inquiries` actions, `requireApprovedUser()` or `requireAdmin()` runs first (rejecting unauthenticated requests with `401`) and `enforceRateLimit` is keyed by `auth.company?.id || auth.user.id` (or `auth.user.id` for admin actions), isolating users behind a shared corporate NAT.
- **Unauthenticated Unknown Actions:** `POST /api/inquiries` applies IP-based `enforceRateLimit(req, 'inquiries')` before returning `400 Unknown action`.
- **Non-blocking note:** `GET /api/matches` and `GET /api/inquiries` remain read-only without rate limits.

### V11 — Broadcast Status Validation: **PASS**
Inspected `src/app/api/inquiries/route.ts`:
- `create_broadcast` (`:1173`, `:1266`) writes `status: \`broadcast_${audience}\`` (`broadcast_all`, `broadcast_seller`, `broadcast_buyer`, `broadcast_free`, `broadcast_bronze`, `broadcast_silver`, `broadcast_gold`).
- `create_member_broadcast` (`:1447`, `:1500`, `:1529`) writes `status: 'broadcast_wtb'` or `'broadcast_wts'`.
- `fork_broadcast_reply` (`:1599-1600`) enforces `if (!bcastRow.status?.startsWith('broadcast')) return NextResponse.json({ success: false, error: 'Referenced record is not a broadcast.' }, { status: 400 });`, matching all legitimate broadcasts and rejecting normal inquiries (`new`, `admin_desk`, etc.).

---

## 3. Regression & Runtime Boundaries

- **Regression Risk Assessment:** Low. Moving `enforceRateLimit` after auth in `products` and `inquiries` preserves all `401`/`403` responses while preventing shared-NAT false positives; `sanitizeHref` preserves all relative app paths and `http(s):` URLs; `bcastRow.status?.startsWith('broadcast')` matches both admin and member broadcast status conventions.
- **Unverified Live Behavior:** End-to-end HTTP tests against live Supabase, Upstash Redis (`429` counters), and Resend were not executed in this read-only verification.
