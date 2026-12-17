# Phase 23 — Quality Control Report

**Date:** 17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)  
**Branch:** `umba-rebrand`  
**Baseline commit:** `9fd0a94c944a18e55bee3da8713185a622fe232c` (Phase 22 final; clean tree)  
**Production-readiness verdict:** **NO-GO** (unchanged from Phase 22)  
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective and acceptance criteria

Stage 3 builds a real QC (quality control) engine that independently verifies
implementation evidence before a delegated task can be accepted:

1. Independent implementation/security review: the reviewer must differ from the
   submitter (no self-review).
2. Test/build evidence: evidence references (test results, build outputs, lint
   reports) are recorded with each submission.
3. Acceptance criteria: `accept` requires a `passed` review; a `failed` or
   `revision_required` review cannot be accepted.
4. Rejection/revision: a failed review sends the task back for rework through
   the delegation `revision_required → implemented` path.
5. Review history: every review is durable (`qc_verification` table) with
   reviewer ID, decision, reason, reviewed-at, and status transitions.
6. Evidence refs: stored as JSON array on each verification.
7. Reviewer identity: `reviewerId` recorded on every review; `accept` records
   the accepting actor.
8. Final acceptance: status `accepted`, reachable only from `passed`.

Acceptance:
- Reject acceptance when mandatory evidence/authorization is missing (no passed
  review → `accept` fails).
- Independent reviewer enforced (submitter cannot review their own evidence).
- State survives restart (DB persistence).

---

## 2. Changes

### 2.1 `packages/core/src/qc.ts` + `packages/core/src/qc/sql.ts`
- `QC.Service` interface:
  - `submitEvidence({ taskId, actorId, evidenceRefs })` — implementer submits
    evidence; status → `pending`. Upserts (re-submission preserves createdAt).
  - `review({ taskId, actorId, decision, reason })` — independent reviewer
    decides `passed | failed | revision_required`; reviewer must differ from
    submitter (no self-review). Records reviewerId, decision, reason,
    reviewedAt.
  - `accept({ taskId, actorId })` — final acceptance; requires status
    `passed`; status → `accepted`.
  - `getVerification(taskId)`, `listVerifications()`, `subscribe()`.
- `Verification` schema: id, taskId, submitterId, evidenceRefs, status
  (`pending | passed | failed | revision_required | accepted`), reviewerId,
  decision, reason, reviewedAt, createdAt.
- Durable `qc_verification` table (one row per task); migration
  `add_qc_verification`.
- Every submit/review/accept audited to the `audit` table; bus events
  `qc.verification.reviewed` / `qc.verification.accepted`.

### 2.2 Integration with delegation (`packages/core/src/delegation.ts`)
- `delegation.approve` now requires a QC verification with status `passed` for
  the task before it may transition `reviewed → approved`. This enforces
  "reject acceptance when mandatory evidence/authorization missing."
- Approval additionally requires non-empty evidence and a non-delegatee
  reviewer/architect/security actor (no self-approval).

### 2.2 Database
- Migration `20261217100116_add_qc_verification`; registry and schema
  regenerated; `--check` clean.

### 2.3 Wiring
- `QC.node` added to `packages/core/src/instance.ts` (location graph) and to
  `plugin/internal.ts` + `plugin/host.ts` built-in plugin requirements.
- `Delegation.node` deps include `QC.node`.

---

## 3. Verification

| Check | Result |
| --- | --- |
| `bun check` (core) | pass |
| `qc.test.ts` | 9/9 pass |
| `delegation.test.ts` (approve now QC-gated) | 18/18 pass |

QC tests cover: submit pending; upsert preserves createdAt; no self-review;
independent pass review; fail review; accept rejected (no passed review) fails;
accept passed succeeds; unknown task undefined; listVerifications.

No production model credentials are used.

---

## 4. Reported vs experimental

All of Stage 3 is implemented and tested. QC is **not** production
authorization: production stays NO-GO pending the open owner actions and the
unsigned G6–G8/D1–D5 gates.
