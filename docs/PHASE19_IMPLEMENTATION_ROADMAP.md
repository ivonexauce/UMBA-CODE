# UMBA CODE — Phase 19: Implementation Roadmap

**Assessment date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `a52077788a`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged)  
**Classification:** Internal engineering planning. No code changes proposed.

---

## 1. Purpose

This roadmap converts the `PHASE19_COMPONENT_INTEGRATION_MATRIX.md` inventory into a phased sequence of work. It is the third companion to `docs/PHASE19_STRATEGIC_ARCHITECTURE_ASSESSMENT.md`.

**Three phases are defined:**

| Phase | Objective | Entry condition |
|---|---|---|
| **Pilot** (Phase 19.1) | Validate the core integration loop on loopback: engine + gateway + terminal + file access + single agent workflow | Phase 18 owner authorization (G6–G8, D1–D5) complete; GitHub billing resolved; hosted CI green on pilot commit |
| **Pre-production** (Phase 19.2) | Extend to multi-tenancy: IDE integration, Kubernetes workload isolation, plugin sandboxing, identity bridge | Pilot evidence register complete; pilot exit criteria met; owner pre-production authorization |
| **Production-gated** (Phase 19.3) | Public readiness: SSO/MSSO, immutable audit, signed releases, Helm production overlay, monitoring | Independent penetration test passed; signing credentials provisioned; GHCR/org ownership resolved; DNS/hosting authorized |

**Constraint:** This roadmap is a planning artifact. It does not authorize implementation, deployment, publication, or any change to the production-readiness verdict. No code changes are proposed in this document.

---

## 2. Pilot Phase (Phase 19.1)

**Objective:** Validate that an authorized evaluator can install from source, configure, start, operate, and shut down the engine and gateway on macOS ARM64, with terminal and file access through the gateway.

**Entry condition:** Phase 18 owner authorization complete (G6–G8, D1–D5), GitHub billing resolved, hosted `UMBA verify` green on pilot commit.

| # | Component | Classification | Work description | Depends on | Exit evidence |
|---|---|---|---|---|---|
| 1.1 | Gateway WebSocket terminal proxy | Requires integration | Expose process-daemon PTY sessions through gateway as authenticated WebSocket endpoints, gated by workspace role | Process daemon (already implemented); gateway auth (already implemented) | Local test: terminal session starts, accepts commands, returns output |
| 1.2 | Workspace filesystem sandboxing | Requires original UMBA development | Path confinement to `/workspace`; no traversal outside workspace root | File access (partially implemented); workspace (already implemented) | Local test: file read within workspace succeeds; outside workspace rejected |
| 1.3 | PTY session persistence across reconnects | Requires original UMBA development | Terminal session survives client reconnect; output replay on rejoin | Process daemon bounded replay (already implemented) | Local test: reconnect replays last N lines |
| 1.4 | Terminal audit logging | Requires original UMBA development | Command + output streamed to gateway audit store | Gateway audit log (already implemented) | Local test: audit entry contains command and output |
| 1.5 | Agent delegation protocol (architect → engineer → reviewer → approver → operator) | Requires original UMBA development | Explicit state machine with recorded transitions; status tracking and handoff artifacts | Agent definitions (already implemented); event bus (already implemented) | Local test: delegation flow completes with recorded transitions |
| 1.6 | Quality-control gate | Requires original UMBA development | Deploy blocked until reviewer + security approval recorded | Reviewer agent (already implemented); security agent (already implemented) | Local test: deploy request rejected without approvals |
| 1.7 | Plugin capability manifest | Requires original UMBA development | Plugin declares capabilities before agent grant | Plugin system (already implemented); skill system (already implemented) | Local test: plugin with undeclared capability is not granted to agent |

**Pilot success criteria:**
- All 1.1–1.7 implemented and locally verified.
- Hosted `UMBA verify` green on pilot commit (run ID recorded).
- Owner signs pilot exit criteria (G8).

**Pilot output:** Updated `docs/PILOT_EVIDENCE_REGISTER.md` with executed evidence entries. No production deployment.

---

## 3. Pre-Production Phase (Phase 19.2)

**Objective:** Extend the validated pilot to multi-tenancy: IDE integration, Kubernetes workload isolation, plugin sandboxing, and identity bridge.

**Entry condition:** Pilot exit criteria met; owner pre-production authorization; no production deployment.

| # | Component | Classification | Work description | Depends on | Exit evidence |
|---|---|---|---|---|---|
| 2.1 | OIDC/SAML IdP bridge | Requires original UMBA development | Connect external IdP to UMBA roles; map IdP groups to UMBA roles | Identity package (empty placeholder) | Local test: IdP login maps to UMBA admin role |
| 2.2 | Multi-tenant namespace isolation | Requires original UMBA development | Per-project K8s namespace; resource quotas; network policies between namespaces | K8s base manifests (already implemented); Helm chart (already implemented) | Local kind test: namespace A cannot reach namespace B |
| 2.3 | IDE integration (Code Server / Remix) | Requires integration | Embed IDE as iframe/service behind gateway auth; mounted under `/api/gateway/workspaces/<id>/ide/` | Web console (partially implemented); gateway proxy (already implemented) | Local test: IDE loads within workspace context; RBAC enforced |
| 2.4 | Dev Compose environment profiles | Requires integration | Dev Compose profile with IDE service + terminal daemon sidecar; per-developer isolation | Compose dev (already implemented); Dockerfiles (already implemented) | Local test: `compose.dev.yaml` with IDE starts on loopback |
| 2.5 | Plugin sandboxing | Requires original UMBA development | Capability-based permissions (network, filesystem, subprocess) | Plugin capability manifest (1.7) | Local test: sandboxed plugin cannot access host filesystem |
| 2.6 | Secret injection into dev environments | Requires integration | DevOps CLI fetches secrets at runtime; never stores on disk | Env secrets (already implemented); credential types (already implemented) | Local test: secret injected as `_FILE` at container start |
| 2.7 | Project lifecycle state machine | Requires original UMBA development | init → active → archived → deleted with owner/admin gates | Project schema (already implemented); workspace schema (already implemented) | Local test: state transitions enforced with role gates |
| 2.8 | Project templates | Requires original UMBA development | Language/framework/infra templates for new projects | Project lifecycle (2.7) | Local test: template creates project with expected structure |
| 2.9 | Workload identity | Requires original UMBA development | K8s service account per workspace | Multi-tenant namespace isolation (2.2) | Local kind test: workload uses workspace service account |
| 2.10 | PodSecurityPolicy/restricted PSA | Requires integration | Restricted PSA for all UMBA workloads | K8s base manifests (already implemented) | Local kind test: workloads run non-root, read-only rootfs |

**Pre-production success criteria:**
- All 2.1–2.10 implemented and locally verified on kind (no production cluster).
- No production deployment; no public release; no DNS changes.

**Pre-production output:** Updated `docs/DOCKER_KUBERNETES_VALIDATION.md` with kind cluster results. No production deployment.

---

## 4. Production-Gated Phase (Phase 19.3)

**Objective:** Achieve public readiness only after all gates are satisfied.

**Entry condition:** Independent penetration test passed; signing credentials provisioned; GHCR/org ownership resolved; DNS/hosting authorized; owner production authorization.

| # | Component | Classification | Work description | Depends on | Exit evidence |
|---|---|---|---|---|---|
| 3.1 | MFA/SSO/password reset | Requires original UMBA development | Multi-factor auth, SSO flows, password reset with rate limiting | OIDC/SAML IdP bridge (2.1) | Local test: MFA enrollment and challenge |
| 3.2 | Session rotation / idle timeout | Requires original UMBA development | Session rotation on suspicious activity; idle timeout | Gateway auth (already implemented) | Local test: session expires after idle period |
| 3.3 | Immutable audit log | Requires original UMBA development | WORM audit storage with retention policy | Gateway audit log (already implemented) | Local test: audit entry cannot be modified/deleted |
| 3.4 | Signed releases (macOS/Windows/Linux) | Requires original UMBA development | Notarization, Authenticode, GPG signing with credentials | Signing credentials (owner-provided) | Local test: signature verifies on all platforms |
| 3.5 | GHCR publication | Requires original UMBA development | Multi-arch image push with cosign signing and SBOM | GHCR/org ownership (owner-resolved) | Local test: image digest published and verified |
| 3.6 | DNS/hosting deployment | Requires original UMBA development | Caddy on authorized host; TLS certificates; security headers live | DNS/hosting authorization (owner-provided) | Local probe: `/healthz` returns 200 with security headers |
| 3.7 | Centralized monitoring/logging/alerting | Requires original UMBA development | Central log sink, dashboards, alerts, on-call rota | Not implemented | Local test: alert fires on health check failure |
| 3.8 | Live backup/restore test | Requires original UMBA development | PostgreSQL + SQLite backup/restore on production-like cluster | K8s production overlay (already implemented) | Local kind test: backup restores to consistent state |

**Production-gated success criteria:**
- All 3.1–3.8 implemented and verified.
- Owner production authorization recorded.
- Production-readiness verdict changed from NO-GO to GO (owner decision, not engineering assertion).

---

## 5. Phase Dependency Graph

```
Phase 18 (owner authorization) 
        │
        ▼
Phase 19.1 (pilot: loopback, terminal, file, agent workflow)
        │
        ▼
Phase 19.2 (pre-production: multi-tenant, IDE, K8s isolation, plugin sandbox)
        │
        ▼
Phase 19.3 (production-gated: SSO, immutable audit, signed releases, DNS/hosting)
```

**Critical path:** Billing resolution → hosted CI green → pilot authorization → pilot execution → pre-production → production-gated.

**Longest dependency chain:** Identity bridge (empty package) → OIDC/SAML → MFA/SSO → production-gated. Start identity work early if production is a goal.

---

## 6. Effort Estimate (qualitative, not committed)

| Phase | Original UMBA development | Integration | Upstream MIT (no UMBA work) |
|---|---|---|---|
| 19.1 Pilot | High (5 items) | Medium (2 items) | None |
| 19.2 Pre-production | Medium (4 items) | Medium (4 items) | None |
| 19.3 Production-gated | High (5 items) | Medium (1 item) | None |

**Note:** Estimates are planning only. No engineering commitment is made by this document.

---

## 7. Constraint Compliance

| Constraint | Status |
|---|---|
| No production deployment | Phase 19.3 describes production-gated work but does not authorize deployment |
| No public release | No release activities described; signing credentials not yet provisioned |
| No GHCR publication | Container images referenced but publication is gated on owner authorization |
| No DNS modifications | DNS/hosting listed as owner-provided prerequisite; no changes proposed |
| No external access | All access through gateway; no external endpoints opened |
| No change to production-readiness verdict | Verdict remains NO-GO / CONDITIONAL GO for pilot |
| MIT licensing preserved | Upstream components attributed; UMBA additions MIT |
| No unnecessary code changes | This document proposes no code changes |

---

## 8. Next Step

This roadmap is the final Phase 19 deliverable. Together with `docs/PHASE19_STRATEGIC_ARCHITECTURE_ASSESSMENT.md` and `docs/PHASE19_COMPONENT_INTEGRATION_MATRIX.md`, it provides a complete strategic view of how UMBA CODE can evolve into a coherent AI Engineering Workforce.

All three documents are planning artifacts. They do not authorize implementation, and they do not change the NO-GO production-readiness verdict. The owner must authorize each phase before work begins.
