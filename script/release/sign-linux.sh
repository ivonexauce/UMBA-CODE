#!/usr/bin/env bash
# Sign a UMBA CODE checksum manifest with a detached armored GPG signature.
#
# Usage: sign-linux.sh <file>
#
# When UMBA_REQUIRE_SIGNING=true this script fails closed unless a GPG private
# key and key id are configured. Otherwise it prints an explicit skip message
# and leaves the file unsigned. The private key is imported into a temporary
# GNUPGHOME that is deleted on exit and is never written to the repository.
set -euo pipefail

target=${1:-}
if [[ -z "$target" || ! -f "$target" ]]; then
  echo "usage: sign-linux.sh <file>" >&2
  exit 2
fi

if [[ "${UMBA_REQUIRE_SIGNING:-false}" != "true" ]]; then
  echo "Linux signature skipped: UMBA_REQUIRE_SIGNING is not true; checksum manifest remains unsigned."
  exit 0
fi

for name in LINUX_GPG_PRIVATE_KEY LINUX_GPG_KEY_ID; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::UMBA_REQUIRE_SIGNING=true but $name is not configured; refusing to produce an unsigned release artifact." >&2
    exit 1
  fi
done
if ! command -v gpg >/dev/null 2>&1; then
  echo "::error::gpg is required for Linux checksum signing." >&2
  exit 1
fi

work=$(mktemp -d)
cleanup() {
  gpgconf --homedir "$work/gnupg" --kill all >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/gnupg"
chmod 700 "$work/gnupg"

printf '%s' "$LINUX_GPG_PRIVATE_KEY" | base64 --decode > "$work/private.asc"
chmod 600 "$work/private.asc"
gpg --homedir "$work/gnupg" --batch --import "$work/private.asc" >/dev/null 2>&1
gpg --homedir "$work/gnupg" --batch --yes --armor --detach-sign \
  --local-user "$LINUX_GPG_KEY_ID" --output "${target}.asc" "$target"
gpg --homedir "$work/gnupg" --batch --verify "${target}.asc" "$target" >/dev/null 2>&1
echo "Linux checksum manifest signed and verified (${target}.asc)."
