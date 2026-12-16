# UMBA CODE — Phase 20: Implementation Plan

**Plan date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `8ccd537e47`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged)  
**Classification:** Internal engineering planning. Implementation-authorized items only; owner-gated items await authorization.  
**Strategy:** Source-first implementation — inspect actual source before modifying, reuse existing MIT components, preserve OpenCode attribution, enforce security through gateway, modular architecture with explicit contracts, independently testable boundaries.

---

## 1. Purpose and Scope

Phase 20 begins implementation of the UMBA AI Engineering Workforce, starting with the pilot phase (Phase 19.1) items that are source-first and owner-authorized. This plan converts the Phase 19 strategic assessment and component matrix into an actionable implementation plan with:

- Per-component implementation details (existing dependencies, security implications, interfaces, tests, acceptance criteria)
- Owner-gating decisions (which items require owner authorization before work begins)
- Phase 19 component-count discrepancy resolution

**Constraints honored:**
- No production deployment
- No public release
- No GHCR publication
- No DNS modifications
- No external access
- No bypass of Phase 18 owner authorization
- No claim of production readiness
- No unnecessary Rust rewrites (polyglot: Rust for systems/PTY, TypeScript for application/orchestration, Python only for specialized AI/ML)

---

## 2. Phase 19 Component-Count Discrepancy Resolution

### 2.1 The discrepancy

The Phase 19 Component Integration Matrix claimed **97 components** total with this breakdown:

| Classification | Claimed count |
|---|---|
| Already implemented | 53 |
| Partially implemented | 4 |
| Available through upstream MIT | 4 |
| Requires integration | 15 |
| Requires original UMBA development | 21 |
| **Total** | **97** |

A precise count of the matrix's component table rows shows **81 component data rows** (excluding table headers and domain section headers). The discrepancy of 16 (97 claimed vs 81 actual) arises from:

1. **Header rows counted as components:** The raw table row count (121) includes domain section headers and table header rows.
2. **Double-counting between State and Effort columns:** Classification keywords (e.g., "Original UMBA") appear in both the "State" column ("Requires original UMBA development") and the "Effort required" column ("Original UMBA (...)"), inflating counts when grepping across entire lines.
3. **Inconsistent counting units:** The roadmap counts only work items to be done (25 items across 3 phases), while the matrix counts all components including already-implemented ones.

### 2.2 Corrected classification

Based on manual review of each component row's "State" column:

| Classification | Corrected count | Percentage |
|---|---|---|
| Already implemented | 48 | 59% |
| Partially implemented | 4 | 5% |
| Available through upstream MIT | 4 | 5% |
| Requires integration | 14 | 17% |
| Requires original UMBA development | 11 | 14% |
| **Total** | **81** | **100%** |

**Note:** These counts reflect the matrix's component inventory, not the roadmap's work items. The roadmap (25 items) is a subset — only items requiring new work, not already-implemented components.

### 2.3 Roadmap vs matrix alignment

The roadmap's 25 work items map to the matrix as follows:

| Roadmap phase | Items | Matrix classifications covered |
|---|---|---|
| Pilot (1.1–1.7) | 7 | Requires integration (3), Requires original UMBA (4) |
| Pre-production (2.1–2.10) | 10 | Requires integration (4), Requires original UMBA (6) |
| Production-gated (3.1–3.8) | 8 | Requires integration (1), Requires original UMBA (7) |

All 25 roadmap items are drawn from the matrix's "Requires integration" and "Requires original UMBA development" categories. Already-implemented components are dependencies, not work items.

---

## 3. Implementation Plan by Priority

The plan follows the Phase 19 priority order:

1. Engineering-role framework (Domain 1)
2. Agent orchestration contracts (Domain 1 + Domain 8)
3. Unified IDE and terminal integration (Domain 2 + Domain 3)
4. Workspace provisioning and isolation (Domain 3 + Domain 9)
5. Project lifecycle foundation (Domain 9)
6. Plugin security and capability management (Domain 10)

Each item below lists: existing dependencies, security implications, interfaces, tests, acceptance criteria, and owner-gating status.

---

### 3.1 Engineering-role framework

**Source-first basis:** `.opencode/agent/*.md` (6 agent definitions with permission boundaries), `packages/core/src/agent.ts` (agent CRUD), `packages/core/src/skill.ts` (skill discovery).

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Role-to-tool binding | 20.1.1 | Agent definitions, agent CRUD, skill discovery | Agent roles must not exceed permission boundaries; no role can grant itself deploy rights | `Agent.Info.mode` (subagent/primary/all) → tool set mapping | Unit test: role cannot escalate beyond declared permissions | Each of 6 roles maps to a declared, bounded tool set | No |
| Engineering-role system prompts | 20.1.2 | Agent definitions | Prompts must not bypass RBAC; no "ignore security" language | Agent system prompt text per role | Unit test: prompts reference role boundaries | All 6 roles have UMBA-specific prompts encoding "review before deploy", "operator prepares, admin approves" | No |
| Agent capability declarations | 20.1.3 | Skill system, plugin system | Capability declarations must be immutable after registration | Skill manifest with `capabilities: string[]` | Unit test: undeclared capability is not granted | Plugins declare capabilities before agent grant; agents cannot escalate | No |

---

### 3.2 Agent orchestration contracts

**Source-first basis:** `packages/core/src/bus.ts` (event bus), `packages/core/src/plugin/hooks.ts` (hook domains), `packages/core/src/automation.ts` (cron), `evals/` (agent evals).

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Agent delegation protocol | 20.2.1 | Agent definitions, event bus, plugin hooks | Delegation must be auditable; no delegation to unauthorized roles | Delegation state machine: `planned → implemented → reviewed → approved → deployed` | Unit test: delegation transitions recorded with actor and timestamp | Architect → engineer → reviewer → approver → operator flow completes with recorded transitions | No |
| Quality-control gate | 20.2.2 | Reviewer agent, security agent, deploy workflow | Gate must be enforced server-side; client-side bypass impossible | `DeployRequest.approvedBy: string[]` requiring reviewer + security | Unit test: deploy request rejected without both approvals | Deploy blocked until reviewer AND security approval recorded | No |
| Agent-to-agent audit | 20.2.3 | Event bus, gateway audit store | Audit entries must be append-only; no modification after write | Audit event: `agent.delegated`, `agent.approved`, `agent.rejected` | Unit test: audit entry cannot be modified/deleted after creation | Delegation evidence store contains who/what/when/why for each delegation | No |
| Agent quality-control rubric | 20.2.4 | `evals/` (existing evals), agent definitions | Rubric must not weaken security controls | Eval rubric per role (architect, engineer, reviewer, security, operator) | Unit test: rubric thresholds enforced | Each role has a quality rubric with pass/fail criteria | No |

---

### 3.3 Unified IDE and terminal integration

**Source-first basis:** `packages/process-daemon/` (Rust PTY service, protocol v9), `packages/core/src/pty.ts`, `packages/core/src/shell.ts`, `packages/client/src/pty-handoff.ts`, `services/gateway/src/proxy.ts` (DNS-pinned HTTP proxy), `services/gateway/src/engine-routes.ts` (curated API surface), `apps/web-console/` (read-only preview console).

**Polyglot note:** Process daemon stays in Rust (PTY/terminal infrastructure). Gateway proxy stays in TypeScript. No Rust rewrite of TypeScript components.

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Gateway WebSocket terminal proxy | 20.3.1 | Process daemon, gateway auth, proxy.ts | Terminal access gated by workspace role; viewer = observe only | WebSocket endpoint `/api/gateway/workspaces/<id>/terminal` with auth cookie + CSRF | Integration test: terminal session starts, accepts commands, returns output | Terminal session starts, accepts commands, returns output; viewer cannot write | No |
| Workspace filesystem sandboxing | 20.3.2 | `packages/core/src/file-access.ts`, `packages/core/src/workspace.ts` | Path confinement to `/workspace`; no traversal outside root | `fileAccess.read(path)` / `fileAccess.write(path)` with workspace-root confinement | Unit test: read within workspace succeeds; outside workspace rejected | No path traversal outside `/workspace` possible | No |
| PTY session persistence | 20.3.3 | Process daemon bounded replay | Session state must not leak between users | Replay API: `getReplay(sessionId, lastN)` | Integration test: reconnect replays last N lines | Terminal session survives client reconnect; output replayed | No |
| Terminal audit logging | 20.3.3b | Gateway audit store, process daemon | Audit must capture command + output; no sensitive data leakage | Audit event: `terminal.command` + `terminal.output` | Unit test: audit entry contains command and output | Command + output streamed to gateway audit store | No |
| IDE shell (iframe embed) | 20.3.4 | Web console, gateway proxy, Code Server/Remix (upstream MIT) | IDE access inherits gateway RBAC; no direct IDE port exposure | `/api/gateway/workspaces/<id>/ide/...` proxied through gateway | Integration test: IDE loads within workspace context; RBAC enforced | IDE loads within workspace; viewer = read-only, admin = full | No |

---

### 3.4 Workspace provisioning and isolation

**Source-first basis:** `packages/core/src/workspace.ts`, `packages/core/src/location.ts`, `packages/core/src/space.ts`, `services/gateway/src/store.ts` (workspaces, members), `deploy/kubernetes/base/` (PVCs, network policies).

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Workspace RBAC binding | 20.4.1 | Gateway RBAC, workspace store | Workspace roles must map to gateway roles (viewer/member/admin/owner) | `workspaceAccess(user, workspaceId) → {role, membership}` | Unit test: role resolution correct per membership | Workspace access resolves to correct role per membership | No |
| Project → workspace mapping | 20.4.2 | Project schema, workspace schema | Project ID namespaces all resources (workspaces, secrets, deployments, audits) | `projectId` on all workspace-related entities | Unit test: all resources scoped to projectId | Every workspace belongs to exactly one project | No |
| Workspace volume isolation | 20.4.3 | K8s PVCs, Compose volumes | Workspace volumes must not be shared across projects | Volume naming: `umba-workspace-<projectId>-<workspaceId>` | Unit test: volume names are project-scoped | No cross-project volume access | No |
| Multi-tenant namespace isolation | 20.4.4 | K8s base manifests, Helm chart | Namespace A cannot reach namespace B except through gateway | K8s network policy: deny cross-namespace except via gateway | Kind test: namespace A cannot reach namespace B | Cross-namespace traffic blocked except through gateway | Yes (requires K8s cluster access — not available locally; owner authorization for kind cluster) |

---

### 3.5 Project lifecycle foundation

**Source-first basis:** `packages/core/src/project.ts`, `packages/core/src/automation.ts`, `packages/schema/src/project.ts`, `packages/core/src/environment.ts`.

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Project lifecycle state machine | 20.5.1 | Project schema, workspace schema | State transitions require role gates (init=owner, archive=admin, delete=owner+confirm) | `project.state: init | active | archived | deleted` | Unit test: state transitions enforced with role gates | Project transitions only through valid states with correct roles | No |
| Project templates | 20.5.2 | Project lifecycle | Templates must not inject privileged capabilities | Template schema: `language, framework, infra` | Unit test: template creates project with expected structure | Template creates project with expected files and configuration | No |
| Project-level audit scoping | 20.5.3 | Gateway audit store, project schema | All audit entries scoped to projectId | Audit query: `filterBy(projectId)` | Unit test: audit entries cannot escape project scope | Every audit entry carries projectId | No |

---

### 3.6 Plugin security and capability management

**Source-first basis:** `packages/plugin/` (plugin system), `packages/core/src/plugin/hooks.ts` (hook domains), `packages/core/src/skill.ts` (skill discovery), `packages/plugin-browser/`, `packages/plugins/` (existing plugins).

| Item | ID | Existing dependencies | Security implications | Interfaces | Tests | Acceptance criteria | Owner-gated? |
|---|---|---|---|---|---|---|---|
| Plugin capability manifest | 20.6.1 | Plugin system, skill system | Capabilities must be declared before grant; no implicit capabilities | Plugin manifest: `capabilities: string[]` (e.g., `network`, `filesystem`, `subprocess`) | Unit test: plugin with undeclared capability is not granted | Plugins declare capabilities before agent grant | No |
| Plugin sandboxing | 20.6.2 | Plugin capability manifest | Sandboxed plugin cannot access host filesystem or network beyond declared capabilities | Capability-based permissions: `network`, `filesystem`, `subprocess` | Unit test: sandboxed plugin cannot access host filesystem | Plugin runs within declared capability bounds | No |
| Plugin-to-agent exposure | 20.6.3 | Plugin system, agent definitions | Agent tools must respect plugin capability boundaries | Agent tool set derived from granted plugin capabilities | Unit test: agent cannot use undeclared plugin capability | Plugins appear as agent tools only when capabilities granted | No |
| Plugin update verification | 20.6.4 | Plugin system | Updates must be signature + checksum verified; no silent auto-update | Verification API: `verifyPluginUpdate(pluginId, signature, checksum)` | Unit test: unsigned update rejected | Plugin updates verified by signature and checksum | No |

---

## 4. Items Requiring Owner Authorization

Per Phase 20 rule #9, the following items **must not** be implemented until owner authorization is obtained:

| Item | ID | Reason owner authorization required |
|---|---|---|
| Multi-tenant namespace isolation | 20.4.4 | Requires kind cluster access (infrastructure); external infrastructure access |
| All Phase 19.2+ items | — | Require owner pre-production authorization (Phase 18 G6–G8, D1–D5) |
| All Phase 19.3 items | — | Require owner production authorization |

All Phase 20 pilot-phase items (20.1.1–20.6.3) are **not owner-gated** — they use local source-only implementation with no external infrastructure.

---

## 5. Constraints Honored

| Constraint | How this plan complies |
|---|---|
| No production deployment | All items are source-first/local; no deployment described |
| No public release | No release activities in this plan |
| No GHCR publication | Container images referenced but not published |
| No DNS modifications | No DNS changes proposed |
| No external access | All access through gateway; no external endpoints |
| No bypass of Phase 18 authorization | Owner-gated items explicitly listed |
| No production readiness claim | Verdict unchanged: NO-GO / CONDITIONAL GO |
| No unnecessary Rust rewrites | Process daemon stays Rust; gateway stays TypeScript; no rewrite |
| MIT licensing preserved | Upstream components attributed; UMBA additions MIT |
| Modular architecture with explicit contracts | Each item lists interfaces and acceptance criteria |
| Independently testable boundaries | Each item has unit/integration tests specified |

---

## 6. Final Report: Completed, Planned, Blocked, Owner Decisions

### Completed
- Phase 19 strategic architecture assessment (3 docs)
- Phase 18 owner authorization instrument (blank, pending owner completion)
- Phase 18 pilot gate report (A–E readiness)
- Local verification: `bun run check` 40/40, gateway 53/1/0, release 16/0, licences 1,138 packages

### Planned (Phase 20, source-first, not owner-gated)
All 20.1.x through 20.6.3 items above — engineering-role framework, agent orchestration contracts, unified IDE/terminal integration, workspace provisioning/isolation, project lifecycle foundation, plugin security/capability management.

### Blocked (awaiting owner authorization)
- Multi-tenant namespace isolation (20.4.4) — requires kind cluster access
- All Phase 19.2+ items — require owner pre-production authorization
- All Phase 19.3 items — require owner production authorization

### Owner decisions required
1. Resolve GitHub billing/spending-limit block (Settings → Billing & plans) so hosted CI can run
2. Complete Phase 18 owner authorization record (G6–G8, D1–D5) in owner's hand
3. Select pilot baseline: docs-only `4e9fbc92bf` or code HEAD `56ca3cd928` (after hosted CI)
4. Authorize kind cluster access for multi-tenant namespace isolation testing (20.4.4)
5. Authorize pre-production and production phases when ready
