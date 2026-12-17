# Phase 25 — Internal Simulated Pilot Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Production-readiness verdict:** **NO-GO**
**Classification:** **Internal simulated engineering pilot** — synthetic fixtures, local database, not real user results, not an external pilot.

---

> **Not a real-user pilot.** The results in this report were produced by a
> deterministic local simulation with synthetic actor identities and a
> temporary SQLite database. They are not customer results, not real
> user-product validation, and must not be presented as an external pilot.

## 1. Purpose and scope

Phase 25 requires a demonstrable, reproducible end-to-end engineering
workflow before a controlled pilot: project → architect decomposition →
implementation → tests → independent review → rework → human approval →
durable audit → progress. This report covers the internal simulated pilot
that validates that workflow at source level.

Out of scope for Phase 25: real-user sessions, external customers, browser
workspace UX, authenticated identity/RBAC, multi-tenancy, production
deployment, billing, DNS, and hosted CI. No such actions were performed.

## 2. Execution summary

| Item | Value |
| --- | --- |
| Runner | `packages/core/script/pilot.ts` |
| Scenario library | `packages/core/src/workflow/pilot.ts` |
| Command | `bun run script/pilot.ts` from `packages/core` (add `--json` for structured output) |
| Environment | macOS arm64 (Darwin 25.6.0), Bun 1.4.5, local file-backed SQLite |
| Scenarios | 6 |
| Result | **6/6 passed, 0 failed** |
| Sample total wall-clock | **93.000 ms** |
| Projects / runs created | 6 / 6 |
| Pending human queue after run | Empty (all completable runs completed; rejected run excluded) |
| Durable audit evidence | Allow and deny rows persisted; denials observed in rejection, authorization-denial, and role-gap scenarios |

Sample report identity values (UUIDs from the recorded run): all six
scenarios returned PASS with the details in
`docs/PHASE25_PILOT_SCENARIOS_REPORT.md`; the runner deletes its temporary
database directory after the run.

## 3. Scenario outcomes (internal simulation)

| Scenario | Outcome |
| --- | --- |
| Happy-path single role | PASS — completed run, 100%, human-approved item, 14 allow audits |
| Rework loop | PASS — 1 revision, 2 current tests, 3 total test records across attempts, completed |
| Multi-role docs + security | PASS — 3 items (engineer, docs, security), capability-checked, all human approved, completed |
| Human rejection | PASS — rejection with reason yields `rejected` run/human_rejected item; retry denied and audited |
| Authorization denial and recovery | PASS — wrong planner and premature human decision denied and audited; authorized run completed |
| Decomposition role gap | PASS — missing docs/security actors denies planning, zero items/tasks left, run remains `planning`, denial audited |

## 4. Corroborating automated verification

`packages/core/test/phase25-workflow.test.ts` — **22/22 pass**, 501 assertions,
covering the full lifecycle, multi-role runs, capability checks, role and
authorization denials, test/evidence gates, reviewer independence, rework with
`failed` and `revision_required` decisions, revision limits, human supervision
and rejection, concurrent planning and human decisions, cross-run isolation,
progress/next-action UX projection, durable audit metadata, and a file-backed
restart that resumes to completion. The same test file re-runs all six
simulated pilot scenarios and asserts labels and metrics.

Additional verification for this phase:

- Regression tests (Phase 24 qualification, delegation, QC, agent-role,
  Phase 23 enforcement, location-host): **81/81 pass**.
- `bun check` (core): clean, 1,224 files.
- Core test typecheck (`bun check --no-script -b -p tsconfig.tests.json`):
  clean, 2,257 files across 2 projects.
- Root `bun run typecheck`: 40/40 turbo tasks successful.
- `bun run lint`: exit 0.
- `oxlint` on changed/new TypeScript files: clean.
- `bun run script/migration.ts --check`: "No schema changes, nothing to migrate".
- `prettier --check` on changed/new TypeScript files: clean.
- `git diff --check`: clean.
- Secret-pattern scan of changed/new files: no matches.
- Full core test suite result: recorded in
  `docs/PHASE25_FINAL_QUALIFICATION_REPORT.md`.

## 5. What this pilot demonstrates

- The E2E engineering workflow is implemented and reproducible from a clean
  local SQLite database.
- Deny-by-default behavior at workflow gates: wrong-actor actions, role gaps,
  test/evidence omissions, out-of-order human decisions, revision-limit
  violations, and terminal-run actions fail with durable denial audits.
- Independent review and approval routing through the qualified `Delegation`
  and `QC` services, with no self-approval and passed-QC evidence checks.
- Durable progress, test history, human queue, and audit trail across service
  restart on a real file database.
- Deterministic, schema-consistent scenario output suitable for regression
  checks before Phase 26.

## 6. What this pilot does NOT demonstrate

- No real human or customer used the workflow; no usability or product-market
  validation was performed.
- No authenticated identity, session management, RBAC enforcement at an API
  boundary, or tenant-isolation proof (Phase 26).
- No browser workspace UI or interactive approval queue UX (Phase 26).
- No production-like infrastructure: containers, Postgres, Redis, object
  storage, TLS, backups/restore, CI/CD deployment, or observability
  (Phase 26).
- No scale, load, or soak performance data; no production performance claim.
- No provider-independent model management, commercial/billing sandbox, or
  external integrations.
- No production deployment, billing activation, purchase, or DNS change.

## 7. Required before an external controlled pilot

1. Phase 26 implementation and qualification: unified identity/SSO/session
   revocation, multi-tenancy with tested cross-tenant denial, enterprise admin,
   provider-independent model management, professional workspace UX, and
   deployment infrastructure (containers, Postgres, Redis, object storage,
   TLS, backups/restore, secrets, CI/CD, observability).
2. Product/legal documentation and sandbox-only commercial foundations.
3. A separate owner decision authorizing a controlled pilot with real users,
   including participant scope, consent/data handling, support process, and
   success criteria.
4. Security audit and closure of owner-only Phase 22 gates: secret scanning and
   push protection validity checks, Dependabot, bootstrap ruleset,
   environment reviewers/admin-bypass removal, private vulnerability
   reporting, tag protection, Actions policy, code scanning, second
   maintainer, credential revocation evidence, G6–G8, and D1–D5.

**Verdict:** Phase 25 internal simulated pilot **PASSES** its source-level
reproducible-workflow exit gate. External/real-user pilot is **NOT RUN**.
Production remains **NO-GO**.
