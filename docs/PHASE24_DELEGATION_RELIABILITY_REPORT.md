# Phase 24 — Delegation Reliability Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** **NO-GO** for public launch; delegation reliability qualified for controlled internal use
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Make delegated task transitions atomic, concurrency-safe, retry-safe, audited
in the same transaction as the state change, attributed to the actor's
resolved role, and recoverable after process restart or database write
failure.

## 2. Hardening implemented in `packages/core/src/delegation.ts`

### 2.1 Explicit command-specific transition table

Each command validates its required target state against the observed state:

- `completeTask`: `planned | revision_required → implemented`
- `submitReview`: `implemented → reviewed`
- `approve`: `reviewed → approved` (requires passed QC verification and
  non-empty, non-blank evidence)
- `requestRevision`: `reviewed → revision_required`
- `reworkImplement`: `revision_required → implemented`
- `deploy`: `approved → deployed`
- `reject`: `planned | implemented | reviewed | revision_required | approved → rejected`
- `cancel`: `planned | implemented | reviewed | revision_required | approved → cancelled`
- `fail`: `planned | implemented | reviewed | revision_required → failed`

Terminal states (`rejected`, `deployed`, `failed`, `cancelled`) reject all
further transitions. A repeat of the current state is rejected with an
explicit duplicate-transition message.

### 2.2 Compare-and-set transition inside a transaction

`persistTransition` now runs:

```ts
tx.update(DelegationTable)
  .set(updates)
  .where(and(eq(DelegationTable.id, task.id), eq(DelegationTable.state, task.state)))
  .returning({ id: DelegationTable.id })
  .get()
```

Only one concurrent transition from the observed state can match. The durable
audit row (`action: "delegation.transition"`, metadata `fromState`,
`toState`, `delegatorId`, `delegateeId`) is inserted by the same transaction,
so state and audit cannot diverge. The domain event is published only after
the transaction commits.

If the CAS matches no row (true concurrent conflict), a `TransitionConflict`
is raised, the transaction rolls back, and a durable deny audit entry is
written outside the transaction (`metadata.concurrentConflict: true`) before
failing the operation. This guarantees a denial audit even when the loser
raced past pre-checks.

### 2.3 Role attribution

`actorRole(actorId)` resolves the actor's role once per operation through the
optional `Agent.Service` and passes it to:

- every transition audit row (`actor_role`),
- every denial audit row (`delegation.authorize` and `delegation.transition`),
- `delegation.start` audit rows on `createTask`.

### 2.4 Denial auditing

Audited denial paths include:

- invalid transition,
- duplicate transition (already in target state),
- terminal state protection,
- unauthorized actor (not delegatee/delegator, wrong role for approve/deploy/
  requestRevision/reject),
- missing passed QC review before approval,
- empty or blank approval evidence,
- concurrent CAS conflict.

`createTask` inserts the task and its `delegation.start` audit row in one
transaction.

## 3. Test evidence (`phase24-workforce-qualification.test.ts`)

Delegation reliability tests (9, all passing):

1. Concurrent `completeTask` calls have exactly one winner; one allow audit,
   denial audited.
2. Repeated transition is rejected as duplicate and does not duplicate audit.
3. Retrying a terminal transition is rejected and keeps a single allow audit.
4. Every transition audit records the actor's resolved role (`architect` for
   start, `engineer` for implementation).
5. Unauthorized actor transition is denied, state unchanged, denial audited
   with actor role.
6. Bounded rework loop works through two revision cycles, approval requires
   QC, approved cannot go backwards, deployment by operator succeeds, deploy
   is terminal.
7. Approval rejects empty or blank evidence and stays `reviewed`; valid
   approval succeeds; both denials audited.
8. File-backed delegation, QC verification, and audit state survive a full
   service restart (two independent graph builds over one SQLite file);
   operations continue from the recovered state.
9. A database write failure (write lock held on another connection with
   `busy_timeout = 0`) surfaces as failure, leaves zero tasks and zero start
   audit rows, and the service succeeds once the lock is released.

Existing `delegation.test.ts` 18/18 and `phase23-enforcement.test.ts` 6/6
remain green.

## 4. Operational semantics and limitations

- SQLite is single-writer. Under lock contention the database write fails
  fast with a `LockTimeoutError` (default busy timeout 5,000 ms) and is
  surfaced to the caller; there is no automatic retry queue in this phase.
  Because the task/audit write is transactional, a failed attempt leaves no
  partial row.
- Approval and QC acceptance are separate aggregates/transactions. There is a
  window where QC is `accepted` while the task is still `reviewed`; no
  distributed transaction spans both. The task remains resumable and
  `approve` re-checks QC state at execution time.
- `Delegation.subscribe()` uses ephemeral bus events; durable state and audit
  rows are the authoritative record.
- `Audit.Service` remains optional in core graph construction (legacy
  compatibility); the production server graph includes `Audit.node`.
- Workflow ordering: `approve` requires QC status `passed`; QC acceptance
  (`accepted`) is terminal and must follow task approval. The qualified
  sequence is review passed → approve → accept (optional) → deploy.
