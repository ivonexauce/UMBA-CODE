# Phase 25 — End-to-End Engineering Workflow Report

**Date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Production-readiness verdict:** **NO-GO**
**Classification:** Internal engineering assessment; source-level workflow qualification for an internal simulated pilot.

---

## 1. Outcome

Phase 25 implements a durable, auditable, end-to-end engineering workflow
from project creation through the human approval checkpoint:

`project → run (supervisor + role assignments) → architect decomposition →
capability checks → delegated work items → implementation → structured tests →
independent QC review → rework loop (bounded) → independent approval →
human supervisor decision → durable audit + progress projection`.

The workflow domain is a new service (`packages/core/src/workflow.ts`) backed
by four new tables (`packages/core/src/workflow/sql.ts`). It composes the
qualified Phase 24 `Delegation`, `QC`, `AgentRole`, and `Audit` services rather
than duplicating or bypassing their controls.

## 2. Data model and migration

Migration: `packages/core/src/database/migration/20261217121613_add_workflow.ts`
(generated with `bun run script/migration.ts --name add_workflow`; `schema.json`,
`schema.gen.ts`, and `migration.gen.ts` regenerated consistently).

| Table | Purpose | Key columns |
| --- | --- | --- |
| `workflow_project` | Durable project container | `id`, `name`, `description`, `created_by`, timestamps |
| `workflow_run` | One workflow run per requirement | `id`, `project_id`, `title`, `requirement`, `created_by`, `supervisor_id`, `actors` (JSON), `stage`, `max_revisions`, `planned_at`, `created_at`, `updated_at`, `completed_at` |
| `workflow_item` | Decomposed work item linked 1:1 to a delegation task | `id`, `run_id`, `task_id` (unique), `title`, `description`, `role`, `assignee_id`, `required_capabilities` (JSON), `position`, `revision_count`, `test_batch`, `human_approval`, `human_approved_by`, `human_approval_reason`, `human_approval_evidence` (JSON), `human_decided_at` |
| `workflow_test` | Append-only test/check records per attempt and batch | `id`, `item_id`, `task_id`, `attempt`, `batch`, `name`, `status`, `evidence_ref`, `position`, `actor_id` |

Run stages: `planning → active → completed | rejected`.
Human approval states: `pending | approved | rejected`.
Test statuses: `passed | failed`.

## 3. Service API

`Workflow.Service` (`@opencode/Workflow`) exposes:

- Project/run lifecycle: `createProject`, `getProject`, `listProjects`,
  `startRun`, `getRun`, `listRuns`.
- Workflow execution: `plan`, `implement`, `recordTests`, `requestReview`,
  `review`, `approve`, `humanDecision`.
- Read models: `getItem`, `listItems`, `listTests`, `progress`,
  `humanQueue`.

Node wiring: `Workflow.node` requires `Database.node`, `Delegation.node`,
`QC.node`, and `AgentRole.node`; `Audit.Service` and `Agent.Service` are read
via `Effect.serviceOption`. Registered in:

- `packages/core/src/instance.ts`
- `packages/core/src/plugin/internal.ts`
- `packages/core/src/plugin/host.ts`

## 4. State machine

### 4.1 Run start

`startRun` requires a non-empty title, requirement, creator, and supervisor; an
existing project; and role assignments for `architect`, `engineer`, and
`reviewer` (optional `docs`, `security`). Every actor must be a non-empty,
distinct identity and, when `Agent.Service` is available, must resolve to the
matching `AgentRole` role. The supervisor must be distinct from every worker
actor and must not be a registered agent. `maxRevisions` is validated as an
integer from 0 to 10 (default 2). All denials are audited with the resolved
actor role.

### 4.2 Planning and decomposition

Only the assigned `architect` may plan an active-or-planning run. Planning
claims the run with a conditional update (`stage = planning AND planned_at IS
NULL`), preventing duplicate concurrent decomposition. The planner:

1. Runs deterministic requirement analysis (`analyzeRequirement`):
   - always creates an `engineer` item requiring `filesystem:read`,
     `filesystem:write`, `terminal:execute`;
   - creates a `docs` item for documentation/README/guide requirements
     requiring `filesystem:read`, `filesystem:write`;
   - creates a `security` item for security/auth/secret/credential/permission/
     tenant/encryption/vulnerability/audit requirements requiring
     `filesystem:read`, `network:access`.
2. Verifies each required role is assigned to the run and that
   `AgentRole.canUseAll(role, requiredCapabilities)` succeeds.
3. Creates one durable delegation task per item
   (`delegation.createTask`, delegator = assigned architect, delegatee =
   assigned role actor).
4. Inserts `workflow_item` rows and transitions the run to `active` in a
   transaction with an allow audit.

On failure, any tasks created in that planning attempt are cancelled, the run
claim is released, and no partial items remain.

### 4.3 Item actions and gates

All item actions require the run to be `active`; a non-active (completed or
rejected) run rejects further actions and audits the denial.

| Action | Actor | Preconditions | Effect |
| --- | --- | --- | --- |
| `implement` | Item assignee | Task state `planned` or `revision_required`; non-empty result | `delegation.completeTask` (planned → implemented) or `delegation.reworkImplement` (revision_required → implemented) |
| `recordTests` | Item assignee | Task state `implemented`; at least one test; every test has non-empty name, status `passed`/`failed`, non-empty evidence reference; test names unique within the recording | Appends a new test batch for the current attempt (CAS on `test_batch` + pending human approval) with an allow audit |
| `requestReview` | Item assignee | Task state `implemented`; current attempt has ≥1 test and zero failed tests; optional extra evidence references valid | `qc.submitEvidence` with test evidence (`test:<name>:<status>:<ref>`) then `delegation.submitReview` (implemented → reviewed) |
| `review` | Assigned reviewer | Task state `reviewed`; QC verification `pending`; decision `passed`, `failed`, or `revision_required`; non-empty reason for any non-pass decision; revision limit not reached for non-pass decisions | `qc.review`; non-pass additionally calls `delegation.requestRevision` (reviewed → revision_required) and increments `revision_count` with CAS |
| `approve` | Assigned reviewer | Task state `reviewed`; QC verification `passed`; non-empty evidence references | `delegation.approve` (reviewed → approved; Delegation also enforces passed QC and non-empty evidence) |
| `humanDecision` | Designated human supervisor only | Run `active`; item human approval `pending`; task state `approved`; QC verification `passed`; non-empty evidence; rejection requires non-empty reason; supervisor is not the assignee or reviewer | CAS on `human_approval = pending` + same-transaction allow audit; update run to `completed` (all items approved) or `rejected` (any rejection) |

### 4.4 Item phase derivation and progress

`progress(runId)` derives each item's phase from delegation state, QC status,
current-attempt test results, and human approval:

| Phase | Condition |
| --- | --- |
| `planned` | Delegation `planned`/missing, human pending |
| `implemented` | Delegation `implemented` and no passing current-attempt test set |
| `tested` | Delegation `implemented` and current-attempt tests all passed (≥1) |
| `in_review` | Delegation `reviewed`, QC `pending` |
| `revision_required` | Delegation `revision_required`, or reviewed with QC `failed`/`revision_required` |
| `review_passed` | Delegation `reviewed`, QC `passed` |
| `awaiting_human` | Delegation `approved`, human pending |
| `human_approved` / `human_rejected` | Human decision persisted |
| terminal delegation states | Passed through for completeness |

Phase scores: `planned` 0, `implemented` 20, `tested` 35,
`revision_required` 30, `in_review` 50, `review_passed` 65, `awaiting_human`
85, `human_approved` 100 (other terminal phases score 100). Run percent is the
rounded mean of item scores (100 for a completed run without items, otherwise
0). `elapsedMs` is measured from run creation to completion or the current
time. `nextActions` lists actionable guidance per item plus a planning action
for runs still in `planning`. `pendingHumanApprovals` and `humanQueue()`
expose the supervisor's pending work.

## 5. Audit and integrity

Workflow audit actions (allow rows plus deny rows with reasons):

- `workflow.project_created`
- `workflow.run_started`
- `workflow.plan`
- `workflow.implement`
- `workflow.record_tests`
- `workflow.request_review`
- `workflow.review`
- `workflow.approve`
- `workflow.human_decision`

Integrity properties verified by tests:

- State-changing workflow transactions write their allow audit row in the same
  transaction (project creation, run creation, planning activation, test batch
  recording, human decision CAS). Delegation and QC write their own allow
  audits transactionally as qualified in Phase 24.
- Denials are audited with actor ID, resolved actor role, action, target,
  effect `deny`, and reason. Concurrent CAS misses (planning, test recording,
  review revision count, human decision) are caught, audited as denials with
  `concurrentConflict: true` where applicable, and fail the operation.
- Planning rollback cancels tasks created during a failed decomposition.
- Tests are stored per attempt and batch; rework starts a new attempt with
  fresh required tests while prior attempts remain in history.
- Human decisions are final; rejection makes the entire run `rejected` and
  completed runs reject further workflow actions.
- Cross-run isolation: an item belonging to run A cannot be actioned through
  run B, and reads are scoped by project or run.

## 6. Verified behavior

`packages/core/test/phase25-workflow.test.ts` — **22/22 pass**, 501 assertions:

- Full single-item lifecycle from project to human approval with audit trail
  and progress/percent/queue assertions.
- Multi-role decomposition (engineer, docs, security) completing only after
  every item receives human approval.
- Deterministic requirement-analysis classification and capability checks
  against actual role bindings.
- Concurrent planning admits exactly one planner; duplicate plan denied and
  audited.
- Role gap denies decomposition with no leftover delegation tasks; a run with
  the required actors succeeds.
- Non-architect planning denied and audited.
- Run start validation matrix (16 invalid cases plus unknown project) and
  boundary `maxRevisions = 0`.
- Assignee-only implementation and test recording, invalid test input
  rejection, failed tests blocking review until a fresh passing batch is
  recorded.
- Independent reviewer enforcement, decision validation, reasons for non-pass
  decisions, approval preconditions (reviewed + QC passed + evidence).
- `failed` and `revision_required` QC decisions both route through rework and
  recovery; revision limit blocks excess rework requests while still allowing
  a passing review.
- Human supervision restrictions, rejection terminality, and concurrent human
  decisions admitting exactly one outcome.
- Cross-run isolation, progress progression across all phases, and audit
  metadata retention.
- Restart persistence over a real SQLite file: state, tests, human queue, and
  audit survive layer rebuild and the run continues to completion.
- Internal simulated pilot scenarios and labels.

Regression evidence: Phase 24 qualification 25/25, delegation 18/18, QC 9/9,
agent-role 16/16, Phase 23 enforcement 6/6, location-host tests — **81/81
pass** across the six-file combined run.

## 7. Honest limitations

- Requirement analysis is deterministic and rule-based for the internal
  pilot; it is not an LLM planner and only recognizes three role categories.
- Human supervisor identity is asserted at the core service layer; actual
  authentication, sessions, and RBAC at an API boundary are Phase 26 work.
- Browser/interactive workspace UX is not implemented in Phase 25; only the
  progress projection service and CLI report exist (`apps/web-console` is
  unchanged).
- Approval ends at the human checkpoint; there is no deployment step, and no
  production action is performed.
- Cross-service operations (`review` non-pass: QC review → delegation revision
  → item revision count; `requestReview`: QC evidence → delegation submission)
  are ordered but not a single database transaction across tables. The single
  designated reviewer restriction and pending-only QC state limit concurrent
  interleavings; the failure/compensation edges are documented, not claimed
  atomic.
- SQLite is the tested store for Phase 25; Postgres/Redis, multi-instance
  coordination, and production infrastructure are Phase 26 scope. Concurrent
  human approvals on different items of the same run rely on SQLite's
  transaction serialization for the "all items approved" check and must be
  re-qualified with Postgres row/transaction isolation in Phase 26.
- No external or real-user pilot has been run.
