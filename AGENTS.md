<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# KebNgein (เก็บเงิน) — Agent Instructions

Thai-first student money-collection web app for multiple cohorts (รุ่น). A cohort is
identified by the two-digit student-ID prefix in `CohortGroup.cohortCode`; each
linked person belongs to one cohort, and balances, collections, and funds stay
separate by cohort. Cohort year labels use `AppSettings.currentAcademicYear` via
the pure helpers in `src/lib/cohorts/label.ts`. Full product spec:
`requirement.md` (source of truth for all behavior). Design direction: `DESIGN.md`.

## Commands

Always use `bun run <script>`, not `npx`/direct binary invocation — Bun auto-loads
`.env` for the spawned process, which several scripts depend on.

| Command | What it does |
|---|---|
| `bun install` | Install dependencies |
| `bun run dev` | Dev server (Turbopack, Next 16 default) |
| `bun run build` | Production build |
| `bun run lint` | ESLint (flat config; `next lint` was removed in Next 16) |
| `bun run test:unit` | `node:test` business/API tests (`tests/unit/**`) |
| `bun run test:e2e` | Playwright E2E (`tests/e2e/**`) |
| `bun run check` | lint + build + test:unit — run this before ending any phase |
| `bun run db:start` | Starts the local rootless MongoDB 7.0 instance (see note below) |
| `bun run db:check` | Verifies `MONGODB_URI` and `MONGODB_TEST_URI` are reachable |
| `bun run db:seed` | Ensures the `AppSettings` singleton exists, prints bootstrap info |
| `bun run db:reconcile-collections` | Re-derives every collection's `completed` status from its payments |
| `bun run db:recompute-balances` | Repairs cached balances that differ from their ledger totals |
| `bun run db:backfill-slip-transactions` | Reports paid and pending slip QR coverage and historical duplicates. Use `--apply` during the documented cutover to store the derived fields, and `--recheck-null` to re-scan active slips previously cached as `qrTransaction: null`. |

## Local MongoDB: use `bun run db:start`, not the system `mongod` service

The system `mongod` (apt `mongodb-org` 8.0.x, systemd `mongod.service`) **cannot
start on this machine** — this kernel is new enough to hit MongoDB's known
tcmalloc incompatibility (fatal error: "Linux kernel versions 6.19 and newer has
a known incompatibility", MongoDB SERVER-121912). This affects all MongoDB 8.0.x
builds, not just this install.

Workaround in place: a rootless MongoDB **7.0.39** binary (unaffected — predates
the incompatible tcmalloc version) lives at `~/.local/opt/mongodb-7.0`, with data
in `~/.local/share/kebngein-mongodb/`. Start it with `bun run db:start`
(`scripts/start-local-mongo.sh`) before `bun run dev`/tests/`db:check`. It binds
to the same `127.0.0.1:27017` the `.env` `MONGODB_URI` already expects, so
nothing else about the app needs to know which mongod is actually running.
The system `mongod.service` stays installed but failing — harmless, just ignore
systemd complaints about it (don't try to "fix" it by reinstalling 8.0.x, that
won't help; the bug is in the bundled tcmalloc, not the MongoDB version number
within 8.0.x).

## Environment variables — exact names, do not rename

`.env` (real values, gitignored) / `.env.example` (template, committed) /
`.env.test` (test-only overrides, gitignored):

| Var | Notes |
|---|---|
| `MONGODB_URI` | Dev database |
| `MONGODB_TEST_URI` | **Must** contain "test" in the db name and differ from `MONGODB_URI` — enforced by `tests/setup/test-db.ts` |
| `AUTH_SECRET` | Auth.js v5 JWT secret |
| `AUTH_URL` | e.g. `http://localhost:3000` |
| `AUTH_GOOGLE_CLIENT_ID` / `AUTH_GOOGLE_CLIENT_SECRET` | **Non-standard names** — NOT Auth.js's auto-inferred `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`, and not the requirement doc's `GOOGLE_CLIENT_ID`. `src/auth.ts` reads these exact names explicitly. Do not rename, do not rely on auto env-inference. |
| `APP_URL` | Public URL used in email links etc. |
| `ADMIN_EMAILS` | Comma-separated, lowercase — synced as environment-sourced Super admins by `src/auth.ts` / `src/lib/auth/super-admin-sync.ts`; UI-appointed Super admins are preserved |
| `CRON_SECRET` | Required as `Authorization: Bearer <secret>` on `/api/cron/*` |
| `RESEND_API_KEY` | Optional. Unset in dev by design — see Email below |
| `EMAIL_FROM` | Sender identity, e.g. `KebNgein <onboarding@yourdomain.example>`. Must be on a domain verified in the Resend account (resend.com/domains) — an unverified/shared sender domain (e.g. `resend.dev`) can only send to the Resend account owner's own address, not real recipients. `sendEmail()` throws if unset while a send is attempted |
| `ALLOW_MOCK_AUTH` | **Test-only.** Must NEVER appear in `.env`. Only in `.env.test` / Playwright's spawned server env |

## Architecture map

```
src/
  middleware.ts              edge-safe UX routing only (JWT claims) — NOT the security boundary
  auth.ts                    full Auth.js v5 config (Node runtime, Mongoose callbacks)
  lib/auth/auth.config.ts    edge-safe subset (providers list stub, pages, `authorized` callback)
  lib/auth/session.ts        requireUser / requireActiveMember / requireAnyAdmin / requireSuperAdmin / requireCohortAdmin
  lib/auth/cohort-authorization.ts live cohort scope check; cross-cohort denial is 404
  lib/auth/cohort-route.ts   requireCohortAdminForRoute for cohort API routes
  lib/auth/page-session.ts   requireSuperAdminPage / requireCohortAdminPage and member page guards
  lib/auth/mock-auth.ts      test-only mock-login guard (3 ANDed conditions, see below)
  lib/auth/super-admin-sync.ts mirrors ADMIN_EMAILS while preserving UI appointments
  lib/admin-roles/           Super-admin and Group-admin appointment services
  lib/cohorts/               Cohort lookup, settings, management, academic year, pure labels
  lib/students/move-cohort.ts Super-admin-only cohort moves
  lib/batches/               Cross-cohort batch preview and creation
  lib/db/connect.ts          cached Mongoose connection singleton
  lib/db/models/             all 14 schemas: User, CohortGroup, CollectionBatch, StudentRecord, AppSettings, BillingCycle, Collection, Payment, SlipSubmission, MemberBalanceLedger, NotificationJob, NotificationLog, AuditLog, TreasuryEntry
  lib/validation/            student-id, amount(satang), promptpay-id, csv-import
  lib/settings/get-settings.ts   system-only AppSettings singleton getter (auto-creates with defaults)
  lib/billing/               collection snapshot, balance apply, edit-cancel-collection.ts, collection-mutation-lock.ts, run-due-cycles, overdue.ts
  lib/treasury/              central-fund summary, manual income/expense entries, and void semantics
  lib/balance/ledger.ts      MemberBalanceLedger writes + cached balance recompute
  lib/notifications/         enqueue (write) + process-queue (claim-then-process)
  lib/email/                 Resend client, template render, QR embedding
  lib/qr/promptpay.ts        PromptPay payload + QR image generation
  lib/storage/gridfs.ts      slip file storage (GridFS bucket "slips") and receipt storage (bucket "receipts")
  lib/audit/log.ts           writeAuditLog() helper
  app/(admin)/admin/[cohort]/...  cohort admin pages, scoped to the selected cohort
  app/(admin)/admin/system/*      Super-admin-only system pages
  app/(admin)/admin/page.tsx      Super overview at /admin; Group admins redirect to their cohort
  app/api/admin/[cohort]/...      cohort APIs; guard before reading request bodies
  app/api/admin/system/...        Super-admin APIs; route-helpers.ts centralizes the guard
  app/(public)/ (onboarding)/ (member)/   other route groups by access level
  app/api/                   auth, cron/*, onboarding/*, member/*, slips/[id]/file
tests/
  setup/test-db.ts           connectTestDb/disconnectTestDb/clearCollections — enforces test-DB safety
  unit/**                    node:test files (pure + DB-backed)
  e2e/**                     Playwright specs
scripts/
  check-mongo-connectivity.ts
  seed-dev.ts
  gen-icons.mjs              regenerate placeholder PWA icons (sharp-based)
```

## Conventions

- **Money is integer satang everywhere** in the DB and business logic (`amountSatang`
  fields). Convert to baht only at display/QR/email boundaries via
  `lib/validation/amount.ts` (`bahtToSatang`, `satangToBaht`, `formatBaht`). Never do
  money math in floating-point baht. Financial queries and cached balances are scoped
  by cohort `groupId`; one cohort's balance, ledger, or central fund must never include
  another cohort's records.
- **Every state-changing admin/system action writes an AuditLog entry** via
  `lib/audit/log.ts`, categorized per requirement §24, with the affected `groupId` or
  `null` for system-wide actions. Never log secrets, tokens, or raw slip image bytes.
- **Roles and authorization are cohort-aware.** `User.isSuperAdmin` is system-wide;
  `superAdminSource` is `env` or `ui`. `ADMIN_EMAILS` is synced as `env` Supers in
  `src/auth.ts` / `lib/auth/super-admin-sync.ts`; UI-appointed Supers survive env sync,
  and an `env` Super must be removed from `ADMIN_EMAILS` rather than demoted in the UI.
  `User.isGroupAdmin` is scoped to its `groupId`; Group admins are active members with
  a linked Student Record. Use `requireAnyAdmin()` for either admin role,
  `requireSuperAdmin()` for system-only actions, and `requireCohortAdmin(cohortCode)`
  for a selected cohort in `lib/auth/session.ts`; member-only routes/actions use
  `requireActiveMember()`. API routes use
  `requireCohortAdminForRoute()` from `lib/auth/cohort-route.ts`; server pages use
  `requireSuperAdminPage()` / `requireCohortAdminPage()` from
  `lib/auth/page-session.ts`. `authorizeSystemSuperAdmin()` in
  `src/app/api/admin/system/route-helpers.ts` guards system APIs. Resolve the cohort
  and authorize before parsing a mutation body. A Group admin's cross-cohort access is
  intentionally indistinguishable from a missing resource (404). `/admin` is the Super
  overview and redirects Group admins to `/admin/{their-cohortCode}`. Middleware
  redirects are UX only and must never be the only security check. Cohort pages are
  under `src/app/(admin)/admin/[cohort]/...`, system pages at `/admin/system/*`, cohort
  APIs under `src/app/api/admin/[cohort]/...`, and system APIs under
  `src/app/api/admin/system/...` (guarded by `route-helpers.ts`).
- **Scope cohort-owned data.** The models with required direct `groupId` are
  `BillingCycle`, `Collection`, `Payment`, `StudentRecord`, `SlipSubmission`,
  `MemberBalanceLedger`, `NotificationJob`, and `TreasuryEntry`; every query touching
  cohort-scoped data must filter by its server-resolved `groupId`, never an untrusted
  client cohort ID. `User.groupId` is nullable for users not
  assigned to a cohort, `AuditLog.groupId` is nullable for system actions, and
  `NotificationLog` has no direct `groupId` and is reached through a
  `NotificationJob` filtered by `groupId`. `CohortGroup`,
  `CollectionBatch` (which stores multiple `groupIds`), and system-only `AppSettings`
  are not single-cohort records. `AppSettings` holds system settings only;
  cohort preferences live on `CohortGroup` and are read through `getCohortSettings()`
  in `src/lib/cohorts/`.
- **Keep database modules out of client components.** Do not import modules that pull
  in `mongoose` from a client component; put pure helpers in their own file and import
  them directly. For cohort labels and student-ID prefix helpers use
  `src/lib/cohorts/label.ts`, not the database-backed `src/lib/cohorts` barrel.
- **OCR is advisory-only.** The server never trusts `ocrExtracted*` fields for
  authorization or totals — only session identity, server-sniffed file bytes/MIME,
  file size, and the member-entered `submittedPaidAmountSatang`.
- **A slip transaction can settle one payment across all cohorts.** The server reads the
  QR from uploaded bytes. When it is unreadable, a reviewer confirms the bank deposit
  and supplies the bank and reference or an exception reason. A global unique index
  claims the confirmed bank/reference in the same update that sets `Payment.status` to
  `paid`. The transaction-key lookup projects matching keys only. Other cohort queries
  continue to require `groupId`. See `docs/SELF_HOSTING.md` for initial backfill.
  There is deliberately no override for one transfer covering several payments. The same
  reference under another bank code is advisory: approval stops until an admin confirms
  it is a different transfer (`confirmDistinctReference`, audited); bulk skips it. jsQR is
  synchronous, so `decodeSlipTransaction()` runs it in a worker thread — keep it off the
  request thread.
- **No multi-document Mongo transactions.** Local `mongod` is a standalone instance
  (no replica set). Cached fields (`User.balanceSatang`) are treated as recomputable
  from `MemberBalanceLedger`, never as the only copy of the truth. Without a
  transaction, the cache update itself must still be atomic — `writeLedgerEntry`
  (`lib/balance/ledger.ts`) uses `findByIdAndUpdate` with `$inc`, not a
  read-`user.balanceSatang`-then-`save()` pair, or concurrent balance-affecting
  writes for the same user (e.g. a cron-driven collection auto-consuming credit
  racing an admin adjustment) silently lose one delta. Because atomicity requires
  not reading the value beforehand, the write order there is cache-update-first,
  ledger-insert-second (using the atomic update's own return value) — the reverse
  of what you'd naively assume "source of truth first" means.
- **Overdue payment status must go through the shared helper.** `isOverdue()` /
  `getDisplayPaymentStatus()` in `lib/billing/overdue.ts` compute overdue at read
  time (due date passed + status `unpaid`/`rejected`) — never persisted or
  cron-flipped. Every page or export that displays a payment's status must call
  `getDisplayPaymentStatus()` rather than rendering the raw persisted
  `payment.status` — three read sites previously read the raw status directly and
  silently never showed "เกินกำหนด" (overdue) after the due date passed.
- **Collection `completed` is derived from its payments, never hand-set.**
  `syncCollectionCompletion()` (`lib/billing/collection-completion.ts`) flips a
  collection to `completed` once every payment is `paid`/`paid_by_credit`, and back to
  `active` if one reopens (an admin rejecting a slip they had approved). Any write that
  can change a payment's status must call it — approve, reject, apply-credit, and
  create-collection all do. Nothing else may assign `status: "completed"`. The daily
  cron and `bun run db:reconcile-collections` re-derive every collection as a safety
  net; before this existed, fully-paid collections sat at `active` forever.
- **Never display `Payment.balanceAppliedSatang` as a single signed figure.** It packs
  two opposite meanings (positive = credit spent, negative = previous debt carried in),
  which is correct for the ledger (delta is always its negation) but unreadable to a
  member — "ยอดปรับจากเครดิต/ยอดค้าง: -100.00" doesn't say which happened. Every UI,
  email, and export splits it with `splitBalanceApplied()`
  (`lib/billing/balance-breakdown.ts`) into `creditAppliedSatang` / `carriedDebtSatang`,
  both non-negative and mutually exclusive, each with its own label. The email template
  exposes them as `{creditApplied}` / `{carriedDebt}`; `{balanceApplied}` still
  substitutes and validates (`DEPRECATED_PLACEHOLDERS`) so admin-customised templates
  don't break, but nothing new should use it.
- **Changing `DEFAULT_EMAIL_BODY` needs a `LEGACY_DEFAULT_EMAIL_BODIES` entry.** A
  Mongoose schema `default` only applies at insert, so an existing cohort keeps the old
  text forever. `getCohortSettings()` (`lib/cohorts/index.ts`) upgrades a body that
  still matches a known legacy default verbatim — anything an admin actually edited is
  left alone.
- **Idempotency**: recurring collections rely on the unique-sparse
  `Collection.cycleRunKey` index; notification dedup relies on the unique partial
  index on `NotificationJob{paymentId, type:'collection_notice'}`. Don't add
  pre-check-then-insert logic as the *only* guard — the unique index is what actually
  prevents duplicates under concurrency.
- **Cross-cohort batches**: a `CollectionBatch` creates one collection per cohort,
  each with its own `groupId` and a shared `batchId`; the unique partial index on
  `{batchId, groupId}` makes retries safe. A batch collection is locked against
  Group-admin edit/cancel actions (`isBatchLocked()` in `lib/batches/create-batch.ts`);
  only Super admins may edit or cancel it. Group admins still handle payments for
  collections in their own cohort.
- **Collection edit/cancel is journaled and locked.** The preview and mutation routes
  live under `src/app/api/admin/[cohort]/collections/[collectionId]/`; keep
  `edit-cancel-collection.ts` and `collection-mutation-lock.ts` aligned. Editing an
  active collection updates/re-snapshots only `unpaid` payments and never writes the
  balance ledger. Cancellation requires a preview, then reverses previously applied
  credit or carried debt for `unpaid`, `rejected`, `pending_review`, and `paid_by_credit`
  payments through `writeLedgerEntry()` with source `collection_cancelled`, once per
  payment. Its per-payment journal makes retries resumable; `paid` cash payments stay
  untouched. Payment actions hold shared `paymentLeases`; edit/cancel take the exclusive
  `mutationLock`. A collection being edited or cancelled, or already cancelled, freezes
  payment actions with 409. Every new payment-mutating route must acquire a shared
  payment lease and release it when done. Payments in a cancelled collection are frozen, not
  open: exclude them from outstanding totals, review-queue counts, and cohort-move
  blockers, and show them as cancelled (`PaymentStatusBadge collectionStatus`) rather
  than overdue.
- GridFS bucket name for slips is always `"slips"`; treasury receipts use the separate
  `"receipts"` bucket. Slip retrieval (`app/api/slips/[slipId]/file/route.ts`) must verify
  the requester is the payment's owner or a Super admin / Group admin of that payment's
  cohort via `canAccessSlipForCohort()` — this is the slip-privacy boundary, get it right.
  Receipt retrieval is visible to every active member of that receipt's cohort.
- Central-fund income is derived per cohort from `Payment.paidAmountSatang` where
  `status: "paid"` at read time and is never stored as a treasury row, so it cannot drift
  or require approval backfills or compensating writes.
- Timezone is always `Asia/Bangkok`, sourced from `lib/constants.ts` (`TIMEZONE`) —
  never hardcode a different zone or use the server's local zone.

## Testing

- **QA output stays local.** Keep screenshots, traces, logs, fixture dumps, generated
  galleries and temporary test configs under `artifacts/`. Exclude `/artifacts/` in
  this checkout's `.git/info/exclude`; never force-add or commit those files. Promote
  durable findings into `AGENTS.md`, `DESIGN.md`, or `docs/QUALITY.md` after checking
  the current source. Old hand-off files, reviewer scores and logs are historical
  evidence, not current instructions or proof that a release is ready.
- **E2E global setup clears its entire configured test database.** Before a release
  run, use a fresh test-named database for that run, separate from both dev data and
  any manual-demo/test fixtures worth keeping. `playwright.config.ts` loads
  `.env.test` into `process.env`, so a shell URI override alone is insufficient:
  an isolated config must override both worker `process.env` and `webServer.env`
  after importing the base config. Set `reuseExistingServer: false` and use a free
  port. Use `--workers=1` for the full acceptance suite: some AppSettings scenarios
  intentionally skip unless there is only one worker. See `docs/QUALITY.md`.
- `tests/setup/test-db.ts` refuses to connect unless `MONGODB_TEST_URI` (a) is set,
  (b) differs from `MONGODB_URI`, and (c) has "test" in the resolved database name.
  DB-backed unit tests must call `connectTestDb()`/`disconnectTestDb()` and only
  `deleteMany({})` the collections they touch.
- Parallel worktrees need separate `MONGODB_TEST_URI` databases; never point two
  worktrees at the same test database.
- `test:unit` passes `--test-concurrency=1` on purpose. node:test runs each file in its
  own process, `disconnectTestDb()` drops the whole test database, and every DB-backed
  file shares one `MONGODB_TEST_URI` — in parallel, one file's teardown deletes another
  file's fixtures mid-test (flaky "Cannot read properties of null"). Don't remove the
  flag to speed the suite up without first making teardown per-collection.
- Mock login (`POST /api/auth/mock-login`) is gated by
  `lib/auth/mock-auth.ts::isMockAuthAllowed()` — `NODE_ENV !== 'production'` AND
  `ALLOW_MOCK_AUTH === 'true'` AND the resolved Mongo URI looks like a test DB. Returns
  404 (not 403) when disallowed, so it's indistinguishable from "doesn't exist"
  outside test env. It mints a real Auth.js session cookie via `next-auth/jwt`'s
  `encode()` — `tests/e2e/helpers/login.ts`'s `loginAs()` POSTs here via
  `context.request`, which shares its cookie jar with the browser context, so no
  manual `context.addCookies()` parsing is needed.
- `tests/e2e/helpers/db.ts` is a separate, non-destructive Mongo connection for E2E
  fixture setup (e.g. seeding a `StudentRecord`) — deliberately does NOT reuse
  `tests/setup/test-db.ts`, whose `disconnectTestDb()` drops the whole database and
  would be unsafe with Playwright's `fullyParallel` + multi-project (desktop/mobile)
  execution sharing one test DB. E2E tests use random emails/student IDs per test
  instead of clearing collections, so concurrent runs don't collide.
- E2E shared-cohort fixtures use `randomTestCohortCode()` (10–59); cross-cohort
  scenarios use `createRandomTestCohort()` (60–99) to avoid fixture collisions.
- An active Group-admin `loginAs()` fixture is also a cohort member and needs a linked
  Student Record; the helper creates one when the fixture does not supply it.
- Playwright (`playwright.config.ts`) spawns the app with `.env.test`'s values
  (including `ALLOW_MOCK_AUTH=true` and a test-DB `MONGODB_URI`) — real dev/prod data
  is never touched by E2E runs. Projects: `desktop-chromium` and `mobile-chromium`
  (Pixel 7 viewport) for mobile-responsive coverage. Next refuses a second `next dev`
  from the same checkout ("Another next dev server is already running"), so stop any
  dev/demo server in this folder before `bun run test:e2e`.

## Auth.js v5 gotchas

- Provider config is split: `lib/auth/auth.config.ts` (edge-safe, used by
  `middleware.ts`) vs `src/auth.ts` (full config with the Google provider + DB
  callbacks). `authConfig.callbacks.authorized` is spread into both.
- Session strategy is **JWT with no database adapter** — we own the `User` model
  directly; an adapter would create a second parallel Auth.js-managed schema.
- The `jwt` callback (`src/auth.ts`) re-reads `isSuperAdmin`, `superAdminSource`,
  `isGroupAdmin`, `groupId`, status, and `studentRecordId` from the DB
  on **every** Node-side call — `auth()`, `GET`/`POST /api/auth/session`,
  `unstable_update({})`. It used to read only on sign-in or `trigger === "update"`, but
  Auth.js re-issues the cookie on every session GET and the last response to land wins:
  `SessionProvider`'s mount-time refetch racing `POST /api/onboarding/student-id`'s
  `unstable_update({})` put the pre-transition `onboarding` claim back into the cookie.
  It also syncs `ADMIN_EMAILS` as environment Super-admin flags while preserving UI
  appointments, then derives the compatibility `role` claim from the current flags.
  Now a stale cookie repairs itself on the next call. `useSession().update({})` still
  works for forcing an immediate refresh (pass an object — bare `update()` is a plain
  GET refetch, which now also refreshes, but `update({})` is the explicit form).
- Middleware's edge instance has no jwt callback, so it still routes on the cookie
  as-is, while server components see fresh DB claims but **cannot write cookies**. A
  status page that finds the user newly active must not `redirect("/dashboard")`
  directly — middleware, still reading `pending`, sends them straight back: a loop.
  Redirect to `ACTIVE_HOME_REDIRECT` (`/api/auth/refresh`, `lib/auth/home-path.ts`)
  instead; it rewrites the cookie from the DB, then redirects to `homePathFor()` the
  fresh status. `tests/unit/home-path.test.ts` fails if a page redirects to
  `/dashboard`/`/admin` directly.
- `middleware.ts` is intentionally still used (not renamed to `proxy.ts`) — Next 16
  deprecated but did not remove it, and Auth.js v5's documented middleware pattern
  relies on it. Revisit if a future next-auth release requires `proxy.ts`.

## Mongoose 9 gotcha: `findOneAndUpdate`/`findOneAndReplace`

Use `{ returnDocument: "after" }`, not `{ new: true }` — the latter is deprecated
in Mongoose 9 and prints a runtime warning on every call.

## shadcn/ui gotcha: `base-nova` style uses Base UI, not Radix

This project's shadcn preset (`components.json` style `base-nova`) is built on
`@base-ui/react`, not Radix. Polymorphic components (e.g. `Button` wrapping a
`next/link`) use the **`render` prop**, not `asChild`, and must set
`nativeButton={false}`:

```tsx
// Wrong (Radix pattern) — will fail typecheck
<Button asChild><Link href="/x">Go</Link></Button>

// Right (Base UI pattern)
<Button nativeButton={false} render={<Link href="/x" />}>Go</Button>
```

## Next.js 16 breaking-change reminders

- `params`/`searchParams`/`cookies()`/`headers()` are async everywhere — always
  `await` them, no sync compat remains.
- `images.domains` is deprecated — use `images.remotePatterns` (already configured in
  `next.config.ts` for `lh3.googleusercontent.com`).
- ESLint flat config (`eslint.config.mjs`) is the only supported format; `next lint`
  was removed — `lint` script calls `eslint` directly.

## Do not

- Don't rename any env var listed above.
- Don't call the real Resend API from automated tests — mock `lib/email/resend-client.ts`'s
  send function.
- Don't store secrets, OAuth tokens, or raw slip images in `AuditLog`.
- Don't add Redis or a separate worker service — the notification queue is
  Mongo-backed only, per requirement §20.1.
- Don't require multi-document Mongo transactions — see "No multi-document
  transactions" above.
- Don't touch git config (global or local) — if commits are needed and identity isn't
  configured, ask the user to run `git config user.name`/`user.email` themselves.
- Don't add a `Co-Authored-By` trailer or any other AI/assistant attribution to commit
  messages. Commits are authored as the configured git user only.

## Phase status tracker

The original 8-phase build (requirement.md §32) is complete; each phase ended with
`bun run check` green before user review.

- [x] Phase 1 — Foundation
- [x] Phase 2 — Onboarding & admin bootstrap
- [x] Phase 3 — Settings & student records
- [x] Phase 4 — Collections & billing cycles
- [x] Phase 5 — Payments, slips, OCR
- [x] Phase 6 — Balance system
- [x] Phase 7 — Email queue
- [x] Phase 8 — Reports, audit, tests
- [x] Multi-cohort support — requirement §35
- [x] Collection edit/cancel — requirement §15
