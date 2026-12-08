#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/kebngein /var/lib/kebngein-backups/daily /var/lib/kebngein-backups/hourly /var/lock

umask 077
{
  printf 'BACKUP_MONGODB_URI=%q\n' "${BACKUP_MONGODB_URI:?BACKUP_MONGODB_URI must be set}"
  printf 'MONGO_DB_NAME=%q\n' "${MONGO_DB_NAME:-KebNgein}"
  printf 'RCLONE_REMOTE=%q\n' "${RCLONE_REMOTE-gdrive:kebngein-backups}"
  printf 'HOUR_RETENTION_DAYS=%q\n' "${HOUR_RETENTION_DAYS:-7}"
  printf 'DAILY_RETENTION_DAYS=%q\n' "${DAILY_RETENTION_DAYS:-30}"
  printf 'BACKUP_AGE_RECIPIENT=%q\n' "${BACKUP_AGE_RECIPIENT:-}"
  printf 'BACKUP_GPG_PASSPHRASE_FILE=%q\n' "${BACKUP_GPG_PASSPHRASE_FILE:-}"
  printf 'ALLOW_UNENCRYPTED_OFFSITE_BACKUP=%q\n' "${ALLOW_UNENCRYPTED_OFFSITE_BACKUP:-false}"
} > /etc/kebngein/backup.env
chmod 600 /etc/kebngein/backup.env

{
  printf 'CRON_SECRET=%q\n' "${CRON_SECRET:?CRON_SECRET must be set}"
  printf 'APP_INTERNAL_URL=%q\n' "${APP_INTERNAL_URL:-http://app:3000}"
} > /etc/kebngein/cron.env
chmod 600 /etc/kebngein/cron.env

cat > /etc/cron.d/kebngein <<'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
CRON_TZ=Asia/Bangkok

0 8 * * * root source /etc/kebngein/cron.env && curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_INTERNAL_URL/api/cron/run-due-cycles" >> /proc/1/fd/1 2>> /proc/1/fd/2
*/5 * * * * root source /etc/kebngein/cron.env && curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_INTERNAL_URL/api/cron/process-notifications" >> /proc/1/fd/1 2>> /proc/1/fd/2
0 0,3,6,9,12,15,18,21 * * * root /opt/kebngein/backup-mongo.sh >> /proc/1/fd/1 2>> /proc/1/fd/2
EOF
chmod 0644 /etc/cron.d/kebngein

echo "Scheduler cron jobs installed (TZ=Asia/Bangkok). Starting cron..."
exec cron -f
