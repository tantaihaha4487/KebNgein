# Self-hosting through Cloudflare Tunnel

Use a self-hosted Next.js server behind Cloudflare Tunnel. Configure the app,
scheduler and database below, then verify them on the target server.

## Serving the app

Build with `bun run build`, then run `bun run start --hostname 127.0.0.1 --port 3000`
under the server's process manager. Use the production start command rather than
the development server. Map the chosen public HTTPS hostname to
`http://127.0.0.1:3000` in the tunnel. If cloudflared runs in another container or
machine, use an address reachable from that network instead of its own loopback.
Cloudflare documents this public-hostname-to-local-service mapping in
[Tunnel routing](https://developers.cloudflare.com/tunnel/concepts/routing/).

Set `APP_URL` and `AUTH_URL` to the same final public **HTTPS** URL. Register
`https://<public-hostname>/api/auth/callback/google` on the Google OAuth client.
Set `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`, a stable `AUTH_SECRET`,
`ADMIN_EMAILS`, and a persistent production `MONGODB_URI`. Keep mock auth out of
production configuration. For email, configure `RESEND_API_KEY` and set `EMAIL_FROM`
to an address on a domain verified in the Resend account.

Preserve the public host and forwarded HTTPS scheme through the proxy. The app's
same-origin mutation guard accepts its configured public URLs and checks forwarded
host headers; Auth.js uses AUTH_URL for callback URLs and secure session cookies.
Avoid a proxy Host override pointing at localhost unless the public URLs and
forwarding behavior have been tested. See Cloudflare's
[origin parameters](https://developers.cloudflare.com/tunnel/reference/origin-parameters/).

## Background work requires a scheduler

Install server-side timers (systemd timers or cron) that call these loopback routes
with the `Authorization: Bearer <CRON_SECRET>` header.

| Route | Schedule | Purpose |
|---|---|---|
| `/api/cron/run-due-cycles` | Daily 08:00 Asia/Bangkok (01:00 UTC) | Due collections, interrupted financial writes, completion reconciliation and drift detection |
| `/api/cron/process-notifications` | Every five minutes | Claim and process notification jobs |

CRON_SECRET must be at least 16 characters. Keep it in protected environment/service
configuration, not a committed command or log. Invoke the local origin directly so
Cloudflare Access policies and tunnel availability do not prevent scheduled work.
The loops use a conservative eight-second work budget and resume remaining work on
later invocations; keep the existing idempotency, leases and journals.

Confirm both authenticated cron responses and a real scheduled invocation on the
target server. A manual admin run or local unit test is not proof the timer exists.

## Data and release verification

Persist MongoDB data, including both GridFS buckets: `slips` and `receipts`. Back up
the database and verify a restore before relying on it for real collections. Keep
database access private to the application/server network.

### Problem report quota index

Before switching to the release that enforces the lifetime report quota, drain
and stop old instances that can still create reports. Use the target database
with a deployment role permitted to create indexes and run
`bun run db:report-quota-index --apply`. Then use the same database with the app
role to run `bun run db:report-quota-index`, a read-only check that requires
`listIndexes` access. The member request does not create the index; it returns
a temporary-unavailable response instead of making an unguarded insert if it
cannot verify the index. Do not drop or modify the quota index while app
instances are serving requests. The existing notification scheduler also
retries outstanding slip upload effects, including when email sending is disabled.


### Slip transaction checks

For the first deployment with slip transaction checks, run
`bun run db:backfill-slip-transactions` against the intended database for a read-only
report. It scans the active slip for each paid or pending payment and prints counts and
historical conflict IDs. Keep the report local for Super admin review.

Normal slip reads and the default backfill skip slips already cached with
`qrTransaction: null`, so corner-crop QR decoding applies only to new or previously
unscanned slips by default. When upgrading an existing deployment and you want to
re-scan previously unreadable active slips, pass `--recheck-null` (first as a dry
run, then with `--recheck-null --apply` during the paused-write window below).
Rechecking updates recovered `qrTransaction` fields and fills missing keys on
unreviewed `paid` payments while leaving existing approvals and manual reviews intact.

Stop old application instances or pause slip uploads and both payment approval routes
after draining in-flight requests. Run `bun run db:backfill-slip-transactions --apply`
with the same database configuration, then start the new release and resume reviews.
The command creates the unique index and records readable keys, choosing the earliest
historical approval when multiple payments share a key. Existing approvals, balances,
and settlements are preserved. Missing or unreadable historical slips are counted
without registering any key. `scanFailed` counts slips whose QR scan could not run (not
unreadable ones); rerun until it is zero. A second dry run after apply should report zero
new keys.
Keep payment writes paused if apply fails, then fix the reported problem and rerun it.

When upgrading to payment channel switches, the app keeps any saved PromptPay and
bank account details. An absent activation flag starts off. Before resuming payment
notices or directing members to pay, confirm the intended destination in each cohort's
settings and enable and save the channels it uses.

New urgent and cross-cohort collections keep the receiving account selected at
confirmation. Changing either settings screen affects later confirmations. If an
account is retired and nobody has transferred money for the collection, cancel
it and issue a new collection with the new account. If any payment or slip
exists, have an admin review it before taking action.

Run the [release checks](QUALITY.md). Then use the real hostname on desktop and
phone to verify Google login and logout, secure cookies and redirects, member slip
upload, admin review and CSV download, and cohort access. Confirm that a real notice
arrives from the verified sender and its inline PromptPay QR scans in a mail client.
Verify that scheduled jobs run and that the app and tunnel recover after restart.
Do not cache authenticated pages or private file responses with a broad
Cloudflare cache rule. Keep raw screenshots, traces and logs local under `artifacts/`.
