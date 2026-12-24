# Shared KebNgein deployment

Build app images from `main`. Staging and production use the same published app manifest digest. Each host supplies its own Compose environment, MongoDB volumes, and Cloudflare Tunnel configuration.

## Jenkins and image publication

Configure a Multibranch Pipeline with a Git branch source, the read-only GitHub deploy key and script path `Jenkinsfile`. Jenkins on the staging host has no public webhook, so set the periodic scan interval to five minutes. Every branch runs `bun run check`. `main` also writes a build request for the exact checked-out commit and archives `image-ref.txt` containing `repository@sha256:…`. A successful build publishes an image, and deployment is a separate operator action. The `BUILD_IMAGE` parameter can request an image for another branch, but the host worker still builds only its configured ref.

Each build reports `jenkins/check` and, when it builds an image, `jenkins/image` to GitHub as commit statuses, so they appear on pull requests. Create a fine-grained personal access token limited to this repository with **Commit statuses: Read and write** and nothing else, and store it in Jenkins as a Secret text credential with ID `kebngein-github-status`. A missing or rejected token logs a warning and does not change the build result. Every branch's `Jenkinsfile` can use this token, so keep branch creation limited to trusted collaborators. Jenkins builds only branches in this repository, not forks. Each build uses its own databases on the shared `test-db`, named from `BUILD_TAG`, so branch builds can run side by side. The unit tests drop their database when they finish; a build killed mid-test can leave a `KebNgein_ci_*_test` database behind to delete by hand.

The staging host runs `deploy/ci/host-image-worker.sh` as a rootless user. Install the script at `~/app/jenkins/host-image-worker.sh` and the supplied service in `~/.config/systemd/user/`. Set these values in `~/app/jenkins/image-worker.env`:

- `KEBNGEIN_BUILD_INBOX` and `KEBNGEIN_BUILD_RESULTS` are private absolute directories. Mount them into the agent as writable `/run/kebngein-build/inbox` and read-only `/run/kebngein-build/results`, respectively. Enable host and agent access with the existing user mapping.
- `KEBNGEIN_BUILD_WORK` is a host-only directory. Keep the work directory, SSH key, and registry credentials outside agent mounts.
- `KEBNGEIN_BUILD_REMOTE` and `KEBNGEIN_BUILD_REF` select the read-only remote and allowed branch. The worker checks the requested commit against the live branch before building from its Git archive. Enable the `main` worker after review. Test candidates with a separate inbox/results/work directory and a fixed review branch or ref.
- `KEBNGEIN_IMAGE_REPO` is the registry repository, for example the private `ghcr.io/tantaihaha4487/kebngein`. Use a TLS-protected registry for images shared across hosts. For an isolated rehearsal the worker also supports a registry bound to `127.0.0.1` on the staging host.
- `KEBNGEIN_IMAGE_SOURCE` (optional) labels the image with its repository URL, which GHCR uses to link the package to `https://github.com/tantaihaha4487/KebNgein`.
- `REGISTRY_AUTH_FILE` points Podman at a persistent, private auth file outside agent mounts. The default rootless location under `$XDG_RUNTIME_DIR` is cleared on reboot. For GHCR, create a classic personal access token with only `write:packages`, then log in once on the worker host with `podman login ghcr.io --username <github-user> --password-stdin --authfile "$REGISTRY_AUTH_FILE"` and paste the token on standard input. Without `--password-stdin`, Podman prompts on the terminal instead.

The agent sends a commit ID via filenames. Keep the Podman API socket and the host working directory outside the agent. Configure the read-only SSH key and pinned GitHub host key on the host, for example using `GIT_SSH_COMMAND` in the worker environment.

## First staging rehearsal

1. Create a protected `.env.docker` from the example. Choose an independent `COMPOSE_PROJECT_NAME`, a loopback port, distinct MongoDB passwords, and dedicated backup/rclone directories. Keep real OAuth, mail, tunnel and backup credentials with the intended environment. Both Google OAuth settings must be nonempty. For isolated fixture smoke checks, explicitly set synthetic OAuth values in that environment's file and use test sessions. Use the real Google client pair and test sign-in through the real hostname before a production cutover.
2. Read the tested `repository@sha256:…` from Jenkins, pull that exact ref, and set `KEBNGEIN_APP_IMAGE` in the environment file. For GHCR, log in on each deploying host with a token limited to `read:packages`, using `--password-stdin` and a persistent private `--authfile` (or `REGISTRY_AUTH_FILE`) so the login survives a reboot. On a staging-only loopback registry, `podman pull --tls-verify=false "$image"` permits the local HTTP endpoint. Compose uses the already-pulled app image.
3. Run `docker compose --env-file .env.docker up -d --build`. This builds the scheduler from its own `deploy/` context, starts the replica set, initializes users, and starts the app and Nginx. Enable the `tunnel` profile only for an environment with an approved, configured Cloudflare Tunnel.
4. Check the homepage and assets through Nginx. Upload a synthetic slip using a staging member and confirm the decoded reference in the staging database. Verify both cron paths with the scheduler's local app URL and token. The Nginx entry point should return 404 for cron routes.
5. Pause writes while recording the expected data and creating the backup. Set `BACKUP_DIR` to the private host backup directory and run `docker compose --env-file .env.docker exec -T scheduler /opt/kebngein/restore-test.sh --capture "$SOURCE_MONGODB_URI" > "$BACKUP_DIR/expected.json"` with a read-only URI for the source and store the manifest privately alongside its corresponding backup. Run `docker compose --env-file .env.docker exec scheduler /opt/kebngein/backup-mongo.sh`.
6. Run `/opt/kebngein/restore-test.sh "$archive" "$ISOLATED_RESTORE_MONGODB_URI" "$expected_manifest"` from the scheduler with paths to the archive and manifest available inside the container. Use a separate isolated MongoDB instance and a URI with restore and scratch database permissions. The verifier compares selected app collection counts and file contents in both the slips and receipts buckets, then removes the scratch database. A mismatch fails the rehearsal.
7. Rehearse a full disaster recovery with `deploy/backup/restore-full.sh`, which restores every database in an archive, users included, onto an empty replica set, replays the oplog captured during the dump, and compares every collection's documents and indexes with a fingerprint taken from the source (`deploy/backup/data-fingerprint.js`). Run it from a container of the scheduler image on a network shared with a throwaway `mongo:7.0` replica set, with the archive, the age identity and the fingerprint mounted. Its `--database-only` mode is what the cutover uses; see [Production cutover](CUTOVER.md).

The scheduler runs notification processing every five minutes and recurring billing daily at 08:00 Asia/Bangkok. Local backups run every three hours when data changed, plus one daily archive per Bangkok day. Off-site backup is optional. Failed uploads stay queued and are retried on the next run. [Configure encrypted rclone backups](backup/rclone-gdrive.md).

## Promote and roll back by digest

Record the active and previous healthy app image references. Pull the candidate digest that passed staging, then run `./deploy/release.sh "$image"` on the target host using its existing environment and Compose project name. Set `DEPLOY_ENV_FILE` when the deployment uses an environment file other than the repository-root `.env.docker`. The command replaces the app, waits for its healthcheck, verifies the running image ID, and checks the response through Nginx. Nginx re-resolves the app on the Compose network every 10 seconds, so it keeps running while the app container is replaced. It keeps MongoDB and backup services in place. Update the environment file's image reference only after verification so later full-stack restores use the approved image.

To roll back, pull the previously recorded digest and run the same command using that ref. Verify the app digest, Nginx response and representative data. Plan schema or data changes with separate migration and rollback procedures.

## Start the production stack after a host reboot

`deploy/systemd/kebngein-prod.service` is an optional boot-time Compose start helper, not a prerequisite for releases or cutovers. On the current rootless Podman deployment, the Compose `restart: unless-stopped` policy alone does not bring the full stack up after a host reboot. Use the user unit with lingering enabled unless another boot service already starts this Compose project.

The unit starts the default Compose services with `--no-build --pull never --no-recreate`. Existing containers stay as they are, even when their image differs from `.env.docker`, so an app container left by a manual release keeps its image. Compose creates a container only when it is missing, for example after it was removed. A new app container uses the `KEBNGEIN_APP_IMAGE` digest from `.env.docker`, unless the user manager's environment sets that variable, which takes precedence. Compose does not look up the last deployed digest. The Jenkins deploy worker records the digest in `.env.docker` after a successful release, and `cutover.sh` writes it into the new `.env.docker`. Running `release.sh` by hand does not change the file, so update it after verification, as described in [Promote and roll back by digest](#promote-and-roll-back-by-digest). Confirm that the checked-out stack and all required images (including the locally built scheduler image) are in place. If the stack is installed elsewhere, update `WorkingDirectory` and keep `.env.docker` and `docker-compose.yml` together in that directory.

If the Compose start command fails, systemd retries after 15 seconds. This does not monitor container health after a successful start. Before installing on production, validate a real reboot on rootless Podman staging: confirm the running app digest and HTTP response, then check outbound dependencies such as Google sign-in and email. Check for an existing production boot unit for this stack before enabling another.

Install it as the same production user that owns the rootless stack:

```bash
install -D -m 0644 deploy/systemd/kebngein-prod.service \
  ~/.config/systemd/user/kebngein-prod.service
systemctl --user daemon-reload
loginctl enable-linger "$USER"
systemctl --user enable kebngein-prod.service
```

`enable` registers the unit for future boots without running Compose now. For a provisioned but stopped stack, use `systemctl --user start kebngein-prod.service` in an approved startup window. If the host already has an enabled local unit for this stack, compare the definitions rather than enabling a second manager. Lingering lets the user manager run after logout and start at boot. A oneshot unit's `active (exited)` state only confirms the Compose start command returned successfully; check the containers and Nginx separately:

```bash
docker compose --env-file .env.docker -f docker-compose.yml ps
address="$(docker compose --env-file .env.docker -f docker-compose.yml port nginx 8080)"
curl --fail --silent --show-error "http://$address/" >/dev/null
```

To back out the boot registration without stopping the app, use `systemctl --user disable kebngein-prod.service` (without `--now`). `stop` or `restart` would act on the running stack; schedule that separately. Do not disable lingering as part of this rollback because other user services may depend on it.

The unit is not a health monitor or deploy mechanism. Continue to use `deploy/release.sh` for app releases and `deploy/cutover.sh` for cutovers. Do not operate the unit while either is changing the stack.

`tests/unit/production-boot-service.test.ts`, part of `bun run test:unit`, guards these properties: a oneshot that stays active and retries a failed start after 15 seconds, the stack directory, and `default.target`. The unit may use only its current `[Unit]`, `[Service]` and `[Install]` directives, so any `Environment*` setting, exit-status or start-limit override, sandbox path, other section or line continuation fails. It must have exactly one `ExecStart` and one `ExecStop`. Both commands run `/usr/bin/docker`, with `.env.docker` and `docker-compose.yml` as their only Compose options. `ExecStart` must be `up` with exactly `--detach`, `--no-build`, `--pull never` and `--no-recreate`, and `ExecStop` a bare `stop`. Any other option, service name, project setting, scaling or duplicate fails. Synthetic edits of the unit, such as an added `--no-start` or `ExecStopPost`, check that these rules reject unsafe changes. The test also runs a copy of `release.sh` in a temporary directory against fake `docker` and `curl`, and skips that part on Windows or without bash. Its `PATH` contains only the fakes and the host's `dirname`. The fakes replace only commands found by name, so the test also rejects absolute executable paths in `release.sh`. These checks read text only. They cannot see the environment the user manager passes to the unit (for example `DOCKER_HOST` set through `systemctl --user set-environment` or `environment.d`), or what the installed `/usr/bin/docker` actually is. On a Linux host, `systemd-analyze --user verify --man=no deploy/systemd/kebngein-prod.service` checks the unit statically. It may need a user session, and it can report a missing `/usr/bin/docker` on a machine without the stack. To check a copy instead, keep the file name `kebngein-prod.service` in a temporary directory. Neither check reboots anything. Acceptance stays open until a separately approved reboot of a disposable or maintenance host brings the stack back. Check the app digest, the Nginx response, sign-in and email separately, as described above.

## Deploy to staging from Jenkins

The `KebNgein-Deploy-Staging` job deploys a published `main` build without SSH or copying digests. Start it with `MAIN_BUILD` set to a build number of `KebNgein » main`, or leave it empty for the last stable (`SUCCESS`) build. To roll back, pick an older build. Each deploy:

1. Sends only the build number to the host deploy worker (`deploy/ci/host-deploy-worker.sh`) through a request directory. The agent never supplies an image reference.
2. The worker reads that build from the Jenkins controller's own storage, without following symlinks. The build must be a `main` build with result `SUCCESS` and an archived `image-ref.txt` in `KEBNGEIN_IMAGE_REPO`. Anything else is rejected without changes.
3. It pulls the digest, checks that the image's `org.opencontainers.image.revision` label is the build's commit and that the `docker` CLI used by `release.sh` sees the same image, then runs the stack's `deploy/release.sh`.
4. On success it writes the digest to the stack's `.env.docker`. If the release checks fail, or `.env.docker` cannot be updated, it restores the image that was serving before, pulling it first if needed. It skips that when the app container was never replaced. Every deploy, successful or not, is appended to `deploy-history.log` in its work directory.
5. Jenkins archives `deploy-result.json` and reports `deploy/staging` on the deployed commit. On success the build description shows the build, commit, and new and previous digests. On failure it shows the reason and the rollback outcome.

Deploy builds queue rather than run side by side, and the worker handles one request at a time. An aborted Jenkins build withdraws its request, and a request the worker has not picked up within 25 minutes is dropped. One deploy, rollback included, finishes within about 20 minutes, so the job waits up to 50 minutes for a result. `systemctl --user stop` or `restart` lets a deploy in progress finish first.

Jenkins has a single administrator account, so only administrators can start the deploy job. **Known limitation:** every branch's `Jenkinsfile` runs on the same `kebngein-ci` agent, which has the staging request directory mounted, and can also start the deploy job with a `build` step. A collaborator who can push a branch can therefore redeploy staging to any eligible `main` build, including one that was rolled back. They cannot deploy an image that is not a published `main` build. This is accepted for staging because branch creation is limited to trusted collaborators, the same trust the status token relies on. Production does not share this path; see [Deploy to production from Jenkins](#deploy-to-production-from-jenkins).

To set up the worker, install `deploy/ci/host-deploy-worker.sh` at `~/app/jenkins/host-deploy-worker.sh` and `kebngein-deploy-worker@.service` in `~/.config/systemd/user/`. Run `systemctl --user daemon-reload` and `systemctl --user enable --now kebngein-deploy-worker@staging`, and keep lingering enabled (`loginctl enable-linger`) so it runs without a login session. The worker pulls with Podman and `release.sh` uses `docker compose`; on this host `docker` is the podman-docker wrapper for the same rootless store. Set these values in `~/app/jenkins/deploy-staging.env`:

- `KEBNGEIN_DEPLOY_NAME=staging`.
- `KEBNGEIN_DEPLOY_INBOX` and `KEBNGEIN_DEPLOY_RESULTS`, private directories mounted into the agent as writable `/run/kebngein-deploy/staging/inbox` and read-only `/run/kebngein-deploy/staging/results`, using the same user mapping as the image request directories. The agent's mapped user must be able to traverse the results directory and read its files; the worker writes results with mode 644 and creates a missing directory with mode 755, but it does not change an existing directory.
- `KEBNGEIN_DEPLOY_WORK`, a host-only directory for the lock and history.
- `KEBNGEIN_DEPLOY_STACK`, the staging Compose directory that holds `docker-compose.yml`, `deploy/release.sh` and `.env.docker`.
- `KEBNGEIN_JENKINS_BUILDS`, the host path of the `main` branch job's `builds` directory in the Jenkins home volume, for example `…/volumes/jenkins_jenkins-home/_data/jobs/KebNgein/branches/main/builds`.
- `KEBNGEIN_IMAGE_REPO` and `REGISTRY_AUTH_FILE` for pulling images. The deploy worker pulls over TLS only. For the loopback rehearsal registry, add it as an insecure registry in `~/.config/containers/registries.conf` first; the image worker's `--tls-verify=false` push does not cover pulls.

Create a Pipeline job from SCM on `main` with script path `deploy/ci/staging-deploy.Jenkinsfile`.

## Deploy to production from Jenkins

The `KebNgein-Deploy-Production` job deploys a `main` build to production through the same worker script, run as a separate `@production` instance with its own stack and request directories. It differs from the staging job in these ways:

- `MAIN_BUILD` is required, so the build you approve is the build that is deployed. To roll back, pick an older build.
- A person must start the job. A run started by another job, such as a branch `Jenkinsfile` with a `build` step, stops before the approval step and sends nothing.
- The `mashiro` administrator account approves each run; the Jenkinsfile names it as the only submitter. The approval step (ID `Production`) waits up to 30 minutes without holding an executor; rejecting it or letting it time out ends the run with nothing sent to the host. An approval is good for 15 minutes: if the production agent is not available by then, the run stops without sending a request, and the wait for the agent is capped at 90 minutes so an offline agent cannot hold the job.
- After approval, the deploy stage runs on a dedicated agent with label `kebngein-production`. The node has a Job Restrictions property so no other job can use it. For a Pipeline the plugin matches `<job full name>/<node step>`, so use the regular expression `^KebNgein-Deploy-Production(/.*)?$` with short-name matching off. Pipeline node requests carry no build causes, which is why the job checks who started it itself instead of using a "started by user" restriction. Only this agent mounts the production request directories, as writable `/run/kebngein-deploy/production/inbox` and read-only `/run/kebngein-deploy/production/results`. The `kebngein-ci` agent does not mount them.
- The production worker sets `KEBNGEIN_DEPLOY_REQUIRE_STAGED` to the staging worker's `deploy-history.log`. It rejects any build whose image staging has not deployed successfully, before pulling or touching the stack, and rejects everything if that file cannot be read. The check compares image digests, so a rebuild of an already staged commit with an identical digest is accepted.
- The result is reported as `deploy/production` on the deployed commit. Branch jobs can use the same status token, so a collaborator who can push a branch could post a `deploy/production` status too. Treat the status as a convenience; the production job's build history and the worker's `deploy-history.log` are the record of what was deployed.
- "Restart from Stage" is disabled, because restarting at the deploy stage would skip the approval. Start a new run instead.

To set it up, install the Job Restrictions plugin on the controller and add the node and agent container described above. Install this version of `deploy/ci/host-deploy-worker.sh` at `~/app/jenkins/host-deploy-worker.sh` first: earlier versions ignore `KEBNGEIN_DEPLOY_REQUIRE_STAGED`. Replace the file by renaming a new copy over it, not by writing into it, because a running worker is still reading the old one; then restart the staging worker. Set these values in `~/app/jenkins/deploy-production.env`, then run `systemctl --user enable --now kebngein-deploy-worker@production`:

- `KEBNGEIN_DEPLOY_NAME=production`, with production inbox, results and work directories that are separate from staging's.
- `KEBNGEIN_DEPLOY_STACK`, the production Compose directory.
- `KEBNGEIN_JENKINS_BUILDS`, `KEBNGEIN_IMAGE_REPO` and `REGISTRY_AUTH_FILE`, as for staging.
- `KEBNGEIN_DEPLOY_REQUIRE_STAGED`, the staging worker's `deploy-history.log`. A worker named `production` refuses to start without it.

Create a Pipeline job named `KebNgein-Deploy-Production` from SCM on `main` with script path `deploy/ci/production-deploy.Jenkinsfile`. The node restriction matches this exact name.

For the move from the old production host, follow [Production cutover](CUTOVER.md). Before the first production cutover, verify the existing host, Compose project name, MongoDB volume and encryption key, tunnel origin, cron, backup restore, and the rollback image. Keep production credentials and data separate from staging. Follow [production release checks](../docs/QUALITY.md) for Google OAuth, email and payment flows.
