# UMBA CODE — Phase 16: Hosting and Observability Readiness

**Report date:** 16 December 2026  
**Branch / HEAD:** `umba-rebrand` @ `56ca3cd928646f86b8808180fefcca42ceb83bda`  
**Classification:** Internal engineering assessment. No DNS, host, certificate or monitoring resource was created or changed.  
**Verdict contribution:** Hosting and observability are **prepared but unverified**; they do not support production qualification.

---

## 1. Prepared configuration

| Hostname | Purpose | Root | Configuration |
|---|---|---|---|
| `code.umbaconsulting.com` | Marketing site / docs overview | `/srv/umba/website` (atomic symlink) | `deploy/web/Caddyfile` |
| `app.code.umbaconsulting.com` | Read-only console preview | `/srv/umba/console` (atomic symlink) | `deploy/web/Caddyfile` |
| `docs.code.umbaconsulting.com` | Static generated docs | `/srv/umba/docs` (atomic symlink) | `deploy/web/Caddyfile` |
| `downloads.code.umbaconsulting.com` | Immutable artefact host | `/srv/umba/downloads` (persistent, never touched by web deploys) | `deploy/web/Caddyfile`, honest placeholder `index.html` |

Caddy configuration includes automatic HTTPS, HTTP→HTTPS redirect, HSTS, `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, conservative cache headers, `/healthz` per host, no directory browsing and no `Server` header.

`deploy/web/deploy.sh` is fail-closed: uploads to `/srv/umba/releases/<sha>/`, validates Caddy, switches symlinks atomically, reloads Caddy and rolls back on failure. The `UMBA web deploy` workflow is manual-only; `deploy=false` is the default dry run and `deploy=true` requires the typed confirmation `DEPLOY` plus an approved protected environment.

---

## 2. Evidence and status

| Area | Evidence | Status |
|---|---|---|
| Configuration tests | `deploy/web/web.test.ts` — 9 tests / 77 expects covering Caddy hosts, security headers, plan validation, probe behaviour and fail-closed paths | **Local verification pass** |
| Dry-run deployment | Hosted `UMBA web deploy` run `49552172791` (`deploy=false`): built website/console/docs + 72-file hosting bundle and manifest | **Hosted verification (dry-run only)** |
| Live probe | `deploy/web/probe.ts` checks `/healthz`, `/` and required headers on all four hosts; it has no success path without live hosts | **Not executed** — hosts NXDOMAIN |
| DNS | All four hostnames return NXDOMAIN | **Blocked** — owner authorization and DNS-zone access required |
| TLS | Caddy automatic HTTPS designed; no certificate issued | **Not deployed** |
| Host access | `web-production` environment exists but has no required reviewers (GitHub plan 403/404); no SSH key, known-hosts or host user | **Blocked** |
| Live security headers | Configured in Caddyfile; no live response observed | **Unverified** |

No DNS record, TLS certificate, Caddy installation, SSH key, host directory or deployment was created or changed in this phase.

---

## 3. Monitoring, logging and alerting

| Area | Prepared | Status |
|---|---|---|
| Host probes | External `/healthz` checks per hostname, body `ok`, with header assertions in `probe.ts` | Procedure prepared; no monitor configured |
| TLS expiry | Alert at ≥14 days remaining; Caddy renews automatically | Procedure prepared; no alert configured |
| Gateway logs | Structured JSON with request id, actor, workspace, status, duration and IP (`server.ts`) | Present in source; no central collector |
| Engine logs | Container logs via Compose/K8s; `docs/OPERATIONS.md` §9 | Procedure prepared; no live sink |
| Centralized logs / dashboards | Not implemented | **Blocked** — no host, cluster or log platform authorized |
| Alerts | Backup success/failure, certificate expiry, health probe and HTTP→HTTPS checks listed in `docs/OPERATIONS.md` §9 and this document | **Prepared only**; no alerting route or on-call rota |
| Incident response | `docs/INCIDENT_RESPONSE.md` §§1–7 covers severity, roles, intake, web/release/credential/gateway/agent/supply-chain/CI playbooks and post-incident review | Prepared; no live incident exercised |

---

## 4. Backup, DR, capacity and cost

| Area | Prepared | Status |
|---|---|---|
| Application backup | K8s CronJob, schedule `0 2 * * *`, 14-day retention; `sqlite3 .backup` safe snapshot API; backup PVC 5Gi/20Gi; Helm values `backup.schedule`/`retentionDays` | Static config; **no live backup/restore test** |
| PostgreSQL backup | Documented in `docs/OPERATIONS.md` §5 | Not executed against a live database |
| Downloads host | Persistent and excluded from web deploys; rollback documented separately | Not deployed |
| DR | `docs/OPERATIONS.md` §11: rebuild cluster, reapply Kustomize/Helm, restore snapshot, repoint DNS | Procedure only; DNS/hosting unauthorized |
| Capacity/resources | Compose prod limits (8 CPU/12 GB, pids 4096), K8s requests/limits, gateway 3 replicas, resource sizing documented | Static only; no load test |
| Cost | No paid infrastructure provisioned; no budget approved; hosting cost unknown (DNS/host/VPS/ACME/cert monitoring) | **Owner decision required**; no purchase made |

---

## 5. Required owner actions

1. Authorize DNS changes for exactly the four subdomains under `umbaconsulting.com`; do not delegate by engineering.
2. Authorize host provisioning and the `web-production` environment reviewers/secrets; current GitHub plan prevents reviewer rules.
3. Approve a cost budget for host, DNS and monitoring services before any purchase.
4. Authorize live TLS/header/redirect probes and the deployment itself; no deployment has been requested or performed.
5. Commission external uptime/TLS monitoring and define an on-call rota before production launch.

---

## 6. Conclusion

Hosting configuration, deploy automation, rollback, probe logic, incident playbooks and backup procedures are present and locally tested where testable. The dry-run deployment is hosted-verified on an older commit. **No live host, DNS record, certificate, monitor or alert exists**, so HTTPS enforcement, security headers, backup/restore, DR and capacity behaviour remain unverified. This phase provides preparation only and must not be reported as a deployed or production-ready hosting stack.
