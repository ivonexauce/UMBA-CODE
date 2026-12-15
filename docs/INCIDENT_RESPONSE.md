# UMBA CODE — Incident Response and Rollback Runbook

**Status:** runbook prepared from the repository's deployment and release
assets. There is no production deployment, hosted gateway, published image,
download host or on-call rotation yet, so no live incident has occurred and no
paging/monitoring account is configured. This document defines the procedure to
follow once services are authorised and deployed.

Related documents: [RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md) ·
[DEPLOYMENT.md](DEPLOYMENT.md) · [RELEASING.md](RELEASING.md) ·
[SECURITY_VERIFICATION_PLAN.md](SECURITY_VERIFICATION_PLAN.md).

## 1. Severity levels

| Severity | Definition | Examples | Initial response target |
| --- | --- | --- | --- |
| SEV1 | Active compromise, data loss/exposure, or full public outage | Signing key or gateway key compromise, unauthorised image published, production database destroyed, auth bypass exploited | Immediate containment; notify owner/incident commander within 30 minutes |
| SEV2 | Major feature outage or serious security weakness without confirmed compromise | Gateway down for all users, production engine unavailable, release asset checksum mismatch, critical vulnerability in published image | Triage within 1 hour; mitigation same day |
| SEV3 | Partial degradation or limited-impact defect | One web host returning errors, single workspace failure, broken non-critical route, failed scheduled scan | Triage within 1 business day |
| SEV4 | Low-impact issue / hygiene | Documentation error, misleading status copy, non-blocking scanner warning | Normal backlog with owner |

Targets are planning commitments for when an on-call owner exists; they are not
an SLA today.

## 2. Roles

- **Incident commander:** coordinates response, decides containment and
  rollback, owns the incident timeline. Default: repository owner or delegate.
- **Operator:** executes rollback/deploy commands and credential rotation.
- **Security lead:** leads investigation for suspected compromise, coordinates
  disclosure and external reporting if required.
- **Scribe:** records timestamps, commands, evidence hashes and decisions in a
  private incident log (never paste secrets into it).

One person may fill several roles in a small team, but approval for destructive
or public actions still follows [RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md).

## 3. Detection and intake

Signals include: failed `UMBA verify` or `UMBA release` runs, `UMBA web deploy`
post-deploy probe failures, external uptime checks on `/healthz` and TLS expiry,
container/FS/dependency scan findings, GitHub security advisories, provider
dependency advisories, user reports, gateway audit anomalies, or failed
backup/restore checks.

Intake route: private GitHub security advisories on the UMBA repository for
authorised collaborators, or UMBA Consulting Engineers contact via
[umbaconsulting.com](https://umbaconsulting.com). Do not use upstream OpenCode
contacts for UMBA CODE incidents. Never include live secrets, customer data or
raw credentials in reports; redact and share through an approved private channel.

## 4. Playbooks

### 4.1 Web hosting incident or bad static deployment

Static sites are deployed by `.github/workflows/umba-web-deploy.yml` to
`/srv/umba/releases/<sha>/{website,console,docs}` with symlinks
`/srv/umba/{website,console,docs}` and a validated `/etc/caddy/Caddyfile`.
`/srv/umba/downloads` is persistent and is never modified by a web deploy.

1. Confirm scope with `bun deploy/web/probe.ts` (all four hosts) and Caddy logs
   (`journalctl -u caddy`).
2. **Rollback static content:** re-run `UMBA web deploy` from the previous known
   good commit (requires environment approval and secrets), or on the host
   repoint the three symlinks to the previous `/srv/umba/releases/<sha>/`
   directories and reload Caddy:
   ```sh
   sudo ln -sfn /srv/umba/releases/<previous-sha>/website /srv/umba/website
   sudo ln -sfn /srv/umba/releases/<previous-sha>/console /srv/umba/console
   sudo ln -sfn /srv/umba/releases/<previous-sha>/docs /srv/umba/docs
   sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   sudo systemctl reload caddy
   ```
3. If TLS issuance fails, verify DNS points at the host and ports 80/443 are
   reachable; do not switch to self-signed certificates on public hosts.
4. If a bad download artifact was uploaded to `/srv/umba/downloads`, remove only
   that filename after recording its SHA-256 in the incident log, update the
   website catalogue to remove/disable the affected download, and publish a
   corrected notice. Never replace an existing file under the same URL; publish
   a new filename/version.
5. Re-run `bun deploy/web/probe.ts` and confirm health + security headers on all
   four hosts before closing.

### 4.2 Release defect, bad image or bad CLI archive

Published tags, images and release assets are immutable. Do not move or re-push
a tag and do not overwrite an asset.

1. Identify the affected tag, image digest and manifest entry
   (`release-manifest.json`, `SHA256SUMS`, `cosign verify`).
2. Stop promotion/deployment of the affected tag: do not run `UMBA deploy` with
   it; roll back any deployment that already uses it (§4.4).
3. With owner approval, mark the GitHub release as a pre-release or publish a
   security advisory/release note stating the defect and safe version. Deleting
   a release asset is a last resort; if deleted, preserve the manifest,
   checksums and advisory in the incident record.
4. If an image manifest itself is compromised, remove the tag/package version
   from GHCR (owner/org admin only) and verify remaining tags resolve to
   expected digests. Keyless signatures are tied to workflow identity and
   commit; rotate/disable the workflow environment and review recent runs.
5. Fix forward on a new patch version (`v<upstream>-umba.<n+1>` / new gateway
   patch) through all gates in [RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md),
   including a verified dry-run before publication.
6. For a CLI archive defect, publish a new version; the download catalogue must
   not point users at the withdrawn build. If a checksum/signature mismatch is
   found on a live asset (SEV2), treat as suspected compromise until provenance
   is confirmed.

### 4.3 Signing key, token or credential compromise

Assume any secret exposed to logs, artifacts, a compromised runner or a
third-party service is compromised. Rotate first, investigate second.

| Credential | Immediate containment | Replacement |
| --- | --- | --- |
| `APPLE_NOTARY_KEY` / Apple certificate | Revoke App Store Connect API key at Apple; remove GitHub environment secret | Issue new key/certificate; update protected environment secret |
| `WINDOWS_SIGNING_CERTIFICATE` / password | Revoke certificate with issuing CA/HSM and remove secret | Issue new Authenticode certificate; verify `signtool` timestamping |
| `LINUX_GPG_PRIVATE_KEY` | Revoke key using revocation certificate; remove secret | Generate new key, publish new fingerprint in release notes |
| `GITHUB_TOKEN` / workflow tokens | Cancel running workflows; review workflow runs/audit log; rotate any PAT/secrets | Least-privilege tokens; re-enable workflows |
| GHCR package write / org token | Remove collaborator/token access; inspect package versions | New scoped token; enforce preflight ownership check |
| Gateway admin password / `GATEWAY_ENCRYPTION_KEY` / admin token | Revoke sessions (disable/rotate admin, invalidate cookies), rotate admin password, re-encrypt or rotate encryption key per gateway docs | Restore from backup if needed; audit log review |
| `KUBE_CONFIG_STAGING` / `KUBE_CONFIG_PRODUCTION` | Revoke kubeconfig token/certificate at cluster; remove secret | Issue new short-lived credential, minimise RBAC |
| `WEB_DEPLOY_SSH_KEY` | Remove public key from `authorized_keys`; check host logs | New keypair, update known_hosts if host changed |
| `UMBA_EVAL_API_KEY` | Revoke key at provider; remove secret | New approved provider key |
| `RELEASE_PREFLIGHT_TOKEN` | Revoke GitHub token; remove secret | New read-only token or rely on `GITHUB_TOKEN` |

After containment, verify published signatures/releases for unauthorised
changes, preserve audit logs, and decide on public advisory/notification with
the repository owner. Never commit replacement secrets.

### 4.4 Gateway/engine deployment rollback and data restore

`UMBA deploy` rolls back both `deployment/umba-code` and `deployment/umba-gateway`
to their previous ReplicaSets when a rollout fails. That does **not** reverse
in-process database migrations.

SQLite (engine / single-replica gateway):

1. Stop new writes: scale `deployment/umba-code` to 0 or stop the Compose
   service.
2. Restore the pre-deployment snapshot created by the `umba-code-backup`
   CronJob (validated with `PRAGMA integrity_check`) or a host `sqlite3 .backup`
   snapshot. Never `cp` a live database file.
3. Roll back the image to the previous immutable tag, start the workload, verify
   authenticated `/api/info` and a known session/workspace, then close.

PostgreSQL (enterprise/production overlays):

1. Stop gateway replicas or put them in maintenance mode.
2. Restore the pre-deployment PostgreSQL backup/PITR snapshot into a new
   database/instance, verify integrity and migrations, then point the gateway at
   the restored database via the environment's secret/config.
3. Roll back the gateway Deployment to the previous immutable image tag.
4. Verify `healthz`, login, workspace listing and a proxied engine call.
5. Record which data window was lost and notify users if applicable.

No production PostgreSQL restore has been exercised against a real cluster;
validate the backup/restore procedure in staging before customer production.

### 4.5 Suspected agent abuse / secret exfiltration / gateway auth incident

1. Contain: disable the affected gateway user/workspace sessions (logout or
   disable user revokes sessions), rotate the engine password and gateway
   encryption key if exposure is possible, remove affected API keys at the
   provider, isolate the workspace/container/VM (the agent is not sandboxed).
2. Preserve evidence: gateway audit log export, engine logs, browser bridge
   audit log (`~/.umba-code`), CI run logs, relevant commands without secrets.
3. Assess scope: which workspaces/providers were reachable, what credentials
   were present in the environment, whether untrusted repository/browser content
   triggered the action. Browser content is data, not instructions; login,
   2FA, CAPTCHA and payment steps always require human handoff.
4. Fix forward (policy/permission/config/code), add a regression test or eval
   case, and disclose to affected parties per legal/owner guidance.

### 4.6 Supply chain / dependency advisory

If a critical/high advisory affects a shipped dependency:

1. Confirm exposure in the built artifacts/images (Trivy image/FS scan + SBOM
   inventory).
2. Patch/upgrade or apply mitigation; rebuild through `UMBA verify` and
   `UMBA release` dry-run.
3. If a published artifact is affected, publish a security advisory and a fixed
   version; withdraw affected download links from the website catalogue.
4. Record the exception/decision and expiry if a fix is not yet possible.

### 4.7 CI runner or workflow failure

A failed `UMBA verify`, `UMBA release` or `UMBA web deploy` run never publishes
or deploys on failure (publish jobs depend on verification; deploy is gated on
successful plan/build and protected environment). Triage the failed job log,
fix and re-run on the same commit. Disk exhaustion (ENOSPC) in image jobs is a
known runner constraint; do not mask failures with `continue-on-error` or
`|| true`. If a workflow file is suspected compromised, disable it, review the
diff and rotate any environment secrets it could read.

## 5. Communications

- Keep an internal timeline with timestamps in UTC, affected versions/hosts,
  detection source, containment actions, evidence locations and decisions.
- Notify the repository owner immediately for SEV1/SEV2. Use private channels
  until disclosure is approved.
- Public communication (status page/release advisory) is an owner-approved
  action; state facts and remediation, avoid speculation and never disclose
  personal data or credentials. There is no status page or SLA channel today.
- For personal data breaches or legally notifiable incidents, the owner takes
  legal advice on regulator/customer notification timelines.

## 6. Post-incident review

For SEV1/SEV2 and any security incident, complete a blameless postmortem within
5 business days containing: summary, impact, timeline, root cause, detection
gaps, what went well, corrective actions with owners and due dates, and whether
a readiness assessment/governance gate must change. Track actions to closure;
add regression tests (including eval cases where model policy was involved) and
record evidence in `docs/PRODUCTION_READINESS_ASSESSMENT.md` or the relevant
runbook. Do not close an incident until containment is verified and evidence is
retained.

## 7. Current readiness gaps

- No production deployment, monitoring/alerting, on-call rotation, status page
  or incident contact mailbox is configured.
- No external security review/pentest has been performed; the disclosure route
  is private repository advisories and the UMBA Consulting Engineers website.
- Backups/restores have been verified locally for SQLite/kind only, not for
  production PostgreSQL; see [DEPLOYMENT.md](DEPLOYMENT.md).
- Signing credentials and protected environments do not exist yet, so rotation
  procedures above are untested in this repository.
