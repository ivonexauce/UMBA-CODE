# UMBA CODE — Phase 20: Architecture Decision Records

**Decision date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `8ccd537e47`  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for controlled source-based pilot (unchanged)  
**Classification:** Internal engineering planning. ADRs are planning artifacts; no implementation authorized beyond owner-approved items.

---

## 1. Purpose

This document records the architecture decisions for Phase 20 implementation. Each ADR follows the standard structure:

- **Problem** — what is being solved
- **Existing implementation** — what code already exists
- **Selected technology** — what will be used
- **Alternatives considered** — what was evaluated and rejected
- **Performance and security justification** — why this choice
- **Operational implications** — deployment, maintenance, cost
- **Testing and acceptance criteria** — how correctness is verified

**Constraint:** No production deployment, no public release, no GHCR publication, no DNS changes, no external access, no bypass of Phase 18 owner authorization, no claim of production readiness.

---

## 2. ADR-020.1: Engineering-Role Framework

### Problem

UMBA has six agent definitions (architect, docs, engineer, operator, reviewer, security) with explicit permission boundaries, but no formal mapping between agent roles and tool capabilities. Agents cannot be constrained to role-appropriate tools, and there is no mechanism to declare agent capabilities.

### Existing implementation

- `.opencode/agent/*.md` — agent definitions with permission boundaries (edit/bash allowlists)
- `packages/core/src/agent.ts` — agent CRUD, selection, default-agent management
- `packages/core/src/skill.ts` — skill discovery (directory/url/embedded sources)
- `packages/plugin/` — plugin system with source types

### Selected technology

TypeScript, using the existing `packages/core/src/agent.ts` and `packages/core/src/skill.ts` infrastructure. Add a role-to-tool binding layer and capability declaration schema.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| New Go service for role management | Unnecessary microservice; TypeScript core already handles agent lifecycle |
| Python-based role engine | No AI/ML requirement; TypeScript sufficient |
| Rewriting agent system in Rust | Violates polyglot principle; no performance benefit for role mapping |

### Performance and security justification

- Role-to-tool binding is a configuration lookup, not a performance-critical path
- Security: agent roles must not exceed declared permission boundaries; capability declarations prevent privilege escalation
- No new runtime overhead beyond existing agent CRUD

### Operational implications

- No new deployment; changes are source-only in `packages/core/`
- No new infrastructure dependencies
- Backward compatible with existing agent definitions

### Testing and acceptance criteria

- Unit test: each of 6 roles maps to a declared, bounded tool set
- Unit test: agent cannot escalate beyond declared permissions
- Acceptance: all 6 roles have UMBA-specific prompts encoding "review before deploy", "operator prepares, admin approves"

---

## 3. ADR-020.2: Agent Delegation Protocol

### Problem

No formal task-delegation protocol exists between agents. The workflow "architect plans → engineer implements → reviewer approves → operator deploys" is ad-hoc, with no auditable state transitions.

### Existing implementation

- `packages/core/src/bus.ts` — Effect-based event bus with durable persistence
- `packages/core/src/plugin/hooks.ts` — plugin hook domains (session, permission, push, shell, tool)
- `packages/core/src/automation.ts` — cron-based scheduled actions
- `evals/` — agent evals with deterministic boundary probes

### Selected technology

TypeScript, extending `packages/core/src/bus.ts` with a delegation state machine. Use the existing event bus for state transition persistence.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| Temporal workflow engine | Unnecessary dependency; event bus sufficient for pilot scale |
| Custom Rust workflow service | Violates polyglot principle; no TypeScript limitation |
| BPMN workflow engine | Over-engineering for pilot-scale delegation |

### Performance and security justification

- Delegation state transitions are low-frequency (human-scale), not performance-critical
- Security: delegation must be auditable; no delegation to unauthorized roles; state machine prevents invalid transitions
- Event bus provides durable, append-only audit trail

### Operational implications

- No new deployment; uses existing event bus infrastructure
- Audit entries are append-only; no modification after write
- No new infrastructure dependencies

### Testing and acceptance criteria

- Unit test: delegation transitions recorded with actor and timestamp
- Unit test: invalid transitions (e.g., deployed → implemented) rejected
- Acceptance: architect → engineer → reviewer → approver → operator flow completes with recorded transitions

---

## 4. ADR-020.3: Gateway WebSocket Terminal Proxy

### Problem

The process daemon (`packages/process-daemon/`) is a Rust PTY service with protocol v9, but it is not exposed through the UMBA gateway HTTP API. Terminal access requires direct process-daemon connection, bypassing gateway RBAC and audit.

### Existing implementation

- `packages/process-daemon/` — Rust PTY service, protocol v9, libghostty parsing, multi-terminal, bounded replay
- `packages/core/src/pty.ts` — client-side PTY types
- `packages/client/src/pty-handoff.ts` — client PTY handoff
- `services/gateway/src/proxy.ts` — DNS-pinned HTTP proxy with SSE support
- `services/gateway/src/engine-routes.ts` — curated engine API surface

### Selected technology

TypeScript gateway WebSocket endpoint proxying to the process daemon. The process daemon remains in Rust (PTY/terminal infrastructure). Gateway stays in TypeScript.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| Rewriting process daemon in TypeScript | Violates polyglot principle; Rust is correct for PTY/terminal infrastructure |
| Direct process-daemon access (bypass gateway) | Violates security boundary rule; gateway is the single access boundary |
| Python terminal service | No AI/ML requirement; TypeScript+Rust sufficient |

### Performance and security justification

- WebSocket proxy adds minimal latency (message forwarding only)
- Security: terminal access gated by workspace role (viewer = observe only, admin/member = control); all terminal traffic flows through gateway audit
- DNS pinning (already implemented in proxy.ts) prevents TOCTOU attacks on terminal connections

### Operational implications

- No new deployment; gateway already runs WebSocket-capable server (Bun.serve)
- Process daemon runs as separate Rust service; gateway communicates via protocol v9
- No new infrastructure dependencies

### Testing and acceptance criteria

- Integration test: terminal session starts, accepts commands, returns output
- Unit test: viewer role cannot write to terminal; admin/member can
- Acceptance: terminal session starts, accepts commands, returns output; viewer cannot write

---

## 4. ADR-020.4: Workspace Filesystem Sandboxing

### Problem

Filesystem access (`packages/core/src/file-access.ts`) exists but lacks workspace sandboxing — no path confinement to a workspace root, enabling path traversal attacks.

### Existing implementation

- `packages/core/src/file-access.ts` — file read/write
- `packages/core/src/workspace.ts` — workspace abstraction
- `packages/core/src/location.ts` — location/environment distinction

### Selected technology

TypeScript, adding path-confinement middleware to `file-access.ts`. All file operations resolve paths against a workspace root and reject traversal.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| OS-level chroot/jail | Over-engineering for pilot scale; application-level confinement sufficient |
| Rust filesystem service | No performance benefit; TypeScript file access adequate |
| FUSE-based sandbox | Unnecessary complexity; adds operational burden |

### Performance and security justification

- Path confinement is O(path length), negligible overhead
- Security: prevents path traversal outside `/workspace`; critical for multi-tenant isolation
- No new runtime dependencies

### Operational implications

- No new deployment; changes to existing `packages/core/src/file-access.ts`
- Backward compatible: existing paths within workspace continue to work
- No new infrastructure dependencies

### Testing and acceptance criteria

- Unit test: file read within workspace succeeds
- Unit test: file read outside workspace rejected
- Acceptance: no path traversal outside `/workspace` possible

---

## 5. ADR-020.5: Project Lifecycle State Machine

### Problem

No formal project lifecycle states exist. Projects can be created/deleted without role gates, and there is no concept of project archiving or deletion confirmation.

### Existing implementation

- `packages/core/src/project.ts` — project CRUD
- `packages/core/src/workspace.ts` — workspace abstraction
- `packages/core/src/environment.ts` — environment abstraction
- `packages/schema/src/project.ts` — project schema

### Selected technology

TypeScript, adding a state machine layer to `packages/core/src/project.ts`. States: `init → active → archived → deleted`. Transitions require role gates (init=owner, archive=admin, delete=owner+confirmation).

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| External workflow engine | Unnecessary dependency; TypeScript state machine sufficient |
| Database-triggered state transitions | Harder to audit; application-level state machine clearer |
| Rust state service | Violates polyglot principle; no TypeScript limitation |

### Performance and security justification

- State transitions are low-frequency (human-scale), not performance-critical
- Security: role gates prevent unauthorized project lifecycle changes; deletion requires owner confirmation
- No new runtime overhead

### Operational implications

- No new deployment; changes to existing `packages/core/`
- Backward compatible: existing projects default to `active` state
- No new infrastructure dependencies

### Testing and acceptance criteria

- Unit test: state transitions enforced with role gates (init=owner, archive=admin, delete=owner+confirm)
- Unit test: invalid transitions rejected
- Acceptance: project transitions only through valid states with correct roles

---

## 6. ADR-020.6: Plugin Capability Manifest and Sandboxing

### Problem

No plugin capability declarations exist. Plugins can be granted to agents without declaring capabilities, and there is no sandboxing to prevent privilege escalation.

### Existing implementation

- `packages/plugin/` — plugin system with directory/url/embedded sources
- `packages/core/src/plugin/hooks.ts` — plugin hook domains (aisdk, session, permission, push, shell, tool)
- `packages/core/src/skill.ts` — skill discovery
- `packages/plugin-browser/`, `packages/plugins/` — existing plugins

### Selected technology

TypeScript, adding capability declaration schema to `packages/plugin/` and capability-based permission enforcement in the plugin service.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| OS-level container sandboxing per plugin | Over-engineering for pilot scale; capability-based permissions sufficient |
| WebAssembly plugin sandbox | Unnecessary complexity; adds operational burden; no pilot requirement |
| Rust plugin host | Violates polyglot principle; TypeScript plugin system adequate |

### Performance and security justification

- Capability checks are O(capability count), negligible overhead
- Security: plugins cannot access capabilities they haven't declared; agents cannot escalate plugin capabilities
- No new runtime dependencies

### Operational implications

- No new deployment; changes to existing `packages/plugin/` and `packages/core/src/plugin/`
- Backward compatible: existing plugins without capability manifests run with no capabilities (safe default)
- No new infrastructure dependencies

### Testing and acceptance criteria

- Unit test: plugin with undeclared capability is not granted to agent
- Unit test: sandboxed plugin cannot access host filesystem
- Acceptance: plugins declare capabilities before agent grant; agents cannot escalate plugin capabilities

---

## 7. ADR-020.7: Polyglot Language Selection (Rust/TypeScript/Python)

### Problem

Determine which language to use for each Phase 20 component, avoiding unnecessary rewrites and duplicate services.

### Existing implementation

- Rust: `packages/process-daemon/` (PTY service, protocol v9)
- TypeScript: `packages/core/`, `services/gateway/`, `packages/devops/`, `packages/plugin/`, `packages/tui/`, etc.
- Python: none in UMBA codebase (upstream OpenCode uses TypeScript)

### Selected technology

| Layer | Language | Justification |
|---|---|---|
| Systems/PTY/terminal | Rust | Process execution, PTY management, libghostty, predictable memory safety |
| Application/orchestration/gateway | TypeScript | Existing ecosystem, integration flexibility, developer productivity |
| Specialized AI/ML | Python | Only if ML model development/inference required; not for pilot |

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| Full Rust rewrite | Violates polyglot principle; no measurable benefit for application layer |
| Full TypeScript rewrite of process daemon | Rust is correct for PTY/terminal; no TypeScript limitation |
| Python for gateway/API | No AI/ML requirement; TypeScript sufficient |

### Performance and security justification

- Rust process daemon provides memory-safe PTY management with predictable performance
- TypeScript application layer provides maintainability and ecosystem compatibility
- Security boundaries enforced independently of language (gateway RBAC applies to all)

### Operational implications

- Two language runtimes (Rust toolchain + Bun/Node) required
- No new operational complexity beyond existing setup
- Process daemon and gateway communicate via protocol v9 (already defined)

### Testing and acceptance criteria

- Unit test: process daemon protocol v9 compatibility maintained
- Unit test: gateway TypeScript type-checks cleanly
- Acceptance: no duplicate services performing identical responsibilities

---

## 8. ADR-020.8: Gateway as Single Access Boundary

### Problem

Multiple access paths to engine/terminal/IDE could bypass gateway RBAC and audit, creating security gaps.

### Existing implementation

- `services/gateway/src/proxy.ts` — DNS-pinned HTTP proxy (already implements SSRF/TOCTOU mitigation)
- `services/gateway/src/engine-routes.ts` — curated engine API surface (ADR-005)
- `services/gateway/src/rbac.ts` — owner/admin/member/viewer RBAC

### Selected technology

All access to engine, terminal, IDE, and Kubernetes flows through the gateway with UMBA RBAC. No direct port exposure.

### Alternatives considered

| Alternative | Rejection reason |
|---|---|
| Direct engine access (bypass gateway) | Violates security boundary; no RBAC/audit |
| Sidecar proxy per workload | Unnecessary complexity; gateway already handles proxying |
| Mesh-based access control | Over-engineering for pilot scale |

### Performance and security justification

- Gateway proxy adds minimal latency (already measured in production-like configs)
- Security: single chokepoint for auth, CSRF, origin checks, rate limiting, audit
- DNS pinning prevents TOCTOU attacks

### Operational implications

- No new deployment; gateway already runs
- All workload access goes through gateway; simplifies monitoring and audit
- No new infrastructure dependencies

### Testing and acceptance criteria

- Integration test: all engine requests pass through gateway RBAC
- Unit test: no direct engine endpoints exposed outside gateway
- Acceptance: gateway is the single access boundary for all workloads

---

## 9. Constraint Compliance

| Constraint | Compliance status |
|---|---|
| No production deployment | All ADRs describe source-first/local implementation only |
| No public release | No release activities in any ADR |
| No GHCR publication | Container images referenced but not published |
| No DNS modifications | No DNS changes proposed |
| No external access | All access through gateway; no external endpoints |
| No bypass of Phase 18 authorization | Owner-gated items explicitly identified in implementation plan |
| No production readiness claim | Verdict unchanged in all ADRs |
| No unnecessary Rust rewrites | Process daemon stays Rust; gateway stays TypeScript |
| MIT licensing preserved | Upstream components attributed; UMBA additions MIT |
| Modular architecture with explicit contracts | Each ADR lists interfaces and acceptance criteria |

---

## 10. Relationship to Phase 18 and Phase 19

- Phase 18: Owner authorization instrument (blank, pending owner completion)
- Phase 19: Strategic architecture, component matrix, implementation roadmap (planning only)
- Phase 20: This document — implementation foundation with ADRs, implementation plan, dependency graph

Phase 20 does not change the production-readiness verdict. Implementation begins only on owner-authorized, source-first pilot items.
