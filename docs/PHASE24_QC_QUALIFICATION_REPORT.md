# Phase 24 — Quality Control Qualification Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** **NO-GO** for public launch; QC qualification passes for controlled internal use
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Qualify the QC engine so that acceptance is independent, evidence-gated,
role-restricted, terminal, concurrency-safe, durably audited in the same
transaction as the state change, and observable as an ordered event stream.

## 2. Hardening implemented in `packages/core/src/qc.ts`

### 2.1 Evidence gate

- `submitEvidence` rejects empty `evidenceRefs` and any blank/whitespace-only
  reference, with a durable deny audit (`action: "qc.submit_evidence"`).
- Resubmission updates an existing non-accepted verification, preserves
  `createdAt`, resets status to `pending` and clears prior reviewer fields.
- Accepted verification is terminal: resubmission is denied and audited.

### 2.2 Review restrictions

- Review requires status `pending`; `accepted`, `passed`, `failed`, and
  `revision_required` require resubmission first (accepted cannot be reset).
- Submitter cannot review their own evidence (no self-review), enforced by
  actor ID comparison and denial audit.
- When `Agent.Service` is present, reviewer role must be one of `reviewer`,
  `architect`, `security`; other roles (e.g. `operator`, `engineer`, `docs`)
  are denied and audited.
- Update uses compare-and-set on `(task_id, status = observed status,
  status != accepted)` inside a transaction; the allow audit row is inserted
  in the same transaction. A CAS miss raises `QcConflict`, rolls back, and
  writes a deny audit outside the transaction.

### 2.3 Acceptance restrictions

- `accept` requires status `passed`; pending/failed/revision_required cannot
  be accepted.
- Accepted is terminal: repeated accept, re-review, and resubmission are
  denied and audited.
- Submitter cannot accept own work.
- Non-reviewer roles cannot accept.
- CAS update `where(task_id, status = 'passed')` inside a transaction with
  same-transaction allow audit; conflict is rolled back and denial audited
  with reviewer context.

### 2.4 Ordered event stream

`subscribe()` now uses a single `bus.subscribe([VerificationSubmitted,
VerificationReviewed, VerificationAccepted])` subscription, preserving
publish order across event types. This fixes the Phase 23 experimental empty
stream. Events are ephemeral notifications; the `qc_verification` row and
`audit` rows are durable.

## 3. Test evidence (`phase24-workforce-qualification.test.ts`)

QC qualification tests (8, all passing):

1. Evidence submission requires at least one non-empty reference (empty and
   blank rejection audited).
2. Self-review is denied, status remains `pending`, denial audited with actor
   role.
3. Roles outside reviewer/architect/security cannot review; architect review
   succeeds.
4. Acceptance restriction and terminal behavior: no passed review → fail;
   self-accept fail; operator accept fail; reviewer accept succeeds; second
   accept, re-review, resubmission all fail; allow/deny audits carry actor
   role.
5. Concurrent reviews have exactly one winner; loser denial audited; status
   and reviewer match the winner.
6. Concurrent acceptances have exactly one winner; loser denial audited;
   exactly one allow audit.
7. Review and accept audit rows carry actor role, reviewer identity, decision,
   and submitter identity.
8. `QC.subscribe()` streams verification changes in exact order:
   `pending → passed → accepted`.

Existing `qc.test.ts` 9/9 and `phase23-enforcement.test.ts` 6/6 remain
green. Delegation approval still requires a passed QC verification and valid
evidence (tested through the bounded rework loop and approval evidence tests).

## 4. Limitations and unresolved items

- Reliance on `Agent.Service` role resolution is conditional: when the service
  is absent, role checks are skipped for backward compatibility with isolated
  unit graphs; production graphs and qualification tests include it. Submitter
  and terminal checks remain enforced regardless.
- One verification row per task (unique `task_id`); historical evidence
  revisions are overwritten on resubmission. Audit rows preserve the sequence
  of submissions/reviews/acceptance, but prior evidence reference payloads are
  not versioned in a separate history table.
- Workflow sequencing constraint: delegation approval requires QC status
  `passed` (not `accepted`), and QC `accepted` is terminal. The qualified
  order is therefore evidence → review `passed` → task approval → optional QC
  acceptance, then deployment. Calling QC `accept` before task approval leaves
  the task unapprovable (visible failure, no state corruption). Phase 25's E2E
  workflow must enforce this order.
- Event subscriptions are ephemeral; no durable replay of QC events.
