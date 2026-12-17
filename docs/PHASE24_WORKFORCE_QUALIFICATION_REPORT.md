# Phase 24 — Workforce Qualification Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** **NO-GO** for public launch; source-level workforce qualification passes for controlled internal use
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Prove that the AI engineering workforce is operational at the real execution
boundary: each role can execute only what its capability binding grants, every
grant and denial is durably audited with the resolved actor role, legacy
behavior is preserved for unroled agents, and the delegation service is
actually wired into production runtime graphs.

## 2. Changes

### 2.1 Runtime tool-capability enforcement tests

Added `packages/core/test/phase24-workforce-qualification.test.ts` exercising
`Tool.Service.snapshot().execute(...)` through the real `Tool.executeTool`
boundary for:

- Engineer executes a mapped write tool (`filesystem:write` grant) and the
  grant is audited (`action: "tool.execute"`, `effect: "allow"`,
  `actorRole: "engineer"`, target = tool name).
- Reviewer (read-only) is denied a write tool; the tool body never runs and
  denial is audited with `reason: "capability_not_granted"`.
- Unmapped tools are denied by default with `reason: "tool_not_mapped"` and
  audited.
- Legacy agents without a declared role are not enforced (backward
  compatibility), and no capability denial is recorded.
- Nested `context.tool.call("write", ...)` from an allowed tool is still
  capability-checked for both reviewer (denied, nested body not run) and
  engineer (allowed).
- Code Mode via `registry.check({ code, tools: ["write"], ... })` is
  capability-checked per tool; reviewer denied with `filesystem:write`,
  engineer allowed.
- Durable tools (`Tool.durable`) are denied before their `start` phase runs;
  engineer can start them.
- Operator cannot execute write or shell tools (lacks `filesystem:write` /
  `terminal:execute`).

### 2.2 Production wiring of the delegation service

`Delegation.node` was missing from production graph registration. Added:

- `packages/core/src/instance.ts` — `Delegation` import and `Delegation.node`
  in the location service node group (adjacent to `QC.node`).
- `packages/core/src/plugin/internal.ts` — import and node list entry.
- `packages/core/src/plugin/host.ts` — import and `requirements` group entry.

Dependencies of `Delegation.node` (`Database.node`, `Bus.node`, `QC.node`) were
already registered in these graphs.

### 2.3 Capability mapping and role bindings (unchanged, re-verified)

The six granular capabilities (`filesystem:read`, `filesystem:write`,
`terminal:execute`, `network:access`, `project:manage`,
`deployment:request`), role bindings, and `TOOL_CAPABILITIES` deny-by-default
map were re-verified by the existing suite (`agent-role.test.ts` 16/16).

## 3. Verification

| Check | Result |
| --- | --- |
| `phase24-workforce-qualification.test.ts` | 25/25 pass (8 tool-boundary tests, 9 delegation tests, 8 QC tests) |
| `delegation.test.ts` | 18/18 pass |
| `qc.test.ts` | 9/9 pass |
| `agent-role.test.ts` | 16/16 pass |
| `phase23-enforcement.test.ts` | 6/6 pass |
| `tool-registry.test.ts` | pass (part of 107-test targeted run) |
| `location-host.test.ts` | pass (part of 81-test qualification run) |
| `bun check` (core) | no type errors in 1,220 files |
| `bun run typecheck` (core tests project) | no type errors in 2,251 files across 2 projects |

## 4. Qualified behavior

- Role-bound execution is enforced server-side at the single tool execution
  entry point, covering direct, nested, Code Mode, and durable invocations.
- Denials fail closed; the tool body never executes on denial.
- Grants and denials are written to the durable `audit` table with actor,
  actor role, action, target, effect, and reason when `Audit.Service` is in
  the graph (production server includes `Audit.node`).
- Legacy agents without a role keep prior behavior by design.
- `Delegation.Service` is now resolvable in the production location graph and
  plugin host capabilities.

## 5. Limitations and unresolved items

- Capability enforcement remains conditional on `AgentRole.Service` and
  `Agent.Service` being present and the agent having a declared role; legacy
  agents bypass capability enforcement by design.
- The tool-boundary tests qualify representative roles (engineer, reviewer,
  operator) and unmapped tools; they do not enumerate every one of the six
  capabilities through `executeTool`, relying on the exhaustive binding checks
  in `agent-role.test.ts`.
- Phase 22 residual security findings and owner-only GitHub governance actions
  remain open; see the Phase 24 Security Qualification and Governance Closure
  reports.
