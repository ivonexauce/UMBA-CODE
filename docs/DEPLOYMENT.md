# UMBA CODE deployment guide

UMBA CODE runs the upstream OpenCode engine headless (`opencode serve`) inside a
container. This guide covers the deployment assets in this repository:

| Path | Purpose |
| --- | --- |
| `deploy/docker/Dockerfile` | Multi-stage production image (Debian build, Debian slim runtime) |
| `deploy/docker/entrypoint.sh` | Fail-closed startup: no password, no server |
| `deploy/docker/healthcheck.sh` | Authenticated `/api/info` probe |
| `deploy/docker/gateway.Dockerfile` | Non-root gateway image (UID 10001), read-only root filesystem, healthcheck |
| `deploy/compose/compose.gateway.yaml` | Gateway overlay: SQLite, loopback engine, single replica |
| `deploy/kubernetes/base` | Kustomize base: Deployment, Service, PVCs, probes, NetworkPolicy, PDB, backup CronJob, plus gateway Deployment/Service/ConfigMap/PVC and PostgreSQL StatefulSet/Service |
| `deploy/kubernetes/overlays` | Local (kind, SQLite), Enterprise (PostgreSQL, 3 replicas) and Production (PostgreSQL, 3 replicas, TLS ingress) overlays |
| `deploy/helm/umba-code` | Helm chart for the same workload, with `gateway.enabled` sub-component |
| `packages/devops` | Local control plane: audited, approval-gated Docker/Compose/Kubernetes operations |
| `deploy/web` | Caddy hosting configuration, atomic deploy script, host probe and runbook for `code.`, `app.code.`, `docs.code.` and `downloads.code.umbaconsulting.com` |
| `.github/workflows` | Verify, release, deploy, web-deploy and agent-evaluation pipelines |

The deployment story is deliberately conservative. The engine stores sessions in
SQLite, a single-writer database, so the engine Deployment runs one replica with
a `Recreate` strategy. The separate gateway Deployment supports SQLite (single
replica) or PostgreSQL; the enterprise and production overlays render three
gateway replicas with PostgreSQL, but that multi-replica configuration has not
been exercised against a live cluster. Horizontal autoscaling exists only as a
gated, opt-in file and is refused by the chart while SQLite is selected.

**Availability (15 December 2026):** the verify, release dry-run, web-deploy
dry-run and agent-evaluation workflows have executed in hosted CI; the exact
runs and results are recorded in `docs/PRODUCTION_READINESS_ASSESSMENT.md`.
Earlier local verification below remains local evidence only. No production
deployment, published image, tag, release, TLS ingress or signed artifact
exists; the public hostnames do not resolve, the repository is private, and
GHCR publication is blocked on registry ownership and owner authorization. See
`docs/PRODUCTION_READINESS_ASSESSMENT.md`.

## 1. Build the image

```sh
docker build -f deploy/docker/Dockerfile -t umba-code:dev .
```

Artefacts:

- one statically compiled native `opencode` binary for the build platform,
- no upstream web UI bundle (`--skip-web-ui`); UMBA CODE supplies its own console,
- runtime user `umba` (UID/GID 10001), read-only root filesystem compatible,
- `tini` as PID 1, `git`, `openssh-client`, `sqlite3`, `curl`.

The release workflow defines `linux/amd64` and `linux/arm64` engine and gateway
image builds on matching native runners so native packages match the target;
cross-compiling is avoided. The non-publishing dry-run path executed in hosted
CI (evidence in `docs/PRODUCTION_READINESS_ASSESSMENT.md`); the publish path
(push-by-digest, multi-arch manifest, cosign signing, protected `release`
environment) remains unexecuted because GHCR ownership is unresolved and
publication is not authorized.

## 2. Compose

Create the server password secret once:

```sh
mkdir -p deploy/compose/secrets
openssl rand -base64 48 > deploy/compose/secrets/opencode_password.txt
chmod 600 deploy/compose/secrets/opencode_password.txt
```

Development (builds from this checkout and publishes the API on loopback):

```sh
docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.dev.yaml up --build
curl -u "opencode:$(cat deploy/compose/secrets/opencode_password.txt)" \
  http://127.0.0.1:4096/api/info
```

Staging:

```sh
UMBA_TAG=staging docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.staging.yaml up -d
```

Production requires an explicit immutable tag or digest and does not publish a
public port:

```sh
UMBA_IMAGE=ghcr.io/umba-consulting-engineers/umba-code \
UMBA_TAG=v2.5.1-umba.1 \
docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.prod.yaml up -d
```

TLS with Caddy (Let's Encrypt, automatic certificate management):

```sh
UMBA_DOMAIN=app.code.umbaconsulting.com \
docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.prod.yaml --profile tls up -d
```

Caddy disables response buffering and timeouts for the event stream and terminal
WebSockets. The optional TLS profile is a convenience for single-host
deployments; an external load balancer is equally valid.

State lives in the `umba-data` and `umba-workspace` volumes. `docker compose
down` keeps them; `down -v` destroys them.

## 2b. Gateway overlay (Compose)

The gateway is a separate service that authenticates users, registers workspaces
(pointing at running engines), and proxies a curated engine API with RBAC and
audit. It does not share the engine's SQLite volume.

Create the gateway admin password secret once:

```sh
mkdir -p deploy/compose/secrets
openssl rand -base64 48 > deploy/compose/secrets/gateway_admin_password.txt
chmod 600 deploy/compose/secrets/gateway_admin_password.txt
```

Development (build both images from this checkout; engine URL on the Compose
network, plain HTTP allowed only inside the private network). The gateway
overlay references `ghcr.io/umba-consulting-engineers/umba-gateway:dev`, which
has not been published, so build the gateway image locally and point Compose at
it (`UMBA_GATEWAY_IMAGE` is the repository, `UMBA_TAG` is the tag):

```sh
docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:dev .
UMBA_GATEWAY_IMAGE=umba-gateway UMBA_TAG=dev \
  docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.dev.yaml \
  -f deploy/compose/compose.gateway.yaml \
  -p umba-code up -d --build
```

The gateway listens on `127.0.0.1:8090` (override with
`UMBA_GATEWAY_LOOPBACK_PORT`). Sign in as the configured admin, then add a
workspace:

```sh
curl -s -c gw.cookies -X POST http://127.0.0.1:8090/api/gateway/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"owner@example.com","password":"<gateway admin password>"}'
CSRF=$(awk '$6=="umba_gateway_csrf"{print $7}' gw.cookies)
curl -s -b gw.cookies -X POST http://127.0.0.1:8090/api/gateway/workspaces \
  -H 'content-type: application/json' -H "x-umba-csrf: $CSRF" \
  -d '{"name":"Local","engineUrl":"http://umba-code:4096","enginePassword":"<engine password>"}'
```

Proxy calls use the returned workspace ID:

```sh
curl -s -b gw.cookies "http://127.0.0.1:8090/api/gateway/workspaces/<id>/engine/session"
```

Fail-closed behaviour: without `UMBA_GATEWAY_ADMIN_*` or a bootstrap token the
gateway exits with status 1 and serves nothing.

## 3. Kubernetes (Kustomize)

```sh
# Local kind cluster
kind create cluster --name umba-code --config deploy/kubernetes/kind-config.yaml
docker build -f deploy/docker/Dockerfile -t umba-code:dev .
kind load docker-image umba-code:dev --name umba-code

kubectl create namespace umba-code-local
kubectl -n umba-code-local create secret generic umba-code-server-password \
  --from-literal=password="$(openssl rand -base64 48)"
kubectl apply -k deploy/kubernetes/overlays/local
kubectl -n umba-code-local rollout status deployment/umba-code --timeout=5m
```

The local overlay maps NodePort `30496` on `127.0.0.1` and adds a local-only
ingress allowance to the NetworkPolicy so host traffic can reach the NodePort.
`kubectl port-forward` works without the mapping. It uses SQLite, so the base
PostgreSQL StatefulSet is removed from this overlay; the enterprise and
production overlays keep it.

`bun script/verify-kind.ts` performs the full local check: it builds nothing,
loads the two `:dev` images, deletes stale namespace/PV/data state, applies the
local overlay, waits for both rollouts, verifies every PVC is Bound, checks
engine authentication, then logs into the gateway and proxies an engine request.
It requires `kind create cluster --name umba-code` and both images loaded first;
the command sequence is in the script header. HostPath data under
`/var/lib/umba-kind` is disposable and wiped at the start of each run.

Staging and production:

```sh
kubectl apply -k deploy/kubernetes/overlays/staging
kubectl apply -k deploy/kubernetes/overlays/production
```

Gateway overlays:

- `overlays/local` — SQLite gateway, one replica, NodePort `30809`, loopback and insecure engine URLs enabled (local only).
- `overlays/enterprise` — PostgreSQL gateway, three replicas, RollingUpdate, secure cookies, HTTPS origins.
- `overlays/production` — PostgreSQL gateway, three replicas, RollingUpdate, secure cookies, TLS ingress at `app.code.umbaconsulting.com/api/gateway`.

Set an immutable image tag before applying in a deployment pipeline:

```sh
cd deploy/kubernetes/overlays/production
kustomize edit set image \
  ghcr.io/umba-consulting-engineers/umba-code=ghcr.io/umba-consulting-engineers/umba-code:v2.5.1-umba.1 \
  ghcr.io/umba-consulting-engineers/umba-gateway=ghcr.io/umba-consulting-engineers/umba-gateway:v0.1.0
kustomize build . | kubectl apply -f -
```

The base includes:

- a dedicated ServiceAccount with no API token automounted,
- non-root UID/GID 10001, `RuntimeDefault` seccomp, all capabilities dropped,
- read-only root filesystem with an `emptyDir` at `/tmp`,
- startup, readiness and liveness probes that authenticate against `/api/info`,
- requests/limits with an ephemeral-storage bound,
- a default-deny NetworkPolicy: ingress only from the ingress namespace and the
  pod itself; egress only DNS, HTTPS and SSH, with private ranges excluded,
- a PodDisruptionBudget that permits drains without pretending one replica is
  highly available,
- a nightly online SQLite backup (`sqlite3 .backup` plus `integrity_check`) with
  14-day retention.

Secrets are never committed. Create them out of band (External Secrets, Sealed
Secrets, SOPS) using `deploy/kubernetes/example/secrets.example.yaml` only as a
shape reference.

## 4. Helm

```sh
helm lint deploy/helm/umba-code --set serverPassword=verify
helm template umba deploy/helm/umba-code --namespace umba-code \
  --set existingSecret=umba-code-server-password > rendered.yaml
kubectl apply -f rendered.yaml
```

The chart mirrors the Kustomize base and adds:

- `existingSecret` / `serverPassword` (the template fails when neither is set),
- optional provider-credential secret or existing secret,
- configurable ingress with cert-manager annotation support,
- configurable storage classes, sizes and existing claims,
- backup retention and schedule,
- a hard `fail` when `autoscaling.enabled=true` while `replicaCount` is 1, because
  SQLite cannot be shared across replicas.

Gateway sub-component (opt-in):

```sh
helm template umba deploy/helm/umba-code --namespace umba-code \
  --set gateway.enabled=true \
  --set gateway.adminPassword='<min-12-chars>' \
  --set gateway.adminEmail='owner@example.com' \
  --set database.kind=postgres \
  --set database.url='postgres://postgres:<pw>@umba-postgres:5432/umba_gateway' \
  --set serverPassword='<engine password>' \
  > rendered.yaml
kubectl apply -f rendered.yaml
```

- `gateway.enabled` deploys the gateway ServiceAccount, ConfigMap, Secret, PVC, Deployment, Service and optional Ingress.
- `database.kind=sqlite` forces `replicaCount: 1` and `Recreate` (single-writer).
- `database.kind=postgres` enables multiple gateway replicas with RollingUpdate.
- `gateway.existingSecret` / `gateway.adminPassword` supply the admin password; the template fails when neither is set.
- `gateway.ingress.enabled=true` adds a TLS ingress at `gateway.ingress.path` (default `/api/gateway`).

## 5. Backups and restore

The CronJob copies the live database with SQLite's backup API, verifies
`PRAGMA integrity_check`, then deletes snapshots older than the retention
window. Snapshots land on the `umba-code-backup` PVC.

Restore:

```sh
kubectl -n umba-code scale deployment/umba-code --replicas=0
kubectl -n umba-code run restore --rm -it --image=... --overrides=... -- sh
# Inside the pod: copy the chosen snapshot over /data/opencode/opencode.db
kubectl -n umba-code scale deployment/umba-code --replicas=1
```

For a host backup, stop writes or use the same `sqlite3 .backup` command against
the volume; never copy a live database file with `cp`.

## 6. Upgrades and rollback

Kubernetes:

```sh
kubectl -n umba-code set image deployment/umba-code server=...:v2.5.1-umba.2
kubectl -n umba-code rollout status deployment/umba-code --timeout=10m
kubectl -n umba-code rollout undo deployment/umba-code   # against the Recreate revision history
```

Compose with an immutable tag:

```sh
UMBA_TAG=v2.5.1-umba.2 docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.prod.yaml up -d
```

Database migrations run in-process on startup. Because SQLite is single-writer
and the Deployment uses `Recreate`, a failed start leaves the previous ReplicaSet
available for rollback. Back up before every production upgrade.

## 7. Observability

- Container logs go to stdout/stderr; both Compose overlays bound log size.
- Health is the authenticated `/api/info`, used by Docker `HEALTHCHECK` and all
  Kubernetes probes.
- `kubectl events`, `kubectl logs`, `kubectl rollout status` and Docker logs are
  exposed through `umba-devops` with redaction and output caps.
- Metrics scraping, tracing export and log shipping are not wired in this phase;
  add sidecars or an OpenTelemetry collector before claiming production
  observability.

## 8. CI/CD

**Execution status (reassessed 15 December 2026):** five UMBA workflows are
registered and active on `ivonexauce/UMBA-CODE`: `UMBA verify`, `UMBA release`,
`UMBA deploy`, `UMBA web deploy` and `UMBA evals`. `UMBA verify` passed all seven
jobs on commit `26d2ef86d5` (run `49545996431`) and was re-run for the later
release-engineering commit; `UMBA release` (dry-run), `UMBA web deploy`
(non-deploying dry-run) and `UMBA evals` executed in hosted CI without
publishing, deploying or contacting a model provider. Failed intermediate runs
are retained. No tag, GHCR image, GitHub release or hosted deployment exists;
cosign publish signing has not been exercised. The repository is private,
commits are unsigned, the branch is unprotected and GitHub reports zero
configured environments.

`.github/workflows/umba-verify.yml` runs seven jobs: lint/typecheck, licence
freshness, release-tooling tests, action pinning, actionlint over all five
workflows, blocking CRITICAL dependency audit (`bun audit --audit-level=critical`;
full JSON advisory report uploaded), application tests (CLI, website, console,
mobile preflight, docs site, web hosting config, agent eval tests/self-test and
BLOCKED real-mode report, gateway tests/typecheck, extension tests/build,
typechecks), required PostgreSQL integration (unmasked), engine and gateway
image builds, gateway fail-closed and Compose smoke, Trivy image scans
(CRITICAL blocks, HIGH reported), a disposable kind deployment, Compose/Helm/
Kustomize/kubeconform manifest validation, and Gitleaks plus Trivy filesystem
scans (CRITICAL blocks, HIGH SARIF uploaded). Runner-disk cleanup steps keep the
image, scan and kind jobs within the native runner's disk budget.

`.github/workflows/umba-release.yml` is dry-run by default. Publishing requires
`publish=true`, the typed confirmation `PUBLISH <tag>`, the protected `release`
environment and signing secrets; tag pushes always run dry-run. It builds
native `linux/amd64` and `linux/arm64` engine and gateway images (dry-run loads
locally; publish pushes by digest), creates signed multi-arch manifests with
cosign keyless signing on publish, builds five CLI archives (linux-x64,
linux-arm64, darwin-arm64, darwin-x64, windows-x64) with clean-install,
upgrade and uninstall smoke tests, packages a reproducible unsigned Chrome
extension preview ZIP, assembles `release-manifest.json` and `SHA256SUMS`, and
signs checksums on publish. Every archive packages `LICENSE`, `NOTICE`,
`THIRD_PARTY_NOTICES.md`, `licenses/inventory.json` and
`licenses/sbom.cdx.json`. Unsigned desktop and mobile binaries are never
attached. Signing hooks fail closed when Apple notarisation, Windows
Authenticode or Linux signing secrets are missing; those credentials are not
configured.

`.github/workflows/umba-deploy.yml` is manual, requires typing `DEPLOY`, writes a
short-lived kubeconfig from `KUBE_CONFIG_STAGING`/`KUBE_CONFIG_PRODUCTION`,
validates immutable engine and gateway tags, dry-runs server-side, applies,
waits for both deployments to roll out, and rolls back both on failure. It has
never executed; the `staging` and `production` GitHub Environments, required
reviewers and kubeconfig secrets do not exist.

`.github/workflows/umba-web-deploy.yml` is manual and dry-run by default. It
builds the website, web console and docs bundles with `deploy/web`, validates
Caddy configuration and tests; deployment requires `deploy=true`, typed
confirmation `DEPLOY`, restricted `web-production` environment, SSH credentials,
atomic release symlink swap, Caddy validate/reload and a post-deploy probe. The
dry-run passed in hosted CI; no deployment or DNS change has been performed.

`.github/workflows/umba-evals.yml` runs manually and weekly, executes the
deterministic agent-policy harness tests and self-test, and attempts the real
provider-backed mode. Without `UMBA_EVAL_API_KEY` and `UMBA_EVAL_MODEL` the real
mode reports `BLOCKED` (no provider contacted, cases skipped) and uploads the
report artifact; this is not counted as a pass.

Required repository secrets:

| Secret | Used by |
| --- | --- |
| `KUBE_CONFIG_STAGING` | deploy workflow, base64 kubeconfig |
| `KUBE_CONFIG_PRODUCTION` | deploy workflow, base64 kubeconfig |

GHCR uses the workflow `GITHUB_TOKEN`; no PAT is stored.

## 9. DevOps control plane

`packages/devops` gives the operator and the agent a shared, audited interface for
Docker, Compose and Kubernetes. It is not a web dashboard yet; it is a CLI and an
MCP server that the UMBA console can call.

```sh
cd packages/devops
bun run src/cli.ts init --project "$PWD/../.." --role operator \
  --image-repository ghcr.io/umba-consulting-engineers/umba-code
# edit ~/.umba-code/devops.json to add environments
bun run src/cli.ts status
bun run src/cli.ts docker ps
bun run src/cli.ts deploy staging          # creates a pending request
bun run src/cli.ts approve req_xxx         # interactive, admin only
bun run src/cli.ts apply req_xxx           # executes the approved plan
```

Design rules:

- roles: `viewer` reads, `operator` requests builds/deploys/rollbacks, `admin`
  approves and applies. Approval and application are separate commands.
- a request captures the exact argv at creation time; approval cannot change it.
- production requests require the exact phrase `APPROVE PRODUCTION`, typed in a
  terminal (non-TTY stdin is refused).
- the agent-facing MCP server exposes reads and request creation only. There is no
  MCP tool to approve or apply, so an agent cannot approve its own deployment.
- commands run without a shell, from an allowlisted environment, with a timeout,
  output caps, credential redaction and namespace/context/tag pinning.
- Docker inspect strips `Env`, `Cmd`, `Entrypoint`; Kubernetes tooling never reads
  Secret data.
- every read, request, approval, rejection and apply writes a JSONL audit record
  under `~/.umba-code/devops.audit.jsonl`.
- a lock file prevents two concurrent applies.

Credentials stay in the operator's environment (`KUBECONFIG`, `DOCKER_*`,
`SSH_AUTH_SOCK`); the tool inherits only that allowlist and never stores provider
keys.

## 10. Known limits

- Engine storage is SQLite (single writer): one engine replica with `Recreate`.
  The gateway supports SQLite (single replica) or PostgreSQL (enterprise and
  production overlays render three replicas), but multi-replica consistency and
  failover have not been tested in a live cluster.
- No built-in metrics or tracing endpoint; use the platform's collector.
- The Compose TLS profile is single-host and not a substitute for a load balancer.
- The deploy workflow needs a reachable cluster, environment secrets, protected
  environments and published images; none exists in this repository, and the
  workflow has never executed.
- No hosted website, console, gateway or downloadable artefacts exist; the
  public hostnames return NXDOMAIN. Hosting configuration, a dry-run deployment
  workflow and built static bundles exist in source only.
- Windows containers are not supported; the runtime image is Debian-based.

## 11. Verification record (14 December 2026, local developer machine)

Environment: macOS arm64, Docker 29.9.3, kind v0.33.0, kubectl 1.34 client,
Helm v4.3.0. The kind cluster and its volumes were deleted after the run; the
`umba-code:dev` image was kept. **Scope:** every row below is local verification
on that machine. None of it constitutes hosted CI verification or a production
deployment. Later hosted CI verification and dry runs are recorded in
`docs/PRODUCTION_READINESS_ASSESSMENT.md`; no release, registry image or public
DNS record exists.

| Check | Command | Observed result |
| --- | --- | --- |
| Image build | `docker build -f deploy/docker/Dockerfile -t umba-code:dev .` | exit 0, 642 MB image, frozen lockfile install |
| Fail-closed start | `docker run --rm umba-code:dev` | exit 1: "set OPENCODE_PASSWORD or OPENCODE_PASSWORD_FILE" |
| Runtime auth | run with `OPENCODE_PASSWORD` | health `healthy`; `/api/info` 401 unauthenticated, 200 authenticated; version `2.5.1-umba.dev` |
| Runtime user | `docker exec … id` | `uid=10001(umba)` |
| Stop | `docker stop -t 20 …` | exit 143; upstream `packages/cli/src/index.ts` deliberately maps SIGTERM teardown to 143 |
| Compose | `docker compose -f deploy/compose/compose.yaml -f deploy/compose/compose.dev.yaml up -d --no-build` | container healthy, 401/200 auth, session created in `/workspace` and listed |
| Kind apply | `kind create cluster …`; `kubectl apply -k deploy/kubernetes/overlays/local` | rollout completed, pod 1/1 ready |
| Cluster API | `curl -u opencode:… http://127.0.0.1:30496/api/info` | 401 unauthenticated, 200 authenticated, session created |
| Pod security | `kubectl get pod -o jsonpath=…` | non-root, read-only root filesystem, all capabilities dropped, `RuntimeDefault` seccomp |
| Backup | `kubectl create job --from=cronjob/umba-code-backup …` | 1.2 MB snapshot, `PRAGMA integrity_check` returned `ok`, retention applied |
| Restore | scale to 0, copy snapshot over the data volume, scale to 1 | previously deleted session reappeared in `/api/session` |
| Rollout | `kubectl rollout restart`; `kubectl rollout undo` | both completed; SQLite data survived both pods |
| Gateway fail-closed | `docker run --rm umba-gateway:dev` | exit 1: "Set UMBA_GATEWAY_ADMIN_EMAIL..." |
| Gateway auth | Docker run with `UMBA_GATEWAY_ADMIN_*` | health `ok`; `/api/info` 401/200; login 200; session cookie HttpOnly+CSRF |
| Gateway engine proxy | Compose stack + real `opencode serve` engine | workspace created; `/engine/info` returns `2.5.1-umba.dev`; cross-workspace `404`; viewer write `403`; engine down `503 workspace_offline`; SSE stream `200 text/event-stream` |
| Gateway PostgreSQL | Disposable `postgres:17.6` container | migration runs; user created and authenticated; workspace isolation; data intact across reconnect; container removed after test |
| Gateway image | `docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:dev .` | exit 0, non-root UID 10001, read-only root, healthcheck passes |

Not exercised in this record: the production ingress/TLS overlay, hosted CI,
multi-node failure injection, and external-database scaling beyond a single
disposable PostgreSQL container. SQLite remains single-writer, so one replica
with `Recreate` is still the required default for SQLite mode.
