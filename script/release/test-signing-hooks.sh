#!/usr/bin/env bash
# Verifies that the signing hooks fail closed when signing is requested without
# credentials, and skip cleanly when signing is not requested. This does not
# test real signing, which requires Apple Developer ID and Windows certificates.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

printf '#!/bin/sh\nexit 0\n' > "$work/opencode"
chmod 755 "$work/opencode"
printf 'MZ\n' > "$work/opencode.exe"

fail() {
  echo "signing hook test failed: $*" >&2
  exit 1
}

# Not requested: skip and succeed.
env -i PATH="$PATH" HOME="$work" bash "$root/script/release/sign-macos.sh" "$work/opencode" > "$work/macos-skip.log"
grep -q "signing skipped" "$work/macos-skip.log" || fail "macOS skip message missing"
env -i PATH="$PATH" HOME="$work" bash "$root/script/release/notarize-macos.sh" "$work/opencode" > "$work/notary-skip.log"
grep -q "notarisation skipped" "$work/notary-skip.log" || fail "notarisation skip message missing"

# Linux detached signature hook (no GPG invocation without credentials).
env -i PATH="$PATH" HOME="$work" bash "$root/script/release/sign-linux.sh" "$work/opencode" > "$work/linux-skip.log"
grep -q "Linux signature skipped" "$work/linux-skip.log" || fail "Linux skip message missing"

# Requested without credentials: must fail closed.
set +e
env -i PATH="$PATH" HOME="$work" UMBA_REQUIRE_SIGNING=true bash "$root/script/release/sign-macos.sh" "$work/opencode" > "$work/macos-fail.log" 2>&1
code=$?
set -e
[[ $code -ne 0 ]] || fail "macOS signing did not fail closed without credentials"
grep -q "APPLE_SIGNING_CERTIFICATE" "$work/macos-fail.log" || fail "macOS failure did not name missing credential"

set +e
env -i PATH="$PATH" HOME="$work" UMBA_REQUIRE_SIGNING=true bash "$root/script/release/notarize-macos.sh" "$work/opencode" > "$work/notary-fail.log" 2>&1
code=$?
set -e
[[ $code -ne 0 ]] || fail "macOS notarisation did not fail closed without credentials"
grep -q "APPLE_NOTARY_KEY_ID" "$work/notary-fail.log" || fail "notarisation failure did not name missing credential"

set +e
env -i PATH="$PATH" HOME="$work" UMBA_REQUIRE_SIGNING=true bash "$root/script/release/sign-linux.sh" "$work/opencode" > "$work/linux-fail.log" 2>&1
code=$?
set -e
[[ $code -ne 0 ]] || fail "Linux signing did not fail closed without credentials"
grep -q "LINUX_GPG_PRIVATE_KEY" "$work/linux-fail.log" || fail "Linux failure did not name missing credential"

if command -v pwsh > /dev/null 2>&1; then
  env -i PATH="$PATH" HOME="$work" UMBA_REQUIRE_SIGNING=false pwsh -NoProfile -File "$root/script/release/sign-windows.ps1" -Binary "$work/opencode.exe" > "$work/windows-skip.log"
  grep -q "signing skipped" "$work/windows-skip.log" || fail "Windows skip message missing"
  set +e
  env -i PATH="$PATH" HOME="$work" UMBA_REQUIRE_SIGNING=true pwsh -NoProfile -File "$root/script/release/sign-windows.ps1" -Binary "$work/opencode.exe" > "$work/windows-fail.log" 2>&1
  code=$?
  set -e
  [[ $code -ne 0 ]] || fail "Windows signing did not fail closed without credentials"
  grep -q "WINDOWS_SIGNING_CERTIFICATE" "$work/windows-fail.log" || fail "Windows failure did not name missing credential"
  echo "signing hook fail-closed checks passed (macOS, notarisation, Windows, Linux)."
else
  echo "signing hook fail-closed checks passed (macOS, notarisation, Linux); pwsh not installed, Windows hook not executed."
fi
