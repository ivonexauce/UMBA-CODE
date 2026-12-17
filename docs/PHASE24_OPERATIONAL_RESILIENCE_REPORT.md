# Phase 24 — Operational Resilience Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** **NO-GO** for public launch; operational resilience qualified for single-node controlled internal use
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Verify that workforce state survives process restart, that failed writes leave
no partial state, that concurrent operations have single winners, that retries
after terminal/settled states are rejected safely, and that the system
recovers for subsequent operations.

## 2. Resilience mechanisms

| Mechanism | Implementation |
| --- | --- |
| Durable state | `delegation`, `qc_verification`, `audit` SQLite tables (WAL, `synchronous = NORMAL`, `busy_timeout = 5000` in production layer) |
| Atomic transitions | Compare-and-set update + audit insert in one Drizzle transaction |
| Rollback on conflict/failure | Transaction rollback on CAS miss or DB error; conflict denial audit written outside the rolled-back transaction |
| Event publication | Bus events published only after successful commit |
| Idempotency/retry safety | Duplicate transition rejected; terminal states immutable; accepted QC terminal; replay of terminal transition denied and audited |
| Recovery | File-backed test builds a second independent graph over the same database and continues from persisted state |

## 3. Test evidence

All in `packages/core/test/phase24-workforce-qualification.test.ts`:

1. **Restart persistence:** a task is created, implemented, submitted for
   review, evidence submitted, and reviewed in a file-backed graph; the scope
   is closed; a second graph over the same SQLite file reads the task
   (`reviewed`), QC verification (`passed`, reviewer `agent_reviewer`), and
   audit rows (`delegation.start`, `qc.review`), then approves the task
   successfully.
2. **Database write failure atomicity:** with an external connection holding
   `BEGIN IMMEDIATE` and the service connection set to `busy_timeout = 0`,
   `createTask` fails; zero tasks and zero `delegation.start` audit rows
   remain; after rollback of the holder, creating a new task succeeds.
3. **Concurrency (delegation):** two concurrent `completeTask` calls produce
   exactly one success, one `implemented` state, one allow audit, and at least
   one deny audit.
4. **Concurrency (QC):** concurrent reviews have exactly one winner with
   matching status/reviewer and a denial audit; concurrent acceptances have
   exactly one winner, final status `accepted`, one allow audit and denial
   audit.
5. **Retry/duplicate:** repeated transition, terminal cancel retry, second
   accept, post-accept re-review/resubmission, and post-deploy reject all fail
   without mutating state or duplicating allow audit rows.
6. **Bounded rework:** two full revision cycles complete and culminate in
   approved → deployed; invalid backwards transition rejected.
7. **Failure recovery:** after denied and failed operations, subsequent valid
   operations succeed.

Targeted qualification runs: 25/25 Phase 24 tests; 81/81 across Phase 24 +
delegation + QC + agent-role + Phase 23 enforcement + location-host.
Full core suite result is recorded in `PHASE24_FINAL_QUALIFICATION_REPORT.md`.

## 4. Operational notes

- **Test harness note:** file-backed graph builds must not run inside a test
  harness that already provides the shared in-memory `TestDatabase`; global
  nodes memoize across nested graph builds. The Phase 24 file tests use a
  separate `testEffect(Layer.empty)` harness and build/close file layers in
  explicit scopes. This is a test-isolation concern, not a production defect
  (production builds one graph per process/location).
- **SQLite concurrency:** all writes serialize on SQLite's single writer.
  Contention beyond `busy_timeout` fails the operation with a surfaced error;
  there is no retry/backoff queue. Callers may retry safely because failed
  transitions leave state unchanged and duplicate transitions are rejected.
- **Event stream:** QC stream order is preserved across event types via one
  subscription; subscriptions are ephemeral and not replayed after restart.
  Durable tables are the recovery source of truth.
- **Cross-aggregate consistency:** QC acceptance and delegation approval are
  separate commits; a crash between them leaves a coherent resumable state
  (QC accepted, task reviewed).
- **Restart scope:** restart persistence is verified for the workforce
  services over SQLite on local disk; it is not a disaster-recovery or
  multi-node failover qualification (reserved for later infrastructure
  phases).
