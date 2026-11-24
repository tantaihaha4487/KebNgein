# Release verification

`requirement.md` §30.4 defines the release gates. A successful build alone does not
verify sign-in, payment review, cohort separation, or external delivery.

Latest recorded run: [November 24, 2026 follow-up](QA_2026-11-16.md#november-24-follow-up).

## Run safely

1. Inspect the current branch, uncommitted changes, running app processes and ports.
   Start local MongoDB with `bun run db:start`, then run `bun run db:check`.
2. Use a dedicated test-named database for unit tests, distinct from `MONGODB_URI`.
   `disconnectTestDb()` drops that database. Keep unit-test concurrency at one.
3. Run `bun run check`: repository lint, default production build including
   TypeScript, then business/API tests. Save output only under `artifacts/`.
4. Run the complete Playwright suite on desktop and mobile with one worker and a
   fresh, separate E2E database. Global setup clears every collection in that DB.
   Stop other dev servers from this checkout first. An isolated config must import
   the base config before overriding worker environment and server environment:
   the base config loads `.env.test` and overwrites external values. Set an explicit
   test directory/global setup, a free matching APP_URL/AUTH_URL/port, and
   `reuseExistingServer: false`. Clear RESEND_API_KEY for the test server.
5. Review failures and skips individually. Preserve screenshots/traces for failures
   locally. Expected failures injected by recovery tests are different from an
   unexplained application error. Do not remove an assertion to make a run green.
6. Smoke-test the production build with `bun run start` on an isolated local test
   database behind an HTTPS reverse proxy, or the intended Preview deployment.
   Verify signed-out redirects,
   protected APIs, cron rejection without credentials, and the mock-login 404.
   Production disables mock login even when the mock flag and a test database are
   present. A local harness may seed synthetic users and sign their test sessions
   with an isolated test secret; that verifies post-login behavior, not Google OAuth.
   See `SELF_HOSTING.md` for the planned Cloudflare Tunnel deployment.

Keep raw evidence out of Git with `/artifacts/` in `.git/info/exclude`. Record the
tested commit, local changes, environment, exact counts, unresolved failures and
external limitations in a concise dated result. Never store secrets or cookies in
tracked reports. Stage explicit source/document paths only when a commit is
requested.

## Scenarios that matter

- Member onboarding: consent, student-ID claim, pending/rejected/disabled/closed
  cohort states, and stale-session recovery after a status change.
- Collections: consecutive urgent creation, recurring idempotency, eligibility,
  credit/debt snapshots, and edit/cancel interruption recovery.
- Payments: amount mismatch, upload/replacement, approve/reject, credit use,
  derived completion, and cached balance against ledger truth.
- Privacy: payment ownership, cross-cohort administration, slips and receipts,
  system-only operations, malformed IDs, and foreign-origin mutations.
- Reports and funds: Thai CSV filenames/content, cancelled and voided entries,
  cohort-scoped totals, notification deduplication and retry behavior.
- Interface: desktop/mobile navigation, 820px tablet layout, keyboard/focus,
  inline errors, sticky actions, reduced motion, and chart dimensions.

## Lessons retained from earlier local QA

The October 24, 2026 report recorded two full runs of 432 invocations: each had
381 passes, 51 skips and no failures. Those are historical results, not a claim
about today's checkout. The current suite has grown since then.

- Separate API-only duplication skips from unverified behavior. Some mobile cases
  intentionally run only on desktop; singleton AppSettings cases need one worker.
- The loading-boundary spec explicitly skips: the dev harness cannot reliably
  hold a streamed Suspense response after its first bytes. An error-boundary retry
  test passing does not prove loading fallbacks were observed.
- Before screenshots, wait for hydration, fonts and motion completion. Reset scroll
  position after revealing in-view content. Preserve focus inside open dialogs;
  blurring first caused false focus-escape reports in an earlier capture harness.
  Allow Base UI focus guards to redirect focus before sending the next Tab.
- A denied cohort page can render the not-found UI with HTTP 200 after streaming
  has started. This is documented Next.js `not-found` behavior and was also
  observed in the local production smoke. Verify that the denied page contains no
  private cohort payload; check APIs separately for actual HTTP 404. Do not treat
  a page's transport status alone as proof of access. See the installed Next.js
  `not-found` guide in `node_modules/next/dist/docs/`.
- Check that a file selected before hydration is recovered on mount. A native
  file input can contain a file without React receiving its change event.
- Expert screenshot scores and emulated mobile Chromium do not establish screen
  reader behavior, real-device behavior, or real-user acceptance.

## External release checks

These need evidence from the actual deployment/account and remain separate from
mock-auth tests: Google OAuth callback/allowed domain, successful email delivery
from a verified sender domain, scheduled cron invocation, hosted database access,
and real-device testing. Do not send real email from automated tests.

The consent text/version lives in `src/lib/constants.ts`; policy wording and
retention/contact decisions must come from the system owner. Do not invent them
or silently rewrite a consent version during visual changes. A real support link
is configured through system settings.
