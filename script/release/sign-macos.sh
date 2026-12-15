#!/usr/bin/env bash
# Sign a UMBA CODE macOS CLI binary with a Developer ID Application identity.
#
# Usage: sign-macos.sh <binary>
#
# When UMBA_REQUIRE_SIGNING=true this script fails closed unless every signing
# and notarisation credential is present. When it is not required it prints an
# explicit skip message and leaves the binary unsigned. Secrets are read only
# from the environment and are never written to logs or the repository.
set -euo pipefail

binary=${1:-}
if [[ -z "$binary" || ! -f "$binary" ]]; then
  echo "usage: sign-macos.sh <binary>" >&2
  exit 2
fi

if [[ "${UMBA_REQUIRE_SIGNING:-false}" != "true" ]]; then
  echo "macOS signing skipped: UMBA_REQUIRE_SIGNING is not true; artifact remains unsigned."
  exit 0
fi

for name in APPLE_SIGNING_CERTIFICATE APPLE_SIGNING_CERTIFICATE_PASSWORD APPLE_NOTARY_KEY_ID APPLE_NOTARY_ISSUER_ID APPLE_NOTARY_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::UMBA_REQUIRE_SIGNING=true but $name is not configured; refusing to produce an unsigned release artifact." >&2
    exit 1
  fi
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "::error::macOS signing requires a macOS runner." >&2
  exit 1
fi

work=$(mktemp -d)
keychain="$work/umba-signing.keychain-db"
keychain_password=$(openssl rand -base64 32)
cleanup() {
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

printf '%s' "$APPLE_SIGNING_CERTIFICATE" | base64 -D > "$work/cert.p12"
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$work/cert.p12" -k "$keychain" -P "$APPLE_SIGNING_CERTIFICATE_PASSWORD" \
  -T /usr/bin/codesign -T /usr/bin/security >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')

identity=$(security find-identity -v -p codesigning "$keychain" \
  | sed -n 's/.*"\(Developer ID Application:.*\)"/\1/p' | head -n 1)
if [[ -z "$identity" ]]; then
  echo "::error::No Developer ID Application identity found in the imported certificate." >&2
  exit 1
fi

entitlements="$(cd "$(dirname "$0")/../.." && pwd)/.github/release/entitlements/cli.plist"
chmod 755 "$binary"
codesign --force --timestamp --options runtime --entitlements "$entitlements" --sign "$identity" "$binary"
codesign --verify --strict --verbose=2 "$binary"
echo "macOS binary signed and verified ($identity)."
