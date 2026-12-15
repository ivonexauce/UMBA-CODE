# UMBA CODE — Docker & Kubernetes Validation Procedures

**Baseline:** Branch `umba-rebrand`, commit `efdb9bf318`.  
**Status:** Procedures prepared. **Not executed** — no Docker host or Kubernetes cluster has been provisioned.  
**Classification:** Internal. Procedures are validated against repository implementation (`kubectl kustomize` and `helm template` render cleanly), but live execution requires infrastructure that has not been authorized.

---

## 1. Purpose

Document reproducible procedures for Docker Compose and Kubernetes deployment, persistent storage, backup/restore, and recovery. All procedures reference actual repository files in `deploy/`. No test is marked passed unless executed; all items below are **prepared, not executed**.

---

## 2. Docker Compose validation

### 2.1 Files referenced

| File | Purpose |
|---|---|
| `deploy/compose/compose.yaml` | Base Compose stack (engine service, volumes, networks, healthcheck) |
| `deploy/compose/compose.dev.yaml` | Development overlay (build from checkout, loopback port) |
| `deploy/compose/compose.staging.yaml` | Staging overlay (immutable staging tag, resource limits, log rotation) |
| `deploy/compose/compose.prod.yaml` | Production overlay (immutable tag/digest required, loopback port) |
| `deploy/compose/compose.gateway.yaml` | Gateway overlay (SQLite, loopback engine, single replica) |
| `deploy/compose/Caddyfile` | Optional TLS front door (Caddy 2.10-alpine, `--profile tls`) |
| `deploy/compose/.gitignore` | Ignores `deploy/compose/secrets/` |

### 2.2 Secret creation (not to be committed)

```sh
mkdir -p deploy/compose/secrets
openssl rand -base64 48 > deploy/compose/secrets/opencode_password.txt
chmod 600 deploy/compose/secrets/opencode_password.txt
```

**Never commit `deploy/compose/secrets/`.** It is git-ignored.

### 2.3 Development deployment (build from checkout)

```sh
docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.dev.yaml up --build
```

Expected result:
- Engine container starts on `127.0.0.1:4096`
- Healthcheck passes: `CMD /usr/local/bin/umba-healthcheck`
- `curl -u "opencode:$(cat deploy/compose/secrets/opencode_password.txt)" http://127.0.0.1:4096/api/info` → `200`

**Status:** Prepared — not executed (Docker daemon not running on audit host; container verification performed in hosted CI instead).

### 2.4 Staging deployment (immutable tag)

```sh
UMBA_IMAGE=ghcr.io/umba-consulting-engineers/umba-code UMBA_TAG=staging \
  docker compose -f deploy/compose/compose.yaml \
    -f deploy/compose/compose.staging.yaml up -d
```

**Status:** Prepared — not executed (requires GHCR image, which is not published; registry ownership unresolved).

### 2.5 Production deployment (immutable tag/digest required)

```sh
UMBA_IMAGE=ghcr.io/umba-consulting-engineers/umba-code UMBA_TAG=v2.5.1-umba.1 \
  docker compose -f deploy/compose/compose.yaml \
    -f deploy/compose/compose.prod.yaml up -d
```

**Status:** Prepared — not executed (requires owner authorization for publication; GHCR ownership unresolved).

### 2.5 Persistence and recovery

| Volume | Purpose | Persists across restart |
|---|---|---|
| `umba-data` | Engine SQLite data | Yes |
| `umba-workspace` | Workspace files | Yes |
| `caddy-data` / `caddy-config` | Caddy TLS data | Yes |

Recovery procedure:
1. `docker compose down` (stops containers, preserves volumes)
2. `docker compose up -d` (restarts containers, reattaches volumes)
3. Verify: `curl http://127.0.0.1:4096/api/info` → `200`

**Status:** Prepared — not executed.

---

## 3. Kubernetes validation

### 3.1 Structure

```
deploy/kubernetes/
  base/                  # Base resources (namespaced by overlay)
  kind-config.yaml       # Disposable kind cluster for local testing
  optional/hpa.yaml      # HPA (disabled by default — SQLite single-writer)
  overlays/
    local/               # kind, NodePort, SQLite, hostPath PVs
    staging/             # staging namespace, nginx ingress, TLS placeholder
    production/          # production namespace, nginx ingress, gateway 3 replicas, PostgreSQL
    enterprise/          # enterprise namespace, gateway 3 replicas, PostgreSQL
```

### 3.2 Kustomize render validation (executed)

All overlays render successfully with `kubectl kustomize`:

```sh
kubectl kustomize deploy/kubernetes/overlays/local
kubectl kustomize deploy/kubernetes/overlays/staging
kubectl kustomize deploy/kubernetes/overlays/production
kubectl kustomize deploy/kubernetes/overlays/enterprise
```

**Status:** Executed — rendered cleanly (no errors). This is static validation only; no cluster was provisioned.

### 3.3 Helm chart validation (executed)

```sh
helm template umba-test deploy/helm/umba-code --namespace umba-code \
  --set gateway.enabled=true \
  --set serverPassword="replace-me" \
  --set gateway.adminPassword="replace-me" \
  --set gateway.adminEmail="owner@example.com"
```

**Status:** Executed — rendered cleanly (no errors). This is static validation only; no cluster was provisioned.

### 3.4 Local overlay (kind) deployment procedure

```sh
kind create cluster --name umba-code --config deploy/kubernetes/kind-config.yaml
docker build -f deploy/docker/Dockerfile -t umba-code:dev .
kind load docker-image umba-code:dev --name umba-code
kubectl apply -k deploy/kubernetes/overlays/local
```

Expected result:
- Namespace `umba-code-local` created
- Engine Deployment: 1 replica, Recreate strategy, SQLite
- Gateway Deployment: 1 replica, SQLite
- Engine NodePort 30496, gateway NodePort 30809
- Static hostPath PVs under `/var/lib/umba-kind/` (Retain policy)

**Status:** Prepared — not executed (requires Docker daemon and kind; not available on audit host).

### 3.5 Production overlay security properties

| Property | Value |
|---|---|
| Engine replicas | 1 (SQLite single-writer, Recreate strategy) |
| Gateway replicas | 3 (RollingUpdate, maxSurge: 1, maxUnavailable: 0) |
| Gateway database | PostgreSQL (`UMBA_GATEWAY_DATABASE=postgres`) |
| `DATABASE_URL` source | `secretKeyRef` → `umba-postgres-secrets` / `database-url` (credentials out of ConfigMap) |
| `ALLOW_LOOPBACK_ENGINES` | `0` |
| `ALLOW_INSECURE_ENGINES` | `0` |
| `COOKIE_SECURE` | `true` |
| `PUBLIC_ORIGIN` | `https://app.code.umbaconsulting.com` |
| Gateway data PVC | 50Gi |
| Ingress TLS | `cert-manager.io/cluster-issuer: letsencrypt-prod` (commented out — enable after cert-manager installed) |
| Secret generators | `umba-postgres-secrets`, `umba-gateway-secrets` (REPLACE_ME placeholders) |

**Status:** Prepared — not executed (requires cluster, kubeconfig secrets, DNS/TLS, owner authorization).

### 3.6 Secret management

Server password:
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

**Production recommendation:** External Secrets, Sealed Secrets, or SOPS instead of `kustomize secretGenerator` literals.

**Status:** Prepared — not executed (requires cluster access; no secrets committed).

---

## 4. Backup and disaster recovery

### 4.1 Backup (CronJob)

File: `deploy/kubernetes/base/backup-cronjob.yaml`
- Schedule: `0 2 * * *` UTC
- Uses `sqlite3 .backup` API (safe while server running)
- Verifies each snapshot with `PRAGMA integrity_check`
- Retention: deletes snapshots older than 14 days

### 4.2 Restore procedure

1. `kubectl -n umba-code scale deployment umba-code --replicas=0`
2. Copy snapshot to `/data/opencode/opencode.db` on the data volume
3. `kubectl -n umba-code scale deployment umba-code --replicas=1`

**Status:** Prepared — not executed (requires cluster; no backup/restore test performed against live cluster).

### 4.3 Helm backup

Values: `backup.enabled=true`, `backup.schedule`, `backup.retentionDays`, `backup.size`.

---

## 5. Rollback procedures

### 5.1 Static web rollback

```sh
sudo ln -sfn /srv/umba/releases/<previous-sha>/website /srv/umba/website
sudo ln -sfn /srv/umba/releases/<previous-sha>/console /srv/umba/console
sudo ln -sfn /srv/umba/releases/<previous-sha>/docs /srv/umba/docs
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```

**Status:** Prepared — not executed (no web host deployed; DNS returns NXDOMAIN).

### 5.2 Container/cluster rollback

```sh
kubectl -n umba-code rollout undo deployment/umba-code
kubectl -n umba-code rollout undo deployment/umba-gateway
```

**Status:** Prepared — not executed (requires cluster).

### 5.3 Release rollback

Published tags and images are immutable. Do not move or re-push a tag. Roll back by re-deploying the previous immutable tag/digest.

**Status:** Prepared — not executed (no releases published).

---

## 6. Validation summary

| Validation | Method | Status | Evidence |
|---|---|---|---|
| `kubectl kustomize` — all 4 overlays | Static render | Executed — clean | `kubectl kustomize deploy/kubernetes/overlays/{local,staging,production,enterprise}` |
| `helm template` — chart with gateway | Static render | Executed — clean | `helm template umba-test deploy/helm/umba-code --set gateway.enabled=true ...` |
| Docker Compose dev deployment | Live execution | Prepared — not executed | Requires Docker daemon (not running on audit host) |
| Kubernetes local overlay (kind) | Live execution | Prepared — not executed | Requires Docker + kind |
| Production overlay deployment | Live execution | Prepared — not executed | Requires cluster, kubeconfig, owner authorization |
| Backup/restore test | Live execution | Prepared — not executed | Requires cluster; no test performed against live cluster |
| Rollback procedure | Live execution | Prepared — not executed | Requires cluster; no rollback exercised |

---

## 7. Authorization blockers

| Blocker | Owner action required |
|---|---|
| Docker host provisioning | None (local development only) — but not authorized on audit host |
| Kubernetes cluster / kubeconfig secrets | Owner authorization for cluster access and secret configuration |
| DNS/TLS for `app.code.umbaconsulting.com` | Owner authorization for DNS changes |
| GHCR image publication | Owner authorization + org ownership resolved |
| cert-manager / Let's Encrypt issuer | Owner authorization for TLS infrastructure |

---

## 8. Next action

**Stop for owner approval.** Owner to review authorization blockers before any Docker/Kubernetes validation environment is provisioned.
