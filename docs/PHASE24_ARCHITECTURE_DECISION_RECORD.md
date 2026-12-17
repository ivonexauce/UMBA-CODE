# UMBA CODE — Phase 24 Architecture Decision Record

**Decision date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** NO-GO for public launch; source-level workforce qualification passes for controlled internal use
**Classification:** Internal engineering assessment.

---

## Purpose

Records the architecture decisions for Phase 24 (Workforce Operational
Qualification): atomic audited delegation transitions, qualified QC state and
authorization, production wiring of the delegation node, and the workforce
qualification test strategy.

Each ADR follows: Problem · Existing implementation · Selected technology ·
Alternatives considered · Performance and security justification · Operational
implications · Testing and acceptance criteria.

**Constraint:** No production deployment, external pilot, payment activation,
DNS change, or bypass of owner-only gates. No new database migrations or
dependencies were introduced.

---

## ADR-024.1: Atomic compare-and-set transitions with same-transaction audit

### Problem

Phase 23 delegation transitions read a task row, validated the transition in
memory, then updated by `id`. Two concurrent commands could both validate
against the same state and both succeed, overwriting results. The audit row
was written through a separate service call, so a crash or write error between
the update and audit could leave state changes unaudited. Actor role was not
attributed on transitions and denied transitions were not recorded.

### Existing implementation

- `packages/core/src/delegation.ts`: `persistTransition` performed
  `tx.update(DelegationTable).set(...).where(eq(id))` without a state
  predicate; then called `audit.add(...)` after the transaction.
- `auditDeny` did not exist; permission failures threw plain errors.

### Selected technology

- **CAS predicate:** `where(and(eq(id), eq(state, observedState)))` with
  `.returning({id}).get()` inside `db.transaction`. Missing row raises an
  internal `TransitionConflict`; the transaction rolls back; a deny audit is
  written outside the rolled-back transaction and the operation fails with a
  clear "state changed concurrently" error.
- **Same-transaction audit:** allow audit row (`action:
  "delegation.transition"`) inserted via `tx.insert(AuditTable)` in the same
  transaction as the state update. `createTask` inserts both row and
  `delegation.start` audit transactionally.
- **Role attribution:** resolve `actorRole(actorId)` once per operation via
  optional `Agent.Service` and pass to all audit rows/denials.
- **Event publication:** bus publish occurs only after commit.
- **Explicit transition table:** per-command validation of allowed
  `from → to` states with terminal-state protection and duplicate detection.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Optimistic version column + migration | Requires schema migration and touching all queries; state itself is a sufficient CAS token |
| In-memory mutex per task | Only protects a single process; fails across workers/restarts and does not provide durable audit |
| Write audit after commit | State/audit divergence window persists; not acceptable for acceptance evidence |
| Optimistic retry loop | Retrying duplicate commands could mask duplicate execution; failing closed with audited denial is safer |

### Performance and security justification

SQLite serializes writes; the CAS predicate is cheap (indexed primary key +
state check) and gives a hard single-winner guarantee without locks. Writing
audit in the same transaction makes allow records tamper-consistent with state.
Auditing CAS conflicts outside the rolled-back transaction guarantees denial
observability without breaking rollback. Role attribution removes ambiguity in
review trails.

### Operational implications

- Concurrent/retried commands fail closed with explicit errors; callers may
  retry only when semantically appropriate (e.g. after transient lock error).
- SQLite lock timeout behavior is unchanged (fail fast, no retry queue).
- `Audit.Service` remains optional for legacy/isolated graphs; production
  server graph includes `Audit.node`.

### Testing and acceptance criteria

Covered by Phase 24 delegation tests: concurrent `completeTask` single winner;
repeated transition rejection; terminal retry rejection; role attribution in
audit; unauthorized denial audit; bounded rework loop + terminal protection;
blank evidence approval rejection; restart persistence; DB write failure
atomicity. All passing; existing `delegation.test.ts` 18/18.

---

## ADR-024.2: QC review/accept restrictions, CAS transactions, and ordered subscription

### Problem

Phase 23 QC accepted empty evidence arrays, allowed re-review of non-pending
statuses (including overwriting concurrent decisions), performed no actor role
authorization, and updated verification without a transactional audit row.
`QC.subscribe()` returned an empty stream and per-type stream merging could
reorder buffered events.

### Existing implementation

- `packages/core/src/qc.ts`: `submitEvidence` upserted by task ID;
  `review`/`accept` updated by task ID; submitter check present; role checks
  absent; audit add outside transaction; subscribe used `Stream.merge`.

### Selected technology

- **Evidence gate:** reject empty refs and blank/whitespace-only refs.
- **Review from `pending` only:** accepted is terminal for review/accept/
  resubmit; passed/failed/revision_required require evidence resubmission
  before another review.
- **Role authorization:** when optional `Agent.Service` is present, review and
  accept require role in `reviewer | architect | security`; submitter can
  neither review nor accept; accept requires `passed`.
- **CAS + transaction:** all three mutations use state predicates inside
  transactions with allow audit rows inserted in the same transaction. CAS
  misses raise `QcConflict`, roll back, and write a deny audit outside the
  transaction.
- **Ordered stream:** `bus.subscribe([Submitted, Reviewed, Accepted])` yields
  one publish-ordered stream across event types instead of merging separate
  streams.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Allow multiple verification rows per task (history table) | Requires migration and changes lookup semantics; audit rows already capture sequence and actor/decision metadata |
| Allow re-review of passed status | Lets a second reviewer overwrite a prior independent decision without new evidence; rejected |
| Enforce role only if agent has role (silently skip) | QC qualification requires fail-closed for QC reviewers; unknown role is denied when Agent service is present |
| Merge per-type streams | Does not preserve global publish order under buffering; single multi-type subscription does |

### Performance and security justification

Pending-only review plus CAS prevents concurrent reviewers from overwriting
each other and makes each decision tied to a distinct evidence submission.
Denying unknown roles closes self-approval through a permissive path.
Ordered ephemeral events simplify reliable observation without claiming
durable replay (durable `qc_verification` + `audit` are authoritative).

### Operational implications

- After a failed/revision-required review, submitters must resubmit evidence
  before another review.
- Resubmission resets reviewer fields to pending and preserves `createdAt`.
- Events are ephemeral; consumers needing durability query the table/audit.
- Existing Phase 23 tests remain compatible (Agent service absent means role
  check skipped; submitter/terminal/status checks still enforced).

### Testing and acceptance criteria

Phase 24 QC tests (8): empty/blank evidence; self-review denial; role
restriction; acceptance/terminal restrictions; concurrent reviews single
winner; concurrent acceptances single winner; audit attribution; ordered
stream (`pending → passed → accepted`). Existing `qc.test.ts` 9/9 passing.

---

## ADR-024.3: Production wiring of `Delegation.node`

### Problem

Phase 23 registered `AgentRole.node`, `QC.node`, and `Audit.node` in runtime
graphs, but `Delegation.node` was not referenced by `instance.ts` or plugin
requirements, so the delegation service would not be available in a
production location graph.

### Existing implementation

- `packages/core/src/delegation.ts` exported `node` with deps
  `[Database.node, Bus.node, QC.node]`.
- `instance.ts`, `plugin/internal.ts`, `plugin/host.ts` listed `AgentRole.node`
  and `QC.node` only.

### Selected technology

Add `Delegation.node` to the location node group (`instance.ts`) and to plugin
built-in/host node lists (`plugin/internal.ts`, `plugin/host.ts`),
consistent with `QC.node` placement. No new dependency nodes are needed.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Leave delegation as a library-only service | Workforce runtime could not use it; Phase 24 operational qualification requires wiring |
| Make Delegation global instead of location-scoped | Tasks belong to a location/database; global would break isolation |
| Register only in server routes | Plugin/tool context would lack access; inconsistent with AgentRole/QC |

### Performance and security justification

Location-scoped wiring preserves per-location database isolation and reuses
already-built dependencies (`Database`, `Bus`, `QC`). No new attack surface;
service was already part of the Phase 23 design.

### Operational implications

- `Delegation.Service` is resolvable wherever the location service map is
  present.
- Plugin host requirement lists now include delegation node alongside QC.

### Testing and acceptance criteria

- `bun check` and test typecheck clean after wiring.
- `location-host.test.ts` (included in 81-test qualification run) and graph
  builds in Phase 24 tests pass.
- Restart persistence test builds graphs including `Delegation.node`.

---

## ADR-024.4: Workforce qualification test strategy at the real boundary and on file databases

### Problem

Phase 23 tests mostly exercised services in-memory and did not exercise
`Tool.executeTool` runtime capability enforcement with real tool snapshots,
nor delegation/QC concurrency, restart, or storage failure.

### Existing implementation

- `test/lib/tool.ts`: helpers for tool node replacements.
- `test/lib/database.ts`: `TestDatabase.replacement` in-memory template.
- `test/lib/effect.ts`: `testEffect` harness refusing external network.

### Selected technology

New `test/phase24-workforce-qualification.test.ts` with three suites:

1. **Tool boundary:** builds `Tool.node`, `PluginHooks.node`, `CodeModeSnapshotFile.node`,
   `AgentRole.node`, `Audit.node`, `Agent.node` with mock `Agent.Service`
   returning roles; registers real tool definitions (including nested-call and
   durable tools); executes through `snapshot.execute` and
   `registry.check` Code Mode; asserts tool body invocation count and audit
   rows.
2. **Delegation reliability / QC:** in-memory `TestDatabase` for service
   semantics, concurrency (`Effect.all(..., { concurrency: 2 })`), denial
   audit, and stream ordering (`live` test with real clock).
3. **File-backed resilience:** separate `testEffect(Layer.empty)` harness that
   builds `Database.layer({ path })` and the service graph in explicit scopes,
   avoiding the shared in-memory test graph (global nodes memoize across
   nested builds). Simulates restart with two scopes and simulates lock
   contention with an external `bun:sqlite` connection holding
   `BEGIN IMMEDIATE` and `busy_timeout = 0` on the service connection.

### Alternatives considered

| Alternative | Rejection reason |
| --- | --- |
| Test `assertCanUseTool` directly only | Does not prove enforcement at `Tool.executeTool` and misses nested/Code Mode/durable paths |
| Use production `Database.node` replacement for all tests | Slower and unnecessary; in-memory template is faster for semantics while file tests cover persistence |
| Test file resilience inside shared test layer | Global node memoization caused writes to hit the shared in-memory DB; separate harness is accurate and deterministic |
| Simulate failures with mocks | Real SQLite lock contention proves transaction rollback and error surfacing end-to-end |

### Performance and security justification

Real boundary tests guard the highest-risk control (tool authorization) and
prove tool bodies do not run on denial. Concurrency tests verify single-winner
CAS under real Effect concurrency. File tests verify durability and atomicity
against actual SQLite behavior.

### Operational implications

Test harness isolation requirement documented for future phases: file-backed
graph tests must not nest inside a prebuilt in-memory workforce graph.

### Testing and acceptance criteria

25 Phase 24 tests pass; combined targeted suite 81/81; full core suite result
recorded in the Phase 24 Final Qualification Report. Existing migration check
remains clean (no schema changes).
