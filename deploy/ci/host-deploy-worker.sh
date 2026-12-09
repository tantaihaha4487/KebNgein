#!/usr/bin/env bash
# Deploy a published main build to one environment when Jenkins asks.
# Jenkins sends only a build number. This worker reads the build's result, branch, commit and
# image reference from the controller's own storage, so the agent cannot choose the image.
set -euo pipefail

name="${KEBNGEIN_DEPLOY_NAME:?Set the environment name, for example staging}"
inbox="${KEBNGEIN_DEPLOY_INBOX:?Set the writable Jenkins request directory}"
results="${KEBNGEIN_DEPLOY_RESULTS:?Set the read-only Jenkins results directory}"
work="${KEBNGEIN_DEPLOY_WORK:?Set a host-only working directory}"
stack="${KEBNGEIN_DEPLOY_STACK:?Set the Compose stack directory}"
builds="${KEBNGEIN_JENKINS_BUILDS:?Set the Jenkins builds directory of the main branch job}"
repository="${KEBNGEIN_IMAGE_REPO:?Set the app image repository}"
# Optional: another environment's deploy-history.log. When set, only images that environment
# deployed successfully are accepted, so production runs only what staging has already served.
staged_log="${KEBNGEIN_DEPLOY_REQUIRE_STAGED:-}"
env_file="$stack/.env.docker"

[[ "$name" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "Invalid environment name: $name" >&2; exit 2; }
# Production must never skip the staging check because its environment file left the setting out.
if [[ "$name" == production && -z "$staged_log" ]]; then
    echo "Set KEBNGEIN_DEPLOY_REQUIRE_STAGED to the staging deploy-history.log for production" >&2
    exit 2
fi
for path in "$stack/deploy/release.sh" "$env_file" "$builds"; do
    [[ -e "$path" ]] || { echo "Missing $path" >&2; exit 2; }
done

umask 027
mkdir -p "$inbox" "$work"
# Results must stay traversable for an agent mapped to another host user.
[[ -d "$results" ]] || install -d -m 755 "$results"
exec 9>"$work/worker.lock"
flock -n 9

current_image() {
    # Accept the forms Compose reads: optional export, spaces around =, quotes and CRLF.
    sed -n -E 's/^[[:space:]]*(export[[:space:]]+)?KEBNGEIN_APP_IMAGE[[:space:]]*=[[:space:]]*//p' "$env_file" |
        tail -n 1 | tr -d '\r' | sed -E "s/[[:space:]]+$//; s/^([\"'])(.*)\1$/\2/"
}

# Print the recorded image only if it is a digest, the only form release.sh can restore.
current_digest() {
    local image
    image="$(current_image || true)"
    if [[ "$image" =~ ^[^[:space:]@]+@sha256:[0-9a-f]{64}$ ]]; then printf '%s\n' "$image"; fi
}

# Print "<number> <commit> <image>" for an eligible main build.
# Exit 3 when the build is not eligible, or 1 when the build record cannot be read.
inspect_build() {
    python3 -I - "$builds" "$1" "$repository" <<'PY'
import os, re, stat, sys
import xml.etree.ElementTree as ET

builds, requested, repository = sys.argv[1:]

def reject(message):
    print(message, file=sys.stderr)
    sys.exit(3)

def read_regular(path, limit):
    # The Jenkins controller writes these files, but artifacts come from the agent's workspace.
    # Refuse symlinks and anything that is not a regular file, and never read more than needed.
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError(f"{path} is not a regular file")
        # A buffered read keeps reading until it has limit + 1 bytes or reaches the end.
        data = f.read(limit + 1)
    if len(data) > limit:
        raise OSError(f"{path} is larger than expected")
    return data

number = requested
if number == "last":
    # lastStableBuild only counts SUCCESS. lastSuccessfulBuild would also count UNSTABLE.
    try:
        links = dict(line.split()[:2] for line in read_regular(os.path.join(builds, "permalinks"), 4096).decode().splitlines() if len(line.split()) >= 2)
    except FileNotFoundError:
        links = {}
    number = links.get("lastStableBuild", "")
    if not re.fullmatch(r"[1-9][0-9]*", number):
        reject("There is no successful main build yet")

build_dir = os.path.join(builds, number)
try:
    if not stat.S_ISDIR(os.lstat(build_dir).st_mode):
        reject(f"Build #{number} does not exist")
    record = read_regular(os.path.join(build_dir, "build.xml"), 4 * 1024 * 1024)
except FileNotFoundError:
    reject(f"Build #{number} does not exist or has not finished")
except OSError as error:
    # A symlink, special file or oversized record is refused, not treated as a worker failure.
    reject(f"Build #{number} has an unexpected record: {error.strerror or error}")

# Read the record with an XML parser rather than grep, so markup in the pipeline script
# stored in the same file cannot be mistaken for these fields.
root = ET.fromstring(record)
if root.findtext("result") != "SUCCESS":
    reject(f"Build #{number} did not succeed")
revision = root.find("actions/jenkins.scm.api.SCMRevisionAction/revision")
if revision is None or revision.findtext("head/name") != "main":
    reject(f"Build #{number} is not a build of main")
commit = revision.findtext("hash") or ""
if not re.fullmatch(r"[0-9a-f]{40}", commit):
    reject(f"Build #{number} has no commit ID")

archive = os.path.join(build_dir, "archive")
try:
    if not stat.S_ISDIR(os.lstat(archive).st_mode):
        raise FileNotFoundError(archive)
    image = read_regular(os.path.join(archive, "image-ref.txt"), 512).decode().strip()
except FileNotFoundError:
    reject(f"Build #{number} did not publish an image")
except (OSError, UnicodeDecodeError) as error:
    reject(f"Build #{number} has an unexpected image-ref.txt: {getattr(error, 'strerror', None) or error}")
match = re.fullmatch(r"([^\s@]+)@sha256:[0-9a-f]{64}", image)
if not match or match.group(1) != repository:
    reject(f"Build #{number} did not publish an image of {repository}")
print(number, commit, image)
PY
}

# Succeed when the staging history records a successful deploy of exactly this image.
# Only the worker writes that log, outside every agent mount. A line is
# "<time> <environment> deployed main #<n> <commit> <image> previous <image>", tab-separated.
was_staged() {
    awk -F '\t' -v image="$1" '
        $3 ~ /^deployed main #[0-9]+$/ && $5 == image { found = 1; exit }
        END { exit !found }
    ' "$staged_log"
}

compose() {
    docker compose --env-file "$env_file" -f "$stack/docker-compose.yml" "$@"
}

# Print "<image-id> <reference>" of the running app container, or nothing when none is running.
# Fail when the lookup itself fails, so a caller never mistakes that for "no app running".
running_app() {
    local container
    # compose ps only filters by project and service, but Compose still interpolates the file,
    # and KEBNGEIN_APP_IMAGE is required there. Supply a placeholder in case .env.docker lacks it.
    container="$(KEBNGEIN_APP_IMAGE="${KEBNGEIN_APP_IMAGE:-unused}" compose ps -q app 2>/dev/null)" || return 1
    container="${container%%$'\n'*}"
    [[ -n "$container" ]] || return 0
    docker inspect --format '{{.Image}} {{.Config.Image}}' "$container" 2>/dev/null || return 1
}

# release.sh runs with pull_policy never, so an image must be in the local store first.
ensure_local() {
    docker image inspect "$1" >/dev/null 2>&1 || timeout -k 15 300 podman pull "$1" >&2
}

release() {
    DEPLOY_ENV_FILE="$env_file" timeout -k 15 300 bash "$stack/deploy/release.sh" "$1" >&2
}

# Record the running image in .env.docker so a restart keeps it.
record_image() {
    python3 -I - "$env_file" "$1" <<'PY'
import os, re, sys, tempfile

path, image = sys.argv[1:]
# Write through a symlink to the real file instead of replacing the link.
target = os.path.realpath(path)
with open(target, encoding="utf-8") as f:
    lines = f.read().splitlines()
assignment = re.compile(r"^\s*(export\s+)?KEBNGEIN_APP_IMAGE\s*=")
new_line = f"KEBNGEIN_APP_IMAGE={image}"
# Replace the first assignment in place and drop any later one, which would win.
out, replaced = [], False
for line in lines:
    if assignment.match(line):
        if not replaced:
            out.append(new_line)
            replaced = True
        continue
    out.append(line)
if not replaced:
    out.insert(0, new_line)

directory = os.path.dirname(target)
fd, temp = tempfile.mkstemp(dir=directory, prefix=".env.docker.")
try:
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
        f.flush()
        os.fsync(f.fileno())
    os.chmod(temp, os.stat(target).st_mode & 0o777)
    os.replace(temp, target)
except BaseException:
    # The temporary copy holds every secret in the file.
    try:
        os.unlink(temp)
    except FileNotFoundError:
        pass
    raise
# The new file is in place now. Failing to sync the directory must not make the caller roll back
# the running app while .env.docker already names the new image.
try:
    dir_fd = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(dir_fd)
    finally:
        os.close(dir_fd)
except OSError as error:
    print(f"WARNING: could not sync {directory}: {error}", file=sys.stderr)
PY
}

# A history line is for people. Failing to write it must not change the deploy result.
history() {
    printf '%s\t%s\t%s\t%s\t%s\tprevious %s\n' "$(date -Is)" "$name" "$1" "$2" "$3" "${4:-none}" \
        >> "$work/deploy-history.log" || echo "WARNING: could not write deploy-history.log" >&2
}

write_result() {
    python3 -I - "$@" <<'PY'
import json, sys

keys = ["status", "environment", "build", "revision", "image", "previous", "rollback", "message"]
print(json.dumps(dict(zip(keys, sys.argv[1:])), indent=2))
PY
}

deploy() {
    local requested="$1" number revision image previous='' rollback=not_needed info rc=0
    local app='' before_id='' before_ref='' after_id after_ref
    info="$(inspect_build "$requested")" || rc=$?
    if (( rc == 3 )); then
        return 3
    elif (( rc != 0 )); then
        echo "Could not read build $requested from Jenkins storage" >&2
        return 1
    fi
    read -r number revision image <<< "$info"

    if [[ -n "$staged_log" ]]; then
        if [[ ! -f "$staged_log" || ! -r "$staged_log" ]]; then
            echo "Cannot read the staging deploy history, so no image is accepted" >&2
            return 3
        fi
        if ! was_staged "$image"; then
            echo "The image of build #$number has not been deployed to staging successfully" >&2
            return 3
        fi
    fi

    # Roll back to what is actually serving. .env.docker can disagree after a manual release.
    # Without knowing what runs now, a rollback could restore the wrong image, so stop here.
    if ! app="$(running_app)"; then
        history "failed main #$number, could not inspect the running app" "$revision" "$image" ''
        write_result failed "$name" "$number" "$revision" "$image" '' not_needed 'Could not inspect the running app; nothing was changed'
        return 1
    fi
    read -r before_id before_ref <<< "$app" || true
    if [[ "$before_ref" =~ ^[^[:space:]@]+@sha256:[0-9a-f]{64}$ ]]; then
        previous="$before_ref"
    else
        previous="$(current_digest)"
        # The app runs from a tag or an unknown reference. Use the recorded digest only if it is
        # the image that is actually running; otherwise there is nothing safe to restore.
        local recorded_id
        recorded_id="$(docker image inspect --format '{{.Id}}' "$previous" 2>/dev/null || true)"
        if [[ -n "$before_id" && -n "$previous" && "${recorded_id#sha256:}" != "${before_id#sha256:}" ]]; then
            previous=''
        fi
    fi
    echo "Deploying main #$number ($revision) to $name: $image" >&2

    if ! timeout -k 15 300 podman pull "$image" >&2; then
        history "failed main #$number, could not pull" "$revision" "$image" "$previous"
        write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" 'Could not pull the image'
        return 1
    fi
    local label=''
    label="$(podman image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" || true
    if [[ "$label" != "$revision" ]]; then
        history "refused main #$number, revision label '$label'" "$revision" "$image" "$previous"
        write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" "Image revision label is '$label', not the build commit"
        return 1
    fi

    # Podman pulled the image, while release.sh uses the docker CLI. They must share one store.
    if ! docker image inspect "$image" >/dev/null 2>&1; then
        history "failed main #$number, docker cannot see the image" "$revision" "$image" "$previous"
        write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" 'The docker CLI cannot see the pulled image; check that it uses the same Podman store'
        return 1
    fi

    local message='The new image failed its release checks'
    if release "$image"; then
        if record_image "$image"; then
            history "deployed main #$number" "$revision" "$image" "$previous"
            write_result success "$name" "$number" "$revision" "$image" "$previous" "$rollback" "Serving $image"
            return 0
        fi
        # Keep what runs and what a restart would start the same.
        message='The new image passed its checks, but .env.docker could not be updated'
        echo "$message" >&2
    fi

    # Put the previous image back, unless the release failed before replacing the container.
    # If this lookup fails, ignore any partial output: after_id stays empty and the rollback runs.
    local app_after=''
    app_after="$(running_app)" || app_after=''
    read -r after_id after_ref <<< "$app_after" || true
    if [[ -n "$before_id" && "$after_id" == "$before_id" ]]; then
        rollback=not_needed
        message="$message; the running app was not replaced"
    elif [[ -n "$previous" && "$previous" != "$image" ]]; then
        echo "Rolling back to $previous" >&2
        if ensure_local "$previous" && release "$previous"; then rollback=succeeded; else rollback=failed; fi
    else
        rollback=unavailable
    fi
    history "failed main #$number, rollback $rollback" "$revision" "$image" "$previous"
    write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" "$message"
    return 1
}

# Each step is bounded: pull 5 min, release 5 min, and the same again for a rollback, so one
# deploy ends within about 20 minutes. A request may first wait up to 25 minutes, for example
# behind a deploy whose Jenkins build was aborted after the worker claimed it.
# request-deploy.sh therefore waits 50 minutes and the Jenkins job allows 60.

# systemd sends SIGTERM to this process only (KillMode=mixed). Finish the deploy in progress,
# then exit, instead of stopping release.sh halfway.
stopping=0
trap 'stopping=1' TERM INT

# Requests older than this are dropped. A deploy in progress ends within 20 minutes, so a newer
# request is never dropped just for waiting behind it, while a stale one left after the worker
# was down does not change the environment much later.
max_request_age=1500

# Publish the log first, then the result, by renaming within the results directory, so a reader
# that sees the result never reads a partial file.
publish() {
    local request="$1" scratch="$2" kind
    for kind in log result; do
        # install sets the mode itself; cp would apply the worker's umask and leave it 0640,
        # which an agent mapped to another host user could not read.
        install -m 644 -- "$scratch/$kind" "$results/.$request.$kind.tmp"
        mv -T -- "$results/.$request.$kind.tmp" "$results/$request.$kind"
    done
}

while (( ! stopping )); do
    # Results are kept for a week for troubleshooting.
    find "$results" -maxdepth 1 -type f -mtime +7 -delete 2>/dev/null || true
    for path in "$inbox"/*; do
        (( stopping )) && break
        request="${path##*/}"
        [[ "$request" =~ ^([1-9][0-9]{0,8}|last)\.[0-9A-Za-z]{8}$ ]] || continue
        build="${BASH_REMATCH[1]}"
        # Only a regular file is a request. Anything else the agent creates is ignored, so it
        # cannot stop the worker. unlink fails on a directory and never follows a symlink.
        [[ -f "$path" && ! -L "$path" ]] || continue
        age=$(( $(date +%s) - $(stat -c %Y -- "$path" 2>/dev/null || echo 0) ))
        unlink -- "$path" 2>/dev/null || continue
        # A request name is used once. Never overwrite an earlier result.
        [[ -e "$results/$request.result" ]] && continue
        scratch="$(mktemp -d "$work/deploy.XXXXXXXX")"
        (
            trap 'rm -rf -- "$scratch"' EXIT
            # Keep the lock out of child processes. A long-lived one, such as the rootless Podman
            # pause process started by the first pull after boot, would otherwise hold it and stop
            # the restarted worker from starting.
            exec 9>&-
            if (( age > max_request_age )); then
                echo "Dropped a request that waited ${age}s; start a new deploy." > "$scratch/log"
                write_result rejected "$name" "$build" '' '' "$(current_digest)" not_needed \
                    "The request expired before the worker picked it up" > "$scratch/result"
                history "expired request for build $build" '' '' "$(current_digest)"
                publish "$request" "$scratch"
                exit 0
            fi
            # Do not put the subshell in an if-condition. That disables set -e in Bash.
            set +e
            (set -euo pipefail; deploy "$build") > "$scratch/result" 2> "$scratch/log"
            status=$?
            set -e
            if [[ "$status" == 3 ]]; then
                # Nothing was pulled or changed.
                write_result rejected "$name" "$build" '' '' "$(current_digest)" not_needed \
                    "$(tail -n 1 "$scratch/log")" > "$scratch/result"
                history "rejected build $build: $(tail -n 1 "$scratch/log")" '' '' "$(current_digest)"
            elif [[ ! -s "$scratch/result" ]]; then
                write_result error "$name" "$build" '' '' "$(current_digest)" unknown \
                    "Deploy worker error: $(tail -n 1 "$scratch/log")" > "$scratch/result"
                history "error for build $build: $(tail -n 1 "$scratch/log")" '' '' "$(current_digest)"
            fi
            publish "$request" "$scratch"
        )
    done
    sleep 2
done
