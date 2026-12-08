# Setting Up Google Drive Off-Site Backup with `rclone`

KebNgein's `deploy/backup/backup-mongo.sh` syncs verified `mongodump` archives to Google Drive under `gdrive:kebngein-backups/{daily,hourly}`.

## 1. Install `rclone` on Ubuntu/Debian

```bash
sudo apt update && sudo apt install -y rclone
```

## 2. Configure the `gdrive` Remote (Headless Server)

1. Run `sudo rclone config` as the user that runs cron (`root` if using `/etc/cron.d/kebngein`).
2. Choose `n` (New remote) -> name it **`gdrive`** -> choose **`drive`** (Google Drive).
3. **Important — Create your own Google OAuth Client ID (or Service Account):**
   - Using rclone's shared client ID often hits rate limits.
   - In Google Cloud Console -> APIs & Services -> Enable **Google Drive API**.
   - Under **OAuth consent screen**: if you set Publishing status to **Testing**, Google expires refresh tokens every **7 days** and backups will silently stop syncing! Set Publishing status to **In production** (for your own account) or use a **Google Workspace Service Account** shared with the backup folder.
4. Scope: choose `drive.file` (`3` — access only to files created by rclone, safest least-privilege scope!).
5. On a headless server without a browser, answer `n` to auto-config and run `rclone authorize "drive" ...` on your laptop, then paste the token back into the server.

## 3. Verify Connectivity

```bash
sudo rclone mkdir gdrive:kebngein-backups/daily
sudo rclone mkdir gdrive:kebngein-backups/hourly
sudo rclone lsd gdrive:kebngein-backups
```

## 4. Mandatory Encryption for Off-Site Backups (PDPA / Slip Privacy)

Because MongoDB archives contain student PII and GridFS member transfer slips, `deploy/backup/backup-mongo.sh` **requires** encryption before uploading whenever `RCLONE_REMOTE` is configured (fail-closed):

1. Generate an `age` keypair once on an admin workstation (keep `age-key.txt` **offline** in a password manager / vault — never upload the private key to the server or Google Drive):
   ```bash
   age-keygen -o age-key.txt
   # Public key prints as: age1...
   ```
2. Set the public key in `.env.docker` (or `/etc/kebngein/backup.env`):
   ```bash
   BACKUP_AGE_RECIPIENT="age1yourpublickeyhere..."
   ```
   *(Alternative: put a long random passphrase in a `chmod 600` file outside the repository and set `KEBNGEIN_BACKUP_GPG_PASSPHRASE_FILE` to its absolute host path. Compose mounts it read-only into the scheduler. Keep a copy of the passphrase offline, because recovery needs it.)*
3. Decrypting during recovery:
   ```bash
   age -d -i age-key.txt KebNgein-YYYYMMDD-HHMMSS.archive.gz.age > restore.archive.gz
   ```
   For GPG: `gpg --batch --passphrase-file backup-gpg.pass -d KebNgein-YYYYMMDD-HHMMSS.archive.gz.gpg > restore.archive.gz`

## 5. Retention and failed uploads

- The first backup run of each Bangkok day always writes a daily archive, even when nothing changed. Later runs that day dump only when the oplog shows new writes.
- Local retention (`HOUR_RETENTION_DAYS`, `DAILY_RETENTION_DAYS`) never deletes the archive a run just wrote, or an archive that has not reached the remote yet.
- When an upload fails, the run exits with an error and the file stays queued in `.pending-upload/` under the backup directory. Every later run retries the queue first, including runs that skip `mongodump`. Remote pruning runs only after a run's uploads succeed.
- If you remove `RCLONE_REMOTE`, delete the queue markers once you no longer need those files off-site. Otherwise retention keeps the queued files.
