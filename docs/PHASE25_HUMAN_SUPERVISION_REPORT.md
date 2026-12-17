# Phase 25 — Human Supervision Report

**Date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Classification:** Internal engineering assessment; supervisor identities in tests/pilot are synthetic fixtures.

---

## 1. Supervision model

Every workflow run must designate a human supervisor at `startRun`
(`supervisorId`). The supervisor is independent from all worker agents and is
the only actor permitted to make the final checkpoint decision on a work item.

Enforced rules:

1. **Supervisor required:** empty/blank supervisor identity is denied and
   audited (`workflow.run_started`).
2. **Independent from workers:** the supervisor may not be any actor assigned
   to `architect`, `engineer`, `reviewer`, `docs`, or `security`.
3. **Not an agent:** when `Agent.Service` is available, a registered agent
   cannot be the supervisor; the human checkpoint requires an independent
   human identity.
4. **Checkpoint ordering:** the human decision is accepted only when the work
   item's delegation task is `approved` (after independent review and
   approval) and the QC verification status is `passed`.
5. **Evidence gate:** every human decision requires at least one non-empty
   evidence reference.
6. **Reason for rejection:** a human `rejected` decision requires a non-empty
   reason; an approval reason is optional and stored if supplied.
7. **Single decision:** only items with `human_approval = pending` can be
   decided; repeat decisions are denied.
8. **Supervisor-only:** any other actor (including the assignee, reviewer,
   architect, or an unregistered actor) attempting `humanDecision` is denied
   and audited.
9. **No self-review at checkpoint:** the supervisor must also not equal the
   item assignee or the run reviewer.
10. **Terminal runs:** once a run is `completed` or `rejected`, no further
    workflow action (including human decisions) is accepted.

## 2. Human decision semantics

`Workflow.humanDecision({ runId, taskId, actorId, decision, evidence, reason })`:

- Validates actor/supervisor identity, run stage, item membership, pending
  state, evidence, reason rules, task state (`approved`), and QC state
  (`passed`).
- Performs a compare-and-set update on `workflow_item` where
  `human_approval = 'pending'`, setting the decision, approver ID, evidence,
  reason, and decision timestamp.
- Writes the allow audit row (`workflow.human_decision`) in the same database
  transaction as the item update and the run stage update.
- On `rejected`: updates the run to stage `rejected` (terminal). All items
  remain readable; the rejected item's phase is `human_rejected`.
- On `approved`: if every item in the run has `human_approval = 'approved'`,
  the run moves to stage `completed` with `completed_at`; otherwise the run
  remains `active` awaiting other items.
- On a concurrent CAS miss, the transaction rolls back, a deny audit row with
  `concurrentConflict: true` is written outside the transaction, and the call
  fails.

## 3. Pending queue

`workflow.humanQueue()` returns pending approvals across active runs. Each
entry exposes: `runId`, `projectId`, `supervisorId`, `taskId`, `title`,
`role`, `assigneeId`, `reviewerId`, `revisionCount`. `progress(runId)` also
exposes `pendingHumanApprovals` for a single run.

Queue properties verified by tests:

- Includes an item only when its phase is `awaiting_human` (delegation
  approved + QC passed + human pending).
- Excludes runs that are `completed` or `rejected`.
- Returns one entry per pending item; multiple items in a multi-role run
  appear in item position order.
- Empties after approval/rejection completes the queue entry.
- Becomes empty for a rejected run even when sibling items are still pending.

## 4. Audit evidence

Allow audit (`workflow.human_decision`, effect `allow`) metadata includes
`runId`, `taskId`, `decision`, `evidence`, `supervisorId`, and `role`; the
reason is stored on the audit row when supplied. Deny audit rows record the
supervisor-independent reason (for example "Actor ... is not the designated
human supervisor for run ...", "requires a passed independent QC review before
human approval", "Human rejection requires a non-empty reason", or "Workflow
run ... is completed and cannot accept a human decision").

## 5. Verified tests

Within `packages/core/test/phase25-workflow.test.ts`:

| Test | Verified behavior |
| --- | --- |
| `only the designated human supervisor can decide at the checkpoint with evidence and reason` | Premature decision denied; engineer/reviewer/architect/intruder denied; invalid decision denied; empty evidence denied; rejection without reason denied; valid approval persists approver/evidence/reason/timestamp and completes the run; duplicate decision denied; 9 durable deny audits for the run and one allow audit with metadata |
| `human rejection is terminal, removes the run from the queue and blocks further actions` | Three-role run: first item approved; second item rejected with reason; run becomes `rejected`; queue empty; progress phases `human_approved`, `human_rejected`, `planned`; percent 67; further implement/plan/human decisions denied and audited |
| `concurrent human decisions on the same item admit exactly one outcome` | Two concurrent decisions (approve vs reject) produce exactly one success and one failure; persisted approval matches the winner; run stage matches the winner; queue empty; exactly one allow and one deny audit |

Additional corroboration: every full-lifecycle, multi-role, revision-limit, and
restart test requires the supervisor approval checkpoint to reach
`completed`.

## 6. Honest limitations

- The core service authenticates the supervisor by the asserted `actorId`
  passed to the API. Real authentication, session binding, and RBAC at an API
  boundary are not implemented in Phase 25; the gateway and web console are
  Phase 26 scope.
- The pilot and tests use synthetic supervisor fixture identities
  (`human_supervisor`, `pilot_human_supervisor`); no real human has used an
  interactive approval UI yet.
- Notifications, escalation on stale pending approvals, and administrative
  reassignment of a supervisor are not implemented.
- Rejection terminates the run; creating a revised follow-up run is a manual
  action, not automated.
