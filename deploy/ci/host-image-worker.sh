#!/usr/bin/env bash
set -euo pipefail

inbox="${KEBNGEIN_BUILD_INBOX:?Set the writable Jenkins request directory}"
results="${KEBNGEIN_BUILD_RESULTS:?Set the read-only Jenkins results directory}"
work="${KEBNGEIN_BUILD_WORK:?Set a host-only working directory}"
remote="${KEBNGEIN_BUILD_REMOTE:?Set the KebNgein Git remote}"
ref="${KEBNGEIN_BUILD_REF:-refs/heads/main}"
repository="${KEBNGEIN_IMAGE_REPO:?Set the app image repository}"
# Optional. GHCR links a package to the repository named by this OCI label.
source_url="${KEBNGEIN_IMAGE_SOURCE:-}"

mkdir -p "$inbox" "$results" "$work"
exec 9>"$work/worker.lock"
flock -n 9
umask 027
if [[ ! -d "$work/git" ]]; then
    git init --bare "$work/git" >/dev/null
fi

build_image() {
    local revision="$1" scratch="$2" digest tag
    git --git-dir="$work/git" fetch --no-tags "$remote" "$ref" >&2
    if [[ "$(git --git-dir="$work/git" rev-parse FETCH_HEAD)" != "$revision" ]]; then
        echo "Requested revision no longer matches $ref" >&2
        exit 1
    fi

    mkdir "$scratch/source"
    # Preserve Git archive modes so the image's non-root user can read the app.
    git --git-dir="$work/git" archive "$revision" | tar --same-permissions -xf - -C "$scratch/source"
    tag="$repository:$revision"
    local -a labels=(--label "org.opencontainers.image.revision=$revision")
    if [[ -n "$source_url" ]]; then
        labels+=(--label "org.opencontainers.image.source=$source_url")
    fi
    podman build --format docker --layers "${labels[@]}" \
        -t "$tag" "$scratch/source" >&2

    # TLS is optional only for the host-local staging registry.
    local -a registry_args=()
    if [[ "$repository" =~ ^127\.0\.0\.1:[0-9]+/ ]]; then
        registry_args+=(--tls-verify=false)
    fi
    podman push "${registry_args[@]}" --digestfile "$scratch/digest" "$tag" >&2
    digest="$(cat "$scratch/digest")"
    [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
    printf '%s@%s\n' "$repository" "$digest"
}

while :; do
    for path in "$inbox"/*; do
        request="${path##*/}"
        [[ "$request" =~ ^([0-9a-f]{40})\.[0-9A-Za-z]{8}$ ]] || continue
        revision="${BASH_REMATCH[1]}"
        rm -f -- "$path"
        scratch="$(mktemp -d "$work/build.XXXXXXXX")"
        (
            trap 'rm -rf -- "$scratch"' EXIT
            # Keep the lock out of child processes, such as the rootless Podman pause process
            # started by the first build after boot, so a restarted worker can take it again.
            exec 9>&-
            # Do not put the subshell in an if-condition. That disables set -e in Bash.
            set +e
            (set -euo pipefail; build_image "$revision" "$scratch") > "$scratch/result" 2> "$scratch/log"
            status=$?
            set -e
            if [[ "$status" != 0 ]]; then
                printf 'ERROR\n' > "$scratch/result"
            fi
            chmod 644 "$scratch/log" "$scratch/result"
            mv -- "$scratch/log" "$results/$request.log"
            mv -- "$scratch/result" "$results/$request.result"
        )
    done
    sleep 2
done
