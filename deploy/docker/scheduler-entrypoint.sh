#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/kebngein /var/lib/kebngein-backups/daily /var/lib/kebngein-backups/hourly /var/lock

cat > /etc/kebngein/backup.env <<EOF
BACKUP_MONGODB_URI='${BACKUP_MONGODB_URI:?BACKUP_MONGODB_URI must be set}'
MONGO_DB_NAME='${MONGO_DB_NAME:-KebNgein}'
BACKUP_ROOT='/var/lib/kebngein-backups'
RCLONE_REMOTE='${RCLONE_REMOTE:-gdrive:kebngein-backups}'
HOUR_RETENTION_DAYS='${HOUR_RETENTION_DAYS:-7}'
DAILY_RETENTION_DAYS='${DAILY_RETENTION_DAYS:-30}'
BACKUP_AGE_RECIPIENT='${BACKUP_AGE_RECIPIENT:-}'
BACKUP_GPG_PASSPHRASE_FILE='${BACKUP_GPG_PASSPHRASE_FILE:-}'
ALLOW_UNENCRYPTED_OFFSITE_BACKUP='${ALLOW_UNENCRYPTED_OFFSITE_BACKUP:-false}'
EOF
chmod 600 /etc/kebngein/backup.env

cat > /etc/kebngein/cron.env <<EOF
CRON_SECRET='${CRON_SECRET:?CRON_SECRET must be set}'
APP_INTERNAL_URL='${APP_INTERNAL_URL:-http://app:3000}'
EOF
chmod 600 /etc/kebngein/cron.env

cat > /etc/cron.d/kebngein <<'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
CRON_TZ=Asia/Bangkok

0 1 * * * root source /etc/kebngein/cron.env && curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_INTERNAL_URL/api/cron/run-due-cycles" >> /proc/1/fd/1 2>> /proc/1/fd/2
*/5 * * * * root source /etc/kebngein/cron.env && curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_INTERNAL_URL/api/cron/process-notifications" >> /proc/1/fd/1 2>> /proc/1/fd/2
0 0,3,6,9,12,15,18,21 * * * root /opt/kebngein/backup-mongo.sh >> /proc/1/fd/1 2>> /proc/1/fd/2
EOF
chmod 0644 /etc/cron.d/kebngein

echo "Scheduler cron jobs installed (TZ=Asia/Bangkok). Starting cron..."
exec cron -f
