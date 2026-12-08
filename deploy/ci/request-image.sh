#!/usr/bin/env bash
set -euo pipefail

revision="${1:?Usage: request-image.sh <git-commit>}"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit ID' >&2; exit 2; }

inbox="${KEBNGEIN_BUILD_INBOX:-/run/kebngein-build/inbox}"
results="${KEBNGEIN_BUILD_RESULTS:-/run/kebngein-build/results}"
temp="$(mktemp "$inbox/.request.$revision.XXXXXXXX")"
trap 'rm -f -- "$temp"' EXIT
request="${temp##*/.request.}"
mv -T "$temp" "$inbox/$request"

for ((attempt = 0; attempt < 360; attempt++)); do
    if [[ -f "$results/$request.result" ]]; then
        if [[ -f "$results/$request.log" ]]; then
            cat "$results/$request.log" >&2
        fi
        image="$(cat "$results/$request.result")"
        if [[ "$image" =~ ^[^[:space:]]+@sha256:[0-9a-f]{64}$ ]]; then
            printf '%s\n' "$image"
            exit 0
        fi
        echo "Image build failed for $revision" >&2
        exit 1
    fi
    sleep 5
done

echo "Timed out waiting for the image build for $revision" >&2
exit 1
