#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: restore-test.sh --capture <source-mongo-uri> > expected.json" >&2
  echo "       restore-test.sh <archive.gz> <isolated-restore-mongo-uri> <expected.json>" >&2
  exit 2
}

MANIFEST_SCRIPT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/restore-manifest.js"

if [[ "${1:-}" == "--capture" ]]; then
  [[ $# == 2 ]] && [[ -n "$2" ]] || usage
  RESTORE_DATABASE=KebNgein RESTORE_EXPECTED_MANIFEST= \
    mongosh "$2" --quiet --norc --file "$MANIFEST_SCRIPT"
  exit 0
fi

[[ $# == 3 ]] && [[ -n "$2" ]] || usage
ARCHIVE_PATH="$1"
MONGO_URI="$2"
EXPECTED_MANIFEST="$3"
SCRATCH_DB="KebNgein_restore_test_$(date -u +%Y%m%d%H%M%S)_${BASHPID}_${RANDOM}"

if [[ ! -f "$EXPECTED_MANIFEST" || ! -s "$EXPECTED_MANIFEST" || ! -r "$EXPECTED_MANIFEST" ]]; then
  echo "Expected restore manifest is missing, empty or unreadable: $EXPECTED_MANIFEST" >&2
  exit 1
fi
gzip -t -- "$ARCHIVE_PATH"
echo "gzip integrity OK: $ARCHIVE_PATH"

cleanup() {
  local result=$?
  trap - EXIT
  if ! mongosh "$MONGO_URI" --quiet --norc --eval "db.getSiblingDB('$SCRATCH_DB').dropDatabase()" >/dev/null; then
    echo "Could not drop scratch database $SCRATCH_DB" >&2
    if [[ "$result" == 0 ]]; then result=1; fi
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

mongorestore \
  --uri="$MONGO_URI" \
  --gzip \
  --archive="$ARCHIVE_PATH" \
  --nsInclude='KebNgein.*' \
  --nsFrom='KebNgein.*' \
  --nsTo="$SCRATCH_DB.*"

RESTORE_DATABASE="$SCRATCH_DB" RESTORE_EXPECTED_MANIFEST="$EXPECTED_MANIFEST" \
  mongosh "$MONGO_URI" --quiet --norc --file "$MANIFEST_SCRIPT"
echo "Verified restored document counts and slips/receipts GridFS integrity against the manifest."
