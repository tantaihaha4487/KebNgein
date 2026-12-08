#!/usr/bin/env bash
# Report a commit status to GitHub for the checked-out commit.
# Jenkins supplies GITHUB_STATUS_TOKEN through withCredentials; it never appears in argv or logs.
set -euo pipefail

context="${STATUS_CONTEXT:?Set STATUS_CONTEXT}"
state="${STATUS_STATE:?Set STATUS_STATE}"
case "$state" in
    pending|success|failure|error) ;;
    *) echo "Unsupported GitHub status state: $state" >&2; exit 2 ;;
esac
: "${GITHUB_STATUS_TOKEN:?Set GITHUB_STATUS_TOKEN}"
repository="${GITHUB_REPOSITORY:-tantaihaha4487/KebNgein}"
api="${GITHUB_API_URL:-https://api.github.com}"
revision="$(git rev-parse HEAD)"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid commit ID' >&2; exit 2; }

payload="$(node -e '
    const body = { state: process.argv[1], context: process.argv[2], description: process.argv[3].slice(0, 140) };
    if (process.argv[4]) body.target_url = process.argv[4];
    process.stdout.write(JSON.stringify(body));
' "$state" "$context" "${STATUS_DESCRIPTION:-}" "${STATUS_URL:-}")"

# Pass the token through curl's config on stdin instead of the command line.
response="$(mktemp)"
trap 'rm -f -- "$response"' EXIT
code="$(printf 'header = "Authorization: Bearer %s"\n' "$GITHUB_STATUS_TOKEN" |
    curl --silent --show-error --max-time 20 --retry 3 \
        --config - \
        -H 'Accept: application/vnd.github+json' \
        -H 'X-GitHub-Api-Version: 2022-11-28' \
        --data "$payload" \
        -o "$response" -w '%{http_code}' \
        "$api/repos/$repository/statuses/$revision")"
if [[ "$code" != 201 ]]; then
    # GitHub's error body explains missing permissions and never contains the token.
    message="$(node -e 'try { const b = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(b.message || ""); } catch {}' "$response")"
    echo "GitHub rejected status ${context}=${state} with HTTP ${code}: ${message:-no message}" >&2
    exit 1
fi
printf 'GitHub status %s=%s for %s\n' "$context" "$state" "${revision:0:7}"
