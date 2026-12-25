# B2B LINK production acceptance

- [ ] Public pages, navigation, desktop and mobile forms, protected routes and health checks
- [ ] Fresh Bronze, Silver and Gold registration, email delivery, code reuse, sandbox checkout, approval, username login, logout and recovery
- [ ] Single WTB and WTS, combined limits at 15 and 50, concurrent posting, catalog counts, edits, search, expiry and repost
- [ ] Gold-only imports, 200 and 1,000 paired rows, 3,000 stress run, duplicate SKUs and moderation totals
- [ ] Buyer and seller matches, two-day follow-up, recipient counts and readable notifications
- [ ] Final credit, reload, unlocked leads, cross-screen reuse and quota denial
- [ ] Two-party messaging, attachments, quotes, broadcasts and email delivery
- [ ] Admin permissions, approval, suspension, moderation, announcements, billing, monitoring and scheduled jobs
- [ ] Client setup, cleanup, build and regression checks, report and release decision

## Hostinger results

- Passed public route and readiness checks, live registration API for three tiers, verification and replay rejection, sandbox activation, browser login and recovery.
- Passed mobile WTB submission, WTS API submission, both match views, two persisted Bronze unlocks at zero and third denial.
- Passed Silver 50th and 51st WTB, one mixed attempt, staff suspension and reinstatement, member denial and Gold-only import API checks.
- Passed 200 and 1,000 rows per side with 1,200 distinct SKUs per side. Earlier 3,000-row stress check ran locally.
- Passed two-party messaging and file round trips. Resend reported delivery. Temporary accounts removed.
- Pending third address, browser CSV and quote workflows, broadcasts, moderation, scheduled jobs, two-day follow-up and sustained load.

## Final Hostinger pass

- Silver setup delivered and login confirmed. Username login, logout and browser WTS passed.
- Admin CSV uploads of 200, 1,000 and 3,000 rows per direction passed. Duplicate and missing-title rows excluded.
- Sell suspension, reinstatement and public visibility verified. Quote persisted. Buyer announcement and targeted inactivity reminder delivered.
- A two-day-old request matched stock. A 15-day-old listing was archived and the expiry email delivered.
- 240 public requests in groups of six passed. P95 373 ms. Automatic scheduling, long-term load and full browser registration remain unverified.
