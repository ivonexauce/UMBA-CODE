#!/usr/bin/env bash
# Submit a signed UMBA CODE macOS CLI archive to Apple notarisation.
#
# Usage: notarize-macos.sh <archive>
#
# Fails closed when UMBA_REQUIRE_SIGNING=true and credentials are missing.
# When not required, prints a skip message and leaves the archive un-notarised.
set -euo pipefail

archive=${1:-}
if [[ -z "$archive" || ! -f "$archive" ]]; then
  echo "usage: notarize-macos.sh <archive>" >&2
  exit 2
fi

if [[ "${UMBA_REQUIRE_SIGNING:-false}" != "true" ]]; then
  echo "macOS notarisation skipped: UMBA_REQUIRE_SIGNING is not true; archive is not notarised."
  exit 0
fi

for name in APPLE_NOTARY_KEY_ID APPLE_NOTARY_ISSUER_ID APPLE_NOTARY_KEY; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::UMBA_REQUIRE_SIGNING=true but $name is not configured; refusing to produce an un-notarised release artifact." >&2
    exit 1
  fi
done
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "::error::macOS notarisation requires a macOS runner." >&2
  exit 1
fi

work=$(mktemp -d)
cleanup() { rm -rf "$work"; }
trap cleanup EXIT

printf '%s' "$APPLE_NOTARY_KEY" | base64 -D > "$work/AuthKey.p8"
chmod 600 "$work/AuthKey.p8"

# notarytool accepts zip, pkg and dmg containers. For a tar.gz CLI archive,
# extract the signed binary and submit a zip containing it; the notarisation
# ticket is associated with the binary's code directory hash and Gatekeeper
# validates it online when the binary runs. The published tar.gz is unchanged.
submit_target="$archive"
case "$archive" in
  *.tar.gz|*.tgz)
    mkdir -p "$work/extract"
    tar -xzf "$archive" -C "$work/extract"
    binary=$(find "$work/extract" -type f -name opencode | head -n 1)
    if [[ -z "$binary" ]]; then
      echo "::error::No opencode binary found inside $archive" >&2
      exit 1
    fi
    codesign --verify --strict "$binary"
    mkdir -p "$work/submit"
    cp "$binary" "$work/submit/opencode"
    submit_target="$work/submit/opencode.zip"
    (cd "$work/submit" && /usr/bin/zip -q -X "$submit_target" opencode)
    ;;
esac

result="$work/notary-result.json"
xcrun notarytool submit "$submit_target" \
  --key "$work/AuthKey.p8" \
  --key-id "$APPLE_NOTARY_KEY_ID" \
  --issuer "$APPLE_NOTARY_ISSUER_ID" \
  --wait --output-format json > "$result"
cat "$result"
status=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("status",""))' "$result")
if [[ "$status" != "Accepted" ]]; then
  echo "::error::Apple notarisation did not accept the archive (status=$status)." >&2
  exit 1
fi
echo "macOS archive notarised (status=Accepted; online ticket referenced by notarytool submission)."
