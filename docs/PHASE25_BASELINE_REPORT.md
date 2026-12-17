# Phase 25 — Baseline Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final; clean tree at start)
**Production-readiness verdict:** **NO-GO** (unchanged from Phase 24)
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Phase 25 — **Controlled Pilot & Product Validation** — implements the full
end-to-end engineering workflow required before any external pilot:

Project → Task → Architect/Intelligence → decomposition → role assignment →
capability checks → implementation → tests → independent review → rework →
human approval → durable audit → progress.

The phase must also deliver pilot scenarios, human supervision, a progress UX
projection, performance measurement, and a pilot report. Simulated results
must never be presented as real user results. The exit gate requires a
demonstrable, reproducible workflow; production remains **NO-GO** unless every
mandatory gate passes.

## 2. Baseline verification

| Check | Result |
| --- | --- |
| Branch | `umba-rebrand` |
| HEAD | `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (`feat(core): phase 24 workforce operational qualification`) |
| Worktree | clean before Phase 25 changes |
| Remotes | `umba` → `https://github.com/ivonexauce/UMBA-CODE.git`; `origin` → `anomalyco/opencode` (untouched) |
| Migration registry | `--check` clean at baseline; 80 migrations |
| Phase 24 reports read | baseline, workforce qualification, delegation reliability, QC qualification, security qualification, operational resilience, governance closure, final qualification, ADR |
| Phase 24 tests | `phase24-workforce-qualification.test.ts` 25/25; delegation 18/18; qc 9/9; agent-role 16/16 |

Phase 24 evidence carried into the baseline:

- Qualified `delegation.ts`: transactional CAS transitions, same-transaction
  audit, conflict deny audit, terminal-state protections, explicit command
  validation.
- Qualified `qc.ts`: pending-only review, `accepted` terminal state, no
  self-review or self-accept, reviewer-role restriction, evidence gate.
- `agent-role.ts`: six runtime capabilities (`filesystem:read`,
  `filesystem:write`, `terminal:execute`, `network:access`, `project:manage`,
  `deployment:request`), role bindings for `architect`, `engineer`, `reviewer`,
  `operator`, `security`, `docs`.
- `audit.ts` / `audit/sql.ts`: durable `audit` table and `Audit.Service`.
- Node wiring for `AgentRole.node`, `QC.node`, `Delegation.node` in
  `instance.ts`, `plugin/internal.ts`, and `plugin/host.ts`.
- Durable tables and migrations: `audit`, `delegation`, `qc_verification`.
- Full core suite baseline (recorded in Phase 24 final report): 9,053 pass,
  37 skip, 13 fail across 433 files; classified as 1 pre-existing `V1Migration`
  failure plus 12 full-suite-load timeouts that passed when re-run in
  isolation.

## 3. Inspected implementation and findings

Inspected:

- `packages/core/src/instance.ts`, `plugin/internal.ts`, `plugin/host.ts`
- `packages/core/src/audit.ts`, `audit/sql.ts`
- `packages/core/src/delegation.ts`, `qc.ts`, `agent-role.ts`
- `packages/core/src/database/migration/` and `script/migration.ts`
- `packages/core/test/phase24-workforce-qualification.test.ts`
- `packages/core/test/lib/effect.ts`, `test/lib/database.ts`,
  `test/lib/tool.ts`, `test/fixture/tmpdir.ts`
- `packages/core/src/project.ts` (filesystem project discovery; not a workflow
  project container)
- `services/gateway` (multi-user workspaces, SQLite/Postgres, RBAC) and
  `apps/web-console` (read-only static preview) for Phase 26 context

Gap analysis:

| Required Phase 25 capability | Baseline state |
| --- | --- |
| Durable engineering Project / Run / work item model | Missing — no tables, service, or migrations |
| Architect-led requirement analysis and decomposition | Missing — no planner or deterministic decomposition |
| Role assignment and capability validation per work item | Missing at workflow level (role primitives exist only in `agent-role.ts`) |
| Test/evidence recording per attempt | Missing — QC accepts arbitrary evidence references, with no structured test records |
| Review/rework orchestration across attempts | Missing — Delegation/QC primitives exist but no workflow composer |
| Human supervisor checkpoint | Missing — no supervisor designation, approval queue, or decision audit |
| Progress projection and next actions | Missing |
| Pilot scenarios, runner, and report | Missing |
| Restart persistence for workflow state | Missing |

## 4. Scope decisions

- Add a new `workflow` domain (`workflow.ts`, `workflow/sql.ts`) that composes
  the qualified `Delegation`, `QC`, `AgentRole`, and `Audit` services without
  modifying their state machines.
- Persist projects, runs, work items, and test records in new SQLite tables via
  a generated migration; existing tables and APIs are unchanged.
- Use deterministic, rule-based requirement analysis for the internal pilot.
  This is explicitly labeled `deterministic-rule-based-v1`, not an LLM product
  capability.
- Implement a progress projection service and CLI pilot report. Full browser
  workspace UX, authenticated identity, RBAC enforcement, multi-tenancy, and
  deployment infrastructure remain Phase 26 scope.
- Implement an **internal simulated pilot** runner over a temporary local
  SQLite database. All scenarios, actors, and results are labeled synthetic.
  No real-user pilot, external customer, production deployment, billing
  activation, or DNS change is performed in Phase 25.

## 5. Constraints and non-goals

- No production deploy, billing/payment activation, purchase, or DNS change.
- No change to `origin`; push only to `umba` (`umba-rebrand`).
- No secret exposure, no self-approval, no QC bypass, no migration integrity
  change, and no removal of licenses/attribution.
- No fabricated results, commits, pushes, or hosted CI claims.
- Not delivered in Phase 25: browser UX implementation, real authentication/
  authorization at an API boundary, multi-tenant isolation tests, provider-
  independent model management, production infrastructure, external pilot with
  real users.
- Owner-only Phase 22 gates (secret scanning/push protection validity,
  Dependabot, rulesets, environment reviewers, credential revocation, G6–G8,
  D1–D5) remain open and unchanged.
