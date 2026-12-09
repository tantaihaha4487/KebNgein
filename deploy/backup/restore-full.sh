#!/usr/bin/env bash
# Restore a KebNgein backup archive with oplog replay and fingerprint the restored data.
set -euo pipefail
umask 077

usage() {
  cat >&2 <<'EOF'
Usage:
  restore-full.sh --fingerprint <mongo-uri> [expected.json]
  restore-full.sh [--identity <age-identity-file>] [--expect <expected.json>]
                  <archive.gz | archive.gz.age> <target-mongo-uri>
  restore-full.sh --database-only --staging <empty-mongo-uri> [--identity <file>] [--expect <file>]
                  <archive.gz | archive.gz.age> <target-mongo-uri>

The default full mode restores every database in the archive, database users included, into a
MongoDB that holds no application databases yet: a disaster recovery onto a new replica set.

--database-only replaces only the KebNgein database on the target and keeps the target's users
and other databases. mongorestore cannot replay an oplog while including or excluding
namespaces, so this mode restores the whole archive into the empty staging MongoDB first,
replays the oplog there and checks the result. Only then does it drop KebNgein on the target and
copy KebNgein from staging. Give it a throwaway MongoDB as staging; it is left holding a copy.

Archives made with mongodump --oplog are replayed to the moment the dump finished. An archive
without an oplog is restored as it is, with a warning. The restored KebNgein database is then
fingerprinted (data-fingerprint.js); with --expect the restore fails unless it matches.
EOF
  exit 2
}

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
FINGERPRINT_SCRIPT="$SCRIPT_DIR/data-fingerprint.js"
DATABASE=KebNgein

fingerprint() {
  FINGERPRINT_DATABASE="$DATABASE" FINGERPRINT_EXPECTED="${2:-}" \
    mongosh "$1" --quiet --norc --file "$FINGERPRINT_SCRIPT"
}

# Application databases on a server, ignoring MongoDB's own.
app_databases() {
  mongosh "$1" --quiet --norc --eval '
    db.adminCommand({ listDatabases: 1, nameOnly: true }).databases
      .map((d) => d.name).filter((n) => !["admin", "config", "local"].includes(n)).join(" ")
  '
}

require_empty() {
  local existing
  existing="$(app_databases "$1")"
  if [[ -n "$existing" ]]; then
    echo "The $2 already has application databases ($existing). It must be an empty MongoDB." >&2
    exit 1
  fi
}

# Restore the whole archive into an empty server, replaying the oplog when the archive has one.
restore_all() {
  local uri="$1" replay=()
  if mongorestore --uri="$uri" --gzip --archive="$ARCHIVE" --dryRun -v 2>&1 |
    grep -q 'archive prelude `\.oplog`'; then
    replay=(--oplogReplay)
  else
    echo "WARNING: the archive has no oplog (not made with mongodump --oplog); restoring it as it is." >&2
  fi
  mongorestore --uri="$uri" --gzip --archive="$ARCHIVE" "${replay[@]}"
}

if [[ "${1:-}" == "--fingerprint" ]]; then
  [[ $# == 2 || $# == 3 ]] && [[ -n "$2" ]] || usage
  fingerprint "$2" "${3:-}"
  exit 0
fi

IDENTITY=""
DATABASE_ONLY=false
STAGING_URI=""
EXPECTED=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) [[ $# -ge 2 ]] || usage; IDENTITY="$2"; shift 2 ;;
    --database-only) DATABASE_ONLY=true; shift ;;
    --staging) [[ $# -ge 2 ]] || usage; STAGING_URI="$2"; shift 2 ;;
    --expect) [[ $# -ge 2 ]] || usage; EXPECTED="$2"; shift 2 ;;
    --) shift; break ;;
    -*) usage ;;
    *) break ;;
  esac
done
[[ $# == 2 ]] && [[ -n "$1" && -n "$2" ]] || usage
ARCHIVE="$1"
TARGET_URI="$2"
if [[ "$DATABASE_ONLY" == true && -z "$STAGING_URI" ]]; then
  echo "--database-only needs --staging <empty-mongo-uri>" >&2
  exit 2
fi
if [[ "$DATABASE_ONLY" != true && -n "$STAGING_URI" ]]; then
  echo "--staging is only used with --database-only" >&2
  exit 2
fi

if [[ -n "$EXPECTED" && ! -s "$EXPECTED" ]]; then
  echo "Expected fingerprint is missing or empty: $EXPECTED" >&2
  exit 1
fi
if [[ ! -f "$ARCHIVE" || ! -r "$ARCHIVE" ]]; then
  echo "Cannot read the archive: $ARCHIVE" >&2
  exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT

if [[ "$ARCHIVE" == *.age ]]; then
  if [[ -z "$IDENTITY" || ! -r "$IDENTITY" ]]; then
    echo "The archive is encrypted; pass the age identity file with --identity" >&2
    exit 1
  fi
  age -d -i "$IDENTITY" -o "$WORK/archive.gz" "$ARCHIVE"
  ARCHIVE="$WORK/archive.gz"
  echo "Decrypted the archive"
fi
gzip -t -- "$ARCHIVE"
echo "gzip integrity OK"

if [[ "$DATABASE_ONLY" != true ]]; then
  require_empty "$TARGET_URI" "target"
  restore_all "$TARGET_URI"
  echo "Restore finished"
  fingerprint "$TARGET_URI" "$EXPECTED"
  [[ -z "$EXPECTED" ]] || echo "The restored $DATABASE matches the expected fingerprint"
  exit 0
fi

# Database-only: everything up to the drop happens on staging, so a bad archive, a failed replay
# or a fingerprint mismatch stops here with the target untouched.
require_empty "$STAGING_URI" "staging MongoDB"
restore_all "$STAGING_URI"
fingerprint "$STAGING_URI" "$EXPECTED" > "$WORK/staging.json"
echo "Restored and checked on staging"
mongodump --quiet --uri="$STAGING_URI" --db="$DATABASE" --gzip --archive="$WORK/database.gz"
mongosh "$TARGET_URI" --quiet --norc --eval 'if (!db.hello().isWritablePrimary) quit(1)' || {
  echo "The target is not a writable primary; nothing was changed on it" >&2
  exit 1
}

# mongorestore --drop only drops collections that are in the archive, so a collection that
# exists only on the target would survive. Drop the whole database first instead.
echo "Dropping $DATABASE on the target (application databases there: $(app_databases "$TARGET_URI"))"
mongosh "$TARGET_URI" --quiet --norc --eval "
  if (!db.getSiblingDB('$DATABASE').dropDatabase().ok) quit(1);
"
mongorestore --quiet --uri="$TARGET_URI" --gzip --archive="$WORK/database.gz" --nsInclude="$DATABASE.*"
fingerprint "$TARGET_URI" "$WORK/staging.json"
echo "The target's $DATABASE matches the restore checked on staging"
