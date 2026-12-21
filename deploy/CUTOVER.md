# Production cutover

How to move production from an old host to a new Compose stack: take the old host's data, restore it on the new stack, and switch the new stack to its real environment. The new stack runs on its own MongoDB users, image digest and Cloudflare Tunnel. Only the `KebNgein` database and the application secrets come from the old host.

`deploy/cutover.sh` performs the switch on the new host. It has been rehearsed end to end on a stack with test data; see [Rehearse](#rehearse).

## Before the day

1. **New stack.** It runs on the new host with test data, a deployed `main` digest in `KEBNGEIN_APP_IMAGE` and backups working, as described in [README](README.md). Copy this revision's `docker-compose.yml` and `deploy/` into the stack directory, then recreate the scheduler (`docker compose --env-file .env.docker up -d scheduler`) so manual backups find the rclone config.
2. **Environment file.** Create `.env.docker.cutover` next to `.env.docker`, mode `600`. Copy into it the old host's `AUTH_SECRET`, Google OAuth client, `CRON_SECRET`, Resend settings, `ADMIN_EMAILS`, slip verification settings and, unchanged, `SLIP_API_ENCRYPTION_KEY`, because slip API keys stored in the database are encrypted with it. Set `AUTH_URL` and `APP_URL` to the new hostname, `BACKUP_AGE_RECIPIENT` to the production age public key and `RCLONE_REMOTE` to the off-site remote. Keep the new stack's own `COMPOSE_PROJECT_NAME`, ports, backup directories and every MongoDB user and password: the script refuses a file where those differ, because the restore keeps the new MongoDB's users. Leave `CLOUDFLARE_TUNNEL_TOKEN` empty unless the token belongs to a tunnel that serves only this stack. Starting a second connector on the old host's tunnel would send part of the live traffic to the new host.
3. **Hostname.** Add a route on the new host's tunnel from the hostname to `http://localhost:<NGINX_HOST_PORT>`. In the Google Cloud project that owns the OAuth client, add `https://<hostname>/api/auth/callback/google` as a redirect URI and `https://<hostname>` as a JavaScript origin. Until the cutover the hostname shows the test stack and Google sign-in there fails; that is expected.
4. **Off-site backups.** Log in to the rclone remote and confirm that a manual backup uploads (see [After the cutover](#after-the-cutover)). Keep the age identity that matches `BACKUP_AGE_RECIPIENT` off the host.
5. **Rehearse** with the current test data, below.
6. Announce the downtime. Expect 10 to 30 minutes, most of it the final dump and the copy between hosts.

## Rehearse

The rehearsal runs the real script against the new stack with test values, so every step runs and the stack ends where it started:

```bash
cp -p .env.docker /private/dir/cutover-rehearsal.env
./deploy/cutover.sh --cutover-env /private/dir/cutover-rehearsal.env \
  --identity <test age identity> --expect <fingerprint taken before the backup> \
  backups/hourly/<latest archive>.age
```

Take the fingerprint with `deploy/backup/data-fingerprint.js` right before running `backup-mongo.sh`, and again right after; the two must match. Afterwards, check that the data still matches the fingerprint and that the site answers. The script leaves `.env.docker.pre-cutover-<time>` and a safety dump in `backups/pre-cutover/`.

## On the old host

1. **Stop writes.** Stop the app and the scheduler so nobody can pay, upload or be billed while the dump runs: `docker compose stop app scheduler`. MongoDB keeps running.
2. **Final dump.** Dump every database with the oplog, using the root user:

   ```bash
   docker compose exec -T mongo sh -c 'mongodump --quiet --uri="mongodb://$MONGO_HEALTH_USER:$MONGO_HEALTH_PASS@127.0.0.1:27017/?authSource=admin&directConnection=true" --oplog --gzip --archive' > final.archive.gz
   gzip -t final.archive.gz
   ```

3. **Fingerprint.** Copy `deploy/backup/data-fingerprint.js` from this revision to the old host, then:

   ```bash
   docker compose cp data-fingerprint.js mongo:/tmp/data-fingerprint.js
   docker compose exec -T mongo sh -c 'FINGERPRINT_DATABASE=KebNgein mongosh "mongodb://$MONGO_HEALTH_USER:$MONGO_HEALTH_PASS@127.0.0.1:27017/?authSource=admin&directConnection=true" --quiet --norc --file /tmp/data-fingerprint.js' > final.fingerprint.json
   ```

   The restore on the new host must reproduce this fingerprint exactly. Writes must stay stopped from the dump to the fingerprint.
4. **Encrypt and send.** Encrypt the dump to the production age public key before it leaves the host, for example with the scheduler image's `age`: `age -r <age public key> -o final.archive.gz.age final.archive.gz`. Send `final.archive.gz.age` and `final.fingerprint.json` to the new host by any channel, then delete the unencrypted dump. The fingerprint contains only counts and hashes.
5. Leave the old stack stopped but in place until the new one has run cleanly for a week.

## On the new host

```bash
cd <stack directory>
./deploy/cutover.sh --identity <production age identity> --expect final.fingerprint.json final.archive.gz.age
```

The script checks the files and settings first and changes nothing if a check fails. After you type `CUTOVER` it:

1. Saves the stack's current data to `backups/pre-cutover/`.
2. Stops the app and the scheduler.
3. Starts a throwaway MongoDB, restores the whole archive into it with oplog replay, and compares the result with the fingerprint. mongorestore cannot replay an oplog while restoring only one database, which is why this happens on a throwaway server first. Up to here the stack's data is untouched.
4. Drops `KebNgein` on the stack and copies `KebNgein` from the throwaway server. Users and other databases on the stack stay.
5. Replaces `.env.docker` with `.env.docker.cutover` plus the running image digest, keeping the old file as `.env.docker.pre-cutover-<time>`.
6. Starts the stack, waits for the health checks, and checks that the app reports the new hostname as its sign-in callback.

The application's schema changes between the old production branch and `main` only add fields with defaults and one index, which the app builds on start, so no migration step is needed.

## After the cutover

1. Sign in with Google at the new hostname as a Super admin and as a member. Open a cohort's collections, a payment with a slip, and the treasury page.
2. Send yourself a test email from the email settings.
3. Run a backup and confirm it reaches the off-site remote: `docker compose --env-file .env.docker exec scheduler /opt/kebngein/backup-mongo.sh` should end with `Synced …` and `Backup finished cleanly.`
4. Delete test-only secrets from the host, such as a rehearsal age identity.
5. Ask whoever controls the old hostname to redirect it to the new one.
6. Production deploys now go through the `KebNgein-Deploy-Production` job. Once the old host no longer deploys from it, the old `production` branch can be tagged and deleted.

## Boot recovery after cutover

After the checks in [After the cutover](#after-the-cutover) pass, the optional user unit described in the [deployment README](README.md#start-the-production-stack-after-a-host-reboot) can provide a Compose start on a later host boot. The cutover script still owns its own stop/start sequence; do not start, stop or restart the unit while a cutover is running. The unit's `active (exited)` state is not a health check, so verify the service containers and HTTP response as described in the README.

## If the cutover fails

The script prints the step it stopped at.

- **Before step 4** (dump, stop, staging restore or fingerprint mismatch): the stack's data and environment are unchanged. Start it again with `docker compose --env-file .env.docker up -d`, fix the cause, and run the script again. For a fingerprint mismatch, take a new dump and fingerprint with writes stopped.
- **During or after step 4:** the stack's `KebNgein` is partly or fully replaced. To return the stack to its state before the cutover, restore the safety dump with `--database-only` the same way the script does, then put back the previous environment with `mv .env.docker.pre-cutover-<time> .env.docker` and start the stack.
- In either case the old host still has its data. Start its app and scheduler again (`docker compose up -d`) and users can keep using the old hostname until the next attempt.
