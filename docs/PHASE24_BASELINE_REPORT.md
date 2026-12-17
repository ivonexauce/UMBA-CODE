# Phase 24 — Baseline Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final; clean tree at start)
**Production-readiness verdict:** **NO-GO** (unchanged from Phase 23)
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Phase 24 — **Workforce Operational Qualification** — qualifies the Phase 23
workforce architecture under real operational conditions before a controlled
pilot (Phase 25). It must prove reliable execution, authorization, delegation,
independent review, and auditable acceptance at runtime, while keeping
unresolved defects and owner-only gates visible.

Deliverables required: baseline report, workforce qualification report,
delegation reliability report, QC qualification report, security qualification
report, operational resilience report, governance closure report, final
qualification report, and an architecture decision record.

## 2. Baseline verification

| Check | Result |
| --- | --- |
| Branch | `umba-rebrand` |
| HEAD | `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (`feat(core): phase 23 capability enforcement, durable delegation, QC, runtime integration`) |
| Worktree | clean before Phase 24 changes |
| Remotes | `umba` → `https://github.com/ivonexauce/UMBA-CODE.git`; `origin` → `anomalyco/opencode` (untouched) |
| Phase 23 reports read | capability enforcement, delegation integrity, quality control, runtime integration, ADR |
| Migration registry | `--check` clean; Phase 23 migrations (`add_audit_table`, `add_delegation_table`, `add_qc_verification`) present |

Phase 23 evidence carried into the baseline: `delegation.test.ts` 18/18,
`qc.test.ts` 9/9, `phase23-enforcement.test.ts` 6/6, capability mapping in
`agent-role.test.ts`, durable `audit` / `delegation` / `qc_verification` tables,
`Tool.executeTool` capability guard, and server/plugin wiring for `AgentRole`,
`QC`, and `Audit` nodes.

## 3. Inspected implementation and findings

Inspected:

- `packages/core/src/delegation.ts`, `delegation/sql.ts`
- `packages/core/src/qc.ts`, `qc/sql.ts`
- `packages/core/src/audit.ts`, `audit/sql.ts`
- `packages/core/src/agent-role.ts`, `tool.ts`
- `packages/core/src/instance.ts`, `plugin/internal.ts`, `plugin/host.ts`
- `packages/server/src/routes.ts`
- Test harness: `test/lib/database.ts`, `test/lib/effect.ts`, `test/lib/tool.ts`, `test/fixture/tmpdir.ts`

Gap analysis:

| # | Gap at baseline | Qualification risk |
| --- | --- | --- |
| 1 | Delegation transitions read state, then updated unconditionally by id | Two concurrent transitions could both succeed (duplicate execution / overwritten result) |
| 2 | Transition state update and audit insert were separate operations | State and audit trail could diverge on crash or error |
| 3 | Audit rows recorded `actorRole` as `null` on transitions | Role attribution missing from audit trail |
| 4 | Denied delegation transitions were not durably audited | Authorization denials invisible |
| 5 | QC accepted and review state had no explicit CAS / transactional audit | Concurrent review/accept could overwrite; audit and state could diverge |
| 6 | QC `review` accepted an empty evidence submission and re-reviewed non-pending status | Weak evidence gate and overwrite of independent decisions |
| 7 | QC actor roles were not checked at all | Any agent (including submitter/operator) could review or accept |
| 8 | `Delegation.node` was not registered in `instance.ts` or plugin requirements | Delegation service unavailable in production runtime graphs |
| 9 | QC `subscribe()` returned an empty/partially ordered stream; no runtime tool-boundary tests existed | Workforce integration unproven at the real boundary |
| 10 | No restart-persistence, DB-failure atomicity, retry-safety, or concurrency tests | Operational reliability unverified |

## 4. Baseline environment and constraints

- No new database migrations were required; Phase 23 schema was reused.
- No new dependencies were added.
- No production deployment, billing/payment activation, DNS change, external
  pilot, or hosted CI claim was made.
- Owner-only Phase 22 governance actions remain pending and are not closed by
  this phase.
- Pre-existing full-suite issues observed in Phase 23 (SQLite migration
  concurrency test, `Instance vanilla` filesystem config discovery) are
  tracked, not treated as Phase 24 regressions.

## 5. Qualification scope

In scope:

1. Workforce runtime capability enforcement at the real tool boundary (direct,
   nested `tool.call`, Code Mode `check`, durable start).
2. Delegation reliability: atomic transitions, concurrency, duplicate/retry
   rejection, terminal protection, role attribution, denial audit.
3. QC qualification: evidence gate, pending-only review, independent
   reviewer/accept role restrictions, accepted terminal state, ordered events.
4. Security qualification: fail-closed authorization, no self-approval,
   secret hygiene, audit completeness, residual risk register.
5. Operational resilience: file-backed restart persistence, write-failure
   atomicity, recovery, bounded rework loop.
6. Production runtime wiring of the delegation service.

Out of scope (later phases): E2E pilot workflow (Phase 25), enterprise
productization (Phase 26), production release qualification and tag (Phase 27).
