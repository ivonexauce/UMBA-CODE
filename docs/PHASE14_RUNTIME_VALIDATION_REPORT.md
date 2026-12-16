# UMBA CODE — Phase 14: Docker/Kubernetes/DevOps Production Behaviour

**Report date:** 16 December 2026  
**Branch / HEAD:** `umba-rebrand` @ `56ca3cd928646f86b8808180fefcca42ceb83bda`  
**Classification:** Internal engineering assessment. Static validation only.  
**Verdict contribution:** Production runtime behaviour is **unverified**; this phase does not support production qualification.

---

## 1. What was and was not executed

| Evidence level | Status |
|---|---|
| Source existence | Deployment assets present: `deploy/docker`, `deploy/compose`, `deploy/kubernetes` (base + four overlays), `deploy/helm`, `deploy/web`, `packages/devops` |
| Local static verification | Helm chart re-rendered cleanly on 16 Dec 2026 with the documented flags (`helm v4.3.0+gbec5b06`); Dockerfile change reviewed statically; Compose/Kubernetes manifests reviewed statically |
| Hosted CI verification | `UMBA verify` run `49614045170` and earlier runs: image builds, Compose smoke, kind deployment, manifest checks — all on older commits. No newer run exists because of the GitHub billing/spending-limit block |
| Runtime execution | **None in this phase.** No Docker daemon, `kind`, `caddy`, `kubectl`, `kustomize`, cluster, SSH target or DNS zone is available or authorized |

`kubectl kustomize` could not be re-executed locally on 16 Dec 2026 (`kubectl: command not found`; no standalone `kustomize` binary). The four overlays previously rendered cleanly in hosted CI and during Phase 8; that evidence remains valid only for those commits and is not a current local render.

---

## 2. Static control inventory

| Area | Control present in repository | Static result |
|---|---|---|
| Multi-stage builds | `deploy/docker/Dockerfile` and `runtime.Dockerfile` separate build/runtime; `gateway.Dockerfile` copies only gateway source and package manifest | Reviewed |
| Non-root runtime | `runtime.Dockerfile` now `USER umba` (UID 10001) with pre-owned `/data`, `/workspace`, `/config/opencode`; gateway image `USER 10001:10001`; K8s `runAsNonRoot` + `runAsUser/runAsGroup/fsGroup 10001` | Reviewed; runtime image Trivy DS-0002 cleared on re-scan |
| Read-only root filesystem | K8s base sets `readOnlyRootFilesystem: true` for engine, gateway, backup job and PostgreSQL; `/tmp` mounted as `emptyDir`; Compose gateway sets `read_only: true` with tmpfs | Static only |
| Health checks | Compose healthcheck + `healthcheck.sh`; gateway image HEALTHCHECK; K8s startup/readiness/liveness probes | Static only |
| Persistent storage | PVCs for engine data/workspace, gateway data, PostgreSQL and backups; named volumes in Compose | Static only |
| Compose networking | `umba` network shared by engine/gateway; engine port on loopback in dev/prod overlays; gateway on loopback | Static only |
| Backup/restore | CronJob + backup PVC + documented procedures | Not executed |
| Upgrade/rollback | Documented deployment procedures; production overlay uses immutable tags and RollingUpdate for gateway | Not executed |
| Kustomize overlays | `local`, `staging`, `production`, `enterprise` present; production uses `secretKeyRef` for the gateway database URL and `REPLACE_ME` placeholders | Earlier renders clean; not re-rendered locally |
| Helm | Chart renders cleanly with gateway enabled and required password values (re-run this phase) | **Locally verified (render only)** |
| PostgreSQL integration | Base gateway supports `UMBA_GATEWAY_DATABASE=postgres`; disposable PostgreSQL adapter test passes in gateway tests; production overlay selects postgres | Live PostgreSQL not exercised in a cluster |
| Secret injection | `_FILE` conventions, K8s secret volumes (`0440`), `secretKeyRef`, Helm `existingSecret` values | Static only |
| Network policy | Base policy + Helm template with ingress namespace/egress values | Not enforced/tested |
| Ingress/TLS | Production `ingress.yaml` and `gateway-ingress.yaml`; Caddy configs in `deploy/compose` and `deploy/web` | Not deployed; hostnames NXDOMAIN |
| Resources/scaling | Resource requests/limits, optional HPA, PDB manifests, gateway 3 replicas with RollingUpdate in production | Not exercised |
| Monitoring/logging | Structured JSON gateway logs and operational docs; no live central log/monitoring/alerting stack | Not deployed |

---

## 3. Required runtime validation (blocked, not claimed)

None of the following was executed in this phase. Each requires authorized tooling/infrastructure and, for production, explicit owner authorization:

1. Build both images and verify multi-arch manifests and digests.
2. Start the runtime engine image as UID 10001; confirm no root process, read-only rootfs behaviour, writable `/data`/`/workspace`, and authenticated health probe.
3. Start the gateway image as UID 10001; confirm `/data` persistence and health check.
4. Compose stack: engine + gateway on the private network, loopback exposure, secrets via `_FILE`, health-gated startup, restart behaviour.
5. Backup and restore round trip, including SQLite and PostgreSQL paths.
6. Upgrade and rollback with immutable tags; verify PVC reuse and data integrity.
7. Apply all four Kustomize overlays and the Helm chart to a disposable cluster; validate rendered security contexts, secrets, network policies, ingress and PDBs.
8. PostgreSQL-backed gateway with 3 replicas; session/credential sharing via the same encryption key; rate-limit behaviour across replicas.
9. Ingress/TLS termination, security headers, HSTS and HTTPS enforcement against a live host.
10. Horizontal scaling, rolling update, pod disruption, load, failure injection and recovery.

Local blockers: no Docker daemon, `kind`, `kubectl`, `kustomize`, `caddy`, cluster or host. Hosted blocker: GitHub account billing/spending limit rejects all `UMBA verify` runs after `212f38fb4b`. External blockers: DNS/hosting authorization, GHCR org ownership and protected-environment reviewers.

---

## 4. Relation to the pilot

The controlled pilot is **source-based on loopback** (`127.0.0.1`), not Docker/Kubernetes. Its procedures are in `docs/PILOT_OPERATIONS_LOG.md` and remain unexecuted pending Phase 11 owner approval. The Compose/Kubernetes stack is a deployment target prepared for later qualification; it is not the pilot topology. `docs/PILOT_SECURITY_REVIEW.md` §2.3 records the important distinction: the Compose gateway intentionally keeps private ranges enabled to reach `http://umba-code:4096`, whereas the pilot must set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`.

---

## 5. Conclusion

Static review found no new blocking defect in the deployment assets, and the runtime image root-user finding was fixed. However, **runtime Docker/Kubernetes production behaviour remains unverified**. No statement in this report should be read as "Docker/Kubernetes validation passed"; only Helm rendering is locally verified in this phase, and the earlier image/kind evidence belongs to older hosted commits.
