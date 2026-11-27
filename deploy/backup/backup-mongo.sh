#!/usr/bin/env bash
# Change-aware MongoDB Replica Set backup script for KebNgein.
# Runs at 00:00 and every 3 hours (`0 0,3,6,9,12,15,18,21 * * *` Asia/Bangkok).
# Skips `mongodump` cleanly when `local.oplog.rs` shows no writes in KebNgein since last dump.
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/etc/kebngein/backup.env}"
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
fi
CRON_ENV_FILE="${CRON_ENV_FILE:-/etc/kebngein/cron.env}"
if [ -f "$CRON_ENV_FILE" ]; then
  # shellcheck disable=SC1090
  source "$CRON_ENV_FILE"
fi

BACKUP_MONGODB_URI="${BACKUP_MONGODB_URI:?Set BACKUP_MONGODB_URI in /etc/kebngein/backup.env}"
MONGO_DB_NAME="${MONGO_DB_NAME:-KebNgein}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/lib/kebngein-backups}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:kebngein-backups}"
LOCK_FILE="${LOCK_FILE:-/var/lock/kebngein-backup.lock}"
STATE_FILE="${BACKUP_ROOT}/.last_oplog_ts"
HOUR_RETENTION_DAYS="${HOUR_RETENTION_DAYS:-7}"
DAILY_RETENTION_DAYS="${DAILY_RETENTION_DAYS:-30}"
ALLOW_UNENCRYPTED_OFFSITE_BACKUP="${ALLOW_UNENCRYPTED_OFFSITE_BACKUP:-false}"

LAST_BACKUP_ERROR="backup script exited unexpectedly"

notify_backup_failure() {
  local exit_code=$?
  if [ "$exit_code" -eq 0 ]; then
    return 0
  fi
  if [ -n "${APP_INTERNAL_URL:-}" ] && [ -n "${CRON_SECRET:-}" ] && command -v curl >/dev/null 2>&1; then
    local payload
    payload=$(printf '{"source":"backup-mongo","message":"%s (exit %d)"}' \
      "$(printf '%s' "$LAST_BACKUP_ERROR" | tr -d '\n\r"\\')" "$exit_code")
    curl -fsS --max-time 10 -X POST \
      -H "Authorization: Bearer ${CRON_SECRET}" \
      -H "Content-Type: application/json" \
      -d "$payload" \
      "${APP_INTERNAL_URL%/}/api/cron/security-alert" >/dev/null 2>&1 || true
  fi
}
trap notify_backup_failure EXIT

RCLONE_READY="false"
RCLONE_SKIP_REASON=""
if ! command -v rclone >/dev/null 2>&1; then
  RCLONE_SKIP_REASON="rclone not installed"
elif [ -z "$RCLONE_REMOTE" ]; then
  RCLONE_SKIP_REASON="RCLONE_REMOTE unset"
else
  case "$RCLONE_REMOTE" in
    *:*)
      REMOTE_NAME="${RCLONE_REMOTE%%:*}:"
      if rclone listremotes 2>/dev/null | grep -Fxq "$REMOTE_NAME"; then
        RCLONE_READY="true"
      else
        RCLONE_SKIP_REASON="rclone remote '${REMOTE_NAME}' is not configured yet (missing rclone.conf)"
      fi
      ;;
    *)
      RCLONE_READY="true"
      ;;
  esac
fi

if [ "$RCLONE_READY" = "true" ] && [ "$ALLOW_UNENCRYPTED_OFFSITE_BACKUP" != "true" ]; then
  if [ -z "${BACKUP_AGE_RECIPIENT:-}" ] && { [ -z "${BACKUP_GPG_PASSPHRASE_FILE:-}" ] || [ ! -f "${BACKUP_GPG_PASSPHRASE_FILE:-}" ]; }; then
    LAST_BACKUP_ERROR="Off-site RCLONE_REMOTE is set without BACKUP_AGE_RECIPIENT or BACKUP_GPG_PASSPHRASE_FILE (refusing unencrypted upload)"
    echo "[$(date -Is)] ERROR: ${LAST_BACKUP_ERROR}" >&2
    exit 1
  fi
fi

mkdir -p "${BACKUP_ROOT}/daily" "${BACKUP_ROOT}/hourly" "$(dirname "$LOCK_FILE")"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "[$(date -Is)] Backup already in progress; skipping."
  exit 0
fi

LAST_TS=""
if [ -f "$STATE_FILE" ]; then
  LAST_TS="$(tr -d '[:space:]' < "$STATE_FILE")"
fi

# Query MongoDB oplog for:
# 1. OLDEST oplog timestamp (to detect oplog rollover -> fail-safe full dump)
# 2. LATEST timestamp for inserts/updates/deletes in MONGO_DB_NAME (excluding ephemeral rate_limits)
OPLOG_INFO="$(mongosh "$BACKUP_MONGODB_URI" --quiet --eval "
  const localDb = db.getSiblingDB('local');
  const oplog = localDb.getCollection('oplog.rs');
  const oldestDoc = oplog.find({}, { ts: 1 }).sort({ \$natural: 1 }).limit(1).toArray()[0];
  const latestDoc = oplog.find({
    op: { \$in: ['i', 'u', 'd'] },
    ns: { \$regex: '^${MONGO_DB_NAME}\\\\.', \$ne: '${MONGO_DB_NAME}.rate_limits' }
  }, { ts: 1 }).sort({ \$natural: -1 }).limit(1).toArray()[0];
  const fmt = (ts) => ts ? (ts.t + ':' + ts.i) : 'NONE';
  print(fmt(oldestDoc?.ts) + '|' + fmt(latestDoc?.ts));
")"

OLDEST_TS="${OPLOG_INFO%%|*}"
LATEST_TS="${OPLOG_INFO##*|}"

compare_ts() {
  # Returns 0 if $1 == $2, 1 if $1 > $2, 2 if $1 < $2
  local a_sec="${1%%:*}" a_inc="${1##*:}"
  local b_sec="${2%%:*}" b_inc="${2##*:}"
  if [ "$a_sec" -lt "$b_sec" ]; then return 2; fi
  if [ "$a_sec" -gt "$b_sec" ]; then return 1; fi
  if [ "$a_inc" -lt "$b_inc" ]; then return 2; fi
  if [ "$a_inc" -gt "$b_inc" ]; then return 1; fi
  return 0
}

SHOULD_DUMP="false"
REASON=""

if [ -z "$LAST_TS" ]; then
  SHOULD_DUMP="true"
  REASON="initial backup (no watermark yet)"
elif [ "$OLDEST_TS" = "NONE" ]; then
  SHOULD_DUMP="true"
  REASON="oplog unavailable or empty (fail-safe full dump)"
else
  set +e
  compare_ts "$LAST_TS" "$OLDEST_TS"
  ROLL_CMP=$?
  set -e
  if [ "$ROLL_CMP" -eq 2 ]; then
    SHOULD_DUMP="true"
    REASON="oplog rolled over past watermark ($LAST_TS < $OLDEST_TS)"
  elif [ "$LATEST_TS" != "NONE" ] && [ "$LATEST_TS" != "$LAST_TS" ]; then
    set +e
    compare_ts "$LATEST_TS" "$LAST_TS"
    NEW_CMP=$?
    set -e
    if [ "$NEW_CMP" -eq 1 ]; then
      SHOULD_DUMP="true"
      REASON="changes detected ($LAST_TS -> $LATEST_TS)"
    fi
  fi
fi

if [ "$SHOULD_DUMP" != "true" ]; then
  echo "[$(date -Is)] No changes in ${MONGO_DB_NAME} since ${LAST_TS:-none}; skipping mongodump."
  exit 0
fi

echo "[$(date -Is)] Starting backup: ${REASON}"

NOW_HOUR="$(TZ=Asia/Bangkok date +%H)"
STAMP="$(TZ=Asia/Bangkok date +%Y%m%d-%H%M%S)"
if [ "$NOW_HOUR" = "00" ]; then
  BUCKET="daily"
else
  BUCKET="hourly"
fi

TARGET_DIR="${BACKUP_ROOT}/${BUCKET}"
TMP_ARCHIVE="${TARGET_DIR}/.tmp-${MONGO_DB_NAME}-${STAMP}.archive.gz"
FINAL_ARCHIVE="${TARGET_DIR}/${MONGO_DB_NAME}-${STAMP}.archive.gz"

cleanup_tmp() {
  rm -f "$TMP_ARCHIVE" "${FINAL_ARCHIVE}.age.tmp" "${FINAL_ARCHIVE}.gpg.tmp"
}
on_exit() {
  cleanup_tmp
  notify_backup_failure
}
trap on_exit EXIT

LAST_BACKUP_ERROR="mongodump failed"
# Strip any database path (e.g. `/admin`) from the URI because `--oplog`
# requires a full-instance dump without a target database in URI or `--db`.
DUMP_URI="$(printf '%s' "$BACKUP_MONGODB_URI" | sed -E 's|(mongodb(\+srv)?://[^/?]+)/[^?]*|\1/|')"
mongodump \
  --uri="$DUMP_URI" \
  --oplog \
  --archive="$TMP_ARCHIVE" \
  --gzip

if [ ! -s "$TMP_ARCHIVE" ]; then
  echo "[$(date -Is)] ERROR: Dump archive is empty!" >&2
  exit 1
fi

LAST_BACKUP_ERROR="gzip integrity check failed"
gzip -t "$TMP_ARCHIVE"
mv "$TMP_ARCHIVE" "$FINAL_ARCHIVE"

# Advance watermark ONLY after mongodump + gzip -t + atomic mv succeed
if [ "$LATEST_TS" != "NONE" ]; then
  printf '%s\n' "$LATEST_TS" > "${STATE_FILE}.tmp"
  mv "${STATE_FILE}.tmp" "$STATE_FILE"
fi

echo "[$(date -Is)] Verified local archive: ${FINAL_ARCHIVE}"

# Optional pre-upload encryption for Google Drive PDPA/slip privacy
UPLOAD_FILE="$FINAL_ARCHIVE"
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  LAST_BACKUP_ERROR="age backup encryption failed"
  age -r "$BACKUP_AGE_RECIPIENT" -o "${FINAL_ARCHIVE}.age.tmp" "$FINAL_ARCHIVE"
  mv "${FINAL_ARCHIVE}.age.tmp" "${FINAL_ARCHIVE}.age"
  UPLOAD_FILE="${FINAL_ARCHIVE}.age"
elif [ -n "${BACKUP_GPG_PASSPHRASE_FILE:-}" ] && [ -f "${BACKUP_GPG_PASSPHRASE_FILE}" ]; then
  LAST_BACKUP_ERROR="gpg backup encryption failed"
  gpg --batch --yes --symmetric --cipher-algo AES256 \
    --passphrase-file "$BACKUP_GPG_PASSPHRASE_FILE" \
    -o "${FINAL_ARCHIVE}.gpg.tmp" "$FINAL_ARCHIVE"
  mv "${FINAL_ARCHIVE}.gpg.tmp" "${FINAL_ARCHIVE}.gpg"
  UPLOAD_FILE="${FINAL_ARCHIVE}.gpg"
fi

if [ "$RCLONE_READY" = "true" ]; then
  LAST_BACKUP_ERROR="rclone upload to ${RCLONE_REMOTE} failed"
  rclone copy "$UPLOAD_FILE" "${RCLONE_REMOTE}/${BUCKET}/" --retries 3 --low-level-retries 5
  echo "[$(date -Is)] Synced to ${RCLONE_REMOTE}/${BUCKET}/"

  # Prune remote files matching local retention
  rclone delete "${RCLONE_REMOTE}/hourly" --min-age "${HOUR_RETENTION_DAYS}d" || true
  rclone delete "${RCLONE_REMOTE}/daily" --min-age "${DAILY_RETENTION_DAYS}d" || true
else
  echo "[$(date -Is)] WARNING: ${RCLONE_SKIP_REASON}; kept local backup only." >&2
fi

# Prune local expired backups
find "${BACKUP_ROOT}/hourly" -maxdepth 1 -type f -name "${MONGO_DB_NAME}-*.archive.gz*" -mtime +"$HOUR_RETENTION_DAYS" -delete
find "${BACKUP_ROOT}/daily" -maxdepth 1 -type f -name "${MONGO_DB_NAME}-*.archive.gz*" -mtime +"$DAILY_RETENTION_DAYS" -delete

echo "[$(date -Is)] Backup finished cleanly."
