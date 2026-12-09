#!/usr/bin/env bash
# Ask the host deploy worker to deploy a main build, then print its JSON result.
# Usage: request-deploy.sh <environment> <main-build-number|last>
# Set KEBNGEIN_DEPLOY_DEADLINE (Unix seconds) to send nothing after that time, for example when an
# approval has expired.
set -euo pipefail

# Print a result in the worker's format for requests that never reach it.
local_result() {
    node -e 'process.stdout.write(JSON.stringify({ status: process.argv[1], message: process.argv[2] }, null, 2) + "\n")' "$1" "$2"
}

environment="${1:-}"
build="${2:-}"
if [[ ! "$environment" =~ ^[a-z][a-z0-9-]*$ ]]; then
    local_result rejected "Invalid environment: $environment"
    exit 2
fi
if [[ ! "$build" =~ ^([1-9][0-9]{0,8}|last)$ ]]; then
    local_result rejected "Invalid build number '$build'. Use a main build number such as 12, or leave it empty."
    exit 2
fi

deadline="${KEBNGEIN_DEPLOY_DEADLINE:-}"
if [[ -n "$deadline" && ! "$deadline" =~ ^[1-9][0-9]{0,11}$ ]]; then
    local_result rejected "Invalid KEBNGEIN_DEPLOY_DEADLINE: $deadline"
    exit 2
fi

inbox="${KEBNGEIN_DEPLOY_INBOX:-/run/kebngein-deploy/$environment/inbox}"
results="${KEBNGEIN_DEPLOY_RESULTS:-/run/kebngein-deploy/$environment/results}"
temp="$(mktemp "$inbox/.request.$build.XXXXXXXX")"
request="${temp##*/.request.}"
# If Jenkins aborts or this script times out, withdraw a request the worker has not claimed,
# so it cannot deploy later with no build watching.
sleep_pid=''
cleanup() {
    rm -f -- "$temp" "$inbox/$request"
    if [[ -n "$sleep_pid" ]]; then kill "$sleep_pid" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 143' TERM INT HUP
# Check the deadline as late as possible, right before the request becomes visible to the worker.
if [[ -n "$deadline" ]] && (( $(date +%s) > deadline )); then
    local_result rejected "The approval expired before the request was sent. Start a new run."
    exit 1
fi
mv -T "$temp" "$inbox/$request"

# The request may wait up to 25 minutes behind another deploy, then takes up to about 20.
for ((attempt = 0; attempt < 600; attempt++)); do
    if [[ -f "$results/$request.result" ]]; then
        if [[ -f "$results/$request.log" ]]; then
            cat "$results/$request.log" >&2
        fi
        cat "$results/$request.result"
        status="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).status))' "$results/$request.result")"
        [[ "$status" == success ]] && exit 0
        exit 1
    fi
    # Sleep in the background so an abort runs the trap at once, not after the sleep, and the
    # request is withdrawn before the worker's next poll.
    sleep 5 &
    sleep_pid=$!
    wait "$sleep_pid" || true
    sleep_pid=''
done

echo "Timed out waiting for the $environment deploy of build $build" >&2
local_result error "Timed out after 50 minutes waiting for the deploy worker. Check kebngein-deploy-worker@$environment on the host."
exit 1
