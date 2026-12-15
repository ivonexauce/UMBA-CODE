#!/usr/bin/env bash
# Deploy built UMBA CODE static sites to the web host over SSH/rsync.
#
# Usage: deploy.sh <bundle-dir>
#
# The bundle must contain website/, console/ and docs/ directories and a
# Caddyfile. Release artifacts under /srv/umba/downloads are never touched.
# Requires:
#   UMBA_WEB_DEPLOY_CONFIRM=DEPLOY
#   WEB_DEPLOY_HOST, WEB_DEPLOY_USER, DEPLOY_SHA (40 hex chars)
#   WEB_DEPLOY_KEY_FILE, WEB_DEPLOY_KNOWN_HOSTS_FILE
# Optional: WEB_DEPLOY_PORT (default 22)
#
# The remote user needs non-interactive sudo permission for installing the
# Caddyfile and reloading Caddy; see deploy/web/README.md.
set -euo pipefail

bundle=${1:-}
if [[ -z "$bundle" || ! -d "$bundle" ]]; then
  echo "usage: deploy.sh <bundle-dir>" >&2
  exit 2
fi

if [[ "${UMBA_WEB_DEPLOY_CONFIRM:-}" != "DEPLOY" ]]; then
  echo "::error::Web deployment requires UMBA_WEB_DEPLOY_CONFIRM=DEPLOY." >&2
  exit 1
fi
if [[ ! "${DEPLOY_SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::DEPLOY_SHA must be a 40-character lowercase commit SHA." >&2
  exit 1
fi
for name in WEB_DEPLOY_HOST WEB_DEPLOY_USER WEB_DEPLOY_KEY_FILE WEB_DEPLOY_KNOWN_HOSTS_FILE; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::$name is required for web deployment." >&2
    exit 1
  fi
done
for file in "$WEB_DEPLOY_KEY_FILE" "$WEB_DEPLOY_KNOWN_HOSTS_FILE"; do
  if [[ ! -s "$file" ]]; then
    echo "::error::Deployment credential file is missing or empty: $file" >&2
    exit 1
  fi
done
for part in website console docs; do
  if [[ ! -f "$bundle/$part/index.html" ]]; then
    echo "::error::Deployment bundle is missing $part/index.html" >&2
    exit 1
  fi
done
if [[ ! -f "$bundle/Caddyfile" ]]; then
  echo "::error::Deployment bundle is missing Caddyfile" >&2
  exit 1
fi

port=${WEB_DEPLOY_PORT:-22}
ssh_opts=(
  -i "$WEB_DEPLOY_KEY_FILE"
  -p "$port"
  -o BatchMode=yes
  -o IdentitiesOnly=yes
  -o PasswordAuthentication=no
  -o StrictHostKeyChecking=yes
  -o "UserKnownHostsFile=$WEB_DEPLOY_KNOWN_HOSTS_FILE"
  -o ConnectTimeout=15
)
target="${WEB_DEPLOY_USER}@${WEB_DEPLOY_HOST}"
ssh_cmd="ssh ${ssh_opts[*]}"
release="/srv/umba/releases/${DEPLOY_SHA}"

echo "Deploying commit ${DEPLOY_SHA} to ${WEB_DEPLOY_HOST} (${release})"
ssh "${ssh_opts[@]}" "$target" "set -euo pipefail; mkdir -p '$release' /srv/umba/downloads"
rsync -az --delete --chmod=D755,F644 -e "$ssh_cmd" "$bundle/website/" "$target:$release/website/"
rsync -az --delete --chmod=D755,F644 -e "$ssh_cmd" "$bundle/console/" "$target:$release/console/"
rsync -az --delete --chmod=D755,F644 -e "$ssh_cmd" "$bundle/docs/" "$target:$release/docs/"
rsync -az --chmod=F644 -e "$ssh_cmd" "$bundle/Caddyfile" "$target:$release/Caddyfile"
if [[ -f "$bundle/deploy-manifest.json" ]]; then
  rsync -az --chmod=F644 -e "$ssh_cmd" "$bundle/deploy-manifest.json" "$target:$release/deploy-manifest.json"
fi

# Validate the new Caddyfile first, then atomically switch symlinks and reload.
# If the switch or reload fails, restore the previous symlink targets.
ssh "${ssh_opts[@]}" "$target" bash -s -- "$release" <<'REMOTE'
set -euo pipefail
release=$1
for part in website console docs; do
  test -f "$release/$part/index.html"
done
sudo -n caddy validate --config "$release/Caddyfile" --adapter caddyfile >/dev/null
previous_website=$(readlink /srv/umba/website 2>/dev/null || true)
previous_console=$(readlink /srv/umba/console 2>/dev/null || true)
previous_docs=$(readlink /srv/umba/docs 2>/dev/null || true)
restore() {
  if [[ -n "$previous_website" ]]; then ln -sfn "$previous_website" /srv/umba/website; fi
  if [[ -n "$previous_console" ]]; then ln -sfn "$previous_console" /srv/umba/console; fi
  if [[ -n "$previous_docs" ]]; then ln -sfn "$previous_docs" /srv/umba/docs; fi
}
trap restore ERR
ln -sfn "$release/website" /srv/umba/website
ln -sfn "$release/console" /srv/umba/console
ln -sfn "$release/docs" /srv/umba/docs
sudo -n install -m 0644 "$release/Caddyfile" /etc/caddy/Caddyfile
sudo -n systemctl reload caddy
trap - ERR
REMOTE

echo "Web deployment complete for ${DEPLOY_SHA}."
