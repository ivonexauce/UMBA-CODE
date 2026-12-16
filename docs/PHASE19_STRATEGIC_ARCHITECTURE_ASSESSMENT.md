# UMBA CODE — Phase 19: Strategic Architecture Assessment

**Assessment date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `a52077788a`  
**Engineering code HEAD:** `56ca3cd928`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged from Phase 18)  
**Classification:** Internal engineering strategy. No code changes proposed in this document.

---

## 1. Purpose and Scope

This assessment establishes how UMBA CODE can evolve from a branded OpenCode fork into a single, coherent **UMBA AI Engineering Workforce** environment — an integrated platform where AI agents, human engineers, development workspaces, deployment tooling, and governance controls operate as one system rather than a collection of disconnected tools.

The assessment covers ten strategic domains:

1. AI agent orchestration and specialized engineering roles
2. Remix IDE and Code Server integration
3. Terminal, filesystem and development workspace integration
4. Docker-based development environments
5. Kubernetes-based deployment and workload isolation
6. CI/CD, GitHub integration and automated verification
7. Identity, authorization, secrets management and audit trails
8. Multi-agent collaboration, task delegation and quality control
9. Engineering project lifecycle management
10. Extensible plugin and tool architecture

For each domain the assessment classifies existing work as:

| Classification | Meaning |
|---|---|
| **Already implemented** | Working code exists in the repository; verified locally or in hosted CI |
| **Partially implemented** | Code exists but is incomplete, unexercised at scale, or gated behind missing credentials/infrastructure |
| **Available through upstream MIT components** | The upstream OpenCode repository (MIT-licensed) provides the capability; UMBA must integrate without rebranding as its own |
| **Requires integration** | UMBA-specific glue code is needed to connect existing pieces |
| **Requires original UMBA development** | No existing code addresses the capability; UMBA must build it |

**Constraints:** No production deployment, no public release, no GHCR publication, no DNS changes, no external access, no change to the production-readiness verdict, no unnecessary code changes. MIT licensing and OpenCode attribution preserved.

---

## 2. Domain-by-Domain Assessment

### Domain 1 — AI agent orchestration and specialized engineering roles

| Classification | Detail |
|---|---|
| **Already implemented** | Six specialized agents in `.opencode/agent/`: architect (plans/decomposes), docs (documentation), engineer (implements + test loop), operator (reads runtime state, prepares deployment requests), reviewer (reviews diffs), security (audits code/containers/CI), plus translator (subagent). Each has an explicit permission boundary (edit allowlist, bash allowlist, no deploy rights). |
| **Partially implemented** | `packages/core/src/agent.ts` provides agent CRUD, selection, and default-agent management. `packages/ai/` provides the model provider framework (provider abstraction, cost tracking, decision client, embedding, tool runtime) but is wired to upstream OpenCode providers, not UMBA-specific engineering roles. |
| **Available through upstream MIT components** | The OpenCode agent framework (anomalyco/opencode, MIT) provides the base agent model, tool use, and MCP client. UMBA must not present upstream agent definitions as UMBA originals. |
| **Requires integration** | Map UMBA engineering roles (architect, engineer, operator, reviewer, security) onto agent `Info.mode` (subagent / primary / all) and bind role-specific tool sets (e.g., operator gets `devops` read-only; engineer gets build/test; security gets gitleaks/trivy read-only). |
| **Requires original UMBA development** | Engineering-role system prompts and tool bindings that encode UMBA workflows (e.g., "review before deploy", "operator prepares, admin approves"). Agent capability declarations with UMBA-specific skill scopes. |

**Strategic note:** The agent framework already separates concerns by permission boundary. The strategic gap is not agent existence but **role-to-tool binding** and **agent-to-agent workflow chaining** (see Domain 8).

---

### Domain 2 — Remix IDE and Code Server integration

| Classification | Detail |
|---|---|
| **Already implemented** | `apps/web-console/` — a minimal static web console (HTML/JS/CSS) that connects to a user-supplied engine URL. `extensions/chrome/` — Chrome MV3 extension (background, content, popup, options, picker) for browser-based access. `packages/browser-bridge/` and `packages/browser-mcp/` — browser automation bridge and MCP server for remote browser control. |
| **Partially implemented** | The web console is a read-only preview console, not a full IDE. No terminal, file tree, or editor component exists in the console. |
| **Available through upstream MIT components** | Code Server (coder/code-server, MIT) and Remix IDE (remixproject/remix-ide, MIT) are upstream MIT components. UMBA must integrate them, not bundle or rebrand them as UMBA originals. |
| **Requires integration** | A UMBA-branded IDE shell that embeds Code Server or Remix IDE as an iframe/service, proxied through the gateway with UMBA authentication (session cookie + CSRF), and mounted under `/api/gateway/workspaces/<id>/ide/...`. |
| **Requires original UMBA development** | IDE workspace provisioning controller that provisions a per-workspace Code Server/Remix instance on demand, with UMBA identity propagation and volume mounting to the workspace `/workspace` volume. |

**Strategic note:** Integration must go through the gateway so that IDE access inherits UMBA RBAC (viewer = read-only, admin = full). Do not expose IDE ports directly.

---

### Domain 3 — Terminal, filesystem and development workspace integration

| Classification | Detail |
|---|---|
| **Already implemented** | `packages/process-daemon/` — a Rust PTY service (protocol v9) with libghostty terminal parsing, multi-terminal support, bounded raw replay, controller/observer attachment, resize handling, and backpressure. `packages/core/src/pty.ts`, `shell.ts`, `file-access.ts`, `workspace.ts`, `location.ts`. `packages/client/src/pty-handoff.ts` — client-side PTY handoff. |
| **Partially implemented** | Process daemon is implemented in Rust with a standalone protocol; it is not yet exposed through the UMBA gateway HTTP API. Filesystem access exists but lacks workspace sandboxing (path confinement to a workspace root). |
| **Available through upstream MIT components** | `libghostty` (terminal parser), `portable-pty` (cross-platform PTY) — both used by the process daemon already. |
| **Requires integration** | Expose process-daemon PTY sessions through the gateway as authenticated WebSocket endpoints, gated by workspace role (viewer = observe only, admin/member = control). Bind filesystem access to workspace-scoped paths. |
| **Requires original UMBA development** | Workspace filesystem sandboxing (no path traversal outside `/workspace`), PTY session persistence across reconnects, and terminal audit logging (command + output) to the gateway audit store. |

**Strategic note:** The process daemon is the strongest technical asset in the repository. Its integration into the gateway is the single highest-value integration for the "engineering environment" vision.

---

### Domain 4 — Docker-based development environments

| Classification | Detail |
|---|---|
| **Already implemented** | `deploy/docker/` (runtime.Dockerfile, gateway.Dockerfile, entrypoint.sh, healthcheck.sh). `deploy/compose/` (compose.yaml, compose.dev.yaml, compose.prod.yaml, compose.staging.yaml, compose.gateway.yaml, Caddyfile). `packages/devops/src/docker.ts` — Docker build/ps/logs commands with policy gating. |
| **Partially implemented** | Compose files exist for engine/gateway but not for per-developer dev environments (IDE, terminal, database sidecars). DevOps control plane can build and inspect but does not provision dev environments. |
| **Available through upstream MIT components** | Docker Compose (Apache 2.0 — note: not MIT, must be treated as third-party), devcontainer spec (Microsoft, MIT-licensed spec). |
| **Requires integration** | Dev Compose profile (`compose.dev.yaml` already exists) extended to include IDE service (Code Server/Remix), terminal daemon (process daemon in container), and workspace volume. DevOps CLI `dev env up/down` commands. |
| **Requires original UMBA development** | Per-developer environment isolation (each developer gets their own Compose project or Kubernetes namespace), environment templates (Python, Node, Rust, Go), and dev environment lifecycle hooks (start → clone → install → ready). |

**Strategic note:** Docker-based dev environments must not require Docker-in-Docker in production clusters. Use the devops control plane locally; Kubernetes for deployment only.

---

### Domain 5 — Kubernetes-based deployment and workload isolation

| Classification | Detail |
|---|---|
| **Already implemented** | `deploy/kubernetes/base/` — 17 manifests (deployment, gateway-deployment, postgres-statefulset, networkpolicy, pdb, backup-cronjob, PVCs, serviceaccounts, configmaps, secrets). `deploy/kubernetes/overlays/` — local, staging, production, enterprise. `deploy/helm/umba-code/` — full Helm chart with gateway config, network policy, HPA, ingress. `packages/devops/src/kubernetes.ts` — kubectl rollout/undo with namespace and context assertions. |
| **Partially implemented** | All manifests are static and unexercised against a live cluster (no `kind` or cluster access locally). Production overlay uses 3 gateway replicas, RollingUpdate, PostgreSQL, secretKeyRef for database URL. No multi-tenant isolation. |
| **Available through upstream MIT components** | Kubernetes itself (Apache 2.0), Helm (Apache 2.0), cert-manager (Apache 2.0) — third-party, not MIT. |
| **Requires integration** | Multi-tenant namespace isolation per engineering team/project, resource quotas, limit ranges, PodSecurityPolicy/restricted PSA, network policies between workspace namespaces. |
| **Requires original UMBA development** | UMBA workload identity (service account per workspace), workload isolation boundaries (no cross-namespace traffic except through gateway), and deployment approval workflow integrated with DevOps control plane (request → approve → apply). |

**Strategic note:** Kubernetes is the deployment boundary; the gateway is the access boundary. Workload isolation must prevent one engineering team's container from reaching another team's workspace volume or secrets.

---

### Domain 6 — CI/CD, GitHub integration and automated verification

| Classification | Detail |
|---|---|
| **Already implemented** | `.github/workflows/` — 24 workflows including `umba-verify.yml` (7 jobs: lint/typecheck/dependency audit, application tests, gateway PostgreSQL integration, Compose/Kubernetes/Helm, container images, secret/vulnerability scan, kind deployment), `umba-release.yml` (dry-run release), `umba-deploy.yml`, `umba-evals.yml`, `umba-web-deploy.yml`. `script/release/` — deterministic archives, manifests, checksums, signing hooks. `script/check-actions-pinned.ts` — action pinning validation (82 references pinned). |
| **Partially implemented** | All workflows exist but hosted CI is blocked by GitHub account billing/spending-limit (run `49721414630` on HEAD failed with 0 steps, empty `runner_name`). Release dry-run works; publish path never executed. |
| **Available through upstream MIT components** | GitHub Actions is GitHub's platform (not MIT, not UMBA's to redistribute). |
| **Requires integration** | None — CI/CD is fully implemented for the current scope. |
| **Requires original UMBA development** | Pre-merge quality gates that require agent review (reviewer agent sign-off) before a PR can be merged; automated PR description generation from agent findings. |

**Strategic note:** CI/CD is mature. The gap is not automation but **governance** — requiring that automated checks pass *and* that agent reviews are recorded before merge.

---

### Domain 7 — Identity, authorization, secrets management and audit trails

| Classification | Detail |
|---|---|
| **Already implemented** | `services/gateway/src/` — rbac.ts (owner/admin/member/viewer with workspace-scoped access), server.ts (scrypt password hashing, SHA-256 session tokens, CSRF double-submit, origin checks, rate limiting, audit logging), crypto.ts (AES-256-GCM credential encryption with key rotation support), store.ts (sessions, users, workspaces, audit). `packages/core/src/credential.ts` — OAuth, Key, External credential types with refresh/rotation. `packages/core/src/env-secret.ts` — environment-scoped secrets with redaction. `packages/schema/src/credential.ts` — credential schema. |
| **Partially implemented** | Gateway auth is complete for pilot-scale (single owner, SQLite). No MFA, no SSO, no password reset, no session rotation/idle timeout, no immutable audit log. `packages/identity/` directory is empty (placeholder). |
| **Available through upstream MIT components** | None for the full identity stack; upstream OpenCode uses its own auth model which UMBA must adapt. |
| **Requires integration** | OIDC/SAML provider integration (external, not MIT), password-reset flow, session rotation on suspicious activity, audit log shipping to immutable storage (WORM). |
| **Requires original UMBA development** | UMBA identity provider bridge (connects external IdP to UMBA roles), secret injection into dev environments (devops CLI fetches secrets at runtime, never stores on disk), and audit trail retention policy (immutable append-only store). |

**Strategic note:** Identity is the foundation of multi-tenancy. Do not build SSO; integrate an existing IdP and map its groups to UMBA roles.

---

### Domain 8 — Multi-agent collaboration, task delegation and quality control

| Classification | Detail |
|---|---|
| **Already implemented** | `.opencode/agent/` — 6 agents with explicit permission boundaries. `evals/` — agent evals (agents.ts, cases.ts, rubric.ts, run.ts, eval.test.ts) for deterministic boundary probes. `packages/core/src/bus.ts` — event bus. `packages/core/src/automation.ts` — cron-based scheduled actions. `packages/core/src/plugin/hooks.js` — plugin hook system. |
| **Partially implemented** | No formal task-delegation protocol between agents (e.g., "architect plans → engineer implements → reviewer approves → operator deploys"). No quality-control gate that blocks deployment on reviewer/security rejection. |
| **Available through upstream MIT components** | OpenCode plugin hooks (MIT) — UMBA already uses these. |
| **Requires integration** | Wire agent events to the event bus so that architect completion triggers engineer start, reviewer rejection triggers rework loop, security findings block deploy. |
| **Requires original UMBA development** | Agent collaboration protocol (task delegation with status tracking, handoff artifacts, quality rubrics per role), quality-control gates (reviewer must approve before operator can request deploy), and agent-to-agent audit trail (who delegated what to whom, with evidence). |

**Strategic note:** Multi-agent collaboration is the defining feature of an "AI Engineering Workforce" vs. a single-agent IDE. The workflow engine (plan → implement → review → approve → deploy) must be explicit and auditable.

---

### Domain 9 — Engineering project lifecycle management

| Classification | Detail |
|---|---|
| **Already implemented** | `packages/core/src/project.ts`, `workspace.ts`, `environment.ts`, `space.ts`, `repository.ts`, `vcs.ts`. `packages/core/src/automation.ts` — cron-based scheduled actions with cron expressions, time zones, outcomes. `packages/schema/src/project.ts` — project schema. |
| **Partially implemented** | No formal project lifecycle states (init → active → archived → deleted). No project templates. No milestone or sprint tracking. No project-level resource quotas. |
| **Available through upstream MIT components** | None specific. |
| **Requires integration** | Map VCS repositories to UMBA projects; link project → workspace → gateway workspace → Kubernetes namespace → dev Compose project. |
| **Requires original UMBA development** | Project lifecycle state machine with transitions (init requires owner; archive requires admin; delete requires owner + confirmation), project templates (language + framework + infra), milestone tracking, and project-level cost/quota accounting. |

**Strategic note:** Project lifecycle is the container for everything else. A project owns workspaces, agents, secrets, deployments, and audit logs. Without it, multi-tenancy cannot be enforced.

---

### Domain 10 — Extensible plugin and tool architecture

| Classification | Detail |
|---|---|
| **Already implemented** | `packages/plugin/` — plugin system with directory/url/embedded sources. `packages/core/src/skill.ts` — skill discovery (skill.md files). `packages/core/src/plugin/` — plugin service and hooks. `.opencode/plugins/`. `packages/plugin-browser/`, `packages/plugins/` (cloudflare-artifacts, figma, s3-artifacts, vercel-artifacts). `packages/tui/` — TUI with theme system. |
| **Partially implemented** | Plugin GUI is experimental (`packages/plugin/gui-experimental`). No plugin marketplace. No plugin sandboxing. No plugin capability declarations. No plugin update verification (signature check). |
| **Available through upstream MIT components** | OpenCode plugin system (MIT) — already adopted. |
| **Requires integration** | Register UMBA-specific plugins (devops plugin, gateway plugin, kubernetes plugin) in the plugin system; expose plugin capabilities through the TUI and CLI. |
| **Requires original UMBA development** | Plugin sandboxing (capability-based permissions: network, filesystem, subprocess), plugin capability manifest (what a plugin declares it needs), plugin update verification (signature + checksum), and plugin-to-agent exposure (plugins appear as agent tools). |

**Strategic note:** Plugins are the extension point. A plugin must declare capabilities before it can be granted to an agent, and agents must not be able to escalate plugin capabilities.

---

## 3. Cross-Domain Integration Points

| Integration | From | To | Mechanism |
|---|---|---|---|
| Identity → Workload isolation | Gateway roles | Kubernetes namespace | UMBA role mapped to K8s service account per project |
| Identity → Dev environment | Gateway session | Docker Compose env vars | Session token injected as `_FILE` secret at container start |
| Agent → Deployment | Reviewer approval | DevOps request | Approver agent sets `approved=true`; operator submits apply request |
| Terminal → Audit | Process daemon | Gateway audit log | PTY command+output streamed to audit store |
| Plugin → Agent | Plugin capability | Agent tool set | Plugin manifest → agent tool binding (capability-gated) |
| Project → All | Project state | All resources | Project ID namespaces workspaces, secrets, deployments, audits |

---

## 4. Strategic Principles

1. **Integrate, do not replicate.** UMBA integrates upstream MIT components (Code Server, Remix IDE, OpenCode agents, Kubernetes, Docker) rather than rebuilding them. UMBA's original work is the integration layer, identity binding, audit trail, and quality-control gates.
2. **Gateway as the single access boundary.** All access to IDE, terminal, Kubernetes, and deployment flows through the gateway with UMBA RBAC. No direct port exposure.
3. **Agent workflow is explicit and auditable.** Plan → implement → review → approve → deploy is a state machine with recorded transitions, not an ad-hoc conversation.
4. **MIT licensing preserved.** Upstream components retain their licenses; UMBA additions are MIT. UMBA trademarks (lion mark, wordmark) are separate and not MIT-licensed.
5. **No production without pilot success.** This assessment is strategy only; it does not change the NO-GO production-readiness verdict.

---

## 5. Relationship to Phase 18

Phase 18 established the owner authorization instrument and pilot gate A–E readiness. Phase 19 does not change that verdict. Phase 19 describes **what to build** once the pilot is authorized; it does not authorize building it. The pilot (loopback engine + gateway on `127.0.0.1`, SQLite, single owner) is the correct scope for validating the core integration before expanding to multi-tenancy, IDE embedding, or Kubernetes workloads.

---

## 6. Next Step

The companion documents `docs/PHASE19_COMPONENT_INTEGRATION_MATRIX.md` and `docs/PHASE19_IMPLEMENTATION_ROADMAP.md` convert this assessment into a component-level inventory and a phased roadmap, respectively. Neither document authorizes implementation; both are planning artifacts for owner review.
