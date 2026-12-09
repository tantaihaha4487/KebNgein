#!/usr/bin/env bash
# Ask the host deploy worker to deploy a main build, then print its JSON result.
# Usage: request-deploy.sh <environment> <main-build-number|last>
set -euo pipefail

environment="${1:?Usage: request-deploy.sh <environment> <main-build-number|last>}"
build="${2:?Usage: request-deploy.sh <environment> <main-build-number|last>}"
[[ "$environment" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "Invalid environment: $environment" >&2; exit 2; }
[[ "$build" =~ ^([1-9][0-9]{0,8}|last)$ ]] || { echo "Invalid build number: $build" >&2; exit 2; }

inbox="${KEBNGEIN_DEPLOY_INBOX:-/run/kebngein-deploy/$environment/inbox}"
results="${KEBNGEIN_DEPLOY_RESULTS:-/run/kebngein-deploy/$environment/results}"
temp="$(mktemp "$inbox/.request.$build.XXXXXXXX")"
trap 'rm -f -- "$temp"' EXIT
request="${temp##*/.request.}"
mv -T "$temp" "$inbox/$request"

# A deploy pulls the image and waits for health checks, and may roll back, so allow 25 minutes.
for ((attempt = 0; attempt < 300; attempt++)); do
    if [[ -f "$results/$request.result" ]]; then
        if [[ -f "$results/$request.log" ]]; then
            cat "$results/$request.log" >&2
        fi
        cat "$results/$request.result"
        status="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).status))' "$results/$request.result")"
        [[ "$status" == success ]] && exit 0
        exit 1
    fi
    sleep 5
done

echo "Timed out waiting for the $environment deploy of build $build" >&2
exit 1
