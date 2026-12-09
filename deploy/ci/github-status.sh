#!/usr/bin/env bash
# Report a commit status to GitHub for the checked-out commit, or for STATUS_REVISION when set.
# Jenkins supplies GITHUB_STATUS_TOKEN through withCredentials; it never appears in argv or logs.
set -euo pipefail
set +x

context="${STATUS_CONTEXT:?Set STATUS_CONTEXT}"
state="${STATUS_STATE:?Set STATUS_STATE}"
case "$state" in
    pending|success|failure|error) ;;
    *) echo "Unsupported GitHub status state: $state" >&2; exit 2 ;;
esac
: "${GITHUB_STATUS_TOKEN:?Set GITHUB_STATUS_TOKEN}"
# GitHub tokens use only these characters. Anything else, such as a pasted newline,
# would break the curl config line below and could echo part of the token in an error.
[[ "$GITHUB_STATUS_TOKEN" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'GITHUB_STATUS_TOKEN has an unexpected format' >&2; exit 2; }
repository="${GITHUB_REPOSITORY:-tantaihaha4487/KebNgein}"
[[ "$repository" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo 'Invalid GITHUB_REPOSITORY' >&2; exit 2; }
# Pinned so an inherited environment variable cannot send the token to another host.
api='https://api.github.com'
# A deploy job reports on the commit it deployed rather than the commit it checked out.
revision="${STATUS_REVISION:-$(git rev-parse HEAD)}"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit ID' >&2; exit 2; }

payload="$(node -e '
    const body = { state: process.argv[1], context: process.argv[2], description: process.argv[3].slice(0, 140) };
    if (process.argv[4]) body.target_url = process.argv[4];
    process.stdout.write(JSON.stringify(body));
' "$state" "$context" "${STATUS_DESCRIPTION:-}" "${STATUS_URL:-}")"

# -q must come first: it stops curl from reading a .curlrc that could enable tracing.
# The token goes through curl's config on stdin instead of the command line.
# The staging host takes about ten seconds to open a connection to GitHub, so allow 30s to
# connect and 45s per attempt, while capping retries at 90s so GitHub cannot stall the build.
response="$(mktemp)"
trap 'rm -f -- "$response"' EXIT
code="$(printf 'header = "Authorization: Bearer %s"\n' "$GITHUB_STATUS_TOKEN" |
    curl -q --silent --show-error \
        --connect-timeout 30 --max-time 45 --retry 2 --retry-max-time 90 \
        --config - \
        -H 'Accept: application/vnd.github+json' \
        -H 'Content-Type: application/json' \
        -H 'X-GitHub-Api-Version: 2022-11-28' \
        --data-raw "$payload" \
        -o "$response" -w '%{http_code}' \
        "$api/repos/$repository/statuses/$revision")"
if [[ "$code" != 201 ]]; then
    # GitHub's error body explains missing permissions or invalid fields and never contains the token.
    message="$(node -e '
        try {
            const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
            const details = Array.isArray(b.errors)
                ? b.errors.map((e) => e.message || [e.field, e.code].filter(Boolean).join(" ")).filter(Boolean).join("; ")
                : "";
            process.stdout.write([b.message, details].filter(Boolean).join(": "));
        } catch {}
    ' "$response")"
    echo "GitHub rejected status ${context}=${state} with HTTP ${code}: ${message:-no message}" >&2
    exit 1
fi
printf 'GitHub status %s=%s for %s\n' "$context" "$state" "${revision:0:7}"
