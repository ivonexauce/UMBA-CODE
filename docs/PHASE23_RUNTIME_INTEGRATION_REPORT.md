# Phase 23 — Runtime Integration Report

**Date:** 17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)  
**Branch:** `umba-rebrand`  
**Baseline commit:** `9fd0a94c944a18e55bee3da8713185a622fe232c` (Phase 22 final; clean tree)  
**Production-readiness verdict:** **NO-GO** (unchanged from Phase 22)  
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective and acceptance criteria

Stage 4 integrates the capability, delegation, and QC layers into the real
agent execution lifecycle, reusing existing OpenCode/UMBA components without
duplicating orchestration or permission systems:

1. Project → Task → Role → Capabilities → Delegation → Implementation →
   Independent Review → Verification → Acceptance.
2. The gateway (`Tool.executeTool`) remains the single external boundary; no
   duplicate permission system is created — capability enforcement integrates
   with the existing `Permission` engine rather than duplicating it.
3. No blanket Rust rewrite, no unnecessary microservices, no framework
   replacement. TypeScript for app services/orchestration; Rust only for
   systems/process infra (unchanged).
4. Significant changes are documented in an ADR (see
   `docs/PHASE23_ARCHITECTURE_DECISION_RECORD.md`).

Acceptance:
- Capability/delegation/QC wired into the production node graph
  (`instance.ts`, `plugin/internal.ts`, `plugin/host.ts`, server `routes.ts`).
- E2E delegation flow passes (implement → QC review → acceptance → deploy).
- Existing tool tests unaffected (no `AgentRole` service → enforcement skipped).

---

## 2. Integration points

| Layer | File | What was wired |
| --- | --- | --- |
| Role/capability service | `packages/core/src/instance.ts` | `AgentRole.node` in the location node graph |
| QC service | `packages/core/src/instance.ts` | `QC.node` in the location node graph |
| Built-in plugin requirements | `packages/core/src/plugin/internal.ts` | `AgentRole.node`, `QC.node` |
| Plugin host requirements | `packages/core/src/plugin/host.ts` | `AgentRole.node`, `QC.node` |
| Durable audit service (global) | `packages/server/src/routes.ts` | `Audit.node` in `applicationServiceNodes` |
| Delegation → QC gate | `packages/core/src/delegation.ts` | `approve` requires a passed QC verification |
| Tool execution boundary | `packages/core/src/tool.ts` | `authorize()` at the start of `Tool.executeTool` |

The lifecycle enforced end-to-end:
1. **Project/Task**: architect creates a delegated task (`delegation.createTask`).
2. **Role → Capabilities**: agent's `role` (from `.opencode/agent/*.md` frontmatter
   or config) bounds its capabilities via `AgentRole`.
3. **Delegation**: engineer implements (`completeTask`), submits for review
   (`submitReview`).
4. **Independent Review**: QC `submitEvidence` + `review` by a non-submitter
   reviewer.
5. **Verification**: QC `passed` status is a hard precondition for delegation
   `approve`.
6. **Acceptance**: reviewer approves (`delegation.approve`); no self-approval;
   non-empty evidence required.
7. **Deployment**: operator deploys (`delegation.deploy`).

`Tool.executeTool` enforces capabilities at every call (direct, Code Mode,
nested, durable) using optional `AgentRole.Service` + `Agent.Service`, so
existing tests without those services continue to pass.

---

## 3. Verification

| Check | Result |
| --- | --- |
| `bun check` (core + server) | pass |
| `phase23-enforcement.test.ts` (E2E + capability denial) | 6/6 pass |
| `delegation.test.ts` (full lifecycle incl. QC gate) | 18/18 pass |
| `tool-registry` / `tool-shell` / `tool-read` / `tool-write` | 225/225 pass |

No production model credentials are used. The `testEffect` harness refuses
non-loopback network, so no test phones home.

---

## 4. Reported vs experimental

All of Stage 4 is implemented and tested. Integration is **not** production
authorization: production stays NO-GO pending the open owner actions and the
unsigned G6–G8/D1–D5 gates.
