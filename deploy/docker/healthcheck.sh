#!/bin/sh
# Container health probe. Uses the authenticated /api/info endpoint so a process
# that is listening but has lost its database or service graph is reported
# unhealthy, not merely "port open".
set -eu

port="${OPENCODE_PORT:-4096}"
if [ -n "${OPENCODE_PASSWORD_FILE:-}" ] && [ -r "${OPENCODE_PASSWORD_FILE}" ]; then
  password="$(cat "${OPENCODE_PASSWORD_FILE}")"
else
  password="${OPENCODE_PASSWORD:-${OPENCODE_SERVER_PASSWORD:-}}"
fi

if [ -z "$password" ]; then
  exit 1
fi

curl --fail --silent --show-error --max-time 4 \
  --user "opencode:${password}" \
  "http://127.0.0.1:${port}/api/info" >/dev/null
