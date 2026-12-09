#!/usr/bin/env bash
# Move another installation's KebNgein data onto this stack and switch the stack to its real
# environment file. Run it on the host from the stack directory. See deploy/CUTOVER.md.
set -Eeuo pipefail
umask 077

usage() {
  cat >&2 <<'EOF'
Usage: deploy/cutover.sh [--identity <age-identity>] [--expect <fingerprint.json>]
                         [--cutover-env <file>] [--yes] <archive.gz | archive.gz.age>

The archive is the final dump of the installation being replaced. --expect is the fingerprint
taken there after writes stopped (deploy/backup/data-fingerprint.js); without it the restore is
only checked against itself. --cutover-env defaults to .env.docker.cutover next to .env.docker.
EOF
  exit 2
}

IDENTITY=""
EXPECTED=""
CUTOVER_ENV=""
ASSUME_YES=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) [[ $# -ge 2 ]] || usage; IDENTITY="$(realpath -- "$2")"; shift 2 ;;
    --expect) [[ $# -ge 2 ]] || usage; EXPECTED="$(realpath -- "$2")"; shift 2 ;;
    --cutover-env) [[ $# -ge 2 ]] || usage; CUTOVER_ENV="$(realpath -- "$2")"; shift 2 ;;
    --yes) ASSUME_YES=true; shift ;;
    -*) usage ;;
    *) break ;;
  esac
done
[[ $# == 1 && -n "$1" ]] || usage
ARCHIVE="$(realpath -- "$1")"

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
live_env="$root/.env.docker"
CUTOVER_ENV="${CUTOVER_ENV:-$root/.env.docker.cutover}"
compose=(docker compose --env-file "$live_env" -f "$root/docker-compose.yml")

step=""
fail() {
  echo "ERROR: $*" >&2
  if [[ -n "$step" ]]; then on_error; fi
  exit 1
}
# Read one value without sourcing the file, so nothing in it is executed.
env_value() { grep -m1 "^$1=" "$2" | cut -d= -f2- || true; }

# --- Preflight: nothing below changes the stack. ---
for file in "$live_env" "$CUTOVER_ENV" "$ARCHIVE"; do
  [[ -f "$file" && -r "$file" ]] || fail "cannot read $file"
done
if [[ "$ARCHIVE" == *.age ]]; then
  [[ -n "$IDENTITY" && -r "$IDENTITY" ]] || fail "the archive is encrypted; pass --identity"
fi
[[ -z "$EXPECTED" || -s "$EXPECTED" ]] || fail "cannot read $EXPECTED"

for key in AUTH_SECRET AUTH_URL APP_URL AUTH_GOOGLE_CLIENT_ID AUTH_GOOGLE_CLIENT_SECRET \
  CRON_SECRET SLIP_API_ENCRYPTION_KEY; do
  [[ -n "$(env_value "$key" "$CUTOVER_ENV")" ]] || fail "$key is empty in $CUTOVER_ENV"
done
# The data is restored into this stack's MongoDB, whose users were created from the live file.
for key in COMPOSE_PROJECT_NAME MONGO_ROOT_USER MONGO_ROOT_PASS KEBNGEIN_APP_DB_USER \
  KEBNGEIN_APP_DB_PASS KEBNGEIN_BACKUP_DB_USER KEBNGEIN_BACKUP_DB_PASS; do
  [[ "$(env_value "$key" "$live_env")" == "$(env_value "$key" "$CUTOVER_ENV")" ]] ||
    fail "$key differs between $live_env and $CUTOVER_ENV; keep this stack's value"
done
app_url="$(env_value APP_URL "$CUTOVER_ENV")"
[[ "$app_url" == https://* ]] || echo "WARNING: APP_URL in $CUTOVER_ENV is not https: $app_url" >&2
[[ -z "$(env_value CLOUDFLARE_TUNNEL_TOKEN "$CUTOVER_ENV")" ]] ||
  echo "WARNING: CLOUDFLARE_TUNNEL_TOKEN is set; this script does not start the tunnel profile" >&2

project="$(env_value COMPOSE_PROJECT_NAME "$live_env")"
[[ -n "$project" ]] || fail "set COMPOSE_PROJECT_NAME in $live_env"
image="$(env_value KEBNGEIN_APP_IMAGE "$live_env")"
[[ "$image" =~ ^[^[:space:]@]+@sha256:[a-f0-9]{64}$ ]] ||
  fail "KEBNGEIN_APP_IMAGE in $live_env is not a digest; deploy a tested build first"
network="${project}_kebngein_net"
docker network inspect "$network" >/dev/null 2>&1 || fail "network $network not found; is the stack up?"
[[ -n "$("${compose[@]}" ps -q mongo)" ]] || fail "the mongo service is not running"
scheduler="$("${compose[@]}" ps -a -q scheduler)"
[[ -n "$scheduler" ]] || fail "no scheduler container; it provides mongorestore and age"
tools_image="$(docker inspect --format '{{.Image}}' "$scheduler")"

backup_dir="$(env_value KEBNGEIN_BACKUP_DIR "$live_env")"
backup_dir="${backup_dir:-$root/backups}"
stamp="$(date +%Y%m%d-%H%M%S)"
safety="$backup_dir/pre-cutover/$project-$stamp.archive.gz"
staging="$project-cutover-staging"

new_env="$(mktemp "$root/.env.docker.next.XXXXXX")"
trap 'rm -f -- "$new_env"; docker rm -f "$staging" >/dev/null 2>&1 || true' EXIT
# The cutover file with the image this stack is running now.
grep -v '^KEBNGEIN_APP_IMAGE=' "$CUTOVER_ENV" > "$new_env"
printf 'KEBNGEIN_APP_IMAGE=%s\n' "$image" >> "$new_env"
KEBNGEIN_APP_IMAGE="$image" docker compose --env-file "$new_env" -f "$root/docker-compose.yml" \
  config -q || fail "docker compose rejects $CUTOVER_ENV"

cat <<EOF
Cutover plan for $project
  archive:      $ARCHIVE
  expected:     ${EXPECTED:-none, the restore is checked against itself}
  env file:     $CUTOVER_ENV, with KEBNGEIN_APP_IMAGE=$image
  site:         $app_url
  safety dump:  $safety
It stops app and scheduler, replaces the KebNgein database, swaps .env.docker and starts the stack.
EOF
if [[ "$ASSUME_YES" != true ]]; then
  read -r -p "Type CUTOVER to continue: " answer
  [[ "$answer" == CUTOVER ]] || fail "cancelled; nothing was changed"
fi

step="start"
on_error() {
  echo "ERROR: the cutover stopped during: $step" >&2
  echo "The data that was here before is in $safety." >&2
  echo "See 'If the cutover fails' in deploy/CUTOVER.md." >&2
}
trap on_error ERR

root_user="$(env_value MONGO_ROOT_USER "$live_env")"
root_pass="$(env_value MONGO_ROOT_PASS "$live_env")"
export CUTOVER_ROOT_USER="$root_user" CUTOVER_ROOT_PASS="$root_pass"

step="safety dump of the current data"
mkdir -p "$(dirname "$safety")"
"${compose[@]}" exec -T -e CUTOVER_ROOT_USER -e CUTOVER_ROOT_PASS mongo sh -c \
  'mongodump --quiet --uri="mongodb://$CUTOVER_ROOT_USER:$CUTOVER_ROOT_PASS@127.0.0.1:27017/?authSource=admin&directConnection=true" --oplog --gzip --archive' \
  > "$safety"
gzip -t "$safety"
echo "Saved the current data to $safety"

step="stopping app and scheduler"
"${compose[@]}" stop app scheduler

step="starting the staging MongoDB"
docker rm -f "$staging" >/dev/null 2>&1 || true
docker run -d --name "$staging" --network "$network" --memory 1g docker.io/library/mongo:7.0 \
  mongod --replSet rs0 --bind_ip_all --wiredTigerCacheSizeGB 0.25 >/dev/null
for _ in $(seq 60); do
  docker exec "$staging" mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$staging" mongosh --quiet --eval \
  "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '$staging:27017' }] })" >/dev/null
for _ in $(seq 60); do
  docker exec "$staging" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -q true && break
  sleep 1
done

step="restoring the archive"
mounts=(-v "$root/deploy/backup:/restore:ro" -v "$(dirname "$ARCHIVE"):/input:ro")
args=(--database-only --staging "mongodb://$staging:27017/?replicaSet=rs0")
if [[ -n "$IDENTITY" ]]; then mounts+=(-v "$IDENTITY:/keys/identity:ro"); args+=(--identity /keys/identity); fi
if [[ -n "$EXPECTED" ]]; then mounts+=(-v "$EXPECTED:/keys/expected.json:ro"); args+=(--expect /keys/expected.json); fi
docker run --rm --network "$network" "${mounts[@]}" -e CUTOVER_ROOT_USER -e CUTOVER_ROOT_PASS \
  --entrypoint bash "$tools_image" -c \
  '/restore/restore-full.sh "$@" "mongodb://$CUTOVER_ROOT_USER:$CUTOVER_ROOT_PASS@mongo:27017/admin?replicaSet=rs0&authSource=admin"' \
  restore "${args[@]}" "/input/$(basename "$ARCHIVE")" | grep -v '^{'

step="swapping .env.docker"
cp -p "$live_env" "$live_env.pre-cutover-$stamp"
chmod 600 "$new_env"
mv -f -- "$new_env" "$live_env"
echo "Swapped .env.docker; the previous one is .env.docker.pre-cutover-$stamp"

step="starting the stack with the new environment"
"${compose[@]}" up -d --wait --wait-timeout 180 app scheduler nginx
address="$("${compose[@]}" port nginx 8080)"
curl --fail --silent --show-error --retry 8 --retry-connrefused --retry-delay 2 --max-time 5 \
  "http://$address/" >/dev/null
callback="$(curl --fail --silent --max-time 5 "http://$address/api/auth/providers")"
[[ "$callback" == *"\"callbackUrl\":\"$app_url/"* ]] ||
  fail "the app does not report $app_url as its callback URL"

trap - ERR
cat <<EOF
Cutover finished: $project serves the restored data at $app_url with $image.
Next, in deploy/CUTOVER.md: sign in, check a payment and an email, and run a backup.
EOF
