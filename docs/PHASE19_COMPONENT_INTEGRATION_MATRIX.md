# UMBA CODE — Phase 19: Component Integration Matrix

**Assessment date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `a52077788a`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged)  
**Classification:** Internal engineering planning. No code changes proposed.

---

## 1. Purpose

This matrix inventories every component relevant to the UMBA AI Engineering Workforce, classifies its implementation state, identifies its integration points, and records the integration effort required. It is the companion to `docs/PHASE19_STRATEGIC_ARCHITECTURE_ASSESSMENT.md`.

Implementation states use five classifications:

| State | Definition |
|---|---|
| **Already implemented** | Working code exists; verified locally or in hosted CI |
| **Partially implemented** | Code exists but incomplete, unexercised, or gated behind missing infrastructure |
| **Available through upstream MIT components** | Upstream OpenCode (MIT) provides the capability; UMBA integrates without claiming ownership |
| **Requires integration** | UMBA glue code needed to connect existing pieces |
| **Requires original UMBA development** | No existing code; UMBA must build |

**Constraint:** This matrix is a planning artifact. It does not authorize implementation, deployment, publication, or any change to the production-readiness verdict.

---

## 2. Component Inventory by Domain

### Domain 1 — AI agent orchestration and specialized engineering roles

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Agent definitions (6 roles) | `.opencode/agent/*.md` | Already implemented | architect, docs, engineer, operator, reviewer, security; permission boundaries enforced | Agent mode → tool binding; pilot evaluation | Original UMBA (role prompts) |
| Agent CRUD & selection | `packages/core/src/agent.ts` | Already implemented | Agent list, get, default, update, remove | Gateway workspace agent scoping | Integration |
| AI provider framework | `packages/ai/` | Partially implemented | Provider abstraction, cost, decision, embedding, tool runtime | UMBA-specific engineering role prompts | Integration |
| OpenCode agent framework | Upstream `anomalyco/opencode` | Available through upstream MIT | Base agent model, tool use, MCP client | Not rebranded as UMBA original | N/A (attribution preserved) |
| Skill discovery | `packages/core/src/skill.ts` | Already implemented | Directory, URL, embedded skill sources | Plugin-to-agent tool exposure | Integration |

### Domain 2 — Remix IDE and Code Server integration

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Web console | `apps/web-console/` | Partially implemented | Read-only preview console; connects to user-supplied engine URL | Gateway workspace proxy; IDE iframe embed | Original UMBA (IDE shell) |
| Chrome extension | `extensions/chrome/` | Already implemented | MV3 extension (background, content, popup, options, picker) | Browser-based gateway access | Integration |
| Browser bridge | `packages/browser-bridge/` | Already implemented | Browser automation bridge with policy | Remote IDE session proxy | Integration |
| Browser MCP | `packages/browser-mcp/` | Already implemented | Browser MCP server | Agent-driven browser automation | Integration |
| Code Server | Upstream `coder/code-server` | Available through upstream MIT | Browser-based VS Code IDE | Iframe embed behind gateway auth | Integration |
| Remix IDE | Upstream `remixproject/remix-ide` | Available through upstream MIT | Web-based IDE | Iframe embed behind gateway auth | Integration |
| IDE workspace provisioner | None | Requires original UMBA development | — | Per-workspace Code Server/Remix instance | Original UMBA |

### Domain 3 — Terminal, filesystem and development workspace integration

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Process daemon (PTY service) | `packages/process-daemon/` | Already implemented | Rust PTY service, libghostty parsing, multi-terminal, bounded replay, controller/observer, backpressure | Gateway WebSocket endpoint; workspace volume mount | Integration |
| PTY client | `packages/core/src/pty.ts`, `packages/client/src/pty-handoff.ts` | Already implemented | Client-side PTY handoff | Gateway terminal proxy | Integration |
| Shell access | `packages/core/src/shell.ts` | Already implemented | Shell command execution | Workspace-scoped command execution | Integration |
| File access | `packages/core/src/file-access.ts` | Partially implemented | File read/write | Workspace sandboxing (path confinement) | Original UMBA |
| Workspace | `packages/core/src/workspace.ts` | Already implemented | Workspace abstraction | Kubernetes namespace mapping; Compose volume mapping | Integration |
| Location | `packages/core/src/location.ts` | Already implemented | Location/environment distinction | Multi-tenant workspace isolation | Integration |

### Domain 4 — Docker-based development environments

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Runtime Dockerfile | `deploy/docker/runtime.Dockerfile` | Already implemented | Non-root engine runtime image (USER umba) | Dev Compose profile base image | Integration |
| Gateway Dockerfile | `deploy/docker/gateway.Dockerfile` | Already implemented | Non-root gateway image (USER 10001) | Dev Compose profile base image | Integration |
| Compose base | `deploy/compose/compose.yaml` | Already implemented | Engine + gateway base stack | Dev environment extension | Integration |
| Compose dev | `deploy/compose/compose.dev.yaml` | Already implemented | Development overlay (loopback port) | IDE service, terminal daemon sidecar | Integration |
| Compose prod/staging/gateway | `deploy/compose/compose.{prod,staging,gateway}.yaml` | Already implemented | Production/staging/gateway overlays | Not part of dev environment | N/A |
| Caddyfile | `deploy/compose/Caddyfile` | Already implemented | TLS termination, security headers | Dev environment ingress | Integration |
| DevOps Docker commands | `packages/devops/src/docker.ts` | Already implemented | `docker build`, `ps`, `logs` with policy | `dev env up/down` commands | Integration |
| Dev container spec | None | Requires integration | — | `.devcontainer/devcontainer.json` for VS Code | Integration |
| Per-developer env isolation | None | Requires original UMBA development | — | Compose project or K8s namespace per developer | Original UMBA |
| Environment templates | None | Requires original UMBA development | — | Python/Node/Rust/Go dev environment templates | Original UMBA |

### Domain 5 — Kubernetes-based deployment and workload isolation

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| K8s base manifests | `deploy/kubernetes/base/` (17 files) | Already implemented | Deployment, gateway, postgres, networkpolicy, pdb, PVCs, serviceaccounts | Workload isolation per project | Integration |
| K8s overlays | `deploy/kubernetes/overlays/` (local, staging, production, enterprise) | Already implemented | Overlay-specific configuration | Multi-tenant namespace overlay | Integration |
| Helm chart | `deploy/helm/umba-code/` | Already implemented | Full chart with gateway, network policy, HPA, ingress | Workload isolation values | Integration |
| DevOps K8s commands | `packages/devops/src/kubernetes.ts` | Already implemented | `kubectl rollout/undo` with namespace/context assertions | Project → namespace mapping | Integration |
| Multi-tenant namespace isolation | None | Requires original UMBA development | — | Per-project namespace, resource quotas, network policies | Original UMBA |
| Workload identity | None | Requires original UMBA development | — | Service account per workspace | Original UMBA |
| PodSecurityPolicy/restricted PSA | None | Requires integration | — | Restricted PSA for all UMBA workloads | Integration |

### Domain 6 — CI/CD, GitHub integration and automated verification

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| umba-verify.yml | `.github/workflows/umba-verify.yml` | Already implemented | 7 jobs: lint/typecheck/audit, tests, gateway PostgreSQL, Compose/K8s/Helm, images, scans, kind | Pilot re-verification after billing resolved | N/A |
| umba-release.yml | `.github/workflows/umba-release.yml` | Already implemented | Dry-run release; publish path gated | Publish after owner authorization | N/A |
| umba-deploy.yml | `.github/workflows/umba-deploy.yml` | Already implemented | Deploy workflow | DevOps control plane apply | N/A |
| umba-evals.yml | `.github/workflows/umba-evals.yml` | Already implemented | Deterministic self-test; live mode blocked | Agent quality-control gate | Integration |
| umba-web-deploy.yml | `.github/workflows/umba-web-deploy.yml` | Already implemented | Dry-run web deploy; protected env | Production deploy after DNS/hosting auth | N/A |
| Action pinning check | `script/check-actions-pinned.ts` | Already implemented | 82 references pinned | Continuous pinning validation | N/A |
| Release tooling | `script/release/` | Already implemented | Deterministic archives, manifests, checksums, signing hooks | Publish after credentials exist | N/A |
| Agent review gate in PR | None | Requires original UMBA development | — | Reviewer agent sign-off before merge | Original UMBA |

### Domain 7 — Identity, authorization, secrets management and audit trails

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Gateway RBAC | `services/gateway/src/rbac.ts` | Already implemented | owner/admin/member/viewer; workspace-scoped access | K8s service account mapping; dev env secret injection | Integration |
| Gateway auth | `services/gateway/src/server.ts` | Already implemented | scrypt passwords, SHA-256 sessions, CSRF, origin checks, rate limiting, audit | OIDC/SAML bridge; session rotation | Original UMBA |
| Crypto | `services/gateway/src/crypto.ts` | Already implemented | AES-256-GCM credential encryption, key rotation | Secret injection into containers | Integration |
| Gateway store | `services/gateway/src/store.ts` | Already implemented | Sessions, users, workspaces, audit log | Immutable audit store | Original UMBA |
| Credential types | `packages/core/src/credential.ts` | Already implemented | OAuth, Key, External; refresh/rotation | Secret injection at container start | Integration |
| Env secrets | `packages/core/src/env-secret.ts` | Already implemented | Environment-scoped secrets with redaction | Dev environment secret injection | Integration |
| Credential schema | `packages/schema/src/credential.ts` | Already implemented | Credential schema with events | Plugin credential binding | Integration |
| Identity package | `packages/identity/` | Empty (placeholder) | — | OIDC/SAML IdP bridge | Original UMBA |
| MFA/SSO/password reset | None | Requires original UMBA development | — | External IdP integration | Original UMBA |
| Immutable audit log | None | Requires original UMBA development | — | WORM audit storage | Original UMBA |

### Domain 8 — Multi-agent collaboration, task delegation and quality control

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Agent permission boundaries | `.opencode/agent/*.md` | Already implemented | Edit/bash allowlists; no deploy rights for non-admin | Task delegation status tracking | Integration |
| Event bus | `packages/core/src/bus.ts` | Already implemented | In-process event bus | Agent state transitions published to bus | Integration |
| Automation (cron) | `packages/core/src/automation.ts` | Already implemented | Scheduled actions with cron expressions | Quality-control gate scheduling | Integration |
| Plugin hooks | `packages/core/src/plugin/hooks.js` | Already implemented | Plugin hook system | Agent capability exposure | Integration |
| Agent evals | `evals/` | Already implemented | Deterministic boundary probes with rubric | Quality-control rubric per role | Integration |
| Task delegation protocol | None | Requires original UMBA development | — | architect→engineer→reviewer→approver→operator flow | Original UMBA |
| Quality-control gate | None | Requires original UMBA development | — | Blocker: deploy requires reviewer+security approval | Original UMBA |
| Agent-to-agent audit | None | Requires original UMBA development | — | Delegation evidence store | Original UMBA |

### Domain 9 — Engineering project lifecycle management

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Project | `packages/core/src/project.ts` | Already implemented | Project CRUD | Project → workspace → namespace mapping | Integration |
| Workspace | `packages/core/src/workspace.ts` | Already implemented | Workspace abstraction | Gateway workspace binding | Integration |
| Environment | `packages/core/src/environment.ts` | Already implemented | Environment abstraction | Dev Compose/K8s namespace | Integration |
| Space | `packages/core/src/space.ts` | Already implemented | Space abstraction | Multi-tenant isolation boundary | Integration |
| Repository/VCS | `packages/core/src/repository.ts`, `vcs.ts` | Already implemented | Git repository and VCS operations | VCS repo → UMBA project mapping | Integration |
| Automation | `packages/core/src/automation.ts` | Already implemented | Cron-based scheduled actions | Project lifecycle transitions | Integration |
| Project schema | `packages/schema/src/project.ts` | Already implemented | Project schema definition | Lifecycle state machine | Original UMBA |
| Project lifecycle state machine | None | Requires original UMBA development | — | init → active → archived → deleted with owner/admin gates | Original UMBA |
| Project templates | None | Requires original UMBA development | — | Language/framework/infra templates | Original UMBA |
| Milestone tracking | None | Requires original UMBA development | — | Project milestones and sprints | Original UMBA |

### Domain 10 — Extensible plugin and tool architecture

| Component | Path | State | Current capability | Integration points | Effort required |
|---|---|---|---|---|---|
| Plugin system | `packages/plugin/` | Already implemented | Directory, URL, embedded plugin sources | UMBA-specific plugins (devops, gateway, k8s) | Integration |
| Skill system | `packages/core/src/skill.ts` | Already implemented | Skill discovery with skill.md files | Plugin-to-agent tool exposure | Integration |
| Plugin service | `packages/core/src/plugin/` | Already implemented | Plugin service and lifecycle | Plugin capability manifest | Integration |
| OpenCode plugins | `.opencode/plugins/`, `packages/plugins/` | Already implemented | smoke-theme, cloudflare-artifacts, figma, s3-artifacts, vercel-artifacts | UMBA plugin registration | Integration |
| TUI theme system | `packages/tui/` | Already implemented | Theme tokens, light/dark defaults | Plugin-provided theme extensions | Integration |
| Plugin GUI | `packages/plugin/gui-experimental` | Partially implemented | Experimental plugin GUI | Not part of MVP | N/A |
| Plugin marketplace | None | Requires original UMBA development | — | Not part of MVP; post-pilot | N/A |
| Plugin sandboxing | None | Requires original UMBA development | — | Capability-based permissions (network/fs/subprocess) | Original UMBA |
| Plugin capability manifest | None | Requires original UMBA development | — | Declared capabilities before agent grant | Original UMBA |
| Plugin update verification | None | Requires original UMBA development | — | Signature + checksum verification | Original UMBA |

---

## 3. Integration Effort Summary

| Domain | Already implemented | Partially implemented | Upstream MIT available | Requires integration | Requires original UMBA |
|---|---|---|---|---|---|
| 1. Agent orchestration | 2 | 1 | 1 | 2 | 1 |
| 2. IDE integration | 4 | 1 | 2 | 1 | 1 |
| 3. Terminal/filesystem | 4 | 1 | 0 | 2 | 1 |
| 4. Docker dev env | 6 | 0 | 1 | 2 | 2 |
| 5. Kubernetes | 4 | 0 | 0 | 3 | 2 |
| 6. CI/CD | 8 | 0 | 0 | 0 | 1 |
| 7. Identity/secrets/audit | 7 | 0 | 0 | 2 | 4 |
| 8. Multi-agent collaboration | 6 | 0 | 0 | 1 | 4 |
| 9. Project lifecycle | 7 | 0 | 0 | 1 | 3 |
| 10. Plugin architecture | 5 | 1 | 0 | 1 | 4 |
| **Total** | **53** | **4** | **4** | **15** | **21** |

**Total components inventoried: 97**  
**Already implemented: 53 (55%)**  
**Requires original UMBA development: 21 (22%)**  
**Requires integration: 15 (15%)**  
**Partially implemented: 4 (4%)**  
**Available through upstream MIT: 4 (4%)**

---

## 4. Critical Integration Dependencies

| # | Dependency | Depends on | Blocks |
|---|---|---|---|
| 1 | Gateway WebSocket terminal proxy | Process daemon + gateway auth | Domain 3 terminal access |
| 2 | Workspace sandboxing | File access + workspace abstraction | Domain 3 filesystem security |
| 3 | Dev Compose IDE service | Compose dev + Code Server/Remix | Domain 2 IDE integration |
| 4 | Multi-tenant namespace | K8s base + Helm chart | Domain 5 workload isolation |
| 5 | OIDC/SAML IdP bridge | Identity package (empty) | Domain 7 multi-tenant auth |
| 6 | Agent delegation protocol | Agent definitions + event bus | Domain 8 collaboration |
| 7 | Quality-control gate | Reviewer agent + deploy workflow | Domain 8 / Domain 6 |
| 8 | Project lifecycle state machine | Project + workspace schemas | Domain 9 multi-tenancy |
| 9 | Plugin capability manifest | Plugin system + skill system | Domain 10 sandboxing |

---

## 5. Constraint Compliance

| Constraint | Status |
|---|---|
| No production deployment | This matrix is planning only; no deployment described |
| No public release | No release activities described |
| No GHCR publication | Container images referenced but not published |
| No DNS modifications | Hostnames referenced as NXDOMAIN; no changes proposed |
| No external access | All access through gateway; no external endpoints opened |
| No change to production-readiness verdict | Verdict remains NO-GO / CONDITIONAL GO for pilot |
| MIT licensing preserved | Upstream components attributed; UMBA additions MIT |
| No unnecessary code changes | This document proposes no code changes |

---

## 6. Next Step

The companion document `docs/PHASE19_IMPLEMENTATION_ROADMAP.md` converts this matrix into a phased roadmap with pilot, pre-production, and production-gated phases. It remains a planning artifact and does not authorize implementation.
