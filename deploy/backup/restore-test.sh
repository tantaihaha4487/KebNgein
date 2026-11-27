#!/usr/bin/env bash
# Verifies a KebNgein backup archive by restoring into a scratch database (`KebNgein_restore_test`),
# checking document + GridFS counts, and dropping the scratch database afterwards.
set -euo pipefail

ARCHIVE_PATH="${1:?Usage: restore-test.sh <path-to-archive.gz> [mongo-uri]}"
RAW_MONGO_URI="${2:-${BACKUP_MONGODB_URI:-mongodb://127.0.0.1:27017/?replicaSet=rs0}}"
MONGO_URI="$(printf '%s' "$RAW_MONGO_URI" | sed -E 's|(mongodb(\+srv)?://[^/?]+)/[^?]*|\1/|')"
SCRATCH_DB="KebNgein_restore_test"

if [ ! -f "$ARCHIVE_PATH" ]; then
  echo "Archive not found: $ARCHIVE_PATH" >&2
  exit 1
fi

gzip -t "$ARCHIVE_PATH"
echo "gzip integrity OK: $ARCHIVE_PATH"

mongorestore \
  --uri="$MONGO_URI" \
  --gzip \
  --archive="$ARCHIVE_PATH" \
  --drop \
  --nsInclude="KebNgein.*" \
  --nsFrom="KebNgein.*" \
  --nsTo="${SCRATCH_DB}.*"

mongosh "$MONGO_URI" --quiet --eval "
  const testDb = db.getSiblingDB('${SCRATCH_DB}');
  const counts = {
    users: testDb.users.countDocuments(),
    cohorts: testDb.cohortgroups.countDocuments(),
    collections: testDb.collections.countDocuments(),
    payments: testDb.payments.countDocuments(),
    slips: testDb.slipsubmissions.countDocuments(),
    gridfsSlips: testDb.getCollection('slips.files').countDocuments()
  };
  printjson(counts);
  testDb.dropDatabase();
  print('Dropped scratch database ${SCRATCH_DB}.');
"
