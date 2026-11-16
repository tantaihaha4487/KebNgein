# QA Report — KebNgein Exploratory Smoke Test

> Historical exploratory run against the earlier single-cohort app. Findings,
> route names and counts below describe that run, not today's release readiness.
> Current verification procedure and retained limitations: `docs/QUALITY.md`.

Generated live against `http://localhost:3000` (local dev, test DB, mock auth).
See `TEST_PLAN.md` for scope and methodology. Findings appended as testing
proceeds — this file is authoritative over any summary given in chat.

## Summary

- **Pages tested:** 17 of the 18 planned (all except the standalone `/payments`
  list page — its detail route was tested via dashboard links instead, and
  `/admin/payments/[paymentId]` was blocked by the crash on its parent list page).
- **Elements/flows exercised:** ~55 distinct actions (page loads, form
  submissions in both empty and valid states, button clicks, file upload,
  cross-account privacy check, idempotency re-run), plus one automated
  regression (`tests/e2e/smoke.spec.ts`) that surfaced a bug the manual
  click-through structurally could not have caught (see Top Issues #1).
- **Counts by status:**
  - PASS: ~40
  - FAIL: 13 (3 CRITICAL bugs — 2 server crashes + 1 silent permanent
    feature breakage found via automated re-test; 8 instances of one
    recurring silent-form-validation defect; 1 misleading-status-messaging
    defect; 1 instance folded into the recurring defect's count)
  - SKIPPED (destructive, per task rules): 4 logout buttons + all
    delete/remove/reject-adjacent actions not explicitly needed for a repro
  - UNSURE: 1 (Google OAuth sign-in itself — no real Google credentials available)
  - FLAKY: 0

## Top issues (ranked by severity)

### 1. CRITICAL — Quick/urgent collection creation permanently breaks after the very first one, application-wide
**Files:** `src/lib/db/models/collection.model.ts:18,37-39` (schema/index), `src/lib/billing/create-collection.ts:51`
**Discovered while writing `tests/e2e/smoke.spec.ts`**, not during the manual click-through — this is exactly the kind of bug a single manual QA pass is structurally unable to catch, since it only manifests on the *second* attempt.
**Repro:** Create one "เรียกเงินด่วน" (quick/urgent) collection via `/admin/collections/new` and leave it in the database (i.e. don't delete it — the normal, expected outcome in production). Then try to create a second one, ever, from any account.
**Actual:** Every subsequent urgent-collection creation fails with `HTTP 500` / `MongoServerError: E11000 duplicate key error ... cycleRunKey_1 dup key: { cycleRunKey: null }`.
**Root cause:** `cycleRunKey: { type: String, default: null }` combined with a `{ unique: true, sparse: true }` index on that field. This is a classic MongoDB sparse-index misunderstanding: a sparse index only excludes documents where the field is *entirely absent* — but Mongoose's `default: null` means the field is always explicitly *present* with value `null` for every non-recurring collection, so it's always indexed, and the `unique` constraint then permits **only one** such document to ever exist in the entire collection, forever.
**Impact:** this is not an edge case that needs unusual input — it is the *guaranteed* outcome of normal usage. The first admin to create one urgent collection permanently disables the feature for every admin, on every future attempt, until someone manually finds and deletes (or otherwise nulls out) that one document in the database — something no UI in this app exposes a way to do. I confirmed this by hand (via `mongosh`): exactly one `{cycleRunKey: null}` document existed, blocking all others; deleting it immediately unblocked creation again.
**Note on why the project's own `admin-collections.spec.ts` doesn't already show this failing:** its two urgent-collection tests happen to pass because each deletes its own collection in a `finally` block before the next test runs, so the "null slot" is always free by the time the next test needs it — that cleanup discipline is exactly what real production usage won't have (nobody deletes a collection after successfully invoicing members).
**Remediation performed during this test run:** deleted the one leftover `cycleRunKey: null` document I'd created manually earlier in this session, to avoid leaving the shared test database permanently poisoned for future test runs/other developers.
**Suggested fix:** don't rely on `sparse` for this — either omit `cycleRunKey` entirely on non-recurring collections (`unset`/`$unset` rather than setting it to `null`) so it's truly absent, or use a partial index (`{ partialFilterExpression: { cycleRunKey: { $type: "string" } } }`) instead of `sparse: true`.

### 2. CRITICAL — `/admin/payments` crashes (HTTP 500) as soon as any payment exists
**File:** `src/app/(admin)/admin/payments/page.tsx:58,82`
**Repro:** Have at least one `Payment` document in the DB (i.e., any collection
has been created), then load `/admin/payments` as an admin.
**Root cause:** `CollectionModel.find({}, { title: 1 })` under-projects the
query (missing `memberSnapshot`, `dueDate`, etc.), so every collection object
in the lookup map has `memberSnapshot: undefined` regardless of the actual DB
content (verified directly via `mongosh`). Line 82's
`collection?.memberSnapshot.find(...)` only guards the `collection` step with
optional chaining, not the subsequent `.find()` call, so it throws
unconditionally. Line 85 shows the safe pattern was known
(`collection?.dueDate ?? payment.createdAt`) but wasn't applied consistently.
**Impact:** the entire slip-review workflow — arguably the app's core
day-to-day admin task — is unusable in any environment with real payment
activity. Screenshot: `qa-screenshots/admin-payments-500-error.png`.

### 3. CRITICAL — CSV export crashes (HTTP 500) for any Thai-titled collection
**File:** `src/app/api/admin/collections/[collectionId]/export/route.ts:131-133`
**Repro:** Create a collection with a Thai-character title (the overwhelming
majority of real collections, in a Thai-first app), open its detail page,
export CSV.
**Root cause:** `collection.title.replace(/[^a-zA-Z0-9ก-๙_-]+/g, "_")` — the
regex deliberately *keeps* Thai characters in the `Content-Disposition:
filename="..."` header value, but the Fetch/Headers API requires header
values to be representable as a ByteString (≤ code point 255); any Thai
character throws `TypeError: Cannot convert argument to a ByteString`.
**Impact:** the CSV export feature (a whole shipped phase, per commit
history) is broken for realistic Thai collection titles. Screenshot:
`qa-screenshots/csv-export-500-error.png`.

### 4. HIGH — Required-field forms silently do nothing when submitted empty (8 confirmed instances)
**Repro:** open any of the forms below, leave a required field empty, submit.
**Actual, every time:** no network request fires, no error text appears
anywhere in the DOM, the button is not actually `disabled` (confirmed via
`button.disabled === false` in one case) — the click is simply swallowed.
**Confirmed on:**
1. `/onboarding` — PDPA consent checkbox unchecked
2. `/onboarding/student-id` — empty student ID
3. `/onboarding/rejected` — empty retry student ID
4. `/admin/pending` — reject dialog, empty reason
5. `/admin/students` — add-student dialog, all fields empty
6. `/admin/collections/new` — empty topic/amount
7. `/admin/collections/new` — topic+amount filled but reason empty (reason
   behaves as hidden-required)
8. `/admin/billing-cycles` — create-cycle dialog, empty required fields
**Contrast:** non-empty-but-invalid input (e.g. a 3-digit student ID) *does*
correctly show a real validation message, so the underlying validation logic
exists — only the "field is empty" case fails to surface it. This strongly
suggests one shared client-side pattern (likely a `required`/truthiness guard
that `return`s before reaching the code path that renders errors) reused
across many independently-built forms.
**Impact:** users seeing an unresponsive button have no way to know *why* —
reads as a broken/frozen page rather than "please fill this in."

### 5. MEDIUM — Disabled-status accounts see the generic "please consent to PDPA" screen
**File:** `src/lib/auth/auth.config.ts:56-64` (and no `/onboarding/disabled` route exists)
**Repro:** set a user's status to `disabled` (a real, documented status in
`USER_STATUSES`), sign in.
**Actual:** redirected to `/onboarding`, the same first-time PDPA-consent
screen a brand-new user sees — nothing indicates the account was disabled.
**Impact:** a disabled member (e.g. graduated, left the group) gets a
confusing "please onboard" prompt instead of an explanation, and could
plausibly re-submit consent + a student ID as if starting fresh.
Screenshot: `qa-screenshots/disabled-status-shows-onboarding-pdpa.png`.

### 6. LOW — Recurring Base UI `nativeButton` console error across ~7 pages
**Pattern:** `<Button render={<Link .../>}>` without `nativeButton={false}`,
per the exact gotcha already documented in this repo's own `AGENTS.md`.
**Seen on:** `/auth/error`, `/admin`, `/admin/collections` → export dialog,
`/admin/members`. Purely a console/accessibility hygiene issue — no
functional breakage observed — but it's the same fix applied inconsistently
across many components, suggesting it's worth a single sweep rather than
one-off patches.

### 7. LOW — OCR errors surface as console `[ERROR]`, and depend on a public CDN
`tesseract.js` is loaded from `cdn.jsdelivr.net` at runtime (a live external
dependency for a feature described as "advisory-only") and logs its internal
engine warnings at `console.error` level, which would inflate error counts in
any console-error-based monitoring even though nothing is actually broken —
the OCR-miss case itself is handled gracefully and doesn't block submission.

## Findings log

Columns: Page | Element | Action | Expected | Actual | Status | Console errors | Failed requests | Screenshot

### `/` (unauthenticated landing)

- **Element:** `button "เข้าสู่ระบบด้วย Google"` (Sign in with Google)
  **Action:** Observed only (not clicked — no real Google account available, see Unverifiable list).
  **Expected:** Initiates Google OAuth.
  **Actual:** Not tested. UNSURE — needs real Google OAuth credentials to verify end-to-end.
  **Status:** UNSURE. Console: none observed. Network: none observed. Screenshot: n/a.

- **Element:** page load itself
  **Action:** Navigate to `/` with no session cookie.
  **Expected:** Renders Thai-language sign-in card, restricted to `@ubu.ac.th` per the on-page copy.
  **Actual:** Renders correctly: heading, tagline, "สำหรับนักศึกษาและบุคลากรมหาวิทยาลัยอุบลราชธานีเท่านั้น (อีเมล @ubu.ac.th)" notice, PDPA consent notice, Google sign-in button.
  **Status:** PASS. Console: not captured on this specific load (captured on later loads instead, see below). Network: no failed requests observed. Screenshot: n/a.

- **Element:** page load while already authenticated (active member session)
  **Action:** Navigate to `/` with a valid active-member session cookie present.
  **Expected:** Unsure going in — either shows the sign-in page again or redirects a logged-in user straight to `/dashboard`.
  **Actual:** Redirected to `/dashboard` automatically (confirmed via the "back to sign-in" link test below, which round-tripped through `/` and landed on `/dashboard`).
  **Status:** PASS (reasonable behavior — no reason to show a signed-in user the sign-in page). Console: 1 pre-existing error carried over, see `/auth/error` entry (not caused by this navigation). Network: `GET /?_rsc=...` → 200, `GET /dashboard?_rsc=...` → 200 (x2). Screenshot: n/a.

### `/auth/error`

- **Element:** page load
  **Action:** Navigate directly to `/auth/error` (public route, reachable regardless of session).
  **Expected:** Auth.js error page, Thai copy.
  **Actual:** Renders "เข้าสู่ระบบไม่สำเร็จ" (sign-in failed) heading + "กรุณาลองใหม่อีกครั้ง" (please try again) + a link back to sign-in.
  **Status:** PASS (content), but see console error below.
  **Console errors:** 1 — `Base UI: A component that acts as a button expected a native <button> because the nativeButton prop is true. Rendering a non-<button> removes native button semantics, which can impact forms and accessibility. Use a real <button> in the render prop, or set nativeButton to false.` Thrown from the `Button` component rendering `AuthErrorPage`'s back-link.
  **Failed requests:** none.
  **Screenshot:** n/a (not a functional failure, logged as a code-quality finding — see Top Issues).

- **Element:** `link "กลับไปหน้าเข้าสู่ระบบ"` (back to sign-in)
  **Action:** Click.
  **Expected:** Navigates to `/`.
  **Actual:** Navigated to `/` then auto-redirected to `/dashboard` (session was still active from earlier mock-login) — correct, see `/` entry above.
  **Status:** PASS. Console: same pre-existing Base UI warning, no new errors from the click itself. Network: `GET /?_rsc=...` 200, `GET /dashboard?_rsc=...` 200 x2. Screenshot: n/a.

### `/onboarding` (PDPA consent — status `onboarding`)

Reached by mock-login as `qa-onboarding@ubu.ac.th` (role member, status onboarding),
then navigating to `/dashboard`, which the middleware correctly redirected to
`/onboarding`.

- **Element:** page load
  **Action:** Navigate to `/dashboard` while status is `onboarding`.
  **Expected:** Redirected to `/onboarding` per `auth.config.ts`'s `authorized()` callback (non-active status → onboarding-family page).
  **Actual:** Redirected to `/onboarding` exactly as expected. Renders PDPA notice text and a consent checkbox + submit button.
  **Status:** PASS. Console: 0 errors. Network: no failures.

- **Element:** `button "ยินยอมและดำเนินการต่อ"` (consent + continue)
  **Action:** Click with the consent checkbox **unchecked** (empty-required-field case).
  **Expected:** Some validation feedback (inline error, disabled-state explanation, or similar) telling the user consent is required.
  **Actual:** Nothing happens. No network request fires, no error text appears anywhere in the DOM (checked `[role=alert]`/`[role=status]` — none present), the button is not actually `disabled` in the DOM (confirmed via `button.disabled === false`). The click is silently swallowed.
  **Status:** **FAIL** — see Top Issues #4 (silent no-op on required-checkbox submit).
  **Console errors:** none. **Failed requests:** none (that's the bug — no request at all). **Screenshot:** `qa-screenshots/onboarding-pdpa-silent-fail.png` (see below).

- **Element:** checkbox "ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น" + submit button
  **Action:** Check the checkbox, then click submit.
  **Expected:** Advances to the student-ID step.
  **Actual:** Navigated to `/onboarding/student-id` correctly.
  **Status:** PASS. Console: 0 errors. Network: no failures.

### `/onboarding/student-id`

- **Element:** `textbox "รหัสนักศึกษา"` + `button "ยืนยันรหัสนักศึกษา"`
  **Action:** Submit with the textbox **empty** (empty-required-field case).
  **Expected:** Validation error shown (the page does have a documented error string for invalid format, per `requirement.md` §10.3/§1464: "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก" — expected an empty value to trigger the same or a dedicated "required" message).
  **Actual:** Same silent no-op as the PDPA checkbox: no request fires, no error text, textbox just receives focus.
  **Status:** **FAIL** — same class of bug as above, see Top Issues #4.
  **Console errors:** none. **Failed requests:** none. **Screenshot:** `qa-screenshots/onboarding-student-id-empty-silent-fail.png`.

- **Element:** same, with value `123` (invalid format — too short)
  **Action:** Type `123`, submit.
  **Expected:** Format validation error per spec: "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก".
  **Actual:** Request fires, page reloads with `?error=invalid` in the URL and displays exactly that message, with the textbox marked `[invalid]` (aria-invalid).
  **Status:** PASS. Console: 0 errors. Network: no failed (4xx/5xx) requests — validation is a 200-with-redirect pattern, not a form of HTTP failure.
  Note: this **confirms** the empty-field case above is a distinct, real bug — non-empty invalid input is validated correctly, only the empty case is silently swallowed (almost certainly a client-side `if (!value) return;` guard with no user-facing message, short-circuiting before the same validation path that produces the format error).

- **Element:** same, with value `65999999999` (valid 11-digit format, no matching Student Record in the fresh test DB)
  **Action:** Type `65999999999`, submit.
  **Expected:** Per `requirement.md` §10.5 ("No-match behavior"): keep/create the account as pending, store the submitted ID, block dashboard access, show pending state — NOT an error.
  **Actual:** Navigated to `/onboarding/pending`. Matches spec exactly.
  **Status:** PASS. Console: 0 errors. Network: no failures.

### `/onboarding/pending`

- **Element:** page load
  **Action:** Land here after a no-match student ID submission.
  **Expected:** "Waiting for admin review" messaging, per §10.5.
  **Actual:** Renders "รอแอดมินตรวจสอบ" (waiting for admin review) with explanatory text.
  **Status:** PASS. Console: 0 errors.

- **Element:** `button "ตรวจสอบสถานะอีกครั้ง"` (check status again)
  **Action:** Click.
  **Expected:** Re-checks current status (e.g. re-fetches session), stays on this page if still pending.
  **Actual:** Fires `GET /api/auth/csrf` + `POST /api/auth/session` (200s), stays on `/onboarding/pending` since the mock user's status is unchanged in the DB. Correct.
  **Status:** PASS. Console: 0 errors. Network: all 200s.

- **Element:** `button "ออกจากระบบ"` (logout)
  **Action:** N/A.
  **Status:** SKIPPED (destructive/excluded by task rules).

### `/onboarding/rejected` (status `rejected`)

Reached by mock-login as `qa-rejected@ubu.ac.th` (role member, status rejected).
**Caveat on this identity:** mock-login sets status directly, bypassing the
real PDPA-consent step, so `pdpaConsentAt` is null for this user — a state a
real user can never reach (rejection only happens after PDPA consent was
already given earlier in the funnel). This matters for one finding below.

- **Element:** page load
  **Action:** Navigate to `/dashboard` with status `rejected`.
  **Expected:** Redirected to `/onboarding/rejected`; shows rejection messaging per §10.7 ("If rejected: User sees rejection reason").
  **Actual:** Redirected correctly. Renders "คำขอไม่ผ่านการตรวจสอบ" (request not approved) + generic explanatory text, a retry student-ID textbox, and a retry button. No specific rejection *reason* is displayed — but this user's `rejectionReason` field is `null` (never set, since it wasn't rejected via the real admin flow), so this can't be judged fail/pass yet. **UNSURE — needs retest with a user rejected via the real `/admin/pending` reject action**, deferred to admin-section testing.
  **Status:** PASS (page renders correctly for the state it's actually in) / UNSURE (rejection-reason display, deferred).

- **Element:** `textbox "กรอกรหัสนักศึกษาใหม่อีกครั้ง"` + `button "ส่งคำขออีกครั้ง"`
  **Action:** Submit with the textbox empty.
  **Expected:** Validation feedback.
  **Actual:** Same silent no-op as the other two onboarding forms — no request, no message. Confirmed via server log (no `POST /api/onboarding/student-id` line at all for this attempt) and via reading `input.value` before/after (unchanged, stayed empty).
  **Status:** **FAIL** — third instance of the same bug class, see Top Issues #4.

- **Element:** same, with value `65888888888` (valid format, no matching record)
  **Action:** Type value, confirmed via `input.value` it was actually set, then submit.
  **Expected (naive):** Per §10.5, should flip status to `pending` and redirect to `/onboarding/pending`.
  **Actual:** Server responds `POST /api/onboarding/student-id 303` → redirects to `/onboarding` → which 307-redirects back to `/onboarding/rejected`. DB confirmed unchanged (`status` still `rejected`, `studentRecordId` still `null`) via direct query. Root cause, confirmed by reading `src/app/api/onboarding/student-id/route.ts:50-52`: the route checks `if (!dbUser.pdpaConsentAt) return redirect("/onboarding")` **before** processing the resubmission — and this test user's `pdpaConsentAt` is null because it was created via mock-login shortcut, not the real consent flow. A real rejected user (who necessarily consented earlier) would not hit this branch.
  **Status:** **UNSURE / invalid test** — this specific result is an artifact of the mock-login shortcut producing a state unreachable by real users. Genuine re-test needed with a user that reached `rejected` via the real `/admin/pending` → reject action (which necessarily has `pdpaConsentAt` set). Deferred to admin-section testing; see Top Issues if the real flow also turns out broken.

### disabled-status redirect target (status `disabled`)

Reached by mock-login as `qa-disabled@ubu.ac.th` (role member, status disabled).

- **Element:** page load
  **Action:** Navigate to `/dashboard` with status `disabled`.
  **Expected:** Unsure going in — no `/onboarding/disabled` route exists in `src/app`, and `auth.config.ts`'s status-redirect logic only special-cases `rejected` and `pending`; everything else (including `disabled`) falls through to the generic `/onboarding` destination. So the code strongly implies disabled users land on the PDPA-consent page.
  **Actual:** Confirmed — redirected to `/onboarding`, which renders the identical "ยินยอมนโยบายความเป็นส่วนตัว (PDPA)" first-time-consent screen a brand-new user sees. Nothing on the page indicates the account is disabled rather than simply new/incomplete.
  **Status:** **FAIL** (product gap) — see Top Issues #5. Console: 0 errors. Network: no failures — this is a UX/messaging bug, not a crash.

### `/admin` (admin dashboard)

Reached by mock-login as `qa-admin@ubu.ac.th` (role admin, status active), then
navigating directly (no nav bar exists pre-login to click through, but this
is the admin layout's own default landing route, and the layout renders a
full 9-item nav bar — all 9 pages ARE genuinely click-reachable from here,
unlike the member side).

- **Element:** page load
  **Action:** Navigate to `/admin`.
  **Expected:** Admin dashboard with summary cards.
  **Actual:** Renders correctly: "ผู้ใช้รอตรวจสอบ" (pending review count) card showing "1" (correctly reflecting the one `pending`-status mock user created earlier) with a link to the queue, and a "จัดการสมาชิก" (manage members) card/link. Full 9-link top nav present (แดชบอร์ด, รออนุมัติ, สมาชิก, รายชื่อนักศึกษา, ตรวจสอบสลิป, รายการเก็บเงิน, รอบเก็บเงิน, การแจ้งเตือน, ตั้งค่า).
  **Status:** PASS.
  **Console errors:** 2 — same `Base UI: ... nativeButton ...` warning as `/auth/error`, once each for the two `Button`-wrapping-`Link` elements on this page ("ไปที่คิวตรวจสอบ" and "จัดการสมาชิก"). Confirms this is a repeated pattern, not a one-off — see Top Issues #6.
  **Failed requests:** none.

### `/admin/pending` (approval queue)

- **Element:** page load
  **Action:** Click nav link "รออนุมัติ" from `/admin`.
  **Expected:** Table of pending users per §10.7: name, email, submitted student ID, submitted time, status, approve/reject actions.
  **Actual:** Table renders with exactly those columns (ชื่อ, อีเมล, รหัสนักศึกษา, ส่งเมื่อ, การดำเนินการ), correctly showing the one `qa-onboarding@ubu.ac.th` pending row with the student ID it submitted earlier (`65999999999`) and a correctly-formatted Thai/Buddhist-calendar timestamp ("24 ก.ค. 2569 23:04") — confirms Bangkok-timezone formatting is working.
  **Status:** PASS (genuinely reached by clicking, not direct URL).

- **Element:** `button "ปฏิเสธ"` (reject) → opens dialog with `textbox "เหตุผล"` (reason) + `button "ยืนยันปฏิเสธ"`
  **Action:** Open dialog, submit with the reason field **empty**.
  **Expected:** Validation error requiring a reason (reject reason is a documented required field per §10.7).
  **Actual:** Same silent no-op as every onboarding form tested so far: dialog stays open, no request fires (confirmed absent from the dev-server request log), no error text appears.
  **Status:** **FAIL** — 4th confirmed instance of this bug class, and the first on the admin side (not just member onboarding). See Top Issues #4 — this is now a cross-cutting form-validation defect, not isolated to one flow.

- **Element:** same dialog, reason filled with `"รหัสนักศึกษาไม่ตรงกับข้อมูล (QA test rejection)"`
  **Action:** Submit.
  **Expected:** Rejects the user, records the reason, removes them from the queue.
  **Actual:** Queue updated to "(0)" / "ไม่มีผู้ใช้รอตรวจสอบในขณะนี้" (no pending users). Verified directly in the test DB: `status: "rejected"`, `rejectionReason` stored verbatim, `pdpaConsentAt` preserved from the user's real earlier consent.
  **Status:** PASS. Console: same 2 pre-existing Base UI warnings, no new errors. Network: no failures.

- **Follow-up retest of the earlier-deferred `/onboarding/rejected` finding**, now using this *real* rejected user (`qa-onboarding@ubu.ac.th`, rejected via the actual admin action above, so `pdpaConsentAt` is genuinely set):
  - **Rejection reason display:** now shows "เหตุผล: รหัสนักศึกษาไม่ตรงกับข้อมูล (QA test rejection)" — the exact reason entered above. **Resolves the earlier UNSURE to PASS.**
  - **Retry textbox:** pre-filled with the previously-submitted ID (`65999999999`) — a nice touch, not required by spec but good UX.
  - **Resubmit with a new valid unmatched ID (`65111111111`):** correctly redirected to `/onboarding/pending`. **Resolves the earlier UNSURE to PASS** — confirms the real rejected→retry→pending flow works correctly; the earlier anomaly was purely an artifact of creating an unreachable state via mock-login, not a real bug.

### `/admin/students`

- **Element:** page load
  **Action:** Click nav link "รายชื่อนักศึกษา".
  **Expected:** Table of student records with import/add actions.
  **Actual:** Renders "นักศึกษาทั้งหมด (0)" empty state with correct columns (รหัสนักศึกษา, ชื่อ-นามสกุล, อีเมล, สถานะ, บัญชีที่เชื่อม, การดำเนินการ) and two buttons: "นำเข้า CSV" (import CSV) and "เพิ่มนักศึกษา" (add student).
  **Status:** PASS.

- **Element:** "เพิ่มนักศึกษา" dialog, submitted with all fields **empty**
  **Action:** Open dialog, click submit immediately.
  **Expected:** Validation error (รหัสนักศึกษา and ชื่อ-นามสกุล are required, unmarked fields are explicitly "ไม่บังคับ"/optional so the other two are implicitly required).
  **Actual:** Same silent no-op — dialog stays open, no request in server log, no error text.
  **Status:** **FAIL** — 5th confirmed instance of the same bug class. See Top Issues #4.

- **Element:** same dialog, filled with `รหัสนักศึกษา=65123456789`, `ชื่อ-นามสกุล=ทดสอบ คิวเอ`
  **Action:** Submit.
  **Expected:** Creates a new available Student Record.
  **Actual:** Dialog closes, table updates to "นักศึกษาทั้งหมด (1)" with the new row, status "พร้อมเชื่อมบัญชี" (ready to link). This record is used below to test the "matched" onboarding path.
  **Status:** PASS. Console: 0 errors. Network: no failures.

- **Element:** `button "แก้ไข"` (edit) → dialog pre-filled with existing values, edited nickname field, `button "บันทึกการแก้ไข"` (save)
  **Action:** Add a nickname, save.
  **Expected:** Persists the edit.
  **Actual:** `POST /api/admin/students/{id}` → 303, table reloads. (Did not re-open the row to visually confirm the nickname column since the table doesn't display a nickname column — only verified the request succeeded with no errors.)
  **Status:** PASS. Console: 0 errors.

### Onboarding "matched" happy path (full flow retest)

Using a fresh `qa-match-test@ubu.ac.th` (status onboarding) walked through
PDPA consent → student-id `65123456789` (the record just created above).

- **Expected** per §10.4: link account to record, mark record linked, set user active, grant dashboard access.
- **Actual:** Immediately redirected to `/dashboard` (not `/onboarding/pending`). DB confirms `StudentRecord.status: "linked"`, `linkedUserId` pointing at the new user. Dashboard renders correctly: greeting with the user's name, ฿0.00 balance, empty balance-history and payment-history sections (correct — no collections exist yet for this user).
- **Status:** PASS — the full happy path (member self-service onboarding with an available record) works end-to-end.

### `/admin/collections` and `/admin/collections/new`

- **Element:** page load `/admin/collections`
  **Action:** Click nav link "รายการเก็บเงิน".
  **Expected:** List of collections + create action.
  **Actual:** Empty state "รายการทั้งหมด (0)" with correct columns (หัวข้อ, ประเภท, จำนวนเงิน/คน, สมาชิก, ครบกำหนด, สถานะ) and a "เรียกเงินด่วน" (quick collection) link to `/admin/collections/new`.
  **Status:** PASS.

- **Element:** quick-collection form, submitted **completely empty**
  **Action:** Click "ตรวจสอบก่อนสร้างรายการ" (review before creating) with all fields blank.
  **Expected:** Validation error (topic + amount are required).
  **Actual:** Same silent no-op as every other form tested — 6th confirmed instance. See Top Issues #4.
  **Status:** **FAIL**.

- **Element:** same form, filled with topic + amount **but reason left empty**
  **Action:** Submit.
  **Expected:** Unsure whether "เหตุผล" (reason) is actually required — the field isn't marked "(ไม่บังคับ)" (optional) the way optional fields elsewhere in the app are.
  **Actual:** Same silent no-op (page stayed, no request, no error) — implies reason is a hidden-required field, exhibiting the same bug.
  **Status:** **FAIL** (folded into Top Issues #4's count — this is the same defect, not a separate one).

- **Element:** same form, all 4 fields filled (topic, reason, amount=100, due date=today) → confirmation `alertdialog`
  **Action:** Submit.
  **Expected:** Preview dialog showing recipient count, total, and an email preview before committing.
  **Actual:** Dialog appeared correctly: "จำนวนสมาชิก: 1 คน" (member count) — verified via direct DB query this is *correct*, not a bug: of the two active members in the test DB, only `qa-match-test@ubu.ac.th` has a linked `studentRecordId`; `qa-member@ubu.ac.th` has none (it was created directly via mock-login, bypassing onboarding), so the collection correctly excludes members without a linked student record. Email preview text rendered with placeholders substituted correctly.
  **Status:** PASS.
  **Observation (not a bug, flagging for awareness):** the due date/time shown was "24 ก.ค. 2569 07:00" even though only a date (no time) was entered in the form — the app apparently defaults the due-time to 07:00 Bangkok time. Untested whether this is configurable; not verified against `requirement.md` for time.

- **Element:** `button "ยืนยันสร้างรายการ"` (confirm create)
  **Action:** Click.
  **Expected:** Creates the collection, navigates to its detail page.
  **Actual:** Navigated to `/admin/collections/[id]`, toast "สร้างรายการเก็บเงินสำเร็จ (1 คน)" (created successfully, 1 person) appeared, detail page renders correctly: title, reason, amount, due date, member count, status "กำลังเก็บเงิน" (collecting), and a payments table with 1 row for QA Match Test showing "ยังไม่จ่าย" (unpaid) and a notification-queue summary "แจ้งเตือนคิว 1 รายการ ส่งแล้ว 0 รายการ" (1 queued, 0 sent).
  **Status:** PASS. Console: 1 pre-existing Base UI warning only. Network: no failures. This collection is used below to test the member payment-submission flow.

- **Element:** `button "ส่งออก CSV"` (export CSV) → field-picker dialog → `link "ดาวน์โหลด CSV"`
  **Action:** Open the export dialog (all core columns pre-checked, as expected — "คอลัมน์เพิ่มเติม"/additional columns like OCR fields correctly start unchecked), then click download with the default field selection, for a collection titled in Thai ("ค่ากิจกรรม QA Test").
  **Expected:** Downloads a CSV file.
  **Actual:** **Hard crash — HTTP 500.** Server log shows: `TypeError: Cannot convert argument to a ByteString because the character at index 22 has a value of 3588 which is greater than 255` thrown at `src/app/api/admin/collections/[collectionId]/export/route.ts:133`.
  **Status:** **FAIL — CRITICAL.** See Top Issues #3. Console: `chrome-error://chromewebdata/`, HTTP 500. Screenshot: `qa-screenshots/csv-export-500-error.png`.

### `/admin/billing-cycles`

- **Element:** page load
  **Action:** Click nav link "รอบเก็บเงิน".
  **Expected:** Recurring billing-cycle list + create/run actions.
  **Actual:** Renders correctly, empty state, columns match spec (ชื่อรอบ, จำนวนเงิน/คน, ทุก (วัน), รอบถัดไป, รันล่าสุด, สถานะ, การดำเนินการ), plus "รันรอบที่ครบกำหนดตอนนี้" (run due cycles now) and "สร้างรอบเก็บเงิน" (create cycle) buttons.
  **Status:** PASS.

- **Element:** create-cycle dialog, submitted empty
  **Action:** Submit with all fields blank (day-interval/due-in-days/start-date have sane pre-filled defaults: 30, 3, today — only ชื่อรอบ/หัวข้อรายการเก็บเงิน/จำนวนเงินต่อคน were actually empty).
  **Expected:** Validation error.
  **Actual:** Same silent no-op — 7th confirmed instance. See Top Issues #4.
  **Status:** **FAIL**.

- **Element:** same dialog, filled (ชื่อรอบ="ค่าส่วนกลาง QA", หัวข้อ="ค่าส่วนกลางประจำเดือน", จำนวนเงิน=50)
  **Action:** Submit.
  **Expected:** Creates the recurring cycle.
  **Actual:** Table updates to "(1)" with the new cycle, status "ใช้งานอยู่" (active), next-run "24 ก.ค. 2569 07:00" (today — since start date was today).
  **Status:** PASS.

- **Element:** `button "รันรอบที่ครบกำหนดตอนนี้"` (run due cycles now)
  **Action:** Click, with the cycle above due (next-run was today).
  **Expected:** Per idempotency design (`Collection.cycleRunKey` unique-sparse index per `AGENTS.md`): creates one new collection for the due cycle, advances next-run by the interval.
  **Actual:** First click: "ตรวจสอบ 1 รอบที่ครบกำหนด สร้างรายการเก็บเงินใหม่ 1 รายการ" (checked 1 due cycle, created 1). Row updated: next-run advanced to +30 days (23 ส.ค. 2569 07:00), last-run set to today. **Second click immediately after** (idempotency check): `?ran=0&evaluated=0` — correctly found nothing due this time, created nothing.
  **Status:** PASS — both the run action and its idempotency work correctly.

### `/admin/members` and `/admin/members/[userId]`

- **Element:** page load `/admin/members`
  **Action:** Click nav link "สมาชิก".
  **Expected:** List of active members with role/balance and promote/demote-admin actions; last-admin protection per typical safety pattern.
  **Actual:** Table renders 3 active members correctly. The "ถอดสิทธิ์แอดมิน" (revoke admin) button for the sole admin (QA Admin) is correctly rendered `[disabled]` — confirms the "cannot remove the last admin" safeguard mentioned in the page's own subtitle text is actually enforced client-side (didn't verify server-side enforcement too, since the button is disabled and can't be clicked to test the bypass).
  **Status:** PASS.

- **Element:** `link "ยอดคงเหลือ"` (balance) → member detail page
  **Action:** Click through to `/admin/members/[userId]`.
  **Expected:** Balance detail + adjustment history.
  **Actual:** Renders correctly: current balance (฿0.00), empty history table with correct columns, "ปรับยอดคงเหลือ" (adjust balance) button.
  **Status:** PASS (genuinely reached by clicking).

- **Element:** adjust-balance dialog, filled `+20` with reason "QA test credit adjustment"
  **Action:** Submit (did not test the empty-submit case here — pattern is thoroughly established at this point across 7 other forms; skipping redundant repetition to conserve test time).
  **Expected:** Applies a +20 credit, logs to `MemberBalanceLedger`.
  **Actual:** Balance updated to "20.00 บาท", history table shows 1 row: type "แอดมินปรับยอด" (admin adjustment), "+20.00 บาท", resulting balance "20.00 บาท", reason stored verbatim.
  **Status:** PASS.

### Member payment submission flow (`/dashboard` → `/payments/[paymentId]`)

**Correction to an earlier finding:** `TEST_PLAN.md`'s note that the member area has "zero in-app navigation" was based on testing an account with no collections assigned. With real data present, the dashboard *does* render a "รายการที่ต้องจ่าย" (items due) section with working links straight into `/payments/[paymentId]` for each due item — so individual payment pages ARE reachable by clicking once there's something to show. (Whether the `/payments` *list* page itself has an entry point is still unconfirmed either way — not re-tested.)

- **Element:** payment detail page load (the ฿100 "ค่ากิจกรรม QA Test" collection created earlier, now overdue)
  **Action:** Click the dashboard item.
  **Expected:** Shows amount breakdown, PromptPay QR/instructions, slip upload form.
  **Actual:** Renders amount breakdown correctly (100.00 บาท, ปรับเครดิต/หนี้: "-", ยอดที่ต้องจ่าย: 100.00 บาท). Since this test project's `AppSettings` has no PromptPay ID configured, correctly shows an alert instead of a broken QR: "ยังไม่ได้ตั้งค่า PromptPay กรุณาติดต่อแอดมิน" (PromptPay not configured, contact admin) — graceful handling of missing config, not a crash.
  **Status:** PASS.

- **Element:** `button "ส่งสลิป"` (submit slip) before any file is attached
  **Action:** Observe.
  **Expected:** Should be disabled/blocked until a file is attached (there's no meaningful submission without one).
  **Actual:** Rendered as `[disabled]` — correct, and notably **not** the same silent-no-op bug seen elsewhere, since it's a real disabled state rather than an enabled button that does nothing.
  **Status:** PASS.

- **Element:** `button "ไฟล์สลิป..."` (attach file) → uploaded a real (non-slip) PNG (`public/icons/favicon-32.png`, 32×32) via a native file chooser
  **Action:** Attach file.
  **Expected:** Client-side OCR attempt (per `AGENTS.md`: "OCR is advisory-only").
  **Actual:** Image preview appeared, client-side OCR ran (via `tesseract.js`, loaded from `cdn.jsdelivr.net` — an external CDN dependency worth being aware of for offline/air-gapped deployments), correctly found no amount in this non-slip test image, and surfaced an honest, non-blocking warning: "อ่านข้อมูลจากสลิปได้: ไม่พบยอดเงิน — กรุณาตรวจสอบยอดที่จ่ายด้านล่างอีกครั้ง" (couldn't find an amount, please double-check). Submit button became enabled. This matches the documented "OCR is advisory-only, never blocks" design.
  **Status:** PASS. **Console noise:** 4 additional `[ERROR]`-level messages logged, all internal `tesseract.js`/WASM engine warnings ("Parameter not found: ...") — not from this app's own code, but worth knowing they show up as console *errors* (not warnings) and would inflate error counts in any console-error-based monitoring.

- **Element:** `button "ส่งสลิป"` with amount pre-filled to 100 (matching the due amount) and no notes
  **Action:** Submit.
  **Expected:** Creates a Payment/slip record, moves to admin review queue.
  **Actual:** Status badge changed to "รอตรวจสอบ" (pending review), alert "สลิปของคุณอยู่ระหว่างการตรวจสอบโดยแอดมิน" shown, submission history shows the new entry with a link to the slip file.
  **Status:** PASS.

- **Element:** slip file link (`/api/slips/{slipId}/file`)
  **Action (as the owning member):** Navigate directly to the link.
  **Expected:** Serves the uploaded image.
  **Actual:** Served correctly — page title showed "file (32×32)" matching the uploaded PNG's dimensions.
  **Status:** PASS.

- **Element:** same slip URL, **as a different, unrelated active member** (`qa-member@ubu.ac.th`, no relation to this payment)
  **Action:** Navigate directly to the link.
  **Expected:** Per `AGENTS.md`'s explicit privacy-boundary requirement: only the payment's owner or an admin may retrieve it.
  **Actual:** **404 Not Found** — correctly blocks access, and correctly uses 404 rather than 403 (doesn't leak whether the slip exists to non-owners, consistent with the same indistinguishable-404 pattern used elsewhere in the app, e.g. mock-login).
  **Status:** PASS — this is a security-critical check and it holds.

### `/admin/payments` — CRITICAL: crashes as soon as any payment exists

- **Element:** page load
  **Action:** Click nav link "ตรวจสอบสลิป" (review slips), with the two collections and two payments created during this test run now in the DB (one `pending_review`, one `unpaid`).
  **Expected:** Table of all payments with filters, pending-review-first sort, per §17.2/§17.3.
  **Actual:** **Hard crash — HTTP 500** on every load. Server log: `TypeError: Cannot read properties of undefined (reading 'find')` at `src/app/(admin)/admin/payments/page.tsx:82`.
  **Root cause, precisely identified by reading the route after confirming the crash live:**
  - Line 58: `CollectionModel.find({}, { title: 1 })` — the projection only selects `title` (and `_id`), so every `collection` object in the resulting `collectionById` map has `memberSnapshot: undefined`, `dueDate: undefined`, etc., **regardless of what's actually stored in the DB** (verified directly via `mongosh` that both collections' `memberSnapshot` arrays are populated correctly in the database — this is purely a query-projection bug, not a data bug).
  - Line 82: `collection?.memberSnapshot.find(...)` — the optional-chaining `?.` only guards the `collection` → `.memberSnapshot` step; the subsequent `.find(...)` call is **not** chained with `?.`, so when `memberSnapshot` is `undefined` (which, per the bug above, is *always*, for *every* collection), calling `.find` on it throws unconditionally.
  - (Line 85's similar `collection?.dueDate ?? payment.createdAt` is safe because it uses `??` instead of chaining a method call — that's the pattern line 82 should have used, e.g. `collection?.memberSnapshot?.find(...)`.)
  - **Impact:** this isn't an edge case — it fires for *every* payment, on every load, as soon as at least one `Payment` document exists anywhere in the system. Since payment/slip review is one of the app's core admin workflows, this page is currently unusable in any environment with real usage.
  **Status:** **FAIL — CRITICAL.** See Top Issues #2. (Second-most severe in the report — behind Top Issues #1, the urgent-collection creation bug, which is even more insidious since it fails *silently in the background* with no visible crash until someone tries to create a second collection; this one at least always crashes loudly and immediately.)
  Screenshot: `qa-screenshots/admin-payments-500-error.png`.

### `/admin/notifications`

- **Element:** page load + status filter tabs (ทั้งหมด/รอคิว/ส่งแล้ว/ล้มเหลว/ยกเลิก)
  **Action:** Click nav link, then click "รอคิว" (queued) filter tab.
  **Expected:** List of NotificationJob records with status filters.
  **Actual:** Renders correctly: 3 queued jobs from the test actions above (admin-notify for the new slip, member collection-notice emails), correct columns, filter tab navigates to `?status=queued` correctly.
  **Status:** PASS. Console: only the recurring Base UI warning. Notably this page did **not** crash despite also joining against collection/related-item data — it queries `NotificationJob` directly rather than going through the same buggy under-projected `CollectionModel.find` pattern as `/admin/payments`.

### `/admin/settings`

- **Element:** page load
  **Action:** Click nav link "ตั้งค่า".
  **Expected:** PromptPay config, email template editor with variable list, system defaults with toggles.
  **Actual:** Renders correctly. Email-sending toggle correctly defaults to **off** (matches `AGENTS.md`: "RESEND_API_KEY optional, unset in dev by design"). Live "ตัวอย่างอีเมล" (email preview) with sample data renders using the template + variable substitution correctly.
  **Status:** PASS.

- **Element:** `textbox "PromptPay ID"` + `button "บันทึกการตั้งค่า"` (save)
  **Action:** Enter `0812345678`, save.
  **Expected:** Sensitive-field confirm-before-save (per the page's own subtitle: "การเปลี่ยนแปลงต้องยืนยันก่อนบันทึก").
  **Actual:** A confirmation `alertdialog` appeared showing a **masked preview** ("081•••5678") before committing — good security-conscious UX (doesn't need to mask since it's the admin's own input, but the masking pattern reuse here still reads correctly). Confirmed → `POST /api/admin/settings` → 200, saved.
  **Status:** PASS.

### Real email delivery re-test (after `RESEND_API_KEY` was updated)

The user added a real `RESEND_API_KEY` to `.env` mid-session. Re-tested the
previously-unverifiable "real email delivery" item:

- **Setup:** restarted the dev server so the fresh key was actually loaded
  (env vars are read at process start, not hot-reloaded), then enabled
  "เปิดใช้งานการส่งอีเมล" (email sending) in `/admin/settings` — it defaults
  to **off** by design (per `AGENTS.md`), so real sends never happen
  accidentally during normal dev/testing. Confirmed both the DB write and
  the restart took effect before proceeding.
- **Element:** the notification queue processor (`GET /api/cron/process-notifications`,
  `Authorization: Bearer $CRON_SECRET` — the same endpoint the real cron job hits)
  **Action:** Triggered it directly with 14 queued jobs pending (a mix from
  this session's manual testing and leftover e2e-spec runs), all addressed to
  fake `*@ubu.ac.th` mock-user addresses.
  **Expected:** Unsure going in — no real inbox exists at any of these
  addresses, and this Resend account's sending domain (`resend.dev`, the
  shared default, unverified) has its own sandbox rules independent of app
  behavior.
  **Actual:** `{"claimed":20,"sent":0,"failed":6,"cancelled":0}`. Every
  attempt failed with the *same* Resend API error: sending is restricted to
  the account's own verified email address until a custom domain is verified
  at resend.com/domains — **not an app bug**, it's Resend's standard
  anti-abuse sandbox restriction on the shared `resend.dev` sender domain.
  **What this confirms about the app itself (all correct):**
  - The real API key is valid and reachable (Resend responded with a real,
    specific rejection — not an auth/network failure).
  - Failures are caught, the exact provider error message is stored in
    `NotificationJob.lastError` and displayed verbatim in the
    `/admin/notifications` "ล้มเหลว" (failed) tab.
  - Retry-after-3-attempts behavior works as documented on that page
    ("รายการที่ล้มเหลวหลังส่งครบ 3 ครั้งสามารถลองส่งใหม่ได้"): all 6 failed
    jobs showed attempt count `3/3`.
  - `button "ลองส่งใหม่"` (retry) correctly moves a job back to `queued`
    (verified via direct DB query: queued count went 8→9, failed 6→5 after
    one retry click).
  **Status:** PASS — the Resend integration, error handling, and retry UI
  all work correctly. Actual delivery is blocked by an account-level
  configuration choice (no verified sending domain), not by anything in
  this codebase. To fully exercise a *successful* send, either verify a
  domain on the Resend account, or point a test job at the account's own
  verified address.
  **Follow-up, at the user's request:** sent one real email directly through
  the app's actual `sendEmail()` wrapper (`src/lib/email/resend-client.ts`,
  same code path the queue processor uses) to `thanachot.ph.69@ubu.ac.th`
  (the project's configured bootstrap-admin email, per `ADMIN_EMAILS` in
  `.env.test`). **Same result:** `403 validation_error` — Resend rejects it
  for the identical reason (only the account owner's own verified address is
  allowed on the unverified `resend.dev` sender domain). This rules out
  "maybe it's specific to `*.ubu.ac.th` addresses" as an explanation — the
  restriction is strictly per-recipient-address, matching only the account
  owner's own address, regardless of domain. Confirms this is entirely a
  Resend account-configuration matter (verify a sending domain to lift it),
  not an app defect.
  **Cleanup performed:** switched "เปิดใช้งานการส่งอีเมล" back to **off**
  afterward, restoring the safe dev-default so future manual testing in this
  shared environment doesn't unintentionally attempt real sends again.
  Note: I saw the account owner's verified email address in the raw Resend
  error text (now stored in this test DB's `NotificationJob.lastError`
  documents) — deliberately not reproducing it here or in chat beyond what's
  operationally necessary.

## Things I could not verify, and why

- **Google OAuth sign-in itself** — the "เข้าสู่ระบบด้วย Google" button on `/`
  was never clicked. Testing it would require a real `@ubu.ac.th` Google
  account and completing Google's own consent screen, which isn't available
  in this environment. Everything *behind* auth was tested via the app's
  built-in mock-login instead, which mints the same session shape a real
  Google sign-in would produce, so downstream behavior should generalize —
  but the OAuth handshake itself, and `src/auth.ts`'s Google-specific
  callback wiring, are unverified.
- **PromptPay QR code image rendering** — I set a PromptPay ID via
  `/admin/settings` near the end of testing, but didn't go back to a payment
  page afterward to confirm the QR image itself renders correctly (only
  confirmed the "not configured" fallback message shows correctly when it's
  *unset*, and that the ID saves correctly).
- **Real email delivery (updated)** — after the user provided a real
  `RESEND_API_KEY`, I re-tested this (see the dedicated section above): the
  integration itself works correctly (valid key, errors caught and surfaced,
  retry works), but I still could not confirm a *successful* delivery,
  because this Resend account has no verified sending domain — it can only
  send to its own account-owner address while using the shared `resend.dev`
  sender, confirmed both against mock `*@ubu.ac.th` addresses and against
  the real `thanachot.ph.69@ubu.ac.th` at the user's request. Verifying an
  actual successful send would require either a domain verification on the
  Resend account, or sending a one-off test to the account owner's own
  verified address (which I don't have).
- **CSV import for student records** — I tested "เพิ่มนักศึกษา" (add one
  manually) but not "นำเข้า CSV" (bulk CSV import), including its documented
  duplicate-rejection rules (§ requirement.md "Reject duplicate student IDs
  inside the CSV" / "Reject student IDs already existing in database").
- **Disable/edit actions I stopped short of**: "ปิดใช้งาน" (disable student
  record), "หยุดชั่วคราว" (pause billing cycle), "แก้ไข" (edit billing cycle)
  buttons were seen but not clicked — I prioritized time toward the create/
  submit flows and the two crashes, and didn't want to disable the student
  record I was actively using for other tests.
- **"อนุมัติ" (approve) on the pending queue** — only the reject path was
  exercised; the approve action (admin manually links/creates a Student
  Record for a pending user per §10.7) was not tested.
- **CSV export with non-default field selections** — only tested the
  default (all-core-columns-checked) export, which crashed before any field
  selection could matter. Whether the "คอลัมน์เพิ่มเติม" (additional/OCR
  columns) work correctly is unverified, and blocked by the same crash for
  any Thai-titled collection until Top Issue #2 is fixed.
- **The standalone `/payments` list page** — never independently navigated
  to; only reached individual `/payments/[paymentId]` pages via dashboard
  links. Unknown whether the list page itself works or is reachable by
  clicking from anywhere.
- **`/admin/payments/[paymentId]`** — blocked entirely by Top Issue #1; the
  parent list page never renders long enough to click into a row.
- **Mobile viewport** — task specified viewport 1440×900 desktop only; no
  responsive/mobile testing was performed despite the project's own
  `playwright.config.ts` having a `mobile-chromium` project for this.

