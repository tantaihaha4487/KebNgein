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
env_file="$stack/.env.docker"

[[ "$name" =~ ^[a-z][a-z0-9-]*$ ]] || { echo "Invalid environment name: $name" >&2; exit 2; }
for path in "$stack/deploy/release.sh" "$env_file" "$builds"; do
    [[ -e "$path" ]] || { echo "Missing $path" >&2; exit 2; }
done

umask 027
mkdir -p "$inbox" "$results" "$work"
exec 9>"$work/worker.lock"
flock -n 9

reject() { echo "$*" >&2; exit 3; }

current_image() {
    sed -n 's/^KEBNGEIN_APP_IMAGE=//p' "$env_file" | tail -n 1
}

# Print "<revision> <image>" for a successful main build, or exit 3.
inspect_build() {
    local number="$1" dir image
    if [[ "$number" == last ]]; then
        number="$(awk '$1 == "lastSuccessfulBuild" { print $2 }' "$builds/permalinks" 2>/dev/null || true)"
        [[ "$number" =~ ^[1-9][0-9]*$ ]] || reject 'There is no successful main build yet'
    fi
    dir="$builds/$number"
    [[ -f "$dir/build.xml" ]] || reject "Build #$number does not exist or has not finished"
    image="$(cat "$dir/archive/image-ref.txt" 2>/dev/null || true)"
    [[ "$image" =~ ^[^[:space:]@]+@sha256:[0-9a-f]{64}$ && "${image%@*}" == "$repository" ]] ||
        reject "Build #$number did not publish an image of $repository"
    # Read the build record with Python's XML parser rather than grep, so markup in the
    # pipeline script stored in the same file cannot be mistaken for these fields.
    python3 -I - "$dir/build.xml" "$number" "$image" <<'PY' || exit 3
import sys
import xml.etree.ElementTree as ET

path, number, image = sys.argv[1:]
root = ET.parse(path).getroot()
if root.findtext("result") != "SUCCESS":
    sys.exit(f"Build #{number} did not succeed")
revision = root.find("actions/jenkins.scm.api.SCMRevisionAction/revision")
if revision is None or revision.findtext("head/name") != "main":
    sys.exit(f"Build #{number} is not a build of main")
commit = revision.findtext("hash") or ""
if len(commit) != 40 or any(c not in "0123456789abcdef" for c in commit):
    sys.exit(f"Build #{number} has no commit ID")
print(number, commit, image)
PY
}

release() {
    DEPLOY_ENV_FILE="$env_file" timeout 600 bash "$stack/deploy/release.sh" "$1" >&2
}

# Record the running image in .env.docker so a restart keeps it.
record_image() {
    python3 -I - "$env_file" "$1" <<'PY'
import os, sys, tempfile

path, image = sys.argv[1:]
with open(path, encoding="utf-8") as f:
    lines = f.read().splitlines()
lines = [line for line in lines if not line.startswith("KEBNGEIN_APP_IMAGE=")]
lines.insert(0, f"KEBNGEIN_APP_IMAGE={image}")
fd, temp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".env.docker.")
with os.fdopen(fd, "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")
os.chmod(temp, os.stat(path).st_mode & 0o777)
os.replace(temp, path)
PY
}

write_result() {
    python3 -I - "$@" <<'PY'
import json, sys

keys = ["status", "environment", "build", "revision", "image", "previous", "rollback", "message"]
print(json.dumps(dict(zip(keys, sys.argv[1:])), indent=2))
PY
}

deploy() {
    local requested="$1" number revision image previous rollback=not_needed
    previous="$(current_image)"
    read -r number revision image < <(inspect_build "$requested") || return 3
    echo "Deploying main #$number ($revision) to $name: $image" >&2

    if ! timeout 600 podman pull "$image" >&2; then
        write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" 'Could not pull the image'
        return 1
    fi
    local label
    label="$(podman image inspect --format '{{index .Labels "org.opencontainers.image.revision"}}' "$image")"
    if [[ "$label" != "$revision" ]]; then
        write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" "Image revision label is '$label', not the build commit"
        return 1
    fi

    if release "$image"; then
        record_image "$image"
        printf '%s\t%s\tmain #%s\t%s\t%s\tprevious %s\n' "$(date -Is)" "$name" "$number" "$revision" "$image" "${previous:-none}" >> "$work/deploy-history.log"
        write_result success "$name" "$number" "$revision" "$image" "$previous" "$rollback" "Serving $image"
        return 0
    fi

    # The new image failed its checks. Put the previous one back before reporting.
    if [[ -n "$previous" && "$previous" != "$image" ]]; then
        echo "Release failed; rolling back to $previous" >&2
        if release "$previous"; then rollback=succeeded; else rollback=failed; fi
    else
        rollback=unavailable
    fi
    write_result failed "$name" "$number" "$revision" "$image" "$previous" "$rollback" 'The new image failed its release checks'
    return 1
}

# Requests older than this are dropped. Jenkins stops waiting long before, so deploying one
# later would change the environment with no build watching.
max_request_age=600

# Publish the log first, then the result, by renaming within the results directory, so a reader
# that sees the result never reads a partial file.
publish() {
    local request="$1" scratch="$2" kind
    for kind in log result; do
        chmod 644 "$scratch/$kind"
        cp -- "$scratch/$kind" "$results/.$request.$kind.tmp"
        mv -T -- "$results/.$request.$kind.tmp" "$results/$request.$kind"
    done
}

while :; do
    # Results are kept for a week for troubleshooting.
    find "$results" -maxdepth 1 -type f -mtime +7 -delete 2>/dev/null || true
    for path in "$inbox"/*; do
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
            if (( age > max_request_age )); then
                echo "Dropped a request that waited ${age}s; start a new deploy." > "$scratch/log"
                write_result rejected "$name" "$build" '' '' "$(current_image || true)" not_needed \
                    "The request expired before the worker picked it up" > "$scratch/result"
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
                write_result rejected "$name" "$build" '' '' "$(current_image || true)" not_needed \
                    "$(tail -n 1 "$scratch/log")" > "$scratch/result"
            elif [[ ! -s "$scratch/result" ]]; then
                write_result error "$name" "$build" '' '' "$(current_image || true)" unknown \
                    "Deploy worker stopped unexpectedly: $(tail -n 1 "$scratch/log")" > "$scratch/result"
            fi
            publish "$request" "$scratch"
        )
    done
    sleep 2
done
