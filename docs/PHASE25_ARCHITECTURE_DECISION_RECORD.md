# UMBA CODE — Phase 25 Architecture Decision Record

**Decision date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final) + Phase 25 implementation
**Production-readiness verdict:** **NO-GO** for public launch; Phase 25 workflow qualification passes for an internal simulated pilot
**Classification:** Internal engineering assessment.

---

## Purpose

Records the architecture decisions for Phase 25 (Controlled Pilot & Product
Validation): composing a durable workflow domain over the qualified delegation,
QC, role, and audit services; deterministic rule-based requirement analysis;
workflow persistence and node wiring; the human approval checkpoint; and the
internal simulated pilot harness.

Each decision follows: Problem · Existing implementation · Selected technology ·
Alternatives considered · Performance and security justification · Operational
implications · Testing and acceptance criteria.

**Constraint:** No production deployment, real-user/external pilot, payment
activation, DNS change, or bypass of owner-only gates. Changes are additive
(new tables, service, node wiring, tests, docs); existing delegation/QC
semantics are unchanged.

---

## ADR-025.1: Workflow as a composing domain service

### Problem

Phase 24 qualifies reliable delegation, QC, roles, and audit individually, but
there is no durable orchestration for a full engineering workflow: project and
run tracking, requirement decomposition, test evidence per attempt, rework
loops, human supervision, progress, and audit-complete lifecycle state.

### Existing implementation

- `delegation.ts`: task state machine (`planned → implemented → reviewed →
  revision_required/approved → ...`), CAS transitions, transactional audit.
- `qc.ts`: verification evidence submit/review/accept with independent
  reviewer enforcement.
- `agent-role.ts`: role capabilities and `canUseAll`.
- `audit.ts`: durable audit rows.
- No workflow tables, service, or node.

### Selected technology

- New `packages/core/src/workflow.ts` (`Workflow.Service`) and
  `packages/core/src/workflow/sql.ts` tables.
- The workflow service **composes** `Delegation.Service`, `QC.Service`,
  `AgentRole.Service`, and optional `Audit.Service` / `Agent.Service` via
  Effect layers; it does not duplicate their state transitions or bypass
  their invariants.
- `Workflow.node` is registered in `instance.ts`, `plugin/internal.ts`, and
  `plugin/host.ts` with explicit dependencies on `Database.node`,
  `Delegation.node`, `QC.node`, and `AgentRole.node`.
- Workflow stores run/item/test state and calls delegation/QC APIs; item phase
  is derived from delegation state + QC status + current-attempt tests + human
  approval rather than stored redundantly.

### Alternatives considered

1. **Extend `delegation.ts` with project/run/test/human tables.** Rejected:
   would overload the Phase 24 task state machine, complicate regression
   guarantees, and mix project-level orchestration with task transitions.
2. **Adopt an external workflow engine (Temporal, BullMQ, etc.).** Rejected
   for Phase 25: adds infrastructure dependencies beyond the local SQLite
   scope and is not needed to qualify the workflow semantics; deferred to
   Phase 26/27 deployment decisions.
3. **Store a denormalized item phase column.** Rejected: derived state keeps
   a single source of truth across delegation/QC/workflow updates and avoids
   stale-phase bugs; progress reads are local and fast at pilot scale.

### Performance and security justification

- Composing existing services preserves deny-by-default authorization, no
  self-approval, revision limits, and passed-QC gates without duplicating
  policy.
- New workflow tables carry actor IDs, evidence lists, and timestamps; all
  state-changing actions write audit rows.

### Operational implications

- Additive schema change with a generated migration; no destructive changes.
- The workflow node is available anywhere the core instance/plugin graph is
  built; tests that build partial graphs without `Workflow.node` remain valid.

### Testing and acceptance criteria

- Full lifecycle, gates, isolation, concurrency, restart persistence, and
  simulated pilot tests in `phase25-workflow.test.ts`.
- Phase 24/23/delegation/QC/agent-role/location-host regression tests pass.

---

## ADR-025.2: Deterministic rule-based requirement analysis for the internal pilot

### Problem

The workflow needs a reproducible architect/intelligence step that turns a
requirement into role-assigned work items with capability requirements, before
any external pilot or LLM dependency is introduced.

### Existing implementation

No requirement analysis or decomposition existed. `agent-role.ts` defines six
roles and capabilities.

### Selected technology

`analyzeRequirement({ title, requirement })` in `workflow.ts`, labeled
`deterministic-rule-based-v1`:

- Always an `engineer` item (`filesystem:read`, `filesystem:write`,
  `terminal:execute`).
- `docs` item (`filesystem:read`, `filesystem:write`) when the requirement
  mentions docs/documentation/README/guides.
- `security` item (`filesystem:read`, `network:access`) when it mentions
  security/auth/secrets/credentials/permissions/tenants/encryption/
  vulnerabilities/audit.

Planning validates each required role is assigned and
`AgentRole.canUseAll` succeeds for its capabilities.

### Alternatives considered

1. **LLM-backed planner now.** Deferred: requires provider management,
   evaluation, and cost controls scoped to Phase 26; a deterministic planner
   gives reproducible pilot scenarios and clear failure attribution.
2. **Fixed single-engineer item.** Rejected: would not exercise role
   decomposition, capability checks, multi-role human checkpoints, or role-gap
   denials.

### Performance and security justification

- Pure synchronous classification; no network or model calls; predictable,
  explainable role assignment. No secret or requirement text leaves the local
  process.
- Capability checks prevent a decomposition from assigning a role work it
  cannot perform.

### Operational implications

The planner is intentionally narrow and documented as deterministic. A future
LLM-backed planner can implement the same plan interface while preserving the
capability checks, delegation creation, and audit path.

### Testing and acceptance criteria

- Pure analysis classification tests for single-role, docs, security, and
  combined requirements plus reproducibility.
- Role-gap and capability-binding tests, planner authorization, and
  concurrent single-winner planning test.

---

## ADR-025.3: Durable workflow tables and structured test evidence

### Problem

Workflow state (projects, runs, items, test attempts, human decisions) must
survive restart and keep an auditable evidence trail per revision attempt.

### Existing implementation

Durable tables existed for audit, delegation tasks, and QC verifications only.

### Selected technology

Four tables in `workflow/sql.ts` with a generated migration
`20261217121613_add_workflow`:

- `workflow_project`, `workflow_run` (actors as JSON, stage, supervisor ID,
  max revisions, timestamps), `workflow_item` (1:1 unique `task_id`,
  capability list, revision count, test batch, human approval fields),
  `workflow_test` (attempt, batch, position, name, status, evidence
  reference, actor).
- `recordTests` validates at least one test per call, unique non-empty names,
  status `passed|failed`, and non-empty evidence references; each call appends
  a new batch (CAS on `test_batch` + pending approval) so prior failed batches
  remain in history while only the current attempt + batch is authoritative.
- `requestReview` submits test evidence to QC and then submits the delegation
  task for review, requiring current-attempt tests to be all passing and
  non-empty.
- `review` non-pass decisions increment `revision_count` and enforce
  `maxRevisions` before calling delegation revision.

### Alternatives considered

1. **Store tests only as QC evidence strings.** Rejected: loses structured
   per-attempt history, failed-test gating, and progress/test summaries.
2. **Overwrite test evidence each attempt.** Rejected: no audit of failed
   prior attempts; keeping batches preserves trial history.

### Performance and security justification

- Attempt-batch filtering keeps current-evidence reads small and indexed by
  task/attempt/batch predicates in queries.
- Evidence references and test names are persisted and copied into audit
  metadata; no external storage dependency in Phase 25.

### Operational implications

Generated migration, schema snapshots, and migration registry stay consistent
(`--check` clean). Rollback/failure in planning cancels tasks created during
the failed attempt and releases the planning claim.

### Testing and acceptance criteria

Test recording validation, failed-test blocking, batch replacement, test
history across attempts, revision-limit enforcement, and restart persistence.

---

## ADR-025.4: Human checkpoint with supervisor independence and CAS audit

### Problem

Workforce agents must not self-approve delivery; a designated human supervisor
must make the final decision after independent review and approval, with a
durable queue and terminal rejection semantics.

### Existing implementation

No human supervision concept existed; delegation `approve` and QC `pass`
qualified agent-level review/approval only.

### Selected technology

- Supervisor designated at `startRun`, required non-empty, distinct from every
  worker actor, and not a registered agent; also checked distinct from
  assignee/reviewer at decision time.
- `humanDecision` requires an active run, pending human approval, delegation
  state `approved`, QC verification `passed`, non-empty evidence, and a
  non-empty reason for rejection.
- CAS transaction on `human_approval = pending` + same-transaction allow
  audit; run becomes `rejected` on rejection or `completed` only when every
  item is human approved; conflict writes a deny audit with
  `concurrentConflict: true`.
- `humanQueue()` and `progress().pendingHumanApprovals` expose pending work
  only for active runs.
- Approval ends at the human checkpoint; no deployment action is performed.

### Alternatives considered

1. **Let the designated reviewer also record the human decision.** Rejected:
   violates independent human supervision; reviewer is an agent actor.
2. **Allow partial acceptance of a rejected run.** Rejected for Phase 25:
   rejection is terminal for the run in the simulated scope, preventing
   ambiguous mixed states; a follow-up run can be created separately.

### Performance and security justification

- CAS on the approval row gives exactly one durable winner for concurrent
  decisions; denial audits record attempts.
- Evidence and reason metadata are stored for traceability.

### Operational implications

Supervisor identity is asserted at the core service API in Phase 25; real
authentication/session/RBAC enforcement at a gateway boundary is Phase 26
scope and required before an external pilot.

### Testing and acceptance criteria

Human supervision restrictions, premature/unauthorized/malformed decision
denials, rejection terminality and queue removal, concurrent decision single
winner, restart queue persistence, and pilot rejection/recovery scenarios.

---

## ADR-025.5: Internal simulated pilot harness with explicit labeling

### Problem

The phase requires reproducible pilot scenarios, performance measurement, and
a pilot report, while forbidding simulated results from being presented as
real user results or external pilot evidence.

### Existing implementation

No pilot runner or scenario suite existed.

### Selected technology

- `src/workflow/pilot.ts`: six deterministic scenarios with synthetic fixture
  identities (`pilot_*`, `pilot_human_supervisor`), disclaimer constant,
  `runPilot({ workflow, audit })`, wall-clock step/scenario metrics, and
  `formatPilotReport`.
- `script/pilot.ts`: CLI over a temporary local file-backed SQLite database
  with layered node graph, cleanup, text or `--json` output, and non-zero exit
  if any scenario fails.
- Tests re-run scenarios in memory and assert labels, details, metrics, and
  durable effects.

### Alternatives considered

1. **Use real user sessions or present scenarios as customer validation.**
   Rejected: violates phase constraints; real-user pilots require Phase 26
   readiness, product/legal docs, and explicit owner authorization.
2. **Use TestDatabase in-memory only for the runner.** Rejected: a
   file-backed SQLite graph exercises schema bootstrap and persistence closer
   to the controlled pilot environment.

### Performance and security justification

- No network calls, no production endpoints, no billing, no DNS; temporary
  database directory removed after run.
- Measured wall-clock values are explicitly labeled local synthetic fixtures,
  not production benchmarks or SLOs.

### Operational implications

The pilot script is a reproducible internal regression harness; it is not
evidence of real-user product validation. External pilot planning remains
blocked on Phase 26 and owner authorization.

### Testing and acceptance criteria

Pilot test asserts `kind: "internal-simulated-pilot"`, disclaimer text
("Not real user results"), 6 scenarios, 0 failed, scenario details, formatted
output labels, 6 durable projects/runs, empty human queue, and audited denial.

---

## Deferred decisions (Phase 26+)

- Browser workspace UX and interactive approval queue.
- Authenticated identity, SSO, session revocation, RBAC enforcement at API
  boundaries, and multi-tenant isolation tests.
- LLM-backed architect/intelligence behind the planned interface.
- Deployment infrastructure (containers, Postgres, Redis, object storage,
  TLS, backups/restore, secrets, CI/CD, observability).
- Real-user controlled pilot scope, consent, and success criteria (owner
  authorization required).
- Production qualification and release decision (Phase 27) remain NO-GO until
  all mandatory gates pass.
