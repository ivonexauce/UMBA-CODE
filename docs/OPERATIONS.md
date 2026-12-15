# UMBA CODE — Operations and Infrastructure Handover

**Status:** Operational documentation prepared from actual repository implementation. All commands validated against `deploy/`, `script/`, and `.github/workflows/`.  
**Branch:** `umba-rebrand`, HEAD `cd7511ce84`.  
**Deployment state:** Not deployed to production. Docker/Kubernetes/Helm manifests exist and render; hosted CI validates builds/scans/kind. No cluster, kubeconfig, or host exists yet.

---

## 1. Build artifacts

### 1.1 Engine (server) image

Dockerfiles:
- `deploy/docker/runtime.Dockerfile` — packages a prebuilt engine binary into a minimal `debian:bookworm-slim` runtime image. Base image pinned by digest: `debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e`.
- `deploy/docker/Dockerfile` — multi-stage: builds engine from source on `oven/bun:1.4.5`, copies binary to runtime stage.

Build command (runtime image, after building binary):
```sh
cd packages/cli
bun run script/build.ts --single --skip-web-ui --outdir=/tmp/umba-engine-bin
cd /tmp/umba-engine-bin
docker build -f /path/to/repo/deploy/docker/runtime.Dockerfile -t umba-code:local .
```

Build command (single-stage, from repo root):
```sh
docker build -f deploy/docker/Dockerfile -t umba-code:local \
  --build-arg OPENCODE_VERSION=2.5.1-umba.0 \
  --build-arg BUN_VERSION=1.4.5 .
```

### 1.2 Gateway image

```sh
docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:local .
```
Base image pinned by digest: `oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18`.  
Packages `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json`, `licenses/sbom.cdx.json`.

### 1.3 CLI archives

Built by `script/release/package-cli.ts` in the `UMBA release` workflow (dry-run by default). Five native targets: `linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`, `windows-x64`. Deterministic tar/zip archives with `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json`, `licenses/sbom.cdx.json`.

---

## 2. Docker Compose

File: `deploy/compose/compose.yaml` (base) with overlays:
- `deploy/compose/compose.dev.yaml` — build from checkout, loopback port `127.0.0.1:4096`
- `deploy/compose/compose.staging.yaml` — immutable staging tag, loopback port, resource limits, log rotation
- `deploy/compose/compose.prod.yaml` — immutable tag/digest required (`${UMBA_TAG:?}`), loopback port `127.0.0.1:4096`, resource limits, log rotation
- `deploy/compose/compose.gateway.yaml` — gateway service

Secrets: `deploy/compose/secrets/` is git-ignored. Create:
```sh
mkdir -p deploy/compose/secrets
openssl rand -base64 48 > deploy/compose/secrets/opencode_password.txt
chmod 600 deploy/compose/secrets/opencode_password.txt
```

TLS proxy (optional `--profile tls`): Caddy 2.10-alpine, `./Caddyfile` mounted, ports 80/443.

Usage:
```sh
# Dev
docker compose -f deploy/compose/compose.yaml -f deploy/compose/compose.dev.yaml up --build

# Staging (requires UMBA_TAG)
UMBA_IMAGE=ghcr.io/umba-consulting-engineers/umba-code UMBA_TAG=staging \
  docker compose -f deploy/compose/compose.yaml -f deploy/compose/compose.staging.yaml up -d

# Production (requires immutable UMBA_TAG)
UMBA_IMAGE=ghcr.io/umba-consulting-engineers/umba-code UMBA_TAG=v2.5.1-umba.1 \
  docker compose -f deploy/compose/compose.yaml -f deploy/compose/compose.prod.yaml up -d
```

Healthcheck: `CMD /usr/local/bin/umba-healthcheck`, interval 30s, timeout 5s, retries 5, start_period 60s.

Security: `read_only: true`, `tmpfs` for `/tmp` and `/root`, `security_opt: no-new-privileges:true`, `cap_drop: ALL`, non-root user `umba:umba` (10001), volumes `umba-data` and `umba-workspace`.

---

## 3. Kubernetes

### 3.1 Structure

```
deploy/kubernetes/
  base/                  # base resources (namespaced by overlay)
  kind-config.yaml       # disposable kind cluster for local testing
  optional/hpa.yaml      # HPA (disabled by default — SQLite single-writer)
  overlays/
    local/               # kind, NodePort, SQLite, hostPath PVs
    staging/             # staging namespace, nginx ingress, TLS placeholder
    production/          # production namespace, nginx ingress, gateway 3 replicas, PostgreSQL
    enterprise/          # enterprise namespace, gateway 3 replicas, PostgreSQL
```

### 3.2 Overlay validation (verified)

All overlays render with `kubectl kustomize`:
```sh
kubectl kustomize deploy/kubernetes/overlays/local
kubectl kustomize deploy/kubernetes/overlays/staging
kubectl kustomize deploy/kubernetes/overlays/production
kubectl kustomize deploy/kubernetes/overlays/enterprise
```

### 3.3 Local overlay (kind)

```sh
kind create cluster --name umba-code --config deploy/kubernetes/kind-config.yaml
# Build and load image
docker build -f deploy/docker/Dockerfile -t umba-code:dev .
kind load docker-image umba-code:dev --name umba-code
kubectl apply -k deploy/kubernetes/overlays/local
```
- Namespace `umba-code-local`
- SQLite (single replica, Recreate strategy)
- Static hostPath PVs under `/var/lib/umba-kind/` (Retain policy)
- Engine NodePort 30496, gateway NodePort 30809
- Network policy patched to allow `0.0.0.0/0` ingress (local only)

### 3.4 Production overlay

Key settings:
- Namespace `umba-code`
- Engine: 1 replica (SQLite single-writer), Recreate strategy
- Gateway: 3 replicas, RollingUpdate (`maxSurge: 1`, `maxUnavailable: 0`)
- PostgreSQL: `umba-postgres` StatefulSet, 1 replica, 10Gi PVC
- Gateway DB: `UMBA_GATEWAY_DATABASE=postgres`, `DATABASE_URL` via `secretKeyRef` → `umba-postgres-secrets`/`database-url`
- `UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES=0`, `ALLOW_INSECURE_ENGINES=0`, `COOKIE_SECURE=true`
- `PUBLIC_ORIGIN=https://app.code.umbaconsulting.com`
- Ingress: `app.code.umbaconsulting.com` (engine), `app.code.umbaconsulting.com` path `/api/gateway` (gateway), TLS placeholder `cert-manager.io/cluster-issuer: letsencrypt-prod` (commented out — enable after cert-manager installed)
- Secret generators: `umba-postgres-secrets`, `umba-gateway-secrets` (REPLACE_ME placeholders — operators replace before applying)
- `.gitignore` in overlays/ blocks `secrets/`, `*.secret`, `*.enc`, `*.age`, `kubeconfig*`

### 3.5 Secrets

Server password secret:
```sh
kubectl -n umba-code create secret generic umba-code-server-password \
  --from-literal=password="$(openssl rand -base64 48)"
```
Provider credentials:
```sh
kubectl -n umba-code create secret generic umba-code-provider-credentials \
  --from-literal=ANTHROPIC_API_KEY=... \
  --from-literal=OPENAI_API_KEY=...
```
Example template: `deploy/kubernetes/example/secrets.example.yaml` (do not commit real values).

In production, use External Secrets, Sealed Secrets, or SOPS instead of `kustomize secretGenerator` literals.

---

## 4. Helm

Chart: `deploy/helm/umba-code/`

Render (gateway enabled, non-production passwords):
```sh
helm template umba-test deploy/helm/umba-code --namespace umba-code \
  --set gateway.enabled=true \
  --set serverPassword="replace-me" \
  --set gateway.adminPassword="replace-me" \
  --set gateway.adminEmail="owner@example.com"
```

Values notes:
- `image.repository`: `ghcr.io/umba-consulting-engineers/umba-code`; `tag` preferred immutable; `digest` for pin-by-digest
- `replicaCount: 1` (SQLite single-writer); `autoscaling.enabled: false`
- `gateway.enabled: false` by default; enable with `gateway.enabled=true`
- `database.kind: sqlite` (default); `postgres` for multi-replica gateway
- `backup.enabled: true`, schedule `0 2 * * *`, retention 14 days
- `networkPolicy.enabled: true` — egress default-deny; HTTPS (443) and SSH (22) to non-RFC1918; DNS to kube-dns

---

## 5. PostgreSQL backup and recovery

### 5.1 Backup

CronJob `deploy/kubernetes/base/backup-cronjob.yaml`:
- Schedule: `0 2 * * *` UTC
- Uses `sqlite3 .backup` API (safe while server running, not a file copy)
- Verifies each snapshot with `PRAGMA integrity_check`
- Retention: deletes snapshots older than 14 days
- Volumes: `umba-code-data` (read), `umba-code-backup` (write), `tmp` (emptyDir 64Mi)
- Image: `ghcr.io/umba-consulting-engineers/umba-code:2.5.1-umba.0`

### 5.2 Restore procedure

1. Scale Deployment to zero:
   ```sh
   kubectl -n umba-code scale deployment umba-code --replicas=0
   ```
2. Copy snapshot to `/data/opencode/opencode.db` on the data volume.
3. Scale back up:
   ```sh
   kubectl -n umba-code scale deployment umba-code --replicas=1
   ```

### 5.3 Helm backup

Values: `backup.enabled=true`, `backup.schedule`, `backup.retentionDays`, `backup.size`.

---

## 6. Redis

**Not used.** The gateway rate limiter is in-memory per process (documented limitation S2). No Redis deployment exists in `deploy/`. Multi-replica gateway requires a shared rate limiter (Redis) or edge rate limiting — this is an open gap, not a deployed component. Do not document Redis as present.

---

## 7. Persistent storage

| Volume | Claim | Size (local) | Size (production) | AccessMode | Notes |
|---|---|---|---|---|---|
| `umba-code-data` | `umba-code-data` | 2Gi | 10Gi | RWO | Engine SQLite data |
| `umba-code-workspace` | `umba-code-workspace` | 10Gi | 50Gi | RWO | Workspace files |
| `umba-code-backup` | `umba-code-backup` | 5Gi | 20Gi | RWO | Backup snapshots |
| `umba-gateway-data` | `umba-gateway-data` | 2Gi | 50Gi | RWO | Gateway data (PostgreSQL or SQLite) |

Local overlay uses static hostPath PVs with `Retain` reclaim policy under `/var/lib/umba-kind/`. Production/staging rely on the cluster's default storage class.

---

## 8. Secret management

**Do not commit secrets.** Gitignored:
- `deploy/compose/.gitignore`: `secrets/`
- `deploy/kubernetes/overlays/.gitignore`: `secrets/`, `*.secret`, `*.enc`, `*.age`, `kubeconfig*`

Kubernetes secrets referenced:
- `umba-code-server-password` — server `OPENCODE_PASSWORD`
- `umba-code-provider-credentials` — model provider API keys
- `umba-gateway-secrets` — `gateway_admin_password`, `gateway_encryption_key`
- `umba-postgres-secrets` — `postgres_password`, `database-url`
- `umba-gateway-config` is a ConfigMap (non-sensitive gateway config only)

Production recommendation: External Secrets, Sealed Secrets, or SOPS. `kustomize secretGenerator` literals are `REPLACE_ME` placeholders.

GitHub secrets (repository settings, none configured yet):
- `APPLE_SIGNING_CERTIFICATE` + password, `APPLE_NOTARY_*`
- `WINDOWS_SIGNING_CERTIFICATE` + password
- `LINUX_GPG_PRIVATE_KEY` + `KEY_ID`
- `KUBE_CONFIG_STAGING`, `KUBE_CONFIG_PRODUCTION`
- `WEB_DEPLOY_SSH_KEY`, `WEB_DEPLOY_HOST`
- `UMBA_EVAL_API_KEY`, `UMBA_EVAL_MODEL`

---

## 9. Monitoring and logging

**Not deployed.** No observability stack exists in `deploy/`. Items to wire before production:
- Container stdout/stderr → log aggregation (gateway, engine)
- `/healthz` endpoint (engine: `/usr/local/bin/umba-healthcheck`; gateway: `GET /healthz`, `GET /readyz`)
- Uptime checks on all four hosts (`code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com`)
- Security-header verification probe (`deploy/web/probe.ts`)
- Backup success/failure alerts
- Trivy/Gitleaks/bun-audit scan result review

This is a documented gap (S15: no metrics/tracing/log shipping wired).

---

## 10. TLS and DNS

**DNS:** All four hostnames return NXDOMAIN (`code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com`). Apex `umbaconsulting.com` resolves. No DNS changes made or authorized.

**TLS:**
- Ingress templates reference `tls: secretName: umba-code-tls` / `umba-gateway-tls` with `cert-manager.io/cluster-issuer: letsencrypt-prod` commented out.
- Caddy `deploy/web/` config provides automatic HTTPS for static hosts.
- Compose `tls` profile uses Caddy 2.10-alpine.

No TLS certificate exists; no cert-manager installed; no DNS record created. DNS/hosting requires separate owner authorization.

---

## 11. Disaster recovery

| Scenario | Procedure |
|---|---|
| Engine pod crash | `readinessProbe`/`livenessProbe` restart container; `restart: unless-stopped` (Compose) |
| Node failure | Kubernetes reschedules pod; PVC reattaches (RWO, same zone) |
| Data corruption | Restore from `sqlite3 .backup` snapshot (see §5.2) |
| Full cluster loss | Rebuild cluster, reapply kustomize/helm, restore latest backup, repoint DNS |
| Signing key compromise | Rotate key, re-sign artifacts, revoke old key (INCIDENT_RESPONSE.md §4.5) |
| Bad release | Do not move/re-push tags; roll back deployment to previous immutable tag (INCIDENT_RESPONSE.md §4.4) |

**No production backup/restore test has been performed.** This is a documented gap.

---

## 12. Rollback procedures

### 12.1 Static web rollback (INCIDENT_RESPONSE.md §4.1)

```sh
# Repoint symlinks to previous release
sudo ln -sfn /srv/umbA/releases/<previous-sha>/website /srv/umbA/website
sudo ln -sfn /srv/umbA/releases/<previous-sha>/console /srv/umbA/console
sudo ln -sfn /srv/umbA/releases/<previous-sha>/docs /srv/umbA/docs
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```
Then `bun deploy/web/probe.ts` on all four hosts.

### 12.2 Container/cluster rollback (INCIDENT_RESPONSE.md §4.4)

- Identify affected tag/image digest/manifest entry.
- Do not run `UMBA deploy` with the affected tag; roll back any deployment using it.
- Re-deploy previous immutable tag/digest.
- Never move or re-push a tag; never overwrite a release asset.

### 12.3 Kubernetes rollback

```sh
kubectl -n umba-code rollout undo deployment/umba-code
kubectl -n umba-code rollout undo deployment/umba-gateway
```

---

## 13. Validation notes

All documented commands match repository implementation:
- `kubectl kustomize` renders all 4 overlays (verified)
- `helm template` renders chart with gateway enabled (verified)
- `bun deploy/web/probe.ts`, `plan.ts`, `manifest.ts` exist in `deploy/web/`
- `script/verify-kind.ts`, `script/verify-compose.ts` exist
- Dockerfiles use digest-pinned bases; gateway packages licence/notice/SBOM

**No production deployment, cluster, kubeconfig, DNS record, or TLS certificate exists.** All procedures above are ready to execute once infrastructure is authorized and provisioned.
