<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# KebNgein (เก็บเงิน) — Agent Instructions

Thai-first student money-collection web app. Full product spec: `requirement.md`
(source of truth for all behavior). Design direction: `DESIGN.md`.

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
| `ADMIN_EMAILS` | Comma-separated, lowercase — bootstrap-admin emails |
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
  lib/auth/session.ts        requireUser / requireActiveMember / requireAdmin — THE real authz boundary
  lib/auth/mock-auth.ts      test-only mock-login guard (3 ANDed conditions, see below)
  lib/db/connect.ts          cached Mongoose connection singleton
  lib/db/models/             all 11 Mongoose schemas (see requirement.md §27)
  lib/validation/            student-id, amount(satang), promptpay-id, csv-import
  lib/settings/get-settings.ts   AppSettings singleton getter (auto-creates with defaults)
  lib/billing/               collection snapshot, balance apply, run-due-cycles, overdue.ts (shared isOverdue/getDisplayPaymentStatus)
  lib/treasury/              central-fund summary, manual income/expense entries, and void semantics
  lib/balance/ledger.ts      MemberBalanceLedger writes + cached balance recompute
  lib/notifications/         enqueue (write) + process-queue (claim-then-process)
  lib/email/                 Resend client, template render, QR embedding
  lib/qr/promptpay.ts        PromptPay payload + QR image generation
  lib/storage/gridfs.ts      slip file storage (GridFS bucket "slips") and receipt storage (bucket "receipts")
  lib/audit/log.ts           writeAuditLog() helper
  app/(public)/ (onboarding)/ (member)/ (admin)/   route groups by access level
  app/api/                   auth, cron/*, onboarding/*, admin/*, member/*, slips/[id]/file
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
  money math in floating-point baht.
- **Every state-changing admin/system action writes an AuditLog entry** via
  `lib/audit/log.ts`, categorized per requirement §24. Never log secrets, tokens, or
  raw slip image bytes.
- **Every protected route/action calls `requireAdmin()`/`requireActiveMember()`**
  from `lib/auth/session.ts` server-side. `middleware.ts` redirects are UX only and
  must never be the only check.
- **OCR is advisory-only.** The server never trusts `ocrExtracted*` fields for
  authorization or totals — only session identity, server-sniffed file bytes/MIME,
  file size, and the member-entered `submittedPaidAmountSatang`.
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
  Mongoose schema `default` only applies at insert, so an existing AppSettings doc keeps
  the old text forever. `getSettings()` upgrades a body that still matches a known
  legacy default verbatim — anything an admin actually edited is left alone.
- **Idempotency**: recurring collections rely on the unique-sparse
  `Collection.cycleRunKey` index; notification dedup relies on the unique partial
  index on `NotificationJob{paymentId, type:'collection_notice'}`. Don't add
  pre-check-then-insert logic as the *only* guard — the unique index is what actually
  prevents duplicates under concurrency.
- GridFS bucket name for slips is always `"slips"`; treasury receipts use the separate
  `"receipts"` bucket. Slip retrieval (`app/api/slips/[slipId]/file/route.ts`) must verify
  the requester is the payment's owner or an admin — this is the slip-privacy boundary, get it
  right. Receipt retrieval is intentionally visible to every active member.
- Central-fund income is derived from `Payment.paidAmountSatang` where `status: "paid"` at read
  time and is never stored as a treasury row, so it cannot drift or require approval backfills
  or compensating writes.
- Timezone is always `Asia/Bangkok`, sourced from `lib/constants.ts` (`TIMEZONE`) —
  never hardcode a different zone or use the server's local zone.

## Testing

- `tests/setup/test-db.ts` refuses to connect unless `MONGODB_TEST_URI` (a) is set,
  (b) differs from `MONGODB_URI`, and (c) has "test" in the resolved database name.
  DB-backed unit tests must call `connectTestDb()`/`disconnectTestDb()` and only
  `deleteMany({})` the collections they touch.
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
- Playwright (`playwright.config.ts`) spawns the app with `.env.test`'s values
  (including `ALLOW_MOCK_AUTH=true` and a test-DB `MONGODB_URI`) — real dev/prod data
  is never touched by E2E runs. Projects: `desktop-chromium` and `mobile-chromium`
  (Pixel 7 viewport) for mobile-responsive coverage.

## Auth.js v5 gotchas

- Provider config is split: `lib/auth/auth.config.ts` (edge-safe, used by
  `middleware.ts`) vs `src/auth.ts` (full config with the Google provider + DB
  callbacks). `authConfig.callbacks.authorized` is spread into both.
- Session strategy is **JWT with no database adapter** — we own the `User` model
  directly; an adapter would create a second parallel Auth.js-managed schema.
- The `jwt` callback (`src/auth.ts`) re-reads role/status/studentRecordId from the DB
  on **every** Node-side call — `auth()`, `GET`/`POST /api/auth/session`,
  `unstable_update({})`. It used to read only on sign-in or `trigger === "update"`, but
  Auth.js re-issues the cookie on every session GET and the last response to land wins:
  `SessionProvider`'s mount-time refetch racing `POST /api/onboarding/student-id`'s
  `unstable_update({})` put the pre-transition `onboarding` claim back into the cookie.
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
`next/link`) use the **`render` prop**, not `asChild`:

```tsx
// Wrong (Radix pattern) — will fail typecheck
<Button asChild><Link href="/x">Go</Link></Button>

// Right (Base UI pattern)
<Button render={<Link href="/x" />}>Go</Button>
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

Build proceeds in 8 phases (requirement.md §32), each ending with `bun run check`
green, paused for user review before continuing.

- [x] Phase 1 — Foundation
- [x] Phase 2 — Onboarding & admin bootstrap
- [x] Phase 3 — Settings & student records
- [x] Phase 4 — Collections & billing cycles
- [x] Phase 5 — Payments, slips, OCR
- [x] Phase 6 — Balance system
- [x] Phase 7 — Email queue
- [x] Phase 8 — Reports, audit, tests
