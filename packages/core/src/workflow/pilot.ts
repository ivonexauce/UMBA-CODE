import { Cause, Effect, Exit } from "effect"
import type { AgentRole } from "../agent-role.js"
import type { Audit } from "../audit.js"
import { Workflow } from "../workflow.js"

/**
 * Synthetic actors used only by the internal simulated pilot harness. These are deterministic engineering fixtures,
 * not real users or customer identities. They must never be presented as real pilot participants.
 */
export const PILOT_ACTORS = {
  architect: "pilot_architect",
  engineer: "pilot_engineer",
  reviewer: "pilot_reviewer",
  docs: "pilot_docs",
  security: "pilot_security",
  supervisor: "pilot_human_supervisor",
} as const

export const PILOT_AGENT_ROLES: Readonly<Record<string, AgentRole.Role>> = {
  [PILOT_ACTORS.architect]: "architect",
  [PILOT_ACTORS.engineer]: "engineer",
  [PILOT_ACTORS.reviewer]: "reviewer",
  [PILOT_ACTORS.docs]: "docs",
  [PILOT_ACTORS.security]: "security",
}

export const PILOT_DISCLAIMER =
  "Internal simulated engineering pilot: synthetic scenarios executed against a local database. Not real user results, not customer data, and not an external pilot."

export interface StepMetric {
  readonly name: string
  readonly calls: number
  readonly totalMs: number
  readonly maxMs: number
}

export interface PilotScenarioResult {
  readonly name: string
  readonly description: string
  readonly status: "passed" | "failed"
  readonly durationMs: number
  readonly details: Record<string, unknown>
  readonly error?: string
  readonly metrics: readonly StepMetric[]
}

export interface PilotReport {
  readonly kind: "internal-simulated-pilot"
  readonly disclaimer: string
  readonly passed: number
  readonly failed: number
  readonly total: number
  readonly durationMs: number
  readonly generatedAt: string
  readonly scenarios: readonly PilotScenarioResult[]
  readonly performance: {
    readonly totalDurationMs: number
    readonly steps: readonly StepMetric[]
  }
}

interface MetricEntry {
  calls: number
  totalMs: number
  maxMs: number
}

interface ScenarioContext {
  readonly workflow: Workflow.Interface
  readonly audit?: Audit.Interface
  readonly metrics: Map<string, MetricEntry>
}

interface ScenarioOutcome {
  readonly details: Record<string, unknown>
}

interface Scenario {
  readonly name: string
  readonly description: string
  readonly run: (context: ScenarioContext) => Effect.Effect<ScenarioOutcome, Error>
}

const step = <A, E>(context: ScenarioContext, name: string, effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.suspend(() => {
    const start = performance.now()
    return effect.pipe(
      Effect.onExit(() =>
        Effect.sync(() => {
          const elapsed = performance.now() - start
          const current = context.metrics.get(name) ?? { calls: 0, totalMs: 0, maxMs: 0 }
          current.calls += 1
          current.totalMs += elapsed
          current.maxMs = Math.max(current.maxMs, elapsed)
          context.metrics.set(name, current)
        }),
      ),
    )
  })

const assert = (condition: boolean, message: string): Effect.Effect<void, Error> =>
  condition ? Effect.void : Effect.fail(new Error(message))

const baseActors = {
  architect: PILOT_ACTORS.architect,
  engineer: PILOT_ACTORS.engineer,
  reviewer: PILOT_ACTORS.reviewer,
}

const auditSummary = (
  audit: Audit.Interface | undefined,
  runId: string,
  taskIds: readonly string[],
): Effect.Effect<{ allow: number; deny: number }> =>
  audit === undefined
    ? Effect.succeed({ allow: 0, deny: 0 })
    : audit.list().pipe(
        Effect.map((entries) => {
          const relevant = entries.filter((entry) => {
            const metaRun = entry.metadata?.runId
            return (
              entry.target === runId ||
              entry.metadata?.taskId === runId ||
              metaRun === runId ||
              taskIds.includes(entry.target)
            )
          })
          return {
            allow: relevant.filter((entry) => entry.effect === "allow").length,
            deny: relevant.filter((entry) => entry.effect === "deny").length,
          }
        }),
      )

const createRun = (
  context: ScenarioContext,
  input: {
    readonly name: string
    readonly description: string
    readonly title: string
    readonly requirement: string
    readonly actors?: Partial<Record<Workflow.ActorRoleKey, string>>
    readonly maxRevisions?: number
  },
) =>
  Effect.gen(function* () {
    const project = yield* step(
      context,
      "workflow.createProject",
      context.workflow.createProject({
        name: input.name,
        description: input.description,
        createdBy: PILOT_ACTORS.supervisor,
      }),
    )
    const run = yield* step(
      context,
      "workflow.startRun",
      context.workflow.startRun({
        projectId: project.id,
        title: input.title,
        requirement: input.requirement,
        createdBy: PILOT_ACTORS.supervisor,
        supervisorId: PILOT_ACTORS.supervisor,
        actors: { ...baseActors, ...input.actors },
        maxRevisions: input.maxRevisions,
      }),
    )
    return { project, run }
  })

const runItemToHuman = (
  context: ScenarioContext,
  input: {
    readonly runId: string
    readonly taskId: string
    readonly assigneeId: string
    readonly testName: string
    readonly result: string
  },
) =>
  Effect.gen(function* () {
    yield* step(
      context,
      "workflow.implement",
      context.workflow.implement({
        runId: input.runId,
        taskId: input.taskId,
        actorId: input.assigneeId,
        result: input.result,
      }),
    )
    yield* step(
      context,
      "workflow.recordTests",
      context.workflow.recordTests({
        runId: input.runId,
        taskId: input.taskId,
        actorId: input.assigneeId,
        tests: [
          {
            name: input.testName,
            status: "passed",
            evidenceRef: `pilot-evidence://${input.testName}/1`,
          },
        ],
      }),
    )
    yield* step(
      context,
      "workflow.requestReview",
      context.workflow.requestReview({
        runId: input.runId,
        taskId: input.taskId,
        actorId: input.assigneeId,
      }),
    )
    yield* step(
      context,
      "workflow.review",
      context.workflow.review({
        runId: input.runId,
        taskId: input.taskId,
        actorId: PILOT_ACTORS.reviewer,
        decision: "passed",
        reason: "Independent review passed (simulated evidence)",
      }),
    )
    yield* step(
      context,
      "workflow.approve",
      context.workflow.approve({
        runId: input.runId,
        taskId: input.taskId,
        actorId: PILOT_ACTORS.reviewer,
        evidence: [`review://${input.taskId}/passed`],
        reason: "Independent approval after QC pass (simulated)",
      }),
    )
  })

const humanApprove = (context: ScenarioContext, runId: string, taskId: string): Effect.Effect<void, Error> =>
  step(
    context,
    "workflow.humanDecision",
    context.workflow.humanDecision({
      runId,
      taskId,
      actorId: PILOT_ACTORS.supervisor,
      decision: "approved",
      evidence: [`human-review://${taskId}/accepted`],
      reason: "Human supervisor accepted the reviewed work (simulated checkpoint)",
    }),
  ).pipe(Effect.asVoid)

const scenarioHappyPath: Scenario = {
  name: "happy-path-single-role",
  description: "Single engineer work item: plan → implement → tests → independent review → approval → human approval.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: health endpoint",
        description: "Synthetic internal pilot scenario",
        title: "Add health check endpoint",
        requirement: "Add a health check endpoint with unit tests",
      })
      const planned = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }),
      )
      yield* assert(planned.items.length === 1, `expected 1 work item, got ${planned.items.length}`)
      const item = planned.items[0]!
      yield* assert(item.role === "engineer", `expected engineer role, got ${item.role}`)
      yield* runItemToHuman(context, {
        runId: run.id,
        taskId: item.taskId,
        assigneeId: item.assigneeId,
        testName: "health-endpoint-unit",
        result: "Implemented health endpoint and unit tests (simulated)",
      })
      const queue = yield* step(context, "workflow.humanQueue", context.workflow.humanQueue())
      yield* assert(queue.length === 1, `expected 1 pending human checkpoint, got ${queue.length}`)
      yield* assert(queue[0]!.taskId === item.taskId, "pending human checkpoint does not match task")
      const awaiting = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(awaiting?.items[0]?.phase === "awaiting_human", "item should await human decision")
      yield* assert(awaiting?.pendingHumanApprovals.length === 1, "progress should expose one pending human approval")
      yield* humanApprove(context, run.id, item.taskId)
      const done = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(done?.run.stage === "completed", `expected completed run, got ${done?.run.stage}`)
      yield* assert(done?.percent === 100, `expected 100% progress, got ${done?.percent}`)
      yield* assert(done?.items[0]?.phase === "human_approved", "final item phase should be human_approved")
      const queueAfter = yield* step(context, "workflow.humanQueue", context.workflow.humanQueue())
      yield* assert(queueAfter.length === 0, "human queue should be empty after approval")
      const auditCounts = yield* auditSummary(
        context.audit,
        run.id,
        planned.items.map((entry) => entry.taskId),
      )
      if (context.audit) yield* assert(auditCounts.allow > 0, "expected durable allow audit rows")
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: done?.run.stage,
          percent: done?.percent,
          items: planned.items.length,
          phase: done?.items[0]?.phase,
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

const scenarioReworkLoop: Scenario = {
  name: "rework-loop",
  description:
    "Reviewer requests revision, engineer reworks and re-tests, reviewer passes, then human approval completes the run.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: regression fix",
        description: "Synthetic internal pilot scenario",
        title: "Fix session timeout regression",
        requirement: "Fix the session timeout regression with a deterministic test",
      })
      const planned = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }),
      )
      const item = planned.items[0]!
      yield* step(
        context,
        "workflow.implement",
        context.workflow.implement({
          runId: run.id,
          taskId: item.taskId,
          actorId: item.assigneeId,
          result: "First implementation (simulated)",
        }),
      )
      yield* step(
        context,
        "workflow.recordTests",
        context.workflow.recordTests({
          runId: run.id,
          taskId: item.taskId,
          actorId: item.assigneeId,
          tests: [{ name: "session-timeout", status: "passed", evidenceRef: "pilot-evidence://run-1" }],
        }),
      )
      yield* step(
        context,
        "workflow.requestReview",
        context.workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: item.assigneeId }),
      )
      yield* step(
        context,
        "workflow.review",
        context.workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: PILOT_ACTORS.reviewer,
          decision: "revision_required",
          reason: "Boundary case is not covered by the first test (simulated review)",
        }),
      )
      const revised = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(
        revised?.items[0]?.phase === "revision_required",
        `expected revision_required phase, got ${revised?.items[0]?.phase}`,
      )
      yield* assert(revised?.items[0]?.revisionCount === 1, "expected revision count 1")
      yield* step(
        context,
        "workflow.implement",
        context.workflow.implement({
          runId: run.id,
          taskId: item.taskId,
          actorId: item.assigneeId,
          result: "Reworked implementation with boundary case (simulated)",
        }),
      )
      yield* step(
        context,
        "workflow.recordTests",
        context.workflow.recordTests({
          runId: run.id,
          taskId: item.taskId,
          actorId: item.assigneeId,
          tests: [
            { name: "session-timeout", status: "passed", evidenceRef: "pilot-evidence://run-2" },
            { name: "session-timeout-boundary", status: "passed", evidenceRef: "pilot-evidence://run-2-boundary" },
          ],
        }),
      )
      yield* step(
        context,
        "workflow.requestReview",
        context.workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: item.assigneeId }),
      )
      yield* step(
        context,
        "workflow.review",
        context.workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: PILOT_ACTORS.reviewer,
          decision: "passed",
          reason: "Rework and new evidence satisfy review (simulated)",
        }),
      )
      yield* step(
        context,
        "workflow.approve",
        context.workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: PILOT_ACTORS.reviewer,
          evidence: ["review://rework-2/passed"],
        }),
      )
      yield* humanApprove(context, run.id, item.taskId)
      const done = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(done?.run.stage === "completed", "rework run should complete after human approval")
      yield* assert(done?.items[0]?.revisionCount === 1, "rework run should record one revision")
      yield* assert(done?.items[0]?.tests.total === 2, "current attempt should contain two tests")
      const history = yield* step(context, "workflow.listTests", context.workflow.listTests(item.taskId))
      yield* assert(history.length === 3, `expected 3 test records across attempts, got ${history.length}`)
      const auditCounts = yield* auditSummary(context.audit, run.id, [item.taskId])
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: done?.run.stage,
          revisions: done?.items[0]?.revisionCount,
          currentTests: done?.items[0]?.tests.total,
          testHistory: history.length,
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

const scenarioMultiRole: Scenario = {
  name: "multi-role-docs-security",
  description:
    "Architect decomposition produces engineer, docs and security work items with capability-checked roles; all reach human approval.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: multi-role hardening",
        description: "Synthetic internal pilot scenario",
        title: "Tenant authentication hardening with docs",
        requirement: "Harden tenant authentication security and update docs and README",
        actors: {
          docs: PILOT_ACTORS.docs,
          security: PILOT_ACTORS.security,
        },
      })
      const planned = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }),
      )
      const roles = planned.items.map((item) => item.role)
      yield* assert(
        roles.includes("engineer") && roles.includes("docs") && roles.includes("security"),
        `expected engineer, docs and security roles, got ${roles.join(", ")}`,
      )
      yield* assert(planned.items.length === 3, `expected 3 work items, got ${planned.items.length}`)
      const capabilitiesByRole = Object.fromEntries(
        planned.items.map((item) => [item.role, [...item.requiredCapabilities]]),
      )
      for (const item of planned.items) {
        yield* runItemToHuman(context, {
          runId: run.id,
          taskId: item.taskId,
          assigneeId: item.assigneeId,
          testName: `${item.role}-check`,
          result: `${item.role} work completed with verification evidence (simulated)`,
        })
        yield* humanApprove(context, run.id, item.taskId)
      }
      const done = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(done?.run.stage === "completed", "multi-role run should complete")
      yield* assert(
        done !== undefined && done.items.every((item) => item.phase === "human_approved"),
        "all multi-role items should be human approved",
      )
      const auditCounts = yield* auditSummary(
        context.audit,
        run.id,
        planned.items.map((item) => item.taskId),
      )
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: done?.run.stage,
          items: planned.items.length,
          roles,
          capabilitiesByRole,
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

const scenarioHumanRejection: Scenario = {
  name: "human-rejection-terminal",
  description: "Human supervisor rejects approved work; run becomes rejected and a repeat human decision is denied.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: human rejection",
        description: "Synthetic internal pilot scenario",
        title: "Add export report option",
        requirement: "Add an export report option with unit tests",
      })
      const planned = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }),
      )
      const item = planned.items[0]!
      yield* runItemToHuman(context, {
        runId: run.id,
        taskId: item.taskId,
        assigneeId: item.assigneeId,
        testName: "report-export",
        result: "Implemented export option (simulated)",
      })
      yield* step(
        context,
        "workflow.humanDecision",
        context.workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: PILOT_ACTORS.supervisor,
          decision: "rejected",
          evidence: [`human-review://${item.taskId}/rejected`],
          reason: "Pilot acceptance criteria not met (simulated human rejection)",
        }),
      )
      const rejected = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(rejected?.run.stage === "rejected", `expected rejected run, got ${rejected?.run.stage}`)
      yield* assert(
        rejected?.items[0]?.phase === "human_rejected",
        `expected human_rejected phase, got ${rejected?.items[0]?.phase}`,
      )
      const retry = yield* step(
        context,
        "workflow.humanDecision",
        context.workflow
          .humanDecision({
            runId: run.id,
            taskId: item.taskId,
            actorId: PILOT_ACTORS.supervisor,
            decision: "approved",
            evidence: ["human-review://retry"],
          })
          .pipe(Effect.exit),
      )
      yield* assert(Exit.isFailure(retry), "repeat human decision after rejection must fail")
      const auditCounts = yield* auditSummary(context.audit, run.id, [item.taskId])
      if (context.audit) yield* assert(auditCounts.deny > 0, "expected denial audit after repeat decision")
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: rejected?.run.stage,
          phase: rejected?.items[0]?.phase,
          retryDenied: Exit.isFailure(retry),
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

const scenarioAuthorizationRecovery: Scenario = {
  name: "authorization-denials-and-recovery",
  description:
    "Wrong-actor planning and premature human decision are denied and audited; the authorized workflow then completes.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: authorization recovery",
        description: "Synthetic internal pilot scenario",
        title: "Add export filter",
        requirement: "Add an export filter to the CSV report with unit tests",
      })
      const wrongPlan = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.engineer }).pipe(Effect.exit),
      )
      yield* assert(Exit.isFailure(wrongPlan), "engineer must not be allowed to plan work")
      const stillPlanning = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(stillPlanning?.run.stage === "planning", "denied plan must leave run planning")
      const planned = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }),
      )
      const item = planned.items[0]!
      const premature = yield* step(
        context,
        "workflow.humanDecision",
        context.workflow
          .humanDecision({
            runId: run.id,
            taskId: item.taskId,
            actorId: PILOT_ACTORS.supervisor,
            decision: "approved",
            evidence: ["human-review://premature"],
          })
          .pipe(Effect.exit),
      )
      yield* assert(Exit.isFailure(premature), "human decision before review/approval must fail")
      yield* runItemToHuman(context, {
        runId: run.id,
        taskId: item.taskId,
        assigneeId: item.assigneeId,
        testName: "audit-filter",
        result: "Implemented audit filter (simulated)",
      })
      yield* humanApprove(context, run.id, item.taskId)
      const done = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(done?.run.stage === "completed", "workflow should recover and complete")
      const auditCounts = yield* auditSummary(context.audit, run.id, [item.taskId])
      if (context.audit) yield* assert(auditCounts.deny >= 2, "expected denials to be durably audited")
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: done?.run.stage,
          wrongPlanDenied: Exit.isFailure(wrongPlan),
          prematureHumanDenied: Exit.isFailure(premature),
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

const scenarioRoleGap: Scenario = {
  name: "decomposition-role-gap-denied",
  description:
    "A requirement needing documentation/security roles is denied when the run has no actor for those roles; no tasks are left behind.",
  run: (context) =>
    Effect.gen(function* () {
      const { project, run } = yield* createRun(context, {
        name: "Simulated: role gap",
        description: "Synthetic internal pilot scenario",
        title: "Security docs gap",
        requirement: "Add security docs and README hardening for tenant permissions",
      })
      const denied = yield* step(
        context,
        "workflow.plan",
        context.workflow.plan({ runId: run.id, actorId: PILOT_ACTORS.architect }).pipe(Effect.exit),
      )
      yield* assert(Exit.isFailure(denied), "planning without docs/security actors must fail")
      const progress = yield* step(context, "workflow.progress", context.workflow.progress(run.id))
      yield* assert(progress?.run.stage === "planning", "run must remain planning after denied decomposition")
      yield* assert(progress?.items.length === 0, "no workflow items should be created on denied decomposition")
      const auditCounts = yield* auditSummary(context.audit, run.id, [])
      if (context.audit) yield* assert(auditCounts.deny > 0, "expected durable plan denial audit")
      return {
        details: {
          projectId: project.id,
          runId: run.id,
          stage: progress?.run.stage,
          items: progress?.items.length ?? 0,
          planDenied: Exit.isFailure(denied),
          auditAllow: auditCounts.allow,
          auditDeny: auditCounts.deny,
        },
      }
    }),
}

export const PILOT_SCENARIOS: readonly Scenario[] = [
  scenarioHappyPath,
  scenarioReworkLoop,
  scenarioMultiRole,
  scenarioHumanRejection,
  scenarioAuthorizationRecovery,
  scenarioRoleGap,
]

const collectMetrics = (metrics: ReadonlyMap<string, MetricEntry>): StepMetric[] =>
  [...metrics.entries()]
    .map(([name, value]) => ({
      name,
      calls: value.calls,
      totalMs: Number(value.totalMs.toFixed(3)),
      maxMs: Number(value.maxMs.toFixed(3)),
    }))
    .sort((left, right) => left.name.localeCompare(right.name))

const failureMessage = (cause: Cause.Cause<unknown>): string => {
  const pretty = Cause.pretty(cause)
  return pretty.trim().length > 0 ? pretty.trim() : "Unknown scenario failure"
}

export const runPilot = (deps: {
  readonly workflow: Workflow.Interface
  readonly audit?: Audit.Interface
}): Effect.Effect<PilotReport, never> =>
  Effect.gen(function* () {
    const startedAt = Date.now()
    const runStart = performance.now()
    const scenarios: PilotScenarioResult[] = []
    const aggregate = new Map<string, MetricEntry>()
    for (const scenario of PILOT_SCENARIOS) {
      const metrics = new Map<string, MetricEntry>()
      const context: ScenarioContext = { workflow: deps.workflow, audit: deps.audit, metrics }
      const start = performance.now()
      const exit = yield* scenario.run(context).pipe(Effect.exit)
      const durationMs = Number((performance.now() - start).toFixed(3))
      for (const [name, value] of metrics) {
        const current = aggregate.get(name) ?? { calls: 0, totalMs: 0, maxMs: 0 }
        current.calls += value.calls
        current.totalMs += value.totalMs
        current.maxMs = Math.max(current.maxMs, value.maxMs)
        aggregate.set(name, current)
      }
      if (Exit.isSuccess(exit)) {
        scenarios.push({
          name: scenario.name,
          description: scenario.description,
          status: "passed",
          durationMs,
          details: exit.value.details,
          metrics: collectMetrics(metrics),
        })
      } else {
        scenarios.push({
          name: scenario.name,
          description: scenario.description,
          status: "failed",
          durationMs,
          details: {},
          error: failureMessage(exit.cause),
          metrics: collectMetrics(metrics),
        })
      }
    }
    const finishedAt = Date.now()
    const steps = collectMetrics(aggregate)
    return {
      kind: "internal-simulated-pilot",
      disclaimer: PILOT_DISCLAIMER,
      passed: scenarios.filter((scenario) => scenario.status === "passed").length,
      failed: scenarios.filter((scenario) => scenario.status === "failed").length,
      total: scenarios.length,
      durationMs: Number((performance.now() - runStart).toFixed(3)),
      generatedAt: new Date(finishedAt).toISOString(),
      scenarios,
      performance: {
        totalDurationMs: Number((finishedAt - startedAt).toFixed(3)),
        steps,
      },
    }
  })

export const formatPilotReport = (report: PilotReport): string => {
  const lines: string[] = []
  lines.push("UMBA CODE — Phase 25 internal simulated pilot")
  lines.push(`WARNING: ${report.disclaimer}`)
  lines.push("")
  lines.push("Scenarios:")
  for (const scenario of report.scenarios) {
    lines.push(`  [${scenario.status === "passed" ? "PASS" : "FAIL"}] ${scenario.name} (${scenario.durationMs} ms)`)
    if (scenario.status === "failed") {
      lines.push(`    error: ${scenario.error ?? "unknown"}`)
    } else {
      const detail = Object.entries(scenario.details)
        .map(([key, value]) => {
          if (Array.isArray(value)) return `${key}=${value.join("|")}`
          if (value !== null && typeof value === "object") return `${key}=${JSON.stringify(value)}`
          return `${key}=${String(value)}`
        })
        .join(" ")
      if (detail.length > 0) lines.push(`    ${detail}`)
    }
  }
  lines.push("")
  lines.push("Performance (wall-clock on this local run; synthetic fixtures, not production benchmarks):")
  for (const step of report.performance.steps) {
    lines.push(
      `  ${step.name}: ${step.calls} call(s), total ${step.totalMs.toFixed(3)} ms, max ${step.maxMs.toFixed(3)} ms`,
    )
  }
  lines.push("")
  lines.push(
    `Result: ${report.passed}/${report.total} passed, ${report.failed} failed in ${report.performance.totalDurationMs.toFixed(3)} ms`,
  )
  return lines.join("\n")
}
