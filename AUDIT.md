# Production hardening audit

> Historical hardening audit. Preserve the regression lessons, but verify deferred
> findings against current source. The current hosting direction is self-hosting
> through Cloudflare Tunnel; see `docs/SELF_HOSTING.md` and `docs/QUALITY.md`.

Date: 2026-07-26  
Target: Vercel Hobby, approximately 100 members per collection  
Supersedes: `QA_REPORT.md` for production-hardening status

## Resolved findings

| Severity | Final location | Failure scenario | Resolution | Fixing commit |
|---|---|---|---|---|
| Critical | `src/lib/auth/cron-auth.ts:22` | An unset or short `CRON_SECRET` could be compared as a literal bearer value, allowing a predictable authorization header or leaving cron behavior misconfigured without failing closed. | Require a secret of at least 16 characters and compare equal-length byte strings with `timingSafeEqual`. Both cron routes use the shared guard. | `852ebde` |
| Critical | `src/lib/auth/session.ts:59` | JWT role/status claims could remain stale after an admin was demoted or disabled, retaining access to admin routes and other members' slips. | `requireAdmin()` and protected ownership paths re-read the current user from MongoDB; middleware remains UX-only. | `852ebde` |
| Critical | `src/lib/balance/ledger.ts:57`; `src/app/api/member/payments/[paymentId]/apply-credit/route.ts:78` | Two concurrent requests could spend the same credit because both read the same cached balance before either deduction landed. | Add a balance predicate to the same atomic `$inc`; compensate the reservation if the payment compare-and-swap loses. Regression test proved only the available number of spends can succeed. | `3cd00ee` |
| High | `src/app/api/admin/payments/[paymentId]/approve/route.ts:65`; `src/app/api/admin/payments/[paymentId]/reject/route.ts:49` | Concurrent approve/reject requests could both act on a stale `pending_review` payment, duplicating balance effects and contradictory audit/notification work. | Make the payment-state transition an atomic conditional update and perform downstream work only for the winning transition. | `3cd00ee` |
| High | `src/app/api/admin/users/[userId]/approve/route.ts:72`; `src/app/api/onboarding/student-id/route.ts:75` | A pre-check followed by a save allowed two users to claim the same available student record. | Claim the record with an exclusive conditional `findOneAndUpdate`; release only a claim owned by the request being rolled back. | `b874341` |
| High | `src/lib/validation/amount.ts:52` | The previous precision check rounded a value and compared it with the same rounded value, accepting sub-satang or unsafe amounts. | Validate finite, bounded, two-decimal baht values against their original input before converting to integer satang. | `b874341` |
| High | `src/lib/billing/collection-completion.ts:40` | Reconciliation could see one settled payment while a 100-member collection was still being created and mark the whole collection completed. | Compare payment count with `$size(memberSnapshot)` before deriving completion; legacy empty snapshots retain their existing behavior. | `9469032` |
| High | `src/lib/billing/collection-completion.ts:93` | Daily reconciliation scanned every active/completed collection with multiple queries and writes, growing without bound until the Hobby function was killed. | Use two aggregations to detect drift in memory, repair only drift, cap repairs at 50 by default, and stop at the shared deadline. A 200-collection steady-state test proves zero writes/audits. | `9469032` |
| Critical | `src/lib/billing/create-collection.ts:73`; `src/lib/billing/run-due-cycles.ts:89` | If a recurring collection was partially created before function termination, the next run treated the unique cycle key as success, advanced `nextRunAt`, and permanently skipped unbilled members. | Diff snapshot members against existing payments, resume idempotently under the unique payment index, treat deleted users as resolved, and advance the cycle only when no billable members remain. Removing the resume path caused 2/198 tests to fail. | `9469032` |
| High | `src/lib/runtime/deadline.ts:7`; `src/app/api/cron/run-due-cycles/route.ts:14` | Billing, reconciliation, and later detector work shared a 10-second platform limit without coordinating their remaining time. | Use one 8-second deadline, prioritize due-cycle billing, and expose skipped/budget metadata instead of silently truncating follow-up work. | `9469032`, `869f904` |
| High | `src/lib/notifications/process-queue.ts:90`; `src/lib/db/models/notification-job.model.ts:22` | A function killed after claiming a job left it in `processing` forever; there was no reaper and manual retry rejected it. | Atomically claim queued or expired two-minute leases, clear leases on every exit, fail exhausted reclaimed jobs with a log, and allow admin retry only after lease expiry. | `e2ef901` |
| Critical | `src/lib/notifications/process-queue.ts:90` | A non-exclusive queue claim permits concurrent processors to send the same email twice. | Keep claim and state transition in one `findOneAndUpdate`. Replacing it with read-then-save caused 1/205 tests to fail with two sends. | `e2ef901` |
| High | `src/lib/notifications/process-queue.ts:136` | A delayed collection notice could demand and encode a QR for the original amount after credit reduced or settled the payment. | Re-read the payment before rendering, cancel settled notices, and use the live `netAmountDueSatang` while retaining queued fallback fields. | `e2ef901` |
| High | `src/components/member/slip-upload-form.tsx:103`; `src/app/api/member/payments/[paymentId]/slip/route.ts:49` | The 5 MB app limit exceeded the platform request cap; HTML 413 responses made `res.json()` throw, compression could still return an oversized file, and the member saw no feedback. | Set one shared 4 MB limit, reject before preview/OCR and before server buffer allocation, safely parse non-JSON errors, and toast 413/network failures. | `b72cd80` |
| Medium | `src/lib/balance/detect-balance-drift.ts:16`; `src/app/api/admin/members/[userId]/recompute-balance/route.ts:12` | `recomputeUserBalance()` existed only in tests, so a crash between cache and ledger writes could leave money drift visible but unrepairable. Automatic repair would itself race the intentional cache-first write window. | Add read-only detection, cron audit-only reporting, a dashboard attention count, protected confirmed per-member repair, and an audited maintenance script. No cron path repairs balances. | `869f904` |

## Deferred findings

The following scope is intentionally deferred from this hardening pass:

admin-page pagination (`admin/payments/page.tsx:39` loads every collection's full `memberSnapshot` and
does an O(payments × members) scan); `regions` pinning; security headers incl. `nosniff` on
GridFS-served uploads; `/api/health`; structured logging (there is currently **zero** server-side
logging — `runDueCycles` errors are returned in a 200 body nobody reads, and
`notify-credit-available.ts:52` has a bare `catch {}`); audit-log gaps on **both cron routes** and the
PDPA-consent route (the admin-triggered equivalents *do* log, so the same action is audited by hand
and invisible by cron); `serverExternalPackages: ["mongoose"]`; Node version pinning; streaming GridFS
downloads; CI workflow.

## Release evidence

- Collection resume regression proof: removing the duplicate-key resume path caused 2 of 198 unit tests to fail; restoring it returned all 198 to green.
- Notification exclusivity regression proof: replacing the atomic claim with read-then-save caused 1 of 205 unit tests to fail with two sends; restoring it returned all 205 to green.
- Final main-branch unit baseline after balance drift coverage: 208 passed, 0 failed.
- Automated tests do not call the real Resend API.
- Production preview, real mail-client QR delivery, Atlas connectivity, and external scheduler activation remain launch checks documented on the `production` branch.
