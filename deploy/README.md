# Shared KebNgein deployment

Build app images from `main`. Staging and production use the same published app manifest digest. Each host supplies its own Compose environment, MongoDB volumes, and Cloudflare Tunnel configuration.

## Jenkins and image publication

Configure a Pipeline from SCM with script path `Jenkinsfile` and a read-only GitHub credential. The repository's Jenkins agent runs `bun run check`, then writes a build request for the exact checked-out commit. Jenkins archives `image-ref.txt` containing `repository@sha256:…`. A successful build publishes an image, and deployment is a separate operator action.

The staging host runs `deploy/ci/host-image-worker.sh` as a rootless user. Install the script at `~/app/jenkins/host-image-worker.sh` and the supplied service in `~/.config/systemd/user/`. Set these values in `~/app/jenkins/image-worker.env`:

- `KEBNGEIN_BUILD_INBOX` and `KEBNGEIN_BUILD_RESULTS` are private absolute directories. Mount them into the agent as writable `/run/kebngein-build/inbox` and read-only `/run/kebngein-build/results`, respectively. Enable host and agent access with the existing user mapping.
- `KEBNGEIN_BUILD_WORK` is a host-only directory. Keep the work directory, SSH key, and registry credentials outside agent mounts.
- `KEBNGEIN_BUILD_REMOTE` and `KEBNGEIN_BUILD_REF` select the read-only remote and allowed branch. The worker checks the requested commit against the live branch before building from its Git archive. Enable the `main` worker after review. Test candidates with a separate inbox/results/work directory and a fixed review branch or ref.
- `KEBNGEIN_IMAGE_REPO` is the registry repository. Use a TLS-protected registry for images shared across hosts. For an isolated rehearsal the worker supports a registry bound to `127.0.0.1` on the staging host. Configure registry auth on the worker host if needed.

The agent sends a commit ID via filenames. Keep the Podman API socket and the host working directory outside the agent. Configure the read-only SSH key and pinned GitHub host key on the host, for example using `GIT_SSH_COMMAND` in the worker environment.

## First staging rehearsal

1. Create a protected `.env.docker` from the example. Choose an independent `COMPOSE_PROJECT_NAME`, a loopback port, distinct MongoDB passwords, and dedicated backup/rclone directories. Keep real OAuth, mail, tunnel and backup credentials with the intended environment. Both Google OAuth settings must be nonempty. For isolated fixture smoke checks, explicitly set synthetic OAuth values in that environment's file and use test sessions. Use the real Google client pair and test sign-in through the real hostname before a production cutover.
2. Read the tested `repository@sha256:…` from Jenkins, pull that exact ref, and set `KEBNGEIN_APP_IMAGE` in the environment file. On a staging-only loopback registry, `podman pull --tls-verify=false "$image"` permits the local HTTP endpoint. Compose uses the already-pulled app image.
3. Run `docker compose --env-file .env.docker up -d --build`. This builds the scheduler from its own `deploy/` context, starts the replica set, initializes users, and starts the app and Nginx. Enable the `tunnel` profile only for an environment with an approved, configured Cloudflare Tunnel.
4. Check the homepage and assets through Nginx. Upload a synthetic slip using a staging member and confirm the decoded reference in the staging database. Verify both cron paths with the scheduler's local app URL and token. The Nginx entry point should return 404 for cron routes.
5. Pause writes while recording the expected data and creating the backup. Set `BACKUP_DIR` to the private host backup directory and run `docker compose --env-file .env.docker exec -T scheduler /opt/kebngein/restore-test.sh --capture "$SOURCE_MONGODB_URI" > "$BACKUP_DIR/expected.json"` with a read-only URI for the source and store the manifest privately alongside its corresponding backup. Run `docker compose --env-file .env.docker exec scheduler /opt/kebngein/backup-mongo.sh`.
6. Run `/opt/kebngein/restore-test.sh "$archive" "$ISOLATED_RESTORE_MONGODB_URI" "$expected_manifest"` from the scheduler with paths to the archive and manifest available inside the container. Use a separate isolated MongoDB instance and a URI with restore and scratch database permissions. The verifier compares selected app collection counts and file contents in both the slips and receipts buckets, then removes the scratch database. A mismatch fails the rehearsal. Rehearse a full disaster recovery separately on an isolated replica set when oplog replay is required.

The scheduler runs notification processing every five minutes and recurring billing daily at 08:00 Asia/Bangkok. Local backups run every three hours when data changed, plus one daily archive per Bangkok day. Off-site backup is optional. Failed uploads stay queued and are retried on the next run. [Configure encrypted rclone backups](backup/rclone-gdrive.md).

## Promote and roll back by digest

Record the active and previous healthy app image references. Pull the candidate digest that passed staging, then run `./deploy/release.sh "$image"` on the target host using its existing environment and Compose project name. Set `DEPLOY_ENV_FILE` when the deployment uses an environment file other than the repository-root `.env.docker`. The command replaces the app, waits for its healthcheck, verifies the running image ID, and checks the response through Nginx. Nginx re-resolves the app on the Compose network every 10 seconds, so it keeps running while the app container is replaced. It keeps MongoDB and backup services in place. Update the environment file's image reference only after verification so later full-stack restores use the approved image.

To roll back, pull the previously recorded digest and run the same command using that ref. Verify the app digest, Nginx response and representative data. Plan schema or data changes with separate migration and rollback procedures.

Before the first production cutover, verify the existing host, Compose project name, MongoDB volume and encryption key, tunnel origin, cron, backup restore, and the rollback image. Keep production credentials and data separate from staging. Follow [production release checks](../docs/QUALITY.md) for Google OAuth, email and payment flows.
