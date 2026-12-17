# UMBA CODE — Phase 23 Architecture Decision Records

**Decision date:** 17 December 2026  
**Branch:** `umba-rebrand`  
**HEAD:** `9fd0a94c944a18e55bee3da8713185a622fe232c` (Phase 22 final) + Phase 23 implementation  
**Production-readiness verdict:** NO-GO for public launch; CONDITIONAL GO for source-level engineering-force use only  
**Classification:** Internal engineering planning. ADRs are planning artifacts; no implementation authorized beyond owner-approved items.

---

## Purpose

This document records the architecture decisions for Phase 23: transforming the
existing UMBA engineering-role/delegation foundations into a working, secure,
auditable AI Engineering Workforce with runtime-enforced capabilities, correct
delegation, QC, integration, tests, and evidence docs. Production remains NO-GO.

Each ADR follows the standard structure:
- **Problem** — what is being solved
- **Existing implementation** — what code already exists
- **Selected technology** — what was chosen
- **Alternatives considered** — what was evaluated and rejected
- **Performance and security justification** — why this choice
- **Operational implications** — deployment, maintenance, cost
- **Testing and acceptance criteria** — how correctness is verified

**Constraint:** No production deployment, no public release, no GHCR publication,
no DNS changes, no external access, no bypass of Phase 18 owner authorization,
no claim of production readiness.

---

## ADR-023.1: Granular capabilities replace coarse capabilities

### Problem

`AgentRole.Capability` was coarse (`network`, `filesystem`, `subprocess`,
`deploy`, `admin`) and did not separate read from write. A reviewer with
`filesystem` could implicitly write, and there was no fine-grained mapping from
tools to capabilities enforced at execution time.

### Existing implementation

- `packages/core/src/agent-role.ts` — coarse roles/capabilities/bindings.
- `.opencode/agent/*.md` — six agent definitions with `permission:` frontmatter
  but no `role:`.

### Selected technology

TypeScript in `packages/core/src/agent-role.ts`. Six granular capabilities:
`filesystem:read`, `filesystem:write`, `terminal:execute`, `network:access`,
`project:manage`, `deployment:request`. `Agent.Info` and `ConfigAgent.Info`
gain optional `role`. `.opencode/agent/*.md` annotated with `role:`.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Keep coarse capabilities | Read/write not separable; reviewer could write |
| New Rust role service | Violates polyglot principle; no benefit for role mapping |
| Python capability engine | No AI/ML need; TypeScript core suffices |

### Performance and security justification

Read and write are separate capabilities, so read-only roles (reviewer,
architect, security) cannot write. `deployment:request` is held only by
operator and only prepares a request. Tool→capability mapping is deny-by-default
for unmapped tools.

### Operational implications

Agent role comes from config frontmatter (`role:`) and is stored on
`Agent.Info.role`. Legacy agents without a role are not enforced (backward
compatible).

### Testing and acceptance criteria

`agent-role.test.ts` (13 tests): bindings, canUse/canUseAll, assertCanUse,
assertCanUseTool grant/deny/tool-not-mapped, read-only role restrictions.

---

## ADR-023.2: Server-side capability enforcement at Tool.executeTool

### Problem

Tool execution had no runtime capability check tied to the agent's role. A
compromised or misconfigured agent could invoke any registered tool.

### Existing implementation

- `packages/core/src/tool.ts` — `executeTool` is the single entry for direct,
  Code Mode, nested `tool.call`, and durable calls.
- `packages/core/src/permission.ts` — existing server-side permission engine.

### Selected technology

TypeScript. `Tool.executeTool` calls a new `authorize()` step that resolves the
agent's role (`Agent.Service`) and checks `AgentRole.assertCanUseTool` before
execution. Integrates with (does not duplicate) `Permission`.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Permission rules per tool | Duplicates the capability model; Permission is action/resource based |
| Middleware layer outside executeTool | Nested/durable calls would bypass it |
| Rust enforcement | Wrong layer; TypeScript tool runtime owns execution |

### Performance and security justification

Single guard at `executeTool` covers all call paths (direct, Code Mode, nested,
durable). Deny-by-default for unmapped tools. Agents without a role skip
enforcement (legacy compat). Denials/grants audited durably.

### Operational implications

Requires `AgentRole.Service` and `Agent.Service` in the location context
(wired into `instance.ts`). `Audit.Service` (global) records denials/grants
(wired into server `routes.ts`).

### Testing and acceptance criteria

Existing tool tests pass unchanged (no AgentRole → enforcement skipped).
`phase23-enforcement.test.ts` tests capability denial, read-only roles, and the
full lifecycle.

---

## ADR-023.3: Durable, authenticated delegation state machine

### Problem

`Delegation` was in-memory (`Ref`), used `Date.now()`+`Math.random` task IDs,
conflated `reason` into `error`, allowed terminal-state overwrite, had no actor
authorization, no evidence for approval, no persistence, and no durable audit.

### Existing implementation

- `packages/core/src/delegation.ts` — in-memory task state machine.

### Selected technology

TypeScript. DB-backed `Delegation.Service` (Drizzle `delegation` table +
`audit` table). Task IDs via `crypto.randomUUID()`. Transitions:
`planned → implemented → reviewed → approved → deployed` with terminal states
`rejected | revision_required | deployed | failed | cancelled` and rework
`revision_required → implemented`. Actor authorization via `Agent.Service`.
Approval requires passed QC evidence + non-delegatee reviewer.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Keep in-memory Ref | No restart survival, no durable audit |
| Event-sourced separate log | Duplicates the `audit` table |
| New microservice | Unnecessary microservice |

### Performance and security justification

SQLite persistence survives restart. Terminal-state protection prevents
overwrite. No self-approval; reviewer/security cannot bypass to write/deploy.

### Operational implications

Migration `add_delegation_table`. Delegation depends on QC (`approve` gates on
passed QC verification).

### Testing and acceptance criteria

`delegation.test.ts` (18 tests): valid/invalid transitions, terminal protection,
actor auth, self-approval blocked, QC-gated approve, deploy, rollback/rework.

---

## ADR-023.4: QC engine gates delegation acceptance

### Problem

No independent quality control verified test/build evidence before a delegated
task was accepted or deployed.

### Existing implementation

None — delegation `approve` had no evidence requirement.

### Selected technology

TypeScript. `QC.Service` (Drizzle `qc_verification` table): `submitEvidence`
(implementer), `review` (independent reviewer, no self-review, decision
passed/failed/revision_required), `accept` (requires passed review).
Migration `add_qc_verification`.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Reuse delegation state for QC | Conflates governance (delegation) with quality verification (QC) |
| External CI gate | Not part of the runtime boundary; no durable review identity |

### Performance and security justification

Independent reviewer enforced (submitter ≠ reviewer). Acceptance requires a
passed review, so acceptance is rejected when mandatory evidence is missing.

### Operational implications

`delegation.approve` requires a passed QC verification. Migration
`add_qc_verification`.

### Testing and acceptance criteria

`qc.test.ts` (9 tests): submit, upsert, no self-review, pass/fail review, accept
gating. `delegation.approve` tests updated for QC gate.

---

## Summary of production-readiness impact

None of these ADRs changes the production verdict: **NO-GO**. Open owner
actions (secret scanning, push protection, Dependabot, branch rulesets,
environment protection, credential revocation) and the unsigned G6–G8/D1–D5
gates remain unresolved.
