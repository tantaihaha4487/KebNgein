# Production-hardening handoff — remaining work

> Historical hand-off. Its commit baseline, unfinished-work list and Vercel target
> are not current release status. Use `AGENTS.md`, `docs/QUALITY.md` and
> `docs/SELF_HOSTING.md`; verify old findings against the owning source.

Target: **Vercel Hobby**, ~100 members per collection. Read `AGENTS.md` first — its invariants
(integer satang, no multi-document transactions, audit every state change, `syncCollectionCompletion`
is the only writer of `completed`) constrain every fix below.

Full plan: `/home/mashiro/.claude/plans/merge-everything-into-main-generic-dolphin.md`.
This file is the executable subset that is **not yet done**.

---

## 0. Where things stand

`main` @ `b874341`. Baseline before this work: `34cf39e`.

| Wave | State | Commit |
|---|---|---|
| 1 — cron auth fail-closed, stale-admin re-read | done | `852ebde` |
| 2.1 — credit double-spend (`tryWriteLedgerEntry`) | done | `3cd00ee` |
| 2.2 — approve/reject atomic transition | done | `3cd00ee` |
| 2.3 — onboarding StudentRecord claim | done | `b874341` |
| 5.1 — amount validator tautology | done | `b874341` |
| **2.4** — wire `recomputeUserBalance` | **partial** — tested, no call site | — |
| **3** — completion derivation (3 fixes) | **todo** | — |
| **4** — queue deadline + lease + stale email | **todo** | — |
| **5.2** — slip size / silent 413 | **todo** | — |
| **6** — `AUDIT.md`, branch cleanup | **todo** | — |
| **7** — `production` branch | **todo** | — |

Current gates: `bun run check` → **192 unit tests, 0 fail**. `bun run test:e2e` → **56 passed, 6 skipped**.

**Do not regress these numbers.** The 6 E2E skips are intentional (`test.skip` on
`testInfo.project.name !== "desktop-chromium"` in `smoke.spec.ts:37`, `admin-collections.spec.ts:107`,
`admin-settings.spec.ts:67` — shared global state). All 6 have passing desktop counterparts. A run
with 0 skips means someone removed a guard and the suite is now racy.

---

## 1. Environment — read before running anything

These will waste an hour each if rediscovered.

1. **`bun` is not on the default PATH** in non-login shells:
   `export PATH="$HOME/.bun/bin:$PATH"`.
2. **Start Mongo with `bun run db:start`**, never systemd `mongod` — the system 8.0.x cannot start
   on this kernel (tcmalloc/SERVER-121912). A rootless 7.0.39 lives at `~/.local/opt/mongodb-7.0`.
   If `db:start` says "something is already listening", that is fine.
3. **Kill any dev server before `bun run test:e2e`.** Playwright's `reuseExistingServer` will happily
   reuse a `bun run dev` started from real `.env`, where `ALLOW_MOCK_AUTH` is absent — every
   `mock-login` then 404s and ~50 tests fail with `mock-login failed: 404`. That is the guard working,
   not a bug. Check with `ss -tlnp | grep :3000`.
4. **`smoke.spec.ts:44` (slip privacy) is flaky under full-suite parallelism.** Observed failing once
   at `expect(getByText("สลิปของคุณอยู่ระหว่างการตรวจสอบโดยแอดมิน"))`, then passing in isolation and
   on a full re-run. It shares the global eligible-member pool with `admin-collections`. Re-run before
   concluding you broke something; if it fails twice consecutively, it is real.
5. **Codex CLI needs `kernel.apparmor_restrict_unprivileged_userns=0`** or its bubblewrap sandbox
   cannot start (`bwrap: loopback: Failed RTM_NEWADDR`). Set for this session; **reverts on reboot**.
   Restore with `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=1`.
6. **Uncommitted, not yours:** `DESIGN.md` (modified), `QA_REPORT.md`, `TEST_PLAN.md`,
   `qa-screenshots/`. Predate this work — do not stage them.
7. **Rollback:** tag `backup/pre-split-999e379`.

### DB-backed test template

Copy `tests/unit/ledger-concurrency.test.ts`. Non-obvious bits:

- `UserModel` requires **`googleId`** (unique) and `name`. Omitting `googleId` fails validation.
- Seed an opening balance **through `writeLedgerEntry`**, not by setting `balanceSatang` directly,
  or every cache-equals-ledger assertion is off by the opening amount.
- `before(connectTestDb)` / `after(disconnectTestDb)` / `beforeEach(() => clearCollections(...))`
  with explicit **lowercase plural** Mongoose collection names (`"users"`, `"memberbalanceledgers"`,
  `"payments"`, `"collections"`, `"notificationjobs"`, `"studentrecords"`).
- `disconnectTestDb()` **drops the whole database** — this is why `--test-concurrency=1` is mandatory
  in `test:unit`. Do not remove that flag.
- Run one file: `node --env-file=.env --import tsx --test --test-concurrency=1 tests/unit/X.test.ts`

### Every concurrency test must be proven

A race test that passes against the *unfixed* code proves nothing. Procedure used in `3cd00ee`:

```bash
cp src/lib/X.ts /tmp/X.bak
# revert just the guard (e.g. drop the $gte filter)
node --env-file=.env --import tsx --test --test-concurrency=1 tests/unit/X.test.ts   # MUST fail
cp /tmp/X.bak src/lib/X.ts
node --env-file=.env --import tsx --test --test-concurrency=1 tests/unit/X.test.ts   # MUST pass
```

Record the failing count in the commit message.

---

## 2. Shared prerequisite — `src/lib/runtime/deadline.ts`

Waves 3 and 4 both need this. Write it first.

```ts
/**
 * Vercel Hobby caps functions at 10s and maxDuration cannot raise it, so every cron-driven loop
 * has to stop itself before the platform stops it mid-write. The budget is deliberately below the
 * cap: the loop must have time to finish the iteration it is in and serialize a response.
 */
export const CRON_BUDGET_MS = 8_000;

export function createDeadline(budgetMs = CRON_BUDGET_MS) {
  const endsAt = Date.now() + budgetMs;
  return { expired: () => Date.now() >= endsAt, remainingMs: () => endsAt - Date.now() };
}
```

Tests inject `createDeadline(0)` to force the expired path deterministically.

---

## 3. Wave 3 — completion derivation

**Order is mandatory: 3.1 → 3.2 → 3.3.** 3.1 defines the "compare against `memberSnapshot.length`"
rule; 3.2 reimplements that rule as an aggregation. Landing 3.2 first makes reconcile and sync
disagree and flap collections between `active` and `completed`, writing a bogus audit entry each way.

### 3.1 — `syncCollectionCompletion` completes a collection mid-creation

**File:** `src/lib/billing/collection-completion.ts:45,47`

**Failure:** the only guard is `totalPayments === 0`. `create-collection.ts:71` inserts the
`Collection` before the payment loop at `:98`, so a concurrent `reconcileCollectionStatuses` (daily
cron, or the admin "run due cycles" button) that sees 1 of 100 payments — that one `paid_by_credit` —
flips the whole collection to `completed` with an audit entry. Notices then go out for a "finished"
collection, and the next sweep reverses it with an equally bogus `reopened` entry.

**Fix:** require the payment count to have caught up with the snapshot.

```ts
const [meta] = await CollectionModel.aggregate<{ status: string; expected: number }>([
  { $match: { _id: new mongoose.Types.ObjectId(String(collectionId)) } },
  { $project: { status: 1, expected: { $size: { $ifNull: ["$memberSnapshot", []] } } } },
]);
if (!meta) return "unchanged";

const [totalPayments, outstandingPayments] = await Promise.all([
  PaymentModel.countDocuments({ collectionId }),
  PaymentModel.countDocuments({ collectionId, status: { $nin: SETTLED_PAYMENT_STATUSES } }),
]);
if (totalPayments === 0) return "unchanged";

const settled = outstandingPayments === 0 && totalPayments >= meta.expected;
// from/to and the conditional CAS below stay exactly as they are.
```

- Use `$size`, **not** a `memberSnapshot` projection. This function runs on every approve, reject and
  apply-credit; the array is ~100 subdocuments.
- Do **not** denormalise a `memberCount` field — same one round-trip, but a second derived value to
  keep in sync.
- `expected === 0` preserves today's behaviour, so the existing fixtures in
  `tests/unit/collection-completion.test.ts` (which have no `memberSnapshot`) keep passing untouched.

**Test:** 3-entry `memberSnapshot`, 2 payments both `paid` ⇒ `"unchanged"`, status stays `active`.
Add the 3rd as `paid` ⇒ `"completed"`.

### 3.2 — `reconcileCollectionStatuses` is unbounded and grows forever

**File:** `src/lib/billing/collection-completion.ts:84-97`

**Failure:** `find({ status: { $in: ["active","completed"] } })` never sheds `completed` rows, and
each costs 3 round-trips (2 `countDocuments` + 1 `findOneAndUpdate`). It runs in the *same request*
as `runDueCycles` (`api/cron/run-due-cycles/route.ts`), and billing is the half that must not be
truncated. The docstring claiming it is "cheap enough to run from the daily billing cron" is the
assumption to delete.

**Fix:** two aggregations to *find* drift, writes only for drift (steady state: zero).

```ts
export async function reconcileCollectionStatuses(
  { limit = 50, deadline = createDeadline() } = {}
): Promise<ReconcileCollectionStatusesResult> {
  await dbConnect();

  const [perCollection, candidates] = await Promise.all([
    PaymentModel.aggregate<{ _id: Types.ObjectId; total: number; outstanding: number }>([
      { $group: {
          _id: "$collectionId",
          total: { $sum: 1 },
          outstanding: { $sum: { $cond: [{ $in: ["$status", SETTLED_PAYMENT_STATUSES] }, 0, 1] } },
      } },
    ]),
    CollectionModel.aggregate<{ _id: Types.ObjectId; status: string; snapshotSize: number }>([
      { $match: { status: { $in: ["active", "completed"] } } },
      { $project: { status: 1, snapshotSize: { $size: { $ifNull: ["$memberSnapshot", []] } } } },
    ]),
  ]);

  const byId = new Map(perCollection.map((p) => [String(p._id), p]));
  const drifted = candidates.filter((c) => {
    const p = byId.get(String(c._id));
    const settled = !!p && p.total > 0 && p.outstanding === 0 && p.total >= c.snapshotSize;
    return c.status !== (settled ? "completed" : "active");
  }).slice(0, limit);

  for (const c of drifted) {
    if (deadline.expired()) break;
    const outcome = await syncCollectionCompletion(c._id);
    if (outcome === "completed") result.completed++;
    else if (outcome === "reopened") result.reopened++;
  }
}
```

`syncCollectionCompletion` stays the **only** writer of `status: "completed"` (AGENTS.md).

Then in `src/app/api/cron/run-due-cycles/route.ts`: create one deadline, pass it to both phases, and
**skip reconcile entirely if `runDueCycles` consumed the budget**. Return `skippedForBudget: true` in
the JSON so a truncated run is visible rather than silent.

**Test:** 200 consistent collections ⇒ `completed === 0 && reopened === 0` and
`AuditLogModel.countDocuments({ entityType: "Collection" }) === 0` (proves steady state writes
nothing). 5 drifted with `{ limit: 2 }` ⇒ exactly 2 repaired.

### 3.3 — duplicate-key branch skips unbilled members permanently

**File:** `src/lib/billing/run-due-cycles.ts:71-84`, `src/lib/billing/create-collection.ts`

**Failure (verified by hand — this one is real, not theoretical):** at `:71` a duplicate `cycleRunKey`
pushes to `skipped` and then **falls through** to `:82-84`, which advance and save `nextRunAt`. Only
the generic-error branch at `:78` does `continue`. So: run 1 creates the collection and 40 of 100
payments, then the lambda dies at 10s (`cycle.save()` never ran, correctly). Run 2 hits the unique
index, calls it done, advances the window. **The other 60 members are never billed and that window
never comes back.** `reconcileCollectionStatuses` then compounds it by marking the partial collection
complete (fixed by 3.1).

**Fix:** make creation resumable, and only advance on proven completeness.

Split `create-collection.ts`:

```ts
export async function ensurePaymentsForCollection(
  collection: HydratedDocument<CollectionDoc>,
  deadline = createDeadline()
): Promise<{ created: number; paidByCredit: number; queued: number; missingRemaining: number }>
```

- One `PaymentModel.find({ collectionId }, { userId: 1 }).lean()` → `Set` of already-billed userIds.
- Missing snapshot entries → one `UserModel.find({ _id: { $in: missingIds } })` for live
  `balanceSatang` and `email`.
- Per missing member: the **existing loop body verbatim** (`computeBalanceApplication` →
  `PaymentModel.create` → `writeLedgerEntry` → `enqueueCollectionNotice`). The unique
  `{collectionId, userId}` index makes each iteration idempotent — swallow `isDuplicateKeyError`.
- **A snapshot entry whose `User` no longer exists counts as resolved, not missing** — otherwise a
  deleted member wedges that cycle forever.
- `deadline.expired()` ⇒ stop, report `missingRemaining > 0`.
- **`$inc` `notificationSummary.queued`, do not `$set`** (`create-collection.ts:150` currently `$set`s)
  — a resumed run must not clobber the first run's count.

`createCollectionWithPayments` becomes: create `Collection` → `ensurePaymentsForCollection` →
`syncCollectionCompletion` if complete. One code path, so the fresh and resume loops cannot diverge.

`runDueCycles(actorUserId, deadline = createDeadline())`:

```ts
for (const cycle of dueCycles) {
  if (deadline.expired()) break;              // don't start a window we can't finish
  ...
  catch (err) {
    if (isDuplicateKeyError(err)) {
      const existing = await CollectionModel.findOne({ cycleRunKey });
      const outcome = existing ? await ensurePaymentsForCollection(existing, deadline) : null;
      if (!existing || outcome!.missingRemaining > 0) {
        result.skipped.push({ cycleId: String(cycle._id), reason: "incomplete-collection" });
        continue;                              // ← leave nextRunAt alone; retry next run
      }
      await syncCollectionCompletion(existing._id);
      result.skipped.push({ cycleId: String(cycle._id), reason: "duplicate-run-key" });
    } else if (err instanceof NoEligibleMembersError) { /* unchanged — advancing is right */ }
    else { result.errors.push(...); continue; }
  }
  cycle.lastRunAt = windowStart;
  cycle.nextRunAt = addDays(windowStart, cycle.intervalDays);
  await cycle.save();
}
```

Add `"incomplete-collection"` to the `skipped.reason` union and surface it in the admin `run-due`
redirect params.

**Tests** (new file `tests/unit/run-due-cycles-resume.test.ts` — keep the existing pure-helper
`run-due-cycles.test.ts`):

1. Due `BillingCycle`; a `Collection` carrying the exact `buildCycleRunKey(cycle._id, cycle.nextRunAt)`
   with a 3-entry `memberSnapshot` but only 1 `Payment`. Run `runDueCycles(null)` ⇒ 3 payments exist,
   `reason === "duplicate-run-key"`, `nextRunAt` **advanced**, and no duplicate `NotificationJob` for
   the pre-existing payment.
2. Same fixture with `createDeadline(0)` ⇒ `reason === "incomplete-collection"` and `nextRunAt`
   **unchanged**. *This is the regression test — confirm it fails on `b874341`.*
3. Snapshot entry pointing at a deleted `User` ⇒ still advances (no wedge).

---

## 4. Wave 4 — notification queue

### 4.1 — deadline-bounded batch *(on `main`)*

**File:** `src/lib/notifications/process-queue.ts:19,56`

`BATCH_SIZE = 20` is **already over budget**: each job is ~4 DB round-trips plus one ~300–500ms
Resend call, so ~12–14 fit in 10s. Being killed mid-batch is exactly how jobs strand (4.2).

Replace the fixed `for (let i = 0; i < BATCH_SIZE; i++)` with `MAX_JOBS_PER_RUN = 25` **and** a
`deadline.expired()` check **before each claim**. Return `budgetExhausted: boolean` so the admin page
can say work remains.

Also make the deps injectable so the Resend mock is robust (AGENTS.md forbids hitting the real API,
and `node:test`'s `mock.module` is experimental):

```ts
export async function processNotificationQueue(
  { send = sendEmail, deadline = createDeadline(), now = () => new Date() } = {}
): Promise<ProcessQueueResult>
```

Route call sites stay `processNotificationQueue()`.

The `vercel.json` schedule change is **Wave 7**, not here.

### 4.2 — jobs stranded in `"processing"` forever

**Files:** `src/lib/db/models/notification-job.model.ts`, `process-queue.ts:57-59`,
`src/lib/constants.ts`, `src/app/api/admin/notifications/[jobId]/retry/route.ts:27`

**Failure:** the claim at `:57` matches only `status: "queued"`. If the lambda dies between the claim
and `job.save()`, the job sits in `"processing"` forever — no reaper exists, and admin retry refuses
anything that is not `failed`/`cancelled`. Given 4.1's arithmetic this is routine on Hobby, not rare.
The member never gets their notice and nobody can tell.

**Fix:** a lease, reclaimed by the claim query itself — no reaper pass, no extra round-trip.

Schema: `leaseExpiresAt: { type: Date, default: null }`.
Constant: `NOTIFICATION_LEASE_MS = 2 * 60 * 1000` (the function dies at 10s, so >2min is definitively
dead).

```ts
const job = await NotificationJobModel.findOneAndUpdate(
  {
    scheduledFor: { $lte: now },
    $or: [
      { status: "queued" },
      { status: "processing", leaseExpiresAt: { $lte: now } },   // reclaim a dead worker's job
    ],
  },
  { $set: { status: "processing", leaseExpiresAt: leaseUntil }, $inc: { attempts: 1 } },
  { sort: { scheduledFor: 1 }, returnDocument: "after" }
);
```

Three things that are easy to miss:

1. **Bound the reclaim loop.** Immediately after claiming, if `job.attempts > job.maxAttempts` ⇒ set
   `status: "failed"`, `leaseExpiresAt: null`, `lastError: "งานค้างในสถานะกำลังส่งเกินกำหนด (lease หมดอายุ)"`,
   write a `NotificationLog`, `result.failed++`, `continue`. Without this, a job that reliably kills
   the lambda is reclaimed forever.
2. **Clear `leaseExpiresAt` on every terminal write** (sent, failed, cancelled) before `save()`.
3. **Admin retry must accept an expired lease** — when `emailSendingEnabled` is off nothing claims at
   all, so a stranded job cannot self-heal:
   ```ts
   const leaseExpired = job.status === "processing" &&
     (!job.leaseExpiresAt || job.leaseExpiresAt <= new Date());
   if (job.status !== "failed" && job.status !== "cancelled" && !leaseExpired)
     return errorRedirect("not-retryable");
   ```

No new index — the existing `{ status: 1, scheduledFor: 1 }` covers the hot arm and this collection
stays in the low hundreds.

**Tests** (`tests/unit/process-queue-lease.test.ts`, DB-backed, stub `send`):
expired lease ⇒ claimed and sent, `leaseExpiresAt === null`; live lease (+5min) ⇒ `claimed === 0`;
`attempts: 3, maxAttempts: 3` + expired lease ⇒ `failed`, `send` never called; two concurrent
`Promise.all` invocations on one queued job ⇒ `send` called **exactly once**; `createDeadline(0)` ⇒
`claimed === 0`.

### 4.3 — delayed notices bill a stale amount

**Files:** `src/lib/billing/create-collection.ts:128` (enqueue), `process-queue.ts` (`renderJobEmail`)

**Failure:** `netAmountDueSatang` is frozen into the job's `templateData` at enqueue time, but the
send-window feature can hold the job for hours. Applying credit mutates the payment and never the
job. At 08:00 the member receives a demand — and a scannable PromptPay QR — for a bill they already
settled at 02:00. Partial credit sends the old higher amount.

**Fix:** in `renderJobEmail`, re-read the payment for `collection_notice` jobs and use its live
`netAmountDueSatang`. If the payment is no longer open (`paid` / `paid_by_credit`), **cancel the job**
rather than sending. Keep `templateData` as the fallback for anything the payment no longer carries.

**Test:** queued `collection_notice`, then flip the payment to `paid_by_credit` ⇒ processing cancels
it and `send` is never called. Reduce the net due instead ⇒ the email renders the **new** figure.

---

## 5. Wave 5.2 — slip upload fails silently

**Files:** `src/lib/constants.ts:8`, `src/lib/validation/slip-upload.ts`,
`src/components/member/slip-upload-form.tsx:83-95,158-186`,
`src/app/api/member/payments/[paymentId]/slip/route.ts`

Three defects on one path, and the member sees **nothing at all** — they retry the same file forever.

1. `SLIP_MAX_SIZE_BYTES = 5 * 1024 * 1024` exceeds **Vercel's 4.5MB request cap**, so the platform
   413s before our Thai validator ever runs. Drop to `4 * 1024 * 1024` and export
   `SLIP_MAX_SIZE_MB = 4`, then interpolate it into the three Thai copy strings (one in
   `slip-upload.ts`, two in the form) so they cannot drift again.
2. Compression at `slip-upload-form.tsx:92-95` **silently falls back to the original file** on
   failure, and `maxSizeMB` is a target the library can miss. Gate after the try/catch:
   `if (compressed.size > SLIP_MAX_SIZE_BYTES) { toast.error(...); return; }` before `setFile`.
3. `submit()` (`:158`) is `try`/`finally` with **no `catch`**, and a 413 body is HTML — so
   `res.json()` at `:175` rejects, the rejection escapes, no toast fires, the button just re-enables:
   ```ts
   const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
   if (!res.ok || !data?.ok) {
     toast.error(data?.error ?? (res.status === 413
       ? `ไฟล์ใหญ่เกิน ${SLIP_MAX_SIZE_MB} MB กรุณาเลือกรูปที่เล็กกว่านี้`
       : "ส่งสลิปไม่สำเร็จ"));
     return;
   }
   // ... plus a catch { toast.error("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"); }
   ```
4. Server-side, check `file.size > SLIP_MAX_SIZE_BYTES` **before** `await file.arrayBuffer()`.

**Tests:** extend `tests/unit/slip-upload-validation.test.ts` with `Buffer.alloc(SLIP_MAX_SIZE_BYTES + 1)`
asserting the message contains "4 MB". E2E: `page.route('**/api/member/payments/*/slip', r =>
r.fulfill({ status: 413, contentType: 'text/html', body: '<html>…</html>' }))`, click ส่งสลิป, assert
the Thai toast appears — deterministic, no 4MB fixture needed, and it covers exactly the silent path.

---

## 6. Wave 2.4 — finish wiring `recomputeUserBalance`

`recomputeUserBalance` (`src/lib/balance/ledger.ts`) still has **zero production call sites**; it is
now covered by `tests/unit/ledger-concurrency.test.ts` but unreachable in the app.

**Do not auto-repair from cron.** `writeLedgerEntry` increments the cache *before* inserting the
ledger row, so a repair pass landing inside that window sees drift that is not real, writes the
pre-`$inc` value back, and then the ledger row arrives — turning a phantom into actual, larger drift.
A money-repair tool that can corrupt money is worse than an unreachable one.

Ship two things instead:

1. **Detect-only**, `src/lib/balance/detect-balance-drift.ts` — one `MemberBalanceLedgerModel.aggregate`
   `$group`/`$sum` by `userId`, one `UserModel.find({ status: "active" }, { balanceSatang: 1, email: 1 })`,
   join in JS, `writeAuditLog({ category: "balance", action: "balance_drift_detected", metadata: {
   cachedSatang, ledgerTotalSatang, deltaSatang } })` per mismatch. Two queries, <100 docs. Call from
   the daily cron **behind the deadline guard**. Surface the count on the admin dashboard.
2. **Deliberate per-member repair** — `POST /api/admin/members/[userId]/recompute-balance` →
   `requireAdmin()` → `recomputeUserBalance` → `writeAuditLog({ action: "balance_recomputed",
   metadata: { fromSatang, toSatang } })`, with a button on `/admin/members/[userId]`. Plus
   `scripts/recompute-balances.ts` + a `db:recompute-balances` script mirroring
   `db:reconcile-collections`.

---

## 7. Wave 6 — `AUDIT.md` and cleanup *(on `main`)*

Write `AUDIT.md`: every finding, severity, `file:line`, failure scenario, fixed-vs-deferred, and which
commit fixed it. Supersedes `QA_REPORT.md`. **Deferred list to carry over verbatim:**

admin-page pagination (`admin/payments/page.tsx:39` loads every collection's full `memberSnapshot` and
does an O(payments × members) scan); `regions` pinning; security headers incl. `nosniff` on
GridFS-served uploads; `/api/health`; structured logging (there is currently **zero** server-side
logging — `runDueCycles` errors are returned in a 200 body nobody reads, and
`notify-credit-available.ts:52` has a bare `catch {}`); audit-log gaps on **both cron routes** and the
PDPA-consent route (the admin-triggered equivalents *do* log, so the same action is audited by hand
and invisible by cron); `serverExternalPackages: ["mongoose"]`; Node version pinning; streaming GridFS
downloads; CI workflow.

Then delete `split/design`, `split/features`, `design/verdana-health-system` (all contained in `main`).

---

## 8. Wave 7 — `production` branch *(config only)*

Branch from `main` **after** 3–6 are green. Vercel watches `production`; `main` stays source of truth.
Re-merge `main` into `production` after every subsequent change. **Keep the delta to deployment
configuration** — anything that changes app behaviour goes on `main` where the tests cover it.

- **`vercel.json`** — 2 daily crons only: `/api/cron/run-due-cycles` at `0 1 * * *`,
  `/api/cron/process-notifications` at `0 2 * * *` (backstop). **Remove `*/5 * * * *`** — Hobby runs
  crons once daily, so as written ~100 notices drain over ~5 days.
- **External scheduler**, 10-min cadence, `Authorization: Bearer $CRON_SECRET`, hitting
  `/api/cron/process-notifications`. ⚠ **No git remote and no `.github/` exist** — GitHub Actions needs
  the repo pushed somewhere first; **cron-job.org** needs no repo. *Ask the user which.*
- **`src/lib/db/connect.ts`** — `maxPoolSize: 10, bufferCommands: false`. Mongoose defaults to **100
  connections per isolate**; concurrent Vercel isolates exhaust an Atlas M0's 500 cap during the 08:00
  fan-out. `bufferCommands: false` turns a 10s silent buffering hang into an immediate error.
- **`DEPLOY.md`** — see below.
- Run `bun run check` on `production` too; the pool change is the one thing `main`'s run never exercised.

### Deploy checklist for `DEPLOY.md`

Set: `MONGODB_URI`, `AUTH_SECRET`, `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`, `APP_URL`,
`ADMIN_EMAILS`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`.
**Never set:** `ALLOW_MOCK_AUTH`, `MONGODB_TEST_URI`.

- `AUTH_URL` must be the production origin. `.env.example:8` ships localhost — copied verbatim it is a
  silent OAuth outage.
- `CRON_SECRET` must be **≥16 chars** or `isAuthorizedCronRequest()` fails closed and every cron 401s.
  The current `.env` value is 43 chars.
- **`EMAIL_FROM` must be on a Resend-verified domain.** An unverified sender can only mail the Resend
  account owner — every member notice silently fails while logs look clean. **Launch blocker.**
- **Build command: leave Vercel's default `next build`.** Do *not* set `bun run check` — `test:unit` is
  `node --env-file=.env` and `.env` is gitignored, so it hard-fails with an `ENOENT` that reads like a
  missing module.
- **Co-locate Atlas with the Vercel function region.** The billing loops are round-trip-heavy, so RTT
  multiplies: ~100 members is 1–2s at 5ms and 4–8s at 20ms, against a 10s cap.
- `0 1 * * *` is **UTC = 08:00 Asia/Bangkok**, matching `requirement.md:606`. `vercel.json` is strict
  JSON and cannot hold a comment — **document this in `AGENTS.md`** or someone will "correct" it to
  `0 8 * * *` and shift every notice by seven hours.
- Atlas IP allowlist must permit Vercel egress.
- **No git remote is configured** — add one or deploy via the `vercel` CLI. Launch blocker.

### Pre-launch manual verification

1. Deploy to a Vercel **preview**.
2. `curl -H "Authorization: Bearer $CRON_SECRET"` both cron endpoints ⇒ 200; wrong secret ⇒ 401;
   `Bearer undefined` ⇒ 401.
3. Create a real collection and confirm an email arrives with a **scannable inline QR** — the `cid:`
   attachment fix (`34cf39e`) is only provable against a real mail client.
4. Confirm the external scheduler fires and drains the queue.
5. Demote an admin in the DB and confirm they lose `/admin` on the **next request**, without
   re-logging-in, and get 404 on another member's slip.
