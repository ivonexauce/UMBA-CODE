# Phase 25 — Pilot Scenarios Report

**Date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Classification:** Internal simulated engineering pilot scenarios — synthetic fixtures, not real users, not customer data, not an external pilot.
**Production-readiness verdict:** **NO-GO**

---

## 1. Simulated pilot definition

Implementation: `packages/core/src/workflow/pilot.ts`
Runner: `packages/core/script/pilot.ts`

The pilot runner executes deterministic synthetic workflows against a
temporary local, file-backed SQLite database. It does not call external
services, production infrastructure, billing, or DNS.

Fixed synthetic identities (not real people or customer accounts):

| Role | Fixture ID |
| --- | --- |
| Architect agent | `pilot_architect` |
| Engineer agent | `pilot_engineer` |
| Reviewer agent | `pilot_reviewer` |
| Docs agent | `pilot_docs` |
| Security agent | `pilot_security` |
| Human supervisor | `pilot_human_supervisor` |

Every report carries `kind: "internal-simulated-pilot"` and the disclaimer:

> Internal simulated engineering pilot: synthetic scenarios executed against a
> local database. Not real user results, not customer data, and not an
> external pilot.

`runPilot({ workflow, audit })` returns scenario outcomes with per-step
wall-clock metrics; `formatPilotReport(report)` prints the labeled text
report; `bun run script/pilot.ts --json` prints the structured report.

## 2. Scenarios

| # | Scenario | Requirement intent | What it proves |
| --- | --- | --- | --- |
| 1 | `happy-path-single-role` | Add a health check endpoint with unit tests | Single engineer item: planning → implementation → tests → independent review → approval → human queue → human approval → completion (100%) |
| 2 | `rework-loop` | Fix a session timeout regression with a deterministic test | Reviewer requests revision; engineer reworks and records a new test attempt; review passes; human approval completes the run; test history retains both attempts (3 records total) |
| 3 | `multi-role-docs-security` | Harden tenant authentication security and update docs/README | Decomposition into engineer, docs, and security items with capability checks; each item flows independently to human approval; run completes only after all items are approved |
| 4 | `human-rejection-terminal` | Add an export report option with unit tests | Human rejection with evidence and reason makes the run `rejected`; a repeat human decision is denied and audited |
| 5 | `authorization-denials-and-recovery` | Add an export filter to a CSV report with unit tests | Wrong-actor planning is denied and leaves the run in `planning`; premature human decision is denied; the authorized workflow then completes; denials are audited |
| 6 | `decomposition-role-gap-denied` | Add security docs and README hardening for tenant permissions | A requirement needing docs/security roles is denied when the run has no actors for them; no items are created and the run stays in `planning` |

## 3. Sample local run result

Command (from `packages/core`):

```sh
PATH="$HOME/.bun/bin:/opt/homebrew/bin:$PATH" bun run script/pilot.ts
```

Sampled run on 17 December 2026, macOS arm64 (Darwin 25.6.0), Bun 1.4.5,
file-backed SQLite. Scenario durations and audit counts are from this sample;
run IDs and wall-clock timings vary per run.

| Scenario | Status | Duration (ms) | Observed details |
| --- | --- | ---: | --- |
| `happy-path-single-role` | PASS | 29.675 | `stage=completed`, `percent=100`, `items=1`, `phase=human_approved`, `auditAllow=14`, `auditDeny=0` |
| `rework-loop` | PASS | 14.379 | `stage=completed`, `revisions=1`, `currentTests=2`, `testHistory=3`, `auditAllow=23`, `auditDeny=0` |
| `multi-role-docs-security` | PASS | 24.986 | `stage=completed`, `items=3`, roles engineer/docs/security, `auditAllow=38`, `auditDeny=0` |
| `human-rejection-terminal` | PASS | 12.021 | `stage=rejected`, `phase=human_rejected`, `retryDenied=true`, `auditAllow=14`, `auditDeny=1` |
| `authorization-denials-and-recovery` | PASS | 9.370 | `stage=completed`, `wrongPlanDenied=true`, `prematureHumanDenied=true`, `auditAllow=14`, `auditDeny=2` |
| `decomposition-role-gap-denied` | PASS | 2.044 | `stage=planning`, `items=0`, `planDenied=true`, `auditAllow=1`, `auditDeny=1` |

Sample aggregate: **6/6 passed, 0 failed in 93.000 ms** wall-clock for the
pilot process (sum of scenario durations 92.475 ms plus runner overhead).
Multi-role capabilities recorded in the sample:
`engineer → filesystem:read, filesystem:write, terminal:execute`;
`docs → filesystem:read, filesystem:write`;
`security → filesystem:read, network:access`.

The test suite independently re-runs all six scenarios in memory
(`test/phase25-workflow.test.ts`) and verifies labels, scenario details,
metrics, durable projects/runs (6 each), empty human queue after completion,
and at least one durably audited human-decision denial.

## 4. Additional scenario coverage in tests

Beyond the six pilot script scenarios, `phase25-workflow.test.ts` exercises:

- A full three-role run where approval of earlier items does not complete the
  run until the last item is human approved.
- Revision-limit boundaries (`maxRevisions = 0` and `1`) and recovery to a
  passing review at the limit.
- Both `failed` and `revision_required` QC decisions routing through rework.
- Failed test batches blocking review until a fresh passing batch is recorded.
- Concurrent planning (one winner) and concurrent human decisions on the same
  item (one winner; one audited denial).
- Cross-run task isolation.
- Restart persistence over a file-backed SQLite database, followed by
  completing the recovered run.

## 5. Reproducibility and negative controls

- The pilot is deterministic in scenario structure: fixed fixture identities,
  fixed requirements, deterministic rule-based analysis, and fixed decision
  sequences. Audit counts and scenario details are stable for a given scenario
  set; UUIDs and wall-clock values differ per run.
- Negative controls are observations, not scripted successes: wrong-actor
  planning, premature human decisions, repeated human decisions, and role-gap
  decomposition all fail with durable deny audits; the pilot asserts these
  failures before reporting PASS.
- The runner exits non-zero if any scenario fails, so the pilot cannot report
  success if a scenario unexpectedly passes a denied operation or misses an
  expected completion state.

## 6. Explicit limitations

- These are **simulated internal engineering scenarios**, not real user
  sessions, not an external customer pilot, and not product validation with
  customers.
- The human supervisor is a synthetic fixture identity, not a person using an
  authenticated UI.
- Scenario coverage is deterministic and narrow (six scenarios plus test-suite
  cases); it does not measure usability, discoverability, or satisfaction.
- No production deployment, payment flow, DNS change, or external network
  dependency is exercised.
- External validation requires Phase 26 (workspace UX, authenticated identity,
  tenant isolation, deployment infrastructure, observability) and explicit
  owner authorization.
