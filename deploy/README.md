# KebNgein Self-Hosted Production Deployment Guide

Architecture: **Cloudflare Tunnel (`cloudflared`) → Nginx (`8080`) → Next.js (`3000`) → MongoDB Replica Set `rs0` (`27017`)**

## Option A: Docker Compose (Recommended)

Runs the full stack (`mongo` Replica Set `rs0`, `mongo-init`, `app`, `nginx`, `scheduler` for Cron + Google Drive backups, and optional `cloudflared` tunnel) in isolated containers.

1. Prepare environment file:
   ```bash
   cp .env.docker.example .env.docker
   # Fill in strong MongoDB passwords, AUTH_SECRET, Google OAuth credentials, CRON_SECRET, and CLOUDFLARE_TUNNEL_TOKEN.
   ```
2. *(Optional)* Configure Google Drive off-site backups via `rclone` (see [`deploy/backup/rclone-gdrive.md`](./backup/rclone-gdrive.md)) and place `rclone.conf` inside `./deploy/docker/rclone/rclone.conf` (gitignored).
3. Start the stack:
   ```bash
   # With Cloudflare Tunnel enabled (point Cloudflare Tunnel ingress to http://nginx:8080):
   docker compose --env-file .env.docker --profile tunnel up -d --build

   # Or local/reverse-proxy testing without cloudflared (listens on 127.0.0.1:18080 by default, or NGINX_HOST_PORT):
   docker compose --env-file .env.docker up -d --build
   ```
4. Verify containers & trigger a manual change-aware backup test:
   ```bash
   docker compose --env-file .env.docker ps
   docker compose --env-file .env.docker exec scheduler /opt/kebngein/backup-mongo.sh
   ```
5. Test restoring an archive safely into a scratch DB:
   ```bash
   docker compose --env-file .env.docker exec scheduler /opt/kebngein/restore-test.sh /var/lib/kebngein-backups/hourly/<archive>.archive.gz
   ```
   *(Archives created by `backup-mongo.sh` use `--oplog` full-instance dumps and live in `./backups/{hourly,daily}/` on the host; when restoring into a Cloud/Atlas cluster, pass `--nsInclude="KebNgein.*"` to `mongorestore` so `admin` and `kebngein_ratelimit` are skipped.)*

---

## Option B: Bare-Metal Linux Setup

### 1. MongoDB Single-Node Replica Set (`rs0`)

1. Copy [`deploy/mongo/mongod.prod.conf.example`](./mongo/mongod.prod.conf.example) to `/etc/mongod.conf` (first generate `/etc/mongodb/rs0.key` via [`deploy/mongo/init-replica-set.sh`](./mongo/init-replica-set.sh)).
2. Start/restart `mongod`, run `init-replica-set.sh` with `MONGO_ROOT_PASS`, `KEBNGEIN_APP_DB_PASS`, and `KEBNGEIN_BACKUP_DB_PASS`.
3. Verify replica set status:
   ```bash
   mongosh "mongodb://127.0.0.1:27017/admin" --eval "rs.status().ok"
   ```
4. Set `.env` on the server:
   ```env
   MONGODB_URI=mongodb://kebngein_app:<PASS>@127.0.0.1:27017/KebNgein?replicaSet=rs0&authSource=admin
   RATE_LIMIT_DB_NAME=kebngein_ratelimit
   AUTH_TRUST_HOST=true
   AUTH_URL=https://your-domain.example
   APP_URL=https://your-domain.example
   ```
   *(Ensure `ALLOW_MOCK_AUTH` is NEVER set in production.)*

## 2. Nginx + Cloudflare Tunnel

1. Create `/etc/nginx/snippets/kebngein-proxy-headers.conf` and copy [`deploy/nginx/kebngein.conf.example`](./nginx/kebngein.conf.example) into `/etc/nginx/sites-available/kebngein` (symlink to `sites-enabled`).
2. Nginx binds to `127.0.0.1:8080` and keys IP rate limits on `$http_cf_connecting_ip` so users sharing a university Wi-Fi NAT aren't conflated with `127.0.0.1` from `cloudflared`.
3. Point your Cloudflare Tunnel ingress rule to `http://127.0.0.1:8080`.
4. Reload Nginx (`sudo nginx -t && sudo systemctl reload nginx`).

## 3. Cron & Automated Google Drive Backup

1. Configure `rclone` using [`deploy/backup/rclone-gdrive.md`](./backup/rclone-gdrive.md).
2. Create `/etc/kebngein/backup.env` (`chmod 600`):
   ```env
   BACKUP_MONGODB_URI=mongodb://kebngein_backup:<PASS>@127.0.0.1:27017/admin?replicaSet=rs0&authSource=admin
   MONGO_DB_NAME=KebNgein
   BACKUP_ROOT=/var/lib/kebngein-backups
   RCLONE_REMOTE=gdrive:kebngein-backups
   ```
3. Create `/etc/kebngein/cron.env` (`chmod 600`) with `CRON_SECRET=<your-secret>`.
4. Install [`deploy/cron/kebngein-cron.example`](./cron/kebngein-cron.example) into `/etc/cron.d/kebngein`.
5. Test backup + restore:
   ```bash
   sudo /opt/kebngein/deploy/backup/backup-mongo.sh
   sudo /opt/kebngein/deploy/backup/restore-test.sh /var/lib/kebngein-backups/hourly/<archive>.archive.gz
   ```

---

## Google OAuth Ownership & Graduation Handover

Do **not** tie the Google Cloud OAuth project or `rclone` Google Drive backup exclusively to a single graduating student's `@ubu.ac.th` account. If the university suspends or deletes alumni Google Workspace accounts, the OAuth client and backup sync can stop working with no one able to manage them.

### Recommended OAuth Setup

1. **Option 1 — Shared Club/Department Gmail (Recommended):**
   - Create the Google Cloud project under a shared club/department Gmail account (which can also host the `rclone` Google Drive backup folder).
   - Set OAuth consent screen to **External → Publish** (the app only requests basic `email`, `profile`, and `openid` scopes, so publishing does not require sensitive-scope verification).
   - Domain restriction (`@ubu.ac.th` only) is enforced by KebNgein's own backend in [`src/auth.ts`](../src/auth.ts) (`hd: UBU_EMAIL_DOMAIN` and `validateUbuGoogleSignIn()`), so an External OAuth client still blocks non-UBU accounts.
2. **Option 2 — University Workspace Internal Project:**
   - If you prefer an **Internal** OAuth app under `@ubu.ac.th`, add your **advisor and multiple junior maintainers as IAM `Owner`s** on the Google Cloud project from day one.

### Migrating OAuth Credentials Later

Changing `AUTH_GOOGLE_CLIENT_ID` and `AUTH_GOOGLE_CLIENT_SECRET` to a new Google Cloud project **will not break existing user accounts**: [`src/auth.ts`](../src/auth.ts) matches users by Google's `sub` (`googleId`) and verified `email`, both of which remain identical across OAuth clients. Update the two env vars and restart the `app` container.

### Graduation Handover Checklist

- Appoint incoming junior maintainers as Super Admins (in `/admin/system/admins` or `ADMIN_EMAILS`) and remove graduated env admins.
- Transfer ownership/credentials of the shared Google Cloud OAuth project and the `rclone` Google Drive backup destination (see [`deploy/backup/rclone-gdrive.md`](./backup/rclone-gdrive.md)).
- Verify `AUTH_SECRET`, `CRON_SECRET`, and `/etc/kebngein/backup.env` are documented securely for the next maintainers.

---

## Branch & Promotion Workflow (`feat/*` → `main` → `production`)

- **`feat/*`**: Feature and hardening branches created from `main`. Every PR targets `main` and must pass `bun run check`.
- **`main`**: Integration and QA testing branch. Holds application code without server-specific Docker/Nginx/backup deployment config.
- **`production`**: Server deployment branch (1-way promotion from `main`). Carries `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.docker.example`, `deploy/**`, and `output: "standalone"` in `next.config.ts`. Promote tested changes via `git checkout production && git merge main` — never commit app features directly on `production`.
