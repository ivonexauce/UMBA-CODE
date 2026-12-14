#!/bin/sh
# UMBA CODE container entrypoint.
#
# Refuses to start without a server password: the API can read and write files,
# run commands and open shells, so an unauthenticated instance is never safe.
# Supports the Docker secret convention `OPENCODE_PASSWORD_FILE`.
set -eu

if [ -n "${OPENCODE_PASSWORD_FILE:-}" ]; then
  if [ ! -r "${OPENCODE_PASSWORD_FILE}" ]; then
    echo "umba-entrypoint: cannot read OPENCODE_PASSWORD_FILE=${OPENCODE_PASSWORD_FILE}" >&2
    exit 1
  fi
  OPENCODE_PASSWORD="$(cat "${OPENCODE_PASSWORD_FILE}")"
  export OPENCODE_PASSWORD
fi

if [ -z "${OPENCODE_PASSWORD:-${OPENCODE_SERVER_PASSWORD:-}}" ]; then
  echo "umba-entrypoint: set OPENCODE_PASSWORD or OPENCODE_PASSWORD_FILE to a strong secret" >&2
  exit 1
fi

# Stable database filename and no self-update in containers, even if the
# surrounding environment tries to re-enable either.
export OPENCODE_DISABLE_CHANNEL_DB="${OPENCODE_DISABLE_CHANNEL_DB:-1}"
export OPENCODE_DISABLE_AUTOUPDATE="${OPENCODE_DISABLE_AUTOUPDATE:-1}"

mkdir -p "${XDG_DATA_HOME:-/data}" "${XDG_CACHE_HOME:-/data/cache}" \
  "${XDG_STATE_HOME:-/data/state}" "${HOME:-/data/home}" /workspace

exec "$@"
