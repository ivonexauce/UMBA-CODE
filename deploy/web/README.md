# Web hosting for UMBA CODE

**Status:** configuration and deployment automation prepared and locally tested.
No DNS record, TLS certificate, host deployment or public hostname has been
created or changed. All four hostnames currently return NXDOMAIN. Carrying out
any step below requires explicit owner authorisation and access to the
`umbaconsulting.com` DNS zone (currently managed at Hostinger).

## Hostnames and content

| Hostname | Caddy root | Source | Purpose |
| --- | --- | --- | --- |
| `code.umbaconsulting.com` | `/srv/umba/website` (symlink) | `apps/website/dist` | Marketing site, docs overview, honest download/release status |
| `app.code.umbaconsulting.com` | `/srv/umba/console` (symlink) | `apps/web-console/dist` | Read-only console preview; connects to a user-supplied engine URL |
| `docs.code.umbaconsulting.com` | `/srv/umba/docs` (symlink) | `apps/docs/dist` | Static Markdown documentation generated from `docs/*.md` |
| `downloads.code.umbaconsulting.com` | `/srv/umba/downloads` (persistent) | Release artifacts (none yet) | Immutable artifact host; directory listing disabled |

`deploy/compose/Caddyfile` is the separate single-host Compose TLS profile. This
directory is for the four static/dedicated subdomains and is installed at
`/etc/caddy/Caddyfile` on the web host.

## What is prepared in this repository

- `Caddyfile` — four site blocks with automatic HTTPS, HSTS, CSP
  `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`,
  `Referrer-Policy`, `Permissions-Policy`, clean routes, health endpoints at
  `/healthz`, conservative cache headers, no directory browsing, no `Server`
  header.
- `downloads/index.html` — honest placeholder stating no published artifacts
  exist yet.
- `plan.ts` — validates manual workflow dispatch, typed `DEPLOY` confirmation
  and dry-run default.
- `manifest.ts` — writes a per-file SHA-256 manifest for the static bundle.
- `deploy.sh` — fail-closed SSH/rsync deploy: uploads `website/`, `console/` and
  `docs/` into `/srv/umba/releases/<sha>/`, validates Caddy, atomically switches
  symlinks, installs the Caddyfile, reloads Caddy, and rolls symlinks back on
  failure. It never touches `/srv/umba/downloads`.
- `probe.ts` — live post-deploy probe for `/healthz`, `/` and the required
  security headers on all four hosts. It has no success path without live
  hosts.
- `web.test.ts` — local configuration/plan/probe/fail-closed checks.

## Deployment automation

`.github/workflows/umba-web-deploy.yml` is manual-only:

1. Default dispatch (`deploy=false`) is a **dry run**: it tests and builds the
   three static sites, copies `Caddyfile`, writes `deploy-manifest.json` with
   SHA-256 digests, and uploads a workflow artifact. It does not connect to any
   host.
2. Publishing requires `deploy=true`, `confirm=DEPLOY`, approval on the
   protected GitHub Environment `web-production`, and all deployment secrets.
   The deploy job fails closed when the environment has no required reviewer,
   when any secret is missing, or when host verification fails.

Required environment/secrets (configure in GitHub only after authorisation):

| Name | Kind | Purpose |
| --- | --- | --- |
| `web-production` | Environment | Required reviewers; `prevent_self_review` recommended |
| `WEB_PREFLIGHT_TOKEN` | Secret (optional) | Token that can read environment protection; falls back to `GITHUB_TOKEN` |
| `WEB_DEPLOY_HOST` | Secret | Web host IP/hostname |
| `WEB_DEPLOY_USER` | Secret | Restricted deploy user |
| `WEB_DEPLOY_SSH_KEY` | Secret | Private key for the restricted deploy user |
| `WEB_DEPLOY_KNOWN_HOSTS` | Secret | Pinned host key(s) for `WEB_DEPLOY_HOST` |
| `WEB_DEPLOY_PORT` | Secret (optional) | SSH port, default 22 |

The workflow writes the key and known-hosts to runner temp files with `0600`,
uses `StrictHostKeyChecking=yes` and `BatchMode=yes`, and deletes them on exit.

## Host bootstrap runbook (requires authorisation)

1. **DNS** — create records for `code`, `app.code`, `docs.code` and
   `downloads.code` under `umbaconsulting.com` pointing at the web host. Only
   A/AAAA or CNAME records are needed; Caddy obtains and renews certificates
   automatically once ports 80/443 are reachable. Do not change the apex,
   existing mail records or NS delegation. Verify with `dig +short` and wait for
   propagation before deploying.
2. **Host packages** — install Caddy (official repository), `rsync` and
   `sudo`. Create the unprivileged deploy user, add the CI public key to
   `~/.ssh/authorized_keys` with `restrict` and from= restrictions where the
   provider supports them.
3. **Directories** — create `/srv/umba/releases`, `/srv/umba/downloads` and copy
   `downloads/index.html` into `/srv/umba/downloads/index.html`. Ownership:
   deploy user owns `/srv/umba`; Caddy only needs read access.
4. **Limited sudoers** — allow only the commands `deploy.sh` needs, for example:
   ```
   deploy ALL=(root) NOPASSWD: /usr/bin/caddy validate *, /usr/bin/install -m 0644 /srv/umba/releases/*/Caddyfile /etc/caddy/Caddyfile, /bin/systemctl reload caddy
   ```
   Adjust paths to the host's `caddy`/`systemctl` locations. Do not grant a
   general shell.
5. **Install Caddyfile** — first deployment installs it through the workflow;
   validate on the host with `sudo caddy validate --config /etc/caddy/Caddyfile`.
   Ensure Caddy's systemd unit has read access to `/srv/umba`. If an ACME contact
   is required, configure it in the host's Caddy systemd environment; the
   repository ships no email address or account key.
6. **Firewall** — allow inbound TCP 80/443 only. Restrict SSH to known
   administrators/CI egress where possible.
7. **Deploy** — run the `UMBA web deploy` workflow with `deploy=true` and
   `confirm=DEPLOY` after review and environment approval. The workflow runs
   `probe.ts` against all four hosts and fails if headers or health checks do
   not match.
8. **Rollback** — redeploy the previous commit's workflow artifact (symlinks
   switch atomically), or on the host repoint `/srv/umba/{website,console,docs}`
   to the previous `/srv/umba/releases/<sha>/` directory and reload Caddy.
   Downloads are untouched by web deploys and must be rolled back separately per
   `docs/INCIDENT_RESPONSE.md`.

## Monitoring

Probe from outside the host on a schedule (for example an external uptime
monitor) using:

- `GET https://<host>/healthz` expecting `200` and body `ok`, with HSTS,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Content-Security-Policy: frame-ancestors 'none'`, `Referrer-Policy` and
  `Permissions-Policy`.
- TLS certificate expiry monitoring for all four hostnames (Caddy renews
  automatically; alert with at least 14 days remaining).
- HTTP → HTTPS redirect check for all four hostnames.
- Log shipping from Caddy's stdout/journald; alert on 5xx rate and repeated TLS
  issuance failures. No monitoring account or uptime check is configured by
  this repository.

Run the repository-side checks with:

```sh
cd deploy/web
bun test
bash -n deploy.sh
```
