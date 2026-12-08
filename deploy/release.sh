#!/usr/bin/env bash
set -euo pipefail

image="${1:?Usage: release.sh <locally-pulled-repository@sha256:digest>}"
if [[ ! "$image" =~ ^[^[:space:]@]+@sha256:[a-f0-9]{64}$ ]]; then
    echo 'Supply the full tested image digest, without a mutable tag.' >&2
    exit 2
fi

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
env_file="${DEPLOY_ENV_FILE:-$root/.env.docker}"
export KEBNGEIN_APP_IMAGE="$image"
compose=(docker compose --env-file "$env_file" -f "$root/docker-compose.yml")

expected="$(docker image inspect --format '{{.Id}}' "$image")"
"${compose[@]}" up -d --no-deps --wait --wait-timeout 120 app

container="$("${compose[@]}" ps -q app)"
actual="$(docker inspect --format '{{.Image}}' "$container")"
if [[ "${actual#sha256:}" != "${expected#sha256:}" ]]; then
    echo "Started container does not match $image" >&2
    exit 1
fi

# Recreate the proxy so its app upstream resolves to the current container address.
"${compose[@]}" up -d --no-deps --force-recreate nginx
address="$("${compose[@]}" port nginx 8080)"
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 2 --max-time 5 \
    "http://$address/" >/dev/null
printf 'Serving %s\n' "$image"
