# QA Test Plan — KebNgein Exploratory Smoke Test

> Historical plan for the earlier single-cohort exploratory run. Use
> `docs/QUALITY.md` for current release checks and test-isolation requirements.

Base URL: http://localhost:3000 (local, test DB, mock auth enabled)
Viewport: 1440x900, Chromium
Discovered via: live navigation in a real browser (Playwright MCP) + the
route folder structure (`src/app/**`) used only to know which URLs to try —
every page below will still be visited and interacted with live, not assumed.

Auth: no password login exists (Google OAuth only). Using the app's built-in
test-only mock-login (`POST /api/auth/mock-login`, gated by
`ALLOW_MOCK_AUTH=true` + test DB) to mint sessions with different
role/status combinations, since the site's *reachable* pages differ a lot by
status (onboarding/pending/active/rejected/disabled) and role (member/admin).

Mock identities planned:
| Email | Role | Status | Purpose |
|---|---|---|---|
| qa-member@ubu.ac.th | member | active | main member flows (already created) |
| qa-onboarding@ubu.ac.th | member | onboarding | onboarding step pages |
| qa-pending@ubu.ac.th | member | pending | pending-approval gate page |
| qa-rejected@ubu.ac.th | member | rejected | rejected gate page |
| qa-disabled@ubu.ac.th | member | disabled | disabled status — no dedicated page exists in `src/app`, so middleware falls through to `/onboarding`; verifying this live rather than assuming |
| qa-admin@ubu.ac.th | admin | active | admin section (has full nav, unlike member layout which has none) |

**Known constraint going in:** the member layout (`src/app/(member)/layout.tsx`)
passes no `navItems` to `TopNav`, so I expect zero in-app navigation links
from `/dashboard` to `/payments` (confirmed empty click-through already — no
`<a>` tags, only a logout button rendered). I'll verify this is really true
live and log it as a finding rather than skip `/payments` — I'll reach it by
direct URL, which is itself the point being tested (is it *reachable by
clicking*? No — noting that).

**Known data gap:** this is a fresh test DB. No collections, payments, slips,
or student records are seeded yet. Some pages/flows are only meaningfully
testable with data present:
- `/admin/collections/new` → creating one is itself part of the form-fill
  test (valid + empty-required-field cases), and unlocks:
  - `/admin/collections/[collectionId]`
  - member `/dashboard` showing an actual due amount + `/payments` flow
    (submit a payment + slip) → unlocks `/payments/[paymentId]`,
    `/admin/payments`, `/admin/payments/[paymentId]`
- `/admin/students` → CSV import or manual add is part of the form test,
  needed before a member can link a student ID in onboarding
- `/admin/billing-cycles`, `/admin/notifications` may be empty-state only
  unless a collection with a recurring cycle / notification job exists

I'll create this data through the UI itself (admin forms) as I go, not by
seeding the DB directly, so the create-flows get exercised too.

## Pages to test

### Public / unauthenticated
- [x] `/` — landing + Google sign-in button (Google OAuth itself is NOT
      testable without real Google credentials — marked UNSURE/untestable)
- [x] `/auth/error` — Auth.js error page (found: Base UI nativeButton console error)

### Onboarding (status-gated, one page per status)
- [x] `/onboarding` — status `onboarding` (PDPA consent step) — found: silent no-op on unchecked-checkbox submit
- [x] `/onboarding/student-id` — link student ID step — found: silent no-op on empty submit
- [x] `/onboarding/pending` — status `pending` — PASS
- [x] `/onboarding/rejected` — status `rejected` — found: silent no-op on empty submit; resubmit-when-unmatched needs retest via real admin-reject flow
- [x] disabled-status redirect target — status `disabled` — found: lands on generic PDPA onboarding screen, no disabled-account messaging

### Member (role member, status active)
- [x] `/dashboard` — PASS; correction: DOES show nav links to payment items when collections/payments exist (earlier "no nav" note only applied to an empty-state account)
- [x] `/payments/[paymentId]` (detail) — PASS, full slip submission flow tested end-to-end including privacy boundary
- [ ] `/payments` (list) — NOT independently tested; only reached individual payment pages via dashboard links

### Admin (role admin, status active) — all linked from admin TopNav
- [x] `/admin` (dashboard) — PASS, 2x recurring Base UI console warning
- [x] `/admin/pending` — approve/reject queue — PASS; reject dialog has same empty-required-field silent-fail bug; used this to properly retest rejected-user retry flow (now PASS)
- [x] `/admin/members` — PASS, last-admin protection confirmed
- [x] `/admin/members/[userId]` — PASS, balance adjustment tested
- [x] `/admin/students` — PASS w/ same silent-fail bug on empty submit; used to test matched onboarding path
- [x] `/admin/collections` — PASS
- [x] `/admin/collections/new` — PASS w/ same silent-fail bug on empty submit; CSV export from resulting collection = CRITICAL 500 crash
- [x] `/admin/collections/[collectionId]` — PASS
- [x] `/admin/billing-cycles` — PASS w/ same silent-fail bug on empty submit; run-due-cycles + idempotency confirmed working
- [x] `/admin/payments` — **CRITICAL FAIL: 500 crash on any payment existing**
- [ ] `/admin/payments/[paymentId]` — NOT reachable, blocked by the /admin/payments crash above
- [x] `/admin/notifications` — PASS
- [x] `/admin/settings` — PASS, PromptPay confirm-before-save tested

## Explicitly out of scope / will SKIP (destructive per task rules)
- Logout button (`ออกจากระบบ`)
- Any delete/remove/reject/disable-member action
- Any "reject payment" or irreversible payment-status action
- Real Google sign-in (no real Google account credentials available)

## Deliverables when done
- `QA_REPORT.md` — findings table + top issues + summary counts
- `tests/smoke.spec.ts` — role-locator Playwright spec for flows that PASSED
- `./qa-screenshots/` — screenshots for FAIL cases
