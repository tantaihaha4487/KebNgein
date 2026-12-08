#!/usr/bin/env bash
set -euo pipefail

ARCHIVE_PATH="${1:?Usage: restore-test.sh <path-to-archive.gz> <isolated-restore-mongo-uri>}"
MONGO_URI="${2:?Set an isolated restore MongoDB URI with restore permissions}"
SCRATCH_DB="KebNgein_restore_test_$(date -u +%Y%m%d%H%M%S)_${BASHPID}_${RANDOM}"

gzip -t "$ARCHIVE_PATH"
echo "gzip integrity OK: $ARCHIVE_PATH"

cleanup() {
  mongosh "$MONGO_URI" --quiet --eval "db.getSiblingDB('$SCRATCH_DB').dropDatabase()" >/dev/null
}
trap cleanup EXIT

mongorestore \
  --uri="$MONGO_URI" \
  --gzip \
  --archive="$ARCHIVE_PATH" \
  --nsInclude='KebNgein.*' \
  --nsFrom='KebNgein.*' \
  --nsTo="$SCRATCH_DB.*"

mongosh "$MONGO_URI" --quiet --eval "
  const restored = db.getSiblingDB('$SCRATCH_DB');
  const counts = {
    users: restored.users.countDocuments(),
    cohorts: restored.cohortgroups.countDocuments(),
    collections: restored.collections.countDocuments(),
    payments: restored.payments.countDocuments(),
    slips: restored.slipsubmissions.countDocuments(),
    gridfsSlips: restored.getCollection('slips.files').countDocuments(),
    gridfsSlipChunks: restored.getCollection('slips.chunks').countDocuments()
  };
  const missingChunks = restored.getCollection('slips.files').aggregate([
    { \$lookup: { from: 'slips.chunks', localField: '_id', foreignField: 'files_id', as: 'parts' } },
    { \$match: { \$expr: { \$ne: [{ \$size: '\$parts' }, { \$ceil: { \$divide: ['\$length', '\$chunkSize'] } }] } } },
    { \$limit: 1 }
  ]).hasNext();
  if (missingChunks) throw Error('A restored GridFS slip has an incomplete chunk set');
  print(JSON.stringify(counts));
"
echo "Verified restored data and GridFS counts."
