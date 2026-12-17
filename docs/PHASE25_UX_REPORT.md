# Phase 25 — Progress UX Report

**Date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Classification:** Internal engineering assessment of the progress projection
and CLI reporting surface. No browser UI was implemented in Phase 25.

---

## 1. What was built

Phase 25 adds a read-model projection for workflow status and a labeled CLI
pilot report. It does not add a browser application or modify
`apps/web-console` (which remains a read-only static preview; the Phase 26
workspace UX is deferred).

### 1.1 `Workflow.progress(runId)`

Returns `undefined` for an unknown run. For a known run it returns:

| Field | Meaning |
| --- | --- |
| `run` | Run metadata: id, project, title, requirement, creator, supervisor, actors, stage, maxRevisions, timestamps (`completedAt` when finished) |
| `percent` | Rounded mean of item phase scores (0 for an empty planning run; 100 for a completed run without items) |
| `elapsedMs` | Milliseconds from run creation to completion or current time |
| `items` | Ordered projections per work item (see below) |
| `pendingHumanApprovals` | Supervisor queue entries for this run |
| `nextActions` | De-duplicated human-readable next actions for the run |

Each `ItemProgress` exposes: `id`, `taskId`, `title`, `description`, `role`,
`assigneeId`, `requiredCapabilities`, `phase`, `delegationState`, `qcStatus`,
`revisionCount`, `revisionLimitReached`, `currentAttempt`, `testBatch`, a
`tests` summary for the current attempt (`attempt`, `batch`, `total`,
`passed`, `failed`, and full `records`), `humanApproval`, `humanApprovedBy`,
`humanApprovalReason`, and a phase-specific `nextAction`.

### 1.2 Phase scoring and progress percentages

| Phase | Score |
| --- | ---: |
| `planned` | 0 |
| `implemented` | 20 |
| `revision_required` | 30 |
| `tested` | 35 |
| `in_review` | 50 |
| `review_passed` | 65 |
| `awaiting_human` | 85 |
| `human_approved` | 100 |
| `human_rejected` / `rejected` / `cancelled` / `failed` / `deployed` | 100 |

Notes: `revision_required` scores below `in_review`, reflecting that rework is
required; percentages represent workflow progression, not acceptance success.
A rejected item scores 100 because it reached a terminal decision.

### 1.3 Next-action guidance

| Phase / state | Next action |
| --- | --- |
| Run `planning` (no items) | `<architect> must plan and decompose the requirement` |
| `planned` | `<assignee> must implement work item <taskId>` |
| `implemented` | `<assignee> must record passing verification tests for work item <taskId>` |
| `tested` | `<assignee> must request independent review for work item <taskId>` |
| `in_review` | `<reviewer> must review evidence independently for work item <taskId>` |
| `revision_required` | `<assignee> must rework work item <taskId> and record new passing tests` |
| `review_passed` | `<reviewer> must approve reviewed work item <taskId>` |
| `awaiting_human` | `<supervisor> must approve or reject work item <taskId> at the human checkpoint` |
| Terminal phases | No item next action |

### 1.4 `Workflow.humanQueue()`

Cross-run pending approval queue for supervisors. Each entry carries run,
project, supervisor, task, title, role, assignee, reviewer, and revision
count. Only active runs in the `awaiting_human` phase appear; completed and
rejected runs are excluded.

## 2. CLI pilot report

`packages/core/script/pilot.ts` prints a labeled text report by default and
JSON with `--json`:

```text
UMBA CODE — Phase 25 internal simulated pilot
WARNING: Internal simulated engineering pilot: synthetic scenarios executed against a local database. Not real user results, not customer data, and not an external pilot.

Scenarios:
  [PASS] happy-path-single-role (29.675 ms)
    projectId=... runId=... stage=completed percent=100 items=1 phase=human_approved auditAllow=14 auditDeny=0
  ...

Performance (wall-clock on this local run; synthetic fixtures, not production benchmarks):
  workflow.plan: 7 call(s), total 11.400 ms, max 4.728 ms
  ...

Result: 6/6 passed, 0 failed in 93.000 ms
```

The report always carries the simulated-workflow warning, per-scenario
PASS/FAIL lines with durations, failure errors when any occur, aggregate
step-level wall-clock metrics, and an overall result line. The process exits
with code 1 if any scenario fails.

Sample progression observed in tests for a single item:
`planning (0%) → planned (0%) → implemented (20%) → tested (35%) →
in_review (50%) → revision_required (30%) → in_review (50%) →
review_passed (65%) → awaiting_human (85%) → human_approved (100%)` with
`run.stage` moving `planning → active → completed`. For a three-role run,
approving one item yields 62% and the run stays `active` until all three items
are approved.

## 3. Verification

- `test/phase25-workflow.test.ts` includes an explicit progress projection
  test asserting the full progression snapshots above, phase-specific next
  actions, test summaries, `revisionLimitReached`, pending approvals, empty
  next actions after completion, and non-negative elapsed time.
- Multi-role tests assert partial percentage (62% after one of three items) and
  that the run stays active until every item is human approved.
- Rejection test asserts progress phases and partial percentage after
  terminal rejection, and an empty human queue.
- Human supervision test asserts queue fields and queue emptiness after
  decision.
- Pilot test asserts formatted report labels, all six scenario names, and
  `Result: 6/6 passed, 0 failed`.

## 4. Honest UX limitations and deferrals

- No interactive browser workspace was built in Phase 25. There are no forms,
  tables, dashboards, notifications, or accessibility checks for workflow
  state; those are Phase 26 scope.
- No authentication/session UI binds the acting user to the asserted actor
  identity.
- `nextActions` are plain strings generated by rule; there is no rich error
  surface, localization, or inline remediation.
- Progress is computed on demand from current tables; there are no persisted
  progress snapshots, pagination, or large-run performance guarantees.
- No real-user UX metrics (task completion time, error rate, satisfaction)
  were collected; pilot scenarios are synthetic and internal.
