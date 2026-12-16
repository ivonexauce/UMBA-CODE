# UMBA CODE — Phase 20: Dependency Graph

**Graph date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `8ccd537e47`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged)  
**Classification:** Internal engineering planning. Dependency graph is a planning artifact; no implementation authorized beyond owner-approved items.

---

## 1. Purpose

This document maps all Phase 20 implementation items, their existing dependencies, downstream dependents, and owner-gating status. It is the third companion to `docs/PHASE20_IMPLEMENTATION_PLAN.md` and `docs/PHASE20_ARCHITECTURE_DECISIONS.md`.

**Constraint:** No production deployment, no public release, no GHCR publication, no DNS changes, no external access, no bypass of Phase 18 owner authorization, no claim of production readiness.

---

## 2. Implementation Items and Dependencies

### 2.1 Phase 20 Pilot Items (not owner-gated)

| Item | ID | Existing dependencies | Downstream dependents | Owner-gated? |
|---|---|---|---|---|
| Role-to-tool binding | 20.1.1 | Agent definitions (`.opencode/agent/*.md`), agent CRUD (`packages/core/src/agent.ts`), skill discovery (`packages/core/src/skill.ts`) | Agent orchestration contracts (20.2.x), plugin-to-agent exposure (20.6.3) | No |
| Engineering-role system prompts | 20.1.2 | Agent definitions | None (standalone documentation) | No |
| Agent capability declarations | 20.1.3 | Skill system, plugin system | Plugin capability manifest (20.6.1), plugin-to-agent exposure (20.6.3) | No |
| Agent delegation protocol | 20.2.1 | Agent definitions, event bus (`packages/core/src/bus.ts`), plugin hooks (`packages/core/src/plugin/hooks.ts`) | Quality-control gate (20.2.2), agent-to-agent audit (20.2.3) | No |
| Quality-control gate | 20.2.2 | Reviewer agent, security agent, deploy workflow | None (terminal gate for pilot) | No |
| Agent-to-agent audit | 20.2.3 | Event bus, gateway audit store | None (standalone audit) | No |
| Agent quality-control rubric | 20.2.4 | `evals/` (existing evals), agent definitions | None (standalone rubric) | No |
| Gateway WebSocket terminal proxy | 20.3.1 | Process daemon (protocol v9), gateway auth, proxy.ts | Terminal audit logging (20.3.3b), IDE integration (Phase 19.2 item 2.3) | No |
| Workspace filesystem sandboxing | 20.3.2 | `packages/core/src/file-access.ts`, `packages/core/src/workspace.ts` | None (standalone security control) | No |
| PTY session persistence | 20.3.3 | Process daemon bounded replay | None (standalone feature) | No |
| Terminal audit logging | 20.3.3b | Gateway audit store, process daemon | None (standalone audit) | No |
| IDE shell (iframe embed) | 20.3.4 | Web console, gateway proxy, Code Server/Remix (upstream MIT) | None (pilot-limited IDE access) | No |
| Workspace RBAC binding | 20.4.1 | Gateway RBAC, workspace store | Project → workspace mapping (20.4.2) | No |
| Project → workspace mapping | 20.4.2 | Project schema, workspace schema | Workspace volume isolation (20.4.3) | No |
| Workspace volume isolation | 20.4.3 | K8s PVCs, Compose volumes | None (infrastructure design only) | No |
| Project lifecycle state machine | 20.5.1 | Project schema, workspace schema | Project templates (20.5.2), project-level audit scoping (20.5.3) | No |
| Project templates | 20.5.2 | Project lifecycle | None (standalone feature) | No |
| Project-level audit scoping | 20.5.3 | Gateway audit store, project schema | None (standalone audit control) | No |
| Plugin capability manifest | 20.6.1 | Plugin system, skill system | Plugin sandboxing (20.6.2), plugin-to-agent exposure (20.6.3) | No |
| Plugin sandboxing | 20.6.2 | Plugin capability manifest | None (standalone security control) | No |
| Plugin-to-agent exposure | 20.6.3 | Plugin system, agent definitions | None (standalone integration) | No |
| Plugin update verification | 20.6.4 | Plugin system | None (standalone security control) | No |

### 2.2 Phase 20 Blocked Items (owner-gated)

| Item | ID | Existing dependencies | Owner authorization required |
|---|---|---|---|
| Multi-tenant namespace isolation | 20.4.4 | K8s base manifests, Helm chart | Kind cluster access (external infrastructure) |
| All Phase 19.2 items | — | Pilot completion + owner pre-production authorization | Owner pre-production authorization |
| All Phase 19.3 items | — | Pre-production completion + owner production authorization | Owner production authorization |

---

## 3. Dependency Chain (Critical Path)

```
Source prerequisites (already implemented, no work needed):
  ├─ .opencode/agent/*.md (agent definitions)
  ├─ packages/core/src/agent.ts (agent CRUD)
  ├─ packages/core/src/bus.ts (event bus)
  ├─ packages/core/src/plugin/hooks.ts (plugin hooks)
  ├─ packages/core/src/skill.ts (skill discovery)
  ├─ packages/plugin/ (plugin system)
  ├─ packages/process-daemon/ (Rust PTY service, protocol v9)
  ├─ services/gateway/src/proxy.ts (DNS-pinned HTTP proxy)
  ├─ services/gateway/src/engine-routes.ts (curated API surface)
  ├─ services/gateway/src/rbac.ts (RBAC)
  ├─ services/gateway/src/store.ts (sessions, users, workspaces, audit)
  ├─ packages/core/src/file-access.ts (file access)
  ├─ packages/core/src/workspace.ts (workspace abstraction)
  ├─ packages/core/src/project.ts (project CRUD)
  ├─ packages/schema/src/project.ts (project schema)
  └─ packages/devops/ (Docker/K8s control plane)

Phase 20 implementation order (topological sort):

Level 0 (no Phase 20 dependencies):
  20.1.1 Role-to-tool binding
  20.1.2 Engineering-role system prompts
  20.1.3 Agent capability declarations
  20.4.1 Workspace RBAC binding
  20.5.1 Project lifecycle state machine

Level 1 (depends on Level 0):
  20.2.1 Agent delegation protocol (depends on 20.1.1)
  20.3.1 Gateway WebSocket terminal proxy (depends on 20.4.1 for role gating)
  20.4.2 Project → workspace mapping (depends on 20.4.1)
  20.6.1 Plugin capability manifest (depends on 20.1.3)

Level 2 (depends on Level 1):
  20.2.2 Quality-control gate (depends on 20.2.1)
  20.2.3 Agent-to-agent audit (depends on 20.2.1)
  20.3.2 Workspace filesystem sandboxing (depends on 20.4.2)
  20.6.2 Plugin sandboxing (depends on 20.6.1)
  20.6.3 Plugin-to-agent exposure (depends on 20.6.1, 20.1.1)

Level 3 (depends on Level 2):
  20.4.3 Workspace volume isolation (depends on 20.4.2)
  20.5.2 Project templates (depends on 20.5.1)
  20.5.3 Project-level audit scoping (depends on 20.5.1)

Level 4 (depends on Level 3):
  20.6.4 Plugin update verification (depends on 20.6.2)
  20.3.3 PTY session persistence (standalone, can be any level)
  20.3.3b Terminal audit logging (depends on 20.3.1)
  20.2.4 Agent quality-control rubric (standalone, can be any level)
  20.3.4 IDE shell (depends on 20.3.1)
  20.4.4 Multi-tenant namespace isolation (OWNER-GATED: kind cluster access)
```

---

## 4. Cross-Cutting Dependencies

### 4.1 Security boundary dependencies

All Phase 20 items enforce security through the gateway. The following gateway components are dependencies for multiple items:

| Gateway component | Depended on by | Security function |
|---|---|---|
| `services/gateway/src/proxy.ts` | 20.3.1, 20.3.4 | DNS pinning, SSRF mitigation, request routing |
| `services/gateway/src/rbac.ts` | 20.4.1, 20.3.1, 20.3.4 | Role-based access control |
| `services/gateway/src/crypto.ts` | 20.3.1 (session tokens) | Credential encryption |
| `services/gateway/src/store.ts` | 20.4.1, 20.3.3b | Workspace/session/audit storage |
| `services/gateway/src/engine-routes.ts` | 20.3.1 | Curated engine API surface |
| `services/gateway/src/workspace-url.ts` | 20.3.1 | Address validation (private/link-local/unsafe) |

### 4.2 Event bus dependencies

The event bus (`packages/core/src/bus.ts`) is a dependency for multiple agent orchestration items:

| Bus consumer | Depends on | Function |
|---|---|---|
| 20.2.1 Agent delegation protocol | State transition persistence | Durable delegation audit trail |
| 20.2.2 Quality-control gate | Approval event emission | Deploy gate triggering |
| 20.2.3 Agent-to-agent audit | Delegation event recording | Agent-to-agent evidence store |

### 4.3 Process daemon dependencies

The process daemon (`packages/process-daemon/`, Rust, protocol v9) is a dependency for terminal items:

| Terminal item | Depends on | Function |
|---|---|---|
| 20.3.1 Gateway WebSocket terminal proxy | PTY session creation | Terminal session management |
| 20.3.3 PTY session persistence | Bounded replay | Output replay on reconnect |
| 20.3.3b Terminal audit logging | Command + output stream | Terminal audit logging |

---

## 5. Owner-Gating Dependency Impact

Items requiring owner authorization (Phase 19.2+) are **not** in the Phase 20 implementation graph. They are listed here for awareness:

| Blocked item | Blocked by | Unblocks |
|---|---|---|
| Multi-tenant namespace isolation (20.4.4) | Kind cluster access (external infrastructure) | Phase 19.2 multi-tenancy |
| Pre-production phase (all 2.1–2.10) | Owner pre-production authorization | Production-gated phase |
| Production-gated phase (all 3.1–3.8) | Owner production authorization | Production readiness |

None of the Phase 20 pilot items (20.1.x through 20.6.3) are owner-gated. They can proceed immediately with source-first implementation.

---

## 6. Constraint Compliance

| Constraint | Compliance status |
|---|---|
| No production deployment | Graph describes source-first/local implementation only |
| No public release | No release activities in graph |
| No GHCR publication | Container images referenced but not published |
| No DNS modifications | No DNS changes in graph |
| No external access | All access through gateway; no external endpoints |
| No bypass of Phase 18 authorization | Owner-gated items explicitly identified |
| No production readiness claim | Graph does not change verdict |
| No unnecessary Rust rewrites | Process daemon stays Rust; gateway stays TypeScript |
| MIT licensing preserved | Upstream dependencies attributed; UMBA additions MIT |
| Modular architecture with explicit contracts | Each item lists interfaces and acceptance criteria (in implementation plan) |

---

## 7. Next Step

This dependency graph is the final Phase 20 deliverable. Together with `docs/PHASE20_IMPLEMENTATION_PLAN.md` and `docs/PHASE20_ARCHITECTURE_DECISIONS.md`, it provides a complete implementation foundation for Phase 20.

All three documents are planning artifacts. They do not authorize implementation. Implementation begins only on owner-authorized, source-first pilot items (20.1.x through 20.6.3). Owner-gated items (20.4.4 and all Phase 19.2+) await owner authorization.
