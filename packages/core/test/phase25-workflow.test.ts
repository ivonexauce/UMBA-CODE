import { Cause, Context, Effect, Exit, Layer } from "effect"
import { describe, expect, test } from "bun:test"
import path from "node:path"
import { testEffect } from "./lib/effect"
import { TestDatabase } from "./lib/database"
import { tmpdirScoped } from "./fixture/tmpdir"
import { AgentRole } from "../src/agent-role"
import { Agent } from "../src/agent"
import { Audit } from "../src/audit"
import { Bus } from "../src/bus"
import { Database } from "../src/database/database"
import { Delegation } from "../src/delegation"
import { QC } from "../src/qc"
import { Workflow } from "../src/workflow"
import { formatPilotReport, PILOT_AGENT_ROLES, PILOT_DISCLAIMER, runPilot } from "../src/workflow/pilot"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"

const AGENTS = {
  architect: "agent_architect",
  engineer: "agent_engineer",
  reviewer: "agent_reviewer",
  docs: "agent_docs",
  security: "agent_security",
  operator: "agent_operator",
} as const

const HUMAN = "human_supervisor"

const agentRoles: Record<string, AgentRole.Role> = {
  ...PILOT_AGENT_ROLES,
  [AGENTS.architect]: "architect",
  [AGENTS.engineer]: "engineer",
  [AGENTS.reviewer]: "reviewer",
  [AGENTS.docs]: "docs",
  [AGENTS.security]: "security",
  [AGENTS.operator]: "operator",
}

const agentWithRole = (id: string, role: AgentRole.Role) =>
  Agent.Info.make({
    id: Agent.ID.make(id),
    name: Agent.Name.make(id),
    request: { settings: {}, headers: {}, body: {} },
    mode: "primary",
    hidden: false,
    permissions: [],
    role,
  })

const agentLayer = Layer.mock(Agent.Service, {
  get: (id: string) => {
    const role = agentRoles[id]
    if (role === undefined) return Effect.succeed(undefined as Agent.Info | undefined)
    return Effect.succeed(agentWithRole(id, role))
  },
})

const coreLayer = AppNodeBuilder.build(
  LayerNode.group([AgentRole.node, Agent.node, Bus.node, Audit.node, Delegation.node, QC.node, Workflow.node]),
  [TestDatabase.replacement, Agent.node.replace(agentLayer)],
)
const it = testEffect(coreLayer)

// File-backed graphs must not run inside the shared in-memory test graph: global nodes memoize across nested builds.
const fileIt = testEffect(Layer.empty as Layer.Layer<never>)

const baseActors = {
  architect: AGENTS.architect,
  engineer: AGENTS.engineer,
  reviewer: AGENTS.reviewer,
} as const

const setupRun = (
  workflow: Workflow.Interface,
  input?: {
    readonly name?: string
    readonly title?: string
    readonly requirement?: string
    readonly actors?: Partial<Record<Workflow.ActorRoleKey, string>>
    readonly maxRevisions?: number
    readonly supervisorId?: string
    readonly createdBy?: string
  },
) =>
  Effect.gen(function* () {
    const project = yield* workflow.createProject({
      name: input?.name ?? "Phase 25 project",
      description: "Phase 25 workflow test project",
      createdBy: input?.createdBy ?? HUMAN,
    })
    const run = yield* workflow.startRun({
      projectId: project.id,
      title: input?.title ?? "Implement deterministic feature",
      requirement: input?.requirement ?? "Implement a deterministic feature with unit tests",
      createdBy: input?.createdBy ?? HUMAN,
      supervisorId: input?.supervisorId ?? HUMAN,
      actors: { ...baseActors, ...input?.actors },
      ...(input?.maxRevisions !== undefined ? { maxRevisions: input.maxRevisions } : {}),
    })
    return { project, run }
  })

const deliverToHuman = (
  workflow: Workflow.Interface,
  input: {
    readonly runId: string
    readonly taskId: string
    readonly assigneeId: string
    readonly testName?: string
    readonly tests?: ReadonlyArray<Workflow.TestResultInput>
  },
) =>
  Effect.gen(function* () {
    const name = input.testName ?? "unit-test"
    yield* workflow.implement({
      runId: input.runId,
      taskId: input.taskId,
      actorId: input.assigneeId,
      result: `Implemented ${name}`,
    })
    yield* workflow.recordTests({
      runId: input.runId,
      taskId: input.taskId,
      actorId: input.assigneeId,
      tests: input.tests ?? [{ name, status: "passed", evidenceRef: `evidence://${name}` }],
    })
    yield* workflow.requestReview({
      runId: input.runId,
      taskId: input.taskId,
      actorId: input.assigneeId,
    })
    yield* workflow.review({
      runId: input.runId,
      taskId: input.taskId,
      actorId: AGENTS.reviewer,
      decision: "passed",
      reason: "Evidence satisfies independent review",
    })
    yield* workflow.approve({
      runId: input.runId,
      taskId: input.taskId,
      actorId: AGENTS.reviewer,
      evidence: [`review://${name}/passed`],
      reason: "Independent approval after QC pass",
    })
  })

const humanApprove = (
  workflow: Workflow.Interface,
  input: { readonly runId: string; readonly taskId: string; readonly actorId?: string },
) =>
  workflow.humanDecision({
    runId: input.runId,
    taskId: input.taskId,
    actorId: input.actorId ?? HUMAN,
    decision: "approved",
    evidence: [`human://${input.taskId}/approved`],
    reason: "Human supervisor accepted reviewed work",
  })

const failureMessage = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(effect)
    expect(Exit.isFailure(exit)).toBe(true)
    if (Exit.isFailure(exit)) {
      const error = Cause.squash(exit.cause)
      return error instanceof Error ? error.message : String(error)
    }
    return ""
  })

const workflowAudits = (entries: ReadonlyArray<Audit.Info>) =>
  entries.filter((entry) => entry.action.startsWith("workflow."))

const fileGraph = (context: Context.Context<Database.Service>) =>
  AppNodeBuilder.build(
    LayerNode.group([AgentRole.node, Agent.node, Bus.node, Audit.node, Delegation.node, QC.node, Workflow.node]),
    [Database.node.replace(Layer.succeedContext(context)), Agent.node.replace(agentLayer)],
  )

// ---------------------------------------------------------------------------
// End-to-end engineering lifecycle
// ---------------------------------------------------------------------------

describe("Phase25 workflow — end-to-end engineering lifecycle", () => {
  it.effect("runs project → plan → implement → tests → independent review → approval → human approval", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service

      const project = yield* workflow.createProject({
        name: "Status page feature",
        description: "Controlled internal workflow test",
        createdBy: HUMAN,
      })
      expect(project.name).toBe("Status page feature")
      expect(project.createdBy).toBe(HUMAN)
      expect(project.createdAt).toBeGreaterThan(0)

      const run = yield* workflow.startRun({
        projectId: project.id,
        title: "Add status endpoint",
        requirement: "Add a status endpoint with deterministic unit tests",
        createdBy: HUMAN,
        supervisorId: HUMAN,
        actors: baseActors,
      })
      expect(run.stage).toBe("planning")
      expect(run.projectId).toBe(project.id)
      expect(run.supervisorId).toBe(HUMAN)
      expect(run.actors).toEqual(baseActors)
      expect(run.maxRevisions).toBe(2)

      const initial = yield* workflow.progress(run.id)
      expect(initial?.percent).toBe(0)
      expect(initial?.items.length).toBe(0)
      expect(initial?.nextActions).toEqual([`${AGENTS.architect} must plan and decompose the requirement`])
      expect(initial?.pendingHumanApprovals.length).toBe(0)

      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      expect(planned.analysis.intelligence).toBe("deterministic-rule-based-v1")
      expect(planned.items.length).toBe(1)
      const item = planned.items[0]!
      expect(item.runId).toBe(run.id)
      expect(item.role).toBe("engineer")
      expect(item.assigneeId).toBe(AGENTS.engineer)
      expect(item.title).toBe("Implement: Add status endpoint")
      expect(item.requiredCapabilities).toEqual(["filesystem:read", "filesystem:write", "terminal:execute"])
      expect(item.humanApproval).toBe("pending")
      expect(item.position).toBe(0)

      const task = yield* delegation.getTask(item.taskId)
      expect(task?.state).toBe("planned")
      expect(task?.delegatorId).toBe(AGENTS.architect)
      expect(task?.delegateeId).toBe(AGENTS.engineer)
      expect(task?.role).toBe("engineer")
      expect((yield* workflow.getRun(run.id))?.stage).toBe("active")

      const afterPlan = yield* workflow.progress(run.id)
      expect(afterPlan?.percent).toBe(0)
      expect(afterPlan?.items[0]?.phase).toBe("planned")
      expect(afterPlan?.items[0]?.nextAction).toContain("must implement work item")
      expect(afterPlan?.items[0]?.delegationState).toBe("planned")

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Implemented the status endpoint",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("implemented")
      expect((yield* delegation.getTask(item.taskId))?.result).toBe("Implemented the status endpoint")
      const afterImplement = yield* workflow.progress(run.id)
      expect(afterImplement?.items[0]?.phase).toBe("implemented")
      expect(afterImplement?.items[0]?.nextAction).toContain("must record passing verification tests")

      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [
          { name: "returns-ok", status: "passed", evidenceRef: "test-results://status/ok" },
          { name: "rejects-unauthenticated", status: "passed", evidenceRef: "test-results://status/auth" },
        ],
      })
      const tests = yield* workflow.listTests(item.taskId)
      expect(tests.length).toBe(2)
      expect(tests.every((entry) => entry.attempt === 1 && entry.batch === 1)).toBe(true)
      expect(tests.every((entry) => entry.actorId === AGENTS.engineer)).toBe(true)
      const afterTests = yield* workflow.progress(run.id)
      expect(afterTests?.items[0]?.phase).toBe("tested")
      expect(afterTests?.percent).toBe(35)
      expect(afterTests?.items[0]?.tests).toMatchObject({ attempt: 1, batch: 1, total: 2, passed: 2, failed: 0 })
      expect(afterTests?.items[0]?.nextAction).toContain("must request independent review")

      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("reviewed")
      const pendingQc = yield* qc.getVerification(item.taskId)
      expect(pendingQc?.status).toBe("pending")
      expect(pendingQc?.evidenceRefs).toEqual([
        "test:returns-ok:passed:test-results://status/ok",
        "test:rejects-unauthenticated:passed:test-results://status/auth",
      ])
      const afterSubmit = yield* workflow.progress(run.id)
      expect(afterSubmit?.items[0]?.phase).toBe("in_review")
      expect(afterSubmit?.items[0]?.qcStatus).toBe("pending")
      expect(afterSubmit?.percent).toBe(50)
      expect(afterSubmit?.items[0]?.nextAction).toContain("must review evidence independently")

      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Tests and implementation satisfy the requirement",
      })
      const passedQc = yield* qc.getVerification(item.taskId)
      expect(passedQc?.status).toBe("passed")
      expect(passedQc?.decision).toBe("passed")
      expect(passedQc?.reviewerId).toBe(AGENTS.reviewer)
      const afterReview = yield* workflow.progress(run.id)
      expect(afterReview?.items[0]?.phase).toBe("review_passed")
      expect(afterReview?.percent).toBe(65)
      expect(afterReview?.items[0]?.nextAction).toContain("must approve reviewed work item")

      yield* workflow.approve({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        evidence: ["review://status-endpoint/passed"],
        reason: "Independent approval complete",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("approved")
      const afterApprove = yield* workflow.progress(run.id)
      expect(afterApprove?.items[0]?.phase).toBe("awaiting_human")
      expect(afterApprove?.percent).toBe(85)
      expect(afterApprove?.nextActions).toEqual([
        `${HUMAN} must approve or reject work item ${item.taskId} at the human checkpoint`,
      ])
      expect(afterApprove?.pendingHumanApprovals).toEqual([
        {
          runId: run.id,
          projectId: project.id,
          supervisorId: HUMAN,
          taskId: item.taskId,
          title: item.title,
          role: "engineer",
          assigneeId: AGENTS.engineer,
          reviewerId: AGENTS.reviewer,
          revisionCount: 0,
        },
      ])
      const queue = yield* workflow.humanQueue()
      expect(queue.length).toBe(1)
      expect(queue[0]?.taskId).toBe(item.taskId)

      yield* workflow.humanDecision({
        runId: run.id,
        taskId: item.taskId,
        actorId: HUMAN,
        decision: "approved",
        evidence: ["human://status-endpoint/accepted"],
        reason: "Human checkpoint accepted",
      })
      const itemAfter = yield* workflow.getItem(item.taskId)
      expect(itemAfter?.humanApproval).toBe("approved")
      expect(itemAfter?.humanApprovedBy).toBe(HUMAN)
      expect(itemAfter?.humanApprovalReason).toBe("Human checkpoint accepted")
      expect(itemAfter?.humanApprovalEvidence).toEqual(["human://status-endpoint/accepted"])
      expect(itemAfter?.humanDecidedAt).toBeGreaterThan(0)
      const completedRun = yield* workflow.getRun(run.id)
      expect(completedRun?.stage).toBe("completed")
      expect(completedRun?.completedAt).toBeGreaterThan(0)

      const done = yield* workflow.progress(run.id)
      expect(done?.percent).toBe(100)
      expect(done?.elapsedMs).toBeGreaterThanOrEqual(0)
      expect(done?.items[0]?.phase).toBe("human_approved")
      expect(done?.items[0]?.nextAction).toBeUndefined()
      expect(done?.pendingHumanApprovals).toEqual([])
      expect(done?.nextActions).toEqual([])
      expect((yield* workflow.humanQueue()).length).toBe(0)

      const further = yield* failureMessage(
        workflow.implement({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.engineer,
          result: "late change",
        }),
      )
      expect(further).toContain("completed")

      const entries = workflowAudits(yield* audit.list())
      const actions = new Set(entries.filter((entry) => entry.effect === "allow").map((entry) => entry.action))
      for (const action of [
        "workflow.project_created",
        "workflow.run_started",
        "workflow.plan",
        "workflow.implement",
        "workflow.record_tests",
        "workflow.request_review",
        "workflow.review",
        "workflow.approve",
        "workflow.human_decision",
      ]) {
        expect(actions.has(action)).toBe(true)
      }
      const humanAudit = entries.find((entry) => entry.action === "workflow.human_decision" && entry.effect === "allow")
      expect(humanAudit?.actorID).toBe(HUMAN)
      expect(humanAudit?.target).toBe(item.taskId)
      expect(humanAudit?.metadata).toMatchObject({
        runId: run.id,
        decision: "approved",
        evidence: ["human://status-endpoint/accepted"],
        supervisorId: HUMAN,
      })
      const planAudit = entries.find((entry) => entry.action === "workflow.plan" && entry.effect === "allow")
      expect(planAudit?.metadata).toMatchObject({
        runId: run.id,
        intelligence: "deterministic-rule-based-v1",
      })
      const runAudit = entries.find((entry) => entry.action === "workflow.run_started" && entry.effect === "allow")
      expect(runAudit?.metadata).toMatchObject({ runId: run.id, supervisorId: HUMAN, actors: baseActors })
    }),
  )

  it.effect("supports multi-role decomposition and completes only after every item is human approved", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const { project, run } = yield* setupRun(workflow, {
        name: "Multi-role hardening",
        title: "Tenant authentication hardening",
        requirement: "Harden tenant authentication security and update docs and README",
        actors: { docs: AGENTS.docs, security: AGENTS.security },
      })
      expect(run.projectId).toBe(project.id)
      expect(run.actors).toEqual({
        ...baseActors,
        docs: AGENTS.docs,
        security: AGENTS.security,
      })

      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      expect(planned.items.map((item) => item.role)).toEqual(["engineer", "docs", "security"])
      expect(planned.items.map((item) => item.position)).toEqual([0, 1, 2])
      expect(planned.analysis.summary).toBe("3 work item(s): engineer, docs, security.")
      const [engineerItem, docsItem, securityItem] = planned.items as [Workflow.Item, Workflow.Item, Workflow.Item]
      expect(engineerItem.assigneeId).toBe(AGENTS.engineer)
      expect(docsItem.assigneeId).toBe(AGENTS.docs)
      expect(docsItem.requiredCapabilities).toEqual(["filesystem:read", "filesystem:write"])
      expect(securityItem.assigneeId).toBe(AGENTS.security)
      expect(securityItem.requiredCapabilities).toEqual(["filesystem:read", "network:access"])

      const listed = yield* workflow.listItems(run.id)
      expect(listed.map((item) => item.taskId)).toEqual(planned.items.map((item) => item.taskId))

      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: engineerItem.taskId,
        assigneeId: engineerItem.assigneeId,
        testName: "engineer-auth-check",
      })
      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: docsItem.taskId,
        assigneeId: docsItem.assigneeId,
        testName: "docs-link-check",
      })
      const awaitingTwo = yield* workflow.progress(run.id)
      expect(awaitingTwo?.pendingHumanApprovals.map((entry) => entry.taskId)).toEqual([
        engineerItem.taskId,
        docsItem.taskId,
      ])
      expect(awaitingTwo?.items.map((item) => item.phase)).toEqual(["awaiting_human", "awaiting_human", "planned"])

      yield* humanApprove(workflow, { runId: run.id, taskId: engineerItem.taskId })
      const partial = yield* workflow.progress(run.id)
      expect(partial?.run.stage).toBe("active")
      expect(partial?.percent).toBe(Math.round((100 + 85 + 0) / 3))
      expect(partial?.pendingHumanApprovals.map((entry) => entry.taskId)).toEqual([docsItem.taskId])
      expect((yield* workflow.humanQueue()).length).toBe(1)

      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: securityItem.taskId,
        assigneeId: securityItem.assigneeId,
        testName: "security-tenant-isolation",
      })
      yield* humanApprove(workflow, { runId: run.id, taskId: docsItem.taskId })
      expect((yield* workflow.getRun(run.id))?.stage).toBe("active")
      yield* humanApprove(workflow, { runId: run.id, taskId: securityItem.taskId })
      const done = yield* workflow.progress(run.id)
      expect(done?.run.stage).toBe("completed")
      expect(done?.percent).toBe(100)
      expect(done?.items.map((item) => item.phase)).toEqual(["human_approved", "human_approved", "human_approved"])
      expect(done?.pendingHumanApprovals).toEqual([])
      const items = yield* workflow.listItems(run.id)
      expect(items.every((item) => item.humanApproval === "approved")).toBe(true)
    }),
  )

  it.effect("read APIs scope runs and items by project and run", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const first = yield* setupRun(workflow, { name: "Project A" })
      const second = yield* setupRun(workflow, { name: "Project B" })
      const extra = yield* workflow.startRun({
        projectId: first.project.id,
        title: "Second run in project A",
        requirement: "Add a logging option with unit tests",
        createdBy: HUMAN,
        supervisorId: HUMAN,
        actors: baseActors,
      })

      expect((yield* workflow.getProject(first.project.id))?.name).toBe("Project A")
      expect(yield* workflow.getProject("missing-project")).toBeUndefined()
      expect((yield* workflow.listProjects()).map((entry) => entry.name)).toEqual(["Project A", "Project B"])
      expect((yield* workflow.listRuns(first.project.id)).map((entry) => entry.id)).toEqual([first.run.id, extra.id])
      expect((yield* workflow.listRuns(second.project.id)).map((entry) => entry.id)).toEqual([second.run.id])
      expect((yield* workflow.listRuns()).length).toBe(3)
      expect(yield* workflow.getRun("missing-run")).toBeUndefined()
      expect(yield* workflow.getItem("missing-task")).toBeUndefined()
      expect(yield* workflow.listItems(extra.id)).toEqual([])
      expect(yield* workflow.listTests("missing-task")).toEqual([])
      expect(yield* workflow.progress("missing-run")).toBeUndefined()
    }),
  )
})

// ---------------------------------------------------------------------------
// Requirement analysis and task decomposition
// ---------------------------------------------------------------------------

describe("Phase25 workflow — requirement analysis and decomposition", () => {
  test("deterministic requirement analysis classifies roles and capabilities reproducibly", () => {
    const plain = Workflow.analyzeRequirement({ title: "Add search", requirement: "Add full text search with tests" })
    expect(plain.intelligence).toBe("deterministic-rule-based-v1")
    expect(plain.items.map((item) => item.role)).toEqual(["engineer"])
    expect(plain.summary).toBe("1 work item(s): engineer.")

    const docs = Workflow.analyzeRequirement({
      title: "Add search",
      requirement: "Add search and README documentation",
    })
    expect(docs.items.map((item) => item.role)).toEqual(["engineer", "docs"])
    expect(docs.items.map((item) => item.requiredCapabilities)).toEqual([
      ["filesystem:read", "filesystem:write", "terminal:execute"],
      ["filesystem:read", "filesystem:write"],
    ])

    const security = Workflow.analyzeRequirement({
      title: "Add login",
      requirement: "Add authentication with encrypted credentials and permissions",
    })
    expect(security.items.map((item) => item.role)).toEqual(["engineer", "security"])
    expect(security.items[1]!.requiredCapabilities).toEqual(["filesystem:read", "network:access"])

    const combined = Workflow.analyzeRequirement({
      title: "Harden export",
      requirement: "Add audit export filters, update operator guides and secrets handling",
    })
    expect(combined.items.map((item) => item.role)).toEqual(["engineer", "docs", "security"])
    expect(combined.items.map((item) => item.key)).toEqual(["implementation", "documentation", "security"])
    expect(combined.items.every((item) => item.requiresTests)).toBe(true)

    expect(
      Workflow.analyzeRequirement({ title: "Add search", requirement: "Add full text search with tests" }),
    ).toEqual(plain)
  })

  it.effect("planner assigns capabilities the assigned role actually holds and creates durable delegation tasks", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const agentRole = yield* AgentRole.Service
      const delegation = yield* Delegation.Service
      const { run } = yield* setupRun(workflow, {
        requirement: "Harden tenant authentication secrets and update documentation",
        actors: { docs: AGENTS.docs, security: AGENTS.security },
      })
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      expect(planned.items.length).toBe(3)
      for (const item of planned.items) {
        const allowed = yield* agentRole.canUseAll(item.role, item.requiredCapabilities)
        expect(allowed).toBe(true)
        const binding = yield* agentRole.getBinding(item.role)
        const ownCapabilities = binding?.capabilities ?? []
        for (const capability of item.requiredCapabilities) {
          expect(ownCapabilities).toContain(capability)
        }
        const task = yield* delegation.getTask(item.taskId)
        expect(task).toMatchObject({
          id: item.taskId,
          title: item.title,
          description: item.description,
          delegatorId: AGENTS.architect,
          delegateeId: item.assigneeId,
          role: item.role,
          state: "planned",
        })
      }
    }),
  )

  it.effect("only one concurrent planner wins and duplicate planning is denied and audited", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const delegation = yield* Delegation.Service
      const { run } = yield* setupRun(workflow)
      const exits = yield* Effect.all(
        [
          Effect.exit(workflow.plan({ runId: run.id, actorId: AGENTS.architect })),
          Effect.exit(workflow.plan({ runId: run.id, actorId: AGENTS.architect })),
        ],
        { concurrency: 2 },
      )
      const successes = exits.filter((exit) => Exit.isSuccess(exit))
      const failures = exits.filter((exit) => Exit.isFailure(exit))
      expect(successes.length).toBe(1)
      expect(failures.length).toBe(1)
      expect((yield* workflow.getRun(run.id))?.stage).toBe("active")
      expect((yield* workflow.listItems(run.id)).length).toBe(1)
      expect((yield* delegation.listTasks()).length).toBe(1)

      const duplicate = yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.architect }))
      expect(duplicate).toContain("already active")
      const entries = workflowAudits(yield* audit.list())
      const planAllow = entries.filter(
        (entry) => entry.action === "workflow.plan" && entry.effect === "allow" && entry.metadata?.runId === run.id,
      )
      const planDeny = entries.filter(
        (entry) => entry.action === "workflow.plan" && entry.effect === "deny" && entry.metadata?.runId === run.id,
      )
      expect(planAllow.length).toBe(1)
      expect(planDeny.length).toBe(2)
    }),
  )

  it.effect("missing docs or security actors deny decomposition without leaving tasks behind", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow, {
        requirement: "Add security documentation for tenant permissions and README usage",
      })
      const message = yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.architect }))
      expect(message).toMatch(/requires a "(docs|security)" actor/)
      expect(yield* delegation.listTasks()).toEqual([])
      expect((yield* workflow.getRun(run.id))?.stage).toBe("planning")
      const progress = yield* workflow.progress(run.id)
      expect(progress?.items).toEqual([])
      expect(progress?.percent).toBe(0)
      const denied = workflowAudits(yield* audit.list()).filter(
        (entry) => entry.action === "workflow.plan" && entry.effect === "deny" && entry.metadata?.runId === run.id,
      )
      expect(denied.length).toBe(1)
      expect(denied[0]?.actorID).toBe(AGENTS.architect)

      // A run that assigns the needed roles plans the same requirement successfully.
      const complete = yield* setupRun(workflow, {
        requirement: "Add security documentation for tenant permissions and README usage",
        actors: { docs: AGENTS.docs, security: AGENTS.security },
      })
      const planned = yield* workflow.plan({ runId: complete.run.id, actorId: AGENTS.architect })
      expect(planned.items.map((item) => item.role)).toEqual(["engineer", "docs", "security"])
    }),
  )

  it.effect("non-architect planning is denied and audited", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow)
      const engineer = yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.engineer }))
      expect(engineer).toContain("not the assigned architect")
      const reviewer = yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.reviewer }))
      expect(reviewer).toContain("not the assigned architect")
      const stranger = yield* failureMessage(workflow.plan({ runId: run.id, actorId: "unregistered_actor" }))
      expect(stranger).toContain("not the assigned architect")
      expect((yield* workflow.getRun(run.id))?.stage).toBe("planning")
      expect(yield* workflow.listItems(run.id)).toEqual([])
      const denied = workflowAudits(yield* audit.list()).filter(
        (entry) => entry.action === "workflow.plan" && entry.effect === "deny",
      )
      expect(denied.length).toBe(3)
      expect(denied.every((entry) => entry.metadata?.architectId === AGENTS.architect)).toBe(true)
    }),
  )
})

// ---------------------------------------------------------------------------
// Run start authorization and input validation
// ---------------------------------------------------------------------------

describe("Phase25 workflow — run start authorization and validation", () => {
  it.effect("enforces distinct role-matched actors, independent human supervisor and non-empty inputs", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const project = yield* workflow.createProject({ name: "Validation project", createdBy: HUMAN })

      const emptyName = yield* failureMessage(workflow.createProject({ name: "   ", createdBy: HUMAN }))
      expect(emptyName).toContain("name must not be empty")
      const anonymous = yield* failureMessage(workflow.createProject({ name: "Anonymous", createdBy: " " }))
      expect(anonymous).toContain("creator identity")

      const unknownProject = yield* failureMessage(
        workflow.startRun({
          projectId: "missing-project",
          title: "Title",
          requirement: "Requirement with unit tests",
          createdBy: HUMAN,
          supervisorId: HUMAN,
          actors: baseActors,
        }),
      )
      expect(unknownProject).toContain("not found")

      const validInput = {
        projectId: project.id,
        title: "Run title",
        requirement: "Requirement with unit tests",
        createdBy: HUMAN,
        supervisorId: HUMAN,
        actors: baseActors as Partial<Record<Workflow.ActorRoleKey, string>>,
      }
      const cases: Array<{ readonly label: string; readonly input: typeof validInput; readonly expected: string }> = [
        {
          label: "empty title",
          input: { ...validInput, title: " " },
          expected: "title must not be empty",
        },
        {
          label: "empty requirement",
          input: { ...validInput, requirement: " " },
          expected: "requirement must not be empty",
        },
        {
          label: "missing creator",
          input: { ...validInput, createdBy: "" },
          expected: "creator identity",
        },
        {
          label: "missing supervisor",
          input: { ...validInput, supervisorId: "" },
          expected: "designated human supervisor",
        },
        {
          label: "missing architect",
          input: { ...validInput, actors: { engineer: AGENTS.engineer, reviewer: AGENTS.reviewer } },
          expected: 'assigned "architect" actor',
        },
        {
          label: "missing engineer",
          input: { ...validInput, actors: { architect: AGENTS.architect, reviewer: AGENTS.reviewer } },
          expected: 'assigned "engineer" actor',
        },
        {
          label: "missing reviewer",
          input: { ...validInput, actors: { architect: AGENTS.architect, engineer: AGENTS.engineer } },
          expected: 'assigned "reviewer" actor',
        },
        {
          label: "blank actor",
          input: { ...validInput, actors: { ...baseActors, docs: "  " } },
          expected: 'assigned to "docs" must be a non-empty identity',
        },
        {
          label: "duplicate actor",
          input: {
            ...validInput,
            actors: { ...baseActors, engineer: AGENTS.architect },
          },
          expected: 'cannot fill both "architect" and "engineer" roles',
        },
        {
          label: "role mismatch",
          input: {
            ...validInput,
            actors: { ...baseActors, architect: AGENTS.engineer },
          },
          expected: 'does not match required role "architect"',
        },
        {
          label: "operator as reviewer",
          input: {
            ...validInput,
            actors: { ...baseActors, reviewer: AGENTS.operator },
          },
          expected: 'does not match required role "reviewer"',
        },
        {
          label: "supervisor is a worker actor",
          input: { ...validInput, supervisorId: AGENTS.engineer },
          expected: "cannot be an assigned worker actor",
        },
        {
          label: "supervisor is a registered agent",
          input: { ...validInput, supervisorId: AGENTS.operator },
          expected: "registered agent",
        },
        {
          label: "negative maxRevisions",
          input: { ...validInput, maxRevisions: -1 } as typeof validInput,
          expected: "maxRevisions",
        },
        {
          label: "excess maxRevisions",
          input: { ...validInput, maxRevisions: 11 } as typeof validInput,
          expected: "maxRevisions",
        },
        {
          label: "fractional maxRevisions",
          input: { ...validInput, maxRevisions: 1.5 } as typeof validInput,
          expected: "maxRevisions",
        },
      ]

      for (const testCase of cases) {
        const message = yield* failureMessage(workflow.startRun(testCase.input))
        expect(`${testCase.label}: ${message}`).toContain(testCase.expected)
      }

      expect(yield* workflow.listRuns()).toEqual([])
      const entries = workflowAudits(yield* audit.list())
      const runDenied = entries.filter((entry) => entry.action === "workflow.run_started" && entry.effect === "deny")
      const projectDenied = entries.filter(
        (entry) => entry.action === "workflow.project_created" && entry.effect === "deny",
      )
      expect(projectDenied.length).toBe(2)
      expect(runDenied.length).toBe(cases.length + 1) // plus the unknown-project attempt above
      expect(runDenied.every((entry) => entry.reason !== null && entry.reason.length > 0)).toBe(true)

      // Zero revisions is an explicit valid boundary.
      const noRevisionRun = yield* workflow.startRun({ ...validInput, maxRevisions: 0 })
      expect(noRevisionRun.maxRevisions).toBe(0)
      expect(noRevisionRun.stage).toBe("planning")
      expect((yield* workflow.listRuns(project.id)).map((run) => run.id)).toEqual([noRevisionRun.id])
    }),
  )
})

// ---------------------------------------------------------------------------
// Implementation, test and review gates
// ---------------------------------------------------------------------------

describe("Phase25 workflow — implementation, test and review gates", () => {
  it.effect("enforces assignee-only implementation and validates recorded test inputs", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!

      const wrongImplementer = yield* failureMessage(
        workflow.implement({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          result: "reviewer wrote code",
        }),
      )
      expect(wrongImplementer).toContain("not assigned to implement")
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("planned")

      const emptyResult = yield* failureMessage(
        workflow.implement({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer, result: "   " }),
      )
      expect(emptyResult).toContain("result must not be empty")

      const beforeImplement = yield* failureMessage(
        workflow.recordTests({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.engineer,
          tests: [{ name: "too-early", status: "passed", evidenceRef: "evidence://early" }],
        }),
      )
      expect(beforeImplement).toContain("only be recorded while task")

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Implemented work item",
      })
      const repeatedImplement = yield* failureMessage(
        workflow.implement({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.engineer,
          result: "Implemented twice",
        }),
      )
      expect(repeatedImplement).toContain('cannot be implemented from state "implemented"')

      const testInputCases: Array<{
        readonly tests: ReadonlyArray<Workflow.TestResultInput>
        readonly expected: string
      }> = [
        { tests: [], expected: "At least one verification test/check" },
        { tests: [{ name: " ", status: "passed", evidenceRef: "evidence://x" }], expected: "non-empty name" },
        { tests: [{ name: "bare", status: "passed", evidenceRef: " " }], expected: "non-empty evidence reference" },
        {
          tests: [
            {
              name: "bad-status",
              status: "skipped" as Workflow.TestResultInput["status"],
              evidenceRef: "evidence://x",
            },
          ],
          expected: "invalid status",
        },
        {
          tests: [
            { name: "duplicate", status: "passed", evidenceRef: "evidence://a" },
            { name: "duplicate", status: "passed", evidenceRef: "evidence://b" },
          ],
          expected: 'Duplicate test name "duplicate"',
        },
      ]
      for (const testCase of testInputCases) {
        const message = yield* failureMessage(
          workflow.recordTests({
            runId: run.id,
            taskId: item.taskId,
            actorId: AGENTS.engineer,
            tests: testCase.tests,
          }),
        )
        expect(message).toContain(testCase.expected)
      }
      expect(yield* workflow.listTests(item.taskId)).toEqual([])
      expect((yield* workflow.progress(run.id))?.items[0]?.phase).toBe("implemented")

      const wrongTester = yield* failureMessage(
        workflow.recordTests({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          tests: [{ name: "reviewer-test", status: "passed", evidenceRef: "evidence://x" }],
        }),
      )
      expect(wrongTester).toContain("not assigned to test")

      const wrongSubmitter = yield* failureMessage(
        workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.reviewer }),
      )
      expect(wrongSubmitter).toContain("not assigned to submit")
    }),
  )

  it.effect("failed tests block review until a fresh passing test batch is recorded", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!
      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "First attempt",
      })

      const missingTests = yield* failureMessage(
        workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer }),
      )
      expect(missingTests).toContain("requires recorded verification tests")

      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [
          { name: "behavior", status: "passed", evidenceRef: "test-results://1/pass" },
          { name: "edge-case", status: "failed", evidenceRef: "test-results://1/fail" },
        ],
      })
      const progressWithFailure = yield* workflow.progress(run.id)
      expect(progressWithFailure?.items[0]?.phase).toBe("implemented")
      expect(progressWithFailure?.items[0]?.tests).toMatchObject({
        attempt: 1,
        batch: 1,
        total: 2,
        passed: 1,
        failed: 1,
      })

      const blocked = yield* failureMessage(
        workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer }),
      )
      expect(blocked).toContain("1 failing test(s)")
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("implemented")

      // A fresh batch replaces the current attempt's evidence; the failed batch remains in history.
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [
          { name: "behavior", status: "passed", evidenceRef: "test-results://2/pass" },
          { name: "edge-case", status: "passed", evidenceRef: "test-results://2/fail-fixed" },
        ],
      })
      const fixed = yield* workflow.progress(run.id)
      expect(fixed?.items[0]?.phase).toBe("tested")
      expect(fixed?.items[0]?.tests).toMatchObject({ attempt: 1, batch: 2, total: 2, passed: 2, failed: 0 })
      expect((yield* workflow.listTests(item.taskId)).length).toBe(4)

      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("reviewed")
      const auditEntries = workflowAudits(yield* audit.list())
      const requestReviewDenies = auditEntries.filter(
        (entry) =>
          entry.action === "workflow.request_review" && entry.effect === "deny" && entry.metadata?.runId === run.id,
      )
      expect(requestReviewDenies.length).toBe(2)
      const blockedAudit = requestReviewDenies.find((entry) => entry.metadata?.total === 2)
      expect(blockedAudit?.reason).toContain("failing test(s)")
      expect(blockedAudit?.metadata).toMatchObject({ total: 2, passed: 1, failed: 1 })
    }),
  )

  it.effect("enforces independent reviewer and approval preconditions after QC pass", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!

      const reviewBeforeWork = yield* failureMessage(
        workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          decision: "passed",
        }),
      )
      expect(reviewBeforeWork).toContain("must be submitted for review")

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Implementation",
      })
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [{ name: "unit", status: "passed", evidenceRef: "test-results://unit" }],
      })

      const approveBeforeReview = yield* failureMessage(
        workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          evidence: ["review://early"],
        }),
      )
      expect(approveBeforeReview).toContain("must be reviewed before approval")

      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })

      const selfReview = yield* failureMessage(
        workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.engineer,
          decision: "passed",
        }),
      )
      expect(selfReview).toContain("not the designated independent reviewer")

      const architectReview = yield* failureMessage(
        workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.architect,
          decision: "passed",
        }),
      )
      expect(architectReview).toContain("not the designated independent reviewer")

      const invalidDecision = yield* failureMessage(
        workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          decision: "approved" as Workflow.QcDecision,
        }),
      )
      expect(invalidDecision).toContain("Invalid review decision")

      const reasonRequired = yield* failureMessage(
        workflow.review({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          decision: "failed",
          reason: "   ",
        }),
      )
      expect(reasonRequired).toContain("non-empty reason")

      const approveWhileQcPending = yield* failureMessage(
        workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          evidence: ["review://pending"],
        }),
      )
      expect(approveWhileQcPending).toContain("requires a passed independent QC review before approval")

      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Independent review passed",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("reviewed")

      const selfApprove = yield* failureMessage(
        workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.engineer,
          evidence: ["review://self"],
        }),
      )
      expect(selfApprove).toContain("not the designated independent approver")

      const emptyEvidence = yield* failureMessage(
        workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          evidence: [],
        }),
      )
      expect(emptyEvidence).toContain("At least one non-empty evidence reference")

      const blankEvidence = yield* failureMessage(
        workflow.approve({
          runId: run.id,
          taskId: item.taskId,
          actorId: AGENTS.reviewer,
          evidence: ["  "],
        }),
      )
      expect(blankEvidence).toContain("non-empty strings")

      yield* workflow.approve({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        evidence: ["review://passed"],
        reason: "Approved after review",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("approved")
      expect((yield* workflow.getItem(item.taskId))?.humanApproval).toBe("pending")

      const deniedEntries = workflowAudits(yield* audit.list()).filter(
        (entry) =>
          entry.effect === "deny" &&
          entry.metadata?.runId === run.id &&
          (entry.action === "workflow.review" || entry.action === "workflow.approve"),
      )
      expect(deniedEntries.length).toBeGreaterThanOrEqual(8)
    }),
  )

  it.effect("failed and revision-required reviews both route through rework within the revision limit", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Attempt 1",
      })
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [{ name: "attempt-1", status: "passed", evidenceRef: "test-results://attempt-1" }],
      })
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "failed",
        reason: "The implementation fails an expected invariant",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("revision_required")
      expect((yield* qc.getVerification(item.taskId))?.status).toBe("failed")
      const afterFailed = yield* workflow.progress(run.id)
      expect(afterFailed?.items[0]?.phase).toBe("revision_required")
      expect(afterFailed?.items[0]?.revisionCount).toBe(1)
      expect(afterFailed?.items[0]?.currentAttempt).toBe(2)
      expect(afterFailed?.items[0]?.tests).toMatchObject({ attempt: 2, batch: 1, total: 0, passed: 0, failed: 0 })
      expect(afterFailed?.items[0]?.nextAction).toContain("must rework work item")

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Attempt 2 after failed review",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("implemented")

      const oldTests = yield* failureMessage(
        workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer }),
      )
      expect(oldTests).toContain("requires recorded verification tests")

      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [{ name: "attempt-2", status: "passed", evidenceRef: "test-results://attempt-2" }],
      })
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "revision_required",
        reason: "Add the missing edge-case check",
      })
      expect((yield* delegation.getTask(item.taskId))?.state).toBe("revision_required")
      expect((yield* qc.getVerification(item.taskId))?.status).toBe("revision_required")
      const afterRevision = yield* workflow.progress(run.id)
      expect(afterRevision?.items[0]?.revisionCount).toBe(2)
      expect(afterRevision?.items[0]?.revisionLimitReached).toBe(true)
      expect(afterRevision?.items[0]?.currentAttempt).toBe(3)

      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Attempt 3 with edge-case check",
      })
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [
          { name: "attempt-3", status: "passed", evidenceRef: "test-results://attempt-3" },
          { name: "attempt-3-edge", status: "passed", evidenceRef: "test-results://attempt-3-edge" },
        ],
      })
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      const revisedQc = yield* qc.getVerification(item.taskId)
      expect(revisedQc?.status).toBe("pending")
      expect(revisedQc?.evidenceRefs).toEqual([
        "test:attempt-3:passed:test-results://attempt-3",
        "test:attempt-3-edge:passed:test-results://attempt-3-edge",
      ])

      // At the revision limit, a passing decision is still allowed.
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Attempt 3 satisfies review",
      })
      yield* workflow.approve({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        evidence: ["review://attempt-3/passed"],
      })
      yield* humanApprove(workflow, { runId: run.id, taskId: item.taskId })

      const done = yield* workflow.progress(run.id)
      expect(done?.run.stage).toBe("completed")
      expect(done?.items[0]?.phase).toBe("human_approved")
      expect(done?.items[0]?.revisionCount).toBe(2)
      expect(done?.items[0]?.tests.total).toBe(2)

      const history = yield* workflow.listTests(item.taskId)
      expect(history.map((entry) => entry.attempt)).toEqual([1, 2, 3, 3])
      expect(history.map((entry) => entry.name)).toEqual(["attempt-1", "attempt-2", "attempt-3", "attempt-3-edge"])
    }),
  )

  it.effect("revision limit blocks additional rework requests without blocking approval", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service

      // maxRevisions = 1: one rework cycle is allowed, a second non-pass review is denied.
      const one = yield* setupRun(workflow, { maxRevisions: 1 })
      const onePlan = yield* workflow.plan({ runId: one.run.id, actorId: AGENTS.architect })
      const oneTask = onePlan.items[0]!.taskId
      yield* workflow.implement({ runId: one.run.id, taskId: oneTask, actorId: AGENTS.engineer, result: "v1" })
      yield* workflow.recordTests({
        runId: one.run.id,
        taskId: oneTask,
        actorId: AGENTS.engineer,
        tests: [{ name: "one-test", status: "passed", evidenceRef: "test-results://one" }],
      })
      yield* workflow.requestReview({ runId: one.run.id, taskId: oneTask, actorId: AGENTS.engineer })
      yield* workflow.review({
        runId: one.run.id,
        taskId: oneTask,
        actorId: AGENTS.reviewer,
        decision: "revision_required",
        reason: "First revision",
      })
      expect((yield* workflow.progress(one.run.id))?.items[0]?.revisionLimitReached).toBe(true)
      yield* workflow.implement({ runId: one.run.id, taskId: oneTask, actorId: AGENTS.engineer, result: "v2" })
      yield* workflow.recordTests({
        runId: one.run.id,
        taskId: oneTask,
        actorId: AGENTS.engineer,
        tests: [{ name: "two-test", status: "passed", evidenceRef: "test-results://two" }],
      })
      yield* workflow.requestReview({ runId: one.run.id, taskId: oneTask, actorId: AGENTS.engineer })
      const limitMessage = yield* failureMessage(
        workflow.review({
          runId: one.run.id,
          taskId: oneTask,
          actorId: AGENTS.reviewer,
          decision: "failed",
          reason: "Second revision should be blocked",
        }),
      )
      expect(limitMessage).toContain("Revision limit (1) reached")
      expect((yield* delegation.getTask(oneTask))?.state).toBe("reviewed")
      const stillPending = yield* workflow.progress(one.run.id)
      expect(stillPending?.items[0]?.phase).toBe("in_review")
      expect(stillPending?.items[0]?.revisionCount).toBe(1)
      yield* workflow.review({
        runId: one.run.id,
        taskId: oneTask,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Recovered at the limit",
      })
      yield* workflow.approve({
        runId: one.run.id,
        taskId: oneTask,
        actorId: AGENTS.reviewer,
        evidence: ["review://one/passed"],
      })
      yield* humanApprove(workflow, { runId: one.run.id, taskId: oneTask })
      expect((yield* workflow.getRun(one.run.id))?.stage).toBe("completed")

      // maxRevisions = 0: even the first rework request is denied.
      const zero = yield* setupRun(workflow, { maxRevisions: 0 })
      const zeroPlan = yield* workflow.plan({ runId: zero.run.id, actorId: AGENTS.architect })
      const zeroTask = zeroPlan.items[0]!.taskId
      yield* workflow.implement({ runId: zero.run.id, taskId: zeroTask, actorId: AGENTS.engineer, result: "only" })
      yield* workflow.recordTests({
        runId: zero.run.id,
        taskId: zeroTask,
        actorId: AGENTS.engineer,
        tests: [{ name: "zero-test", status: "passed", evidenceRef: "test-results://zero" }],
      })
      yield* workflow.requestReview({ runId: zero.run.id, taskId: zeroTask, actorId: AGENTS.engineer })
      const zeroMessage = yield* failureMessage(
        workflow.review({
          runId: zero.run.id,
          taskId: zeroTask,
          actorId: AGENTS.reviewer,
          decision: "revision_required",
          reason: "Not allowed with zero revisions",
        }),
      )
      expect(zeroMessage).toContain("Revision limit (0) reached")

      const denied = workflowAudits(yield* audit.list()).filter(
        (entry) =>
          entry.action === "workflow.review" &&
          entry.effect === "deny" &&
          (entry.metadata?.runId === one.run.id || entry.metadata?.runId === zero.run.id),
      )
      expect(denied.length).toBe(2)
      expect(denied.some((entry) => entry.metadata?.runId === one.run.id && entry.metadata?.maxRevisions === 1)).toBe(
        true,
      )
    }),
  )
})

// ---------------------------------------------------------------------------
// Human supervision
// ---------------------------------------------------------------------------

describe("Phase25 workflow — human supervision", () => {
  it.effect("only the designated human supervisor can decide at the checkpoint with evidence and reason", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!
      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Implementation",
      })
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [{ name: "unit", status: "passed", evidenceRef: "test-results://unit" }],
      })
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Review passed",
      })

      const premature = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: HUMAN,
          decision: "approved",
          evidence: ["human://premature"],
          reason: "Premature",
        }),
      )
      expect(premature).toContain("must be approved after independent review before the human checkpoint")

      yield* workflow.approve({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        evidence: ["review://unit/passed"],
      })
      const before = yield* workflow.progress(run.id)
      expect(before?.items[0]?.phase).toBe("awaiting_human")

      for (const actorId of [AGENTS.engineer, AGENTS.reviewer, AGENTS.architect, "intruder"]) {
        const denied = yield* failureMessage(
          workflow.humanDecision({
            runId: run.id,
            taskId: item.taskId,
            actorId,
            decision: "approved",
            evidence: ["human://unauthorized"],
            reason: "Not the supervisor",
          }),
        )
        expect(`${actorId}: ${denied}`).toContain("not the designated human supervisor")
      }

      const invalidDecision = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: HUMAN,
          decision: "maybe" as "approved",
          evidence: ["human://invalid"],
          reason: "Invalid",
        }),
      )
      expect(invalidDecision).toContain("must be approved or rejected")

      const missingEvidence = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: HUMAN,
          decision: "approved",
          evidence: [],
          reason: "No evidence",
        }),
      )
      expect(missingEvidence).toContain("At least one non-empty evidence reference")

      const reasonForReject = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: HUMAN,
          decision: "rejected",
          evidence: ["human://rejected"],
          reason: "   ",
        }),
      )
      expect(reasonForReject).toContain("rejection requires a non-empty reason")
      expect((yield* workflow.getItem(item.taskId))?.humanApproval).toBe("pending")

      yield* humanApprove(workflow, { runId: run.id, taskId: item.taskId })
      const itemAfter = yield* workflow.getItem(item.taskId)
      expect(itemAfter?.humanApproval).toBe("approved")
      expect(itemAfter?.humanApprovedBy).toBe(HUMAN)
      expect((yield* workflow.getRun(run.id))?.stage).toBe("completed")
      expect((yield* workflow.humanQueue()).length).toBe(0)

      const duplicate = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: item.taskId,
          actorId: HUMAN,
          decision: "rejected",
          evidence: ["human://duplicate"],
          reason: "Duplicate decision",
        }),
      )
      expect(duplicate).toContain("cannot accept a human decision")

      const deniedAudits = workflowAudits(yield* audit.list()).filter(
        (entry) =>
          entry.action === "workflow.human_decision" && entry.effect === "deny" && entry.metadata?.runId === run.id,
      )
      // premature decision + 4 unauthorized actors + invalid decision + missing evidence + missing rejection reason + duplicate
      expect(deniedAudits.length).toBe(9)
      expect(deniedAudits.every((entry) => entry.reason !== null && entry.reason.length > 0)).toBe(true)
      const allowAudit = workflowAudits(yield* audit.list()).find(
        (entry) =>
          entry.action === "workflow.human_decision" && entry.effect === "allow" && entry.metadata?.runId === run.id,
      )
      expect(allowAudit?.metadata).toMatchObject({
        runId: run.id,
        taskId: item.taskId,
        decision: "approved",
        supervisorId: HUMAN,
        role: "engineer",
        evidence: [`human://${item.taskId}/approved`],
      })
    }),
  )

  it.effect("human rejection is terminal, removes the run from the queue and blocks further actions", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const { project, run } = yield* setupRun(workflow, {
        requirement: "Harden tenant authentication security and update docs and README",
        actors: { docs: AGENTS.docs, security: AGENTS.security },
      })
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const [engineerItem, docsItem, securityItem] = planned.items as [Workflow.Item, Workflow.Item, Workflow.Item]
      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: engineerItem.taskId,
        assigneeId: engineerItem.assigneeId,
        testName: "engineer-check",
      })
      yield* humanApprove(workflow, { runId: run.id, taskId: engineerItem.taskId })
      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: docsItem.taskId,
        assigneeId: docsItem.assigneeId,
        testName: "docs-check",
      })

      const queueBefore = yield* workflow.humanQueue()
      expect(queueBefore.map((entry) => entry.taskId)).toEqual([docsItem.taskId])
      expect(queueBefore[0]).toMatchObject({
        runId: run.id,
        projectId: project.id,
        supervisorId: HUMAN,
        title: docsItem.title,
        role: "docs",
        assigneeId: AGENTS.docs,
        reviewerId: AGENTS.reviewer,
        revisionCount: 0,
      })

      yield* workflow.humanDecision({
        runId: run.id,
        taskId: docsItem.taskId,
        actorId: HUMAN,
        decision: "rejected",
        evidence: ["human://docs/rejected"],
        reason: "Documentation does not cover the required operator flow",
      })
      const rejectedItem = yield* workflow.getItem(docsItem.taskId)
      expect(rejectedItem?.humanApproval).toBe("rejected")
      expect(rejectedItem?.humanApprovalReason).toBe("Documentation does not cover the required operator flow")
      expect((yield* workflow.getRun(run.id))?.stage).toBe("rejected")
      expect(yield* workflow.humanQueue()).toEqual([])

      const progress = yield* workflow.progress(run.id)
      expect(progress?.run.stage).toBe("rejected")
      expect(progress?.items.map((item) => item.phase)).toEqual(["human_approved", "human_rejected", "planned"])
      expect(progress?.pendingHumanApprovals).toEqual([])
      expect(progress?.percent).toBe(Math.round((100 + 100 + 0) / 3))

      const furtherImplement = yield* failureMessage(
        workflow.implement({
          runId: run.id,
          taskId: securityItem.taskId,
          actorId: securityItem.assigneeId,
          result: "late security work",
        }),
      )
      expect(furtherImplement).toContain("rejected")
      const furtherHuman = yield* failureMessage(
        workflow.humanDecision({
          runId: run.id,
          taskId: securityItem.taskId,
          actorId: HUMAN,
          decision: "approved",
          evidence: ["human://late"],
          reason: "Late",
        }),
      )
      expect(furtherHuman).toContain("rejected")
      const furtherPlan = yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.architect }))
      expect(furtherPlan).toContain("already rejected")

      const denied = workflowAudits(yield* audit.list()).filter(
        (entry) => entry.effect === "deny" && entry.metadata?.runId === run.id,
      )
      expect(denied.length).toBeGreaterThanOrEqual(2)
    }),
  )

  it.effect("concurrent human decisions on the same item admit exactly one outcome", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const { run } = yield* setupRun(workflow)
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!
      yield* deliverToHuman(workflow, {
        runId: run.id,
        taskId: item.taskId,
        assigneeId: item.assigneeId,
        testName: "concurrent-check",
      })
      expect((yield* workflow.humanQueue()).length).toBe(1)

      const exits = yield* Effect.all(
        [
          Effect.exit(
            workflow.humanDecision({
              runId: run.id,
              taskId: item.taskId,
              actorId: HUMAN,
              decision: "approved",
              evidence: ["human://concurrent/approved"],
              reason: "Concurrent approval",
            }),
          ),
          Effect.exit(
            workflow.humanDecision({
              runId: run.id,
              taskId: item.taskId,
              actorId: HUMAN,
              decision: "rejected",
              evidence: ["human://concurrent/rejected"],
              reason: "Concurrent rejection",
            }),
          ),
        ],
        { concurrency: 2 },
      )
      const successes = exits.filter((exit) => Exit.isSuccess(exit))
      const failures = exits.filter((exit) => Exit.isFailure(exit))
      expect(successes.length).toBe(1)
      expect(failures.length).toBe(1)

      const itemAfter = yield* workflow.getItem(item.taskId)
      const runAfter = yield* workflow.getRun(run.id)
      const decision = itemAfter?.humanApproval
      if (decision === "approved") {
        expect(runAfter?.stage).toBe("completed")
        expect(itemAfter?.humanApprovalEvidence).toEqual(["human://concurrent/approved"])
      } else if (decision === "rejected") {
        expect(runAfter?.stage).toBe("rejected")
        expect(itemAfter?.humanApprovalEvidence).toEqual(["human://concurrent/rejected"])
      } else {
        throw new Error(`expected one concurrent human decision to persist, received ${String(decision)}`)
      }
      expect(yield* workflow.humanQueue()).toEqual([])

      const humanAudits = workflowAudits(yield* audit.list()).filter(
        (entry) => entry.action === "workflow.human_decision" && entry.metadata?.runId === run.id,
      )
      expect(humanAudits.filter((entry) => entry.effect === "allow").length).toBe(1)
      expect(humanAudits.filter((entry) => entry.effect === "deny").length).toBe(1)
    }),
  )
})

// ---------------------------------------------------------------------------
// Isolation, progress and observability
// ---------------------------------------------------------------------------

describe("Phase25 workflow — isolation, progress and audit", () => {
  it.effect("a work item cannot be actioned through a different run", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const first = yield* setupRun(workflow, { name: "Run A project" })
      const second = yield* setupRun(workflow, { name: "Run B project" })
      const firstPlan = yield* workflow.plan({ runId: first.run.id, actorId: AGENTS.architect })
      const secondPlan = yield* workflow.plan({ runId: second.run.id, actorId: AGENTS.architect })
      const taskA = firstPlan.items[0]!.taskId
      const taskB = secondPlan.items[0]!.taskId

      const crossImplement = yield* failureMessage(
        workflow.implement({
          runId: second.run.id,
          taskId: taskA,
          actorId: AGENTS.engineer,
          result: "cross-run write",
        }),
      )
      expect(crossImplement).toContain(`not part of workflow run ${second.run.id}`)

      const crossHuman = yield* failureMessage(
        workflow.humanDecision({
          runId: second.run.id,
          taskId: taskA,
          actorId: HUMAN,
          decision: "approved",
          evidence: ["human://cross-run"],
          reason: "Cross run",
        }),
      )
      expect(crossHuman).toContain(`not part of workflow run ${second.run.id}`)

      yield* workflow.implement({
        runId: first.run.id,
        taskId: taskA,
        actorId: AGENTS.engineer,
        result: "Correct run implementation",
      })
      yield* workflow.recordTests({
        runId: first.run.id,
        taskId: taskA,
        actorId: AGENTS.engineer,
        tests: [{ name: "run-a-test", status: "passed", evidenceRef: "test-results://run-a" }],
      })
      const missing = yield* failureMessage(
        workflow.implement({
          runId: first.run.id,
          taskId: "missing-task",
          actorId: AGENTS.engineer,
          result: "nope",
        }),
      )
      expect(missing).toContain("not part of workflow run")

      expect((yield* workflow.listItems(first.run.id)).map((item) => item.taskId)).toEqual([taskA])
      expect((yield* workflow.listItems(second.run.id)).map((item) => item.taskId)).toEqual([taskB])
      expect(yield* workflow.listTests(taskB)).toEqual([])
      expect((yield* workflow.progress(second.run.id))?.items[0]?.phase).toBe("planned")
      expect((yield* workflow.progress(first.run.id))?.items[0]?.phase).toBe("tested")

      const denied = workflowAudits(yield* audit.list()).filter(
        (entry) => entry.effect === "deny" && entry.metadata?.runId === second.run.id,
      )
      expect(denied.length).toBe(2)
      expect(denied.every((entry) => entry.action.startsWith("workflow."))).toBe(true)
    }),
  )

  it.effect("progress projection exposes phases, percentages, tests, queue and next actions over time", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const { run } = yield* setupRun(workflow)
      const snapshots: Array<{ readonly stage: string; readonly phase?: string; readonly percent: number }> = []
      const record = () =>
        Effect.gen(function* () {
          const progress = yield* workflow.progress(run.id)
          expect(progress).toBeDefined()
          expect(progress!.elapsedMs).toBeGreaterThanOrEqual(0)
          snapshots.push({
            stage: progress!.run.stage,
            ...(progress!.items[0] ? { phase: progress!.items[0].phase } : {}),
            percent: progress!.percent,
          })
          return progress!
        })

      yield* record()
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!
      const plannedProgress = yield* record()
      expect(plannedProgress.items[0]?.nextAction).toBe(`${AGENTS.engineer} must implement work item ${item.taskId}`)
      yield* workflow.implement({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer, result: "impl" })
      yield* record()
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [{ name: "projection", status: "passed", evidenceRef: "test-results://projection" }],
      })
      yield* record()
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      const reviewProgress = yield* record()
      expect(reviewProgress.items[0]?.nextAction).toBe(
        `${AGENTS.reviewer} must review evidence independently for work item ${item.taskId}`,
      )
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "revision_required",
        reason: "Needs a second test",
      })
      const revisionProgress = yield* record()
      expect(revisionProgress.items[0]?.nextAction).toBe(
        `${AGENTS.engineer} must rework work item ${item.taskId} and record new passing tests`,
      )
      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "reworked",
      })
      yield* workflow.recordTests({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        tests: [
          { name: "projection", status: "passed", evidenceRef: "test-results://projection-2" },
          { name: "projection-extra", status: "passed", evidenceRef: "test-results://projection-extra" },
        ],
      })
      yield* workflow.requestReview({ runId: run.id, taskId: item.taskId, actorId: AGENTS.engineer })
      yield* record()
      yield* workflow.review({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        decision: "passed",
        reason: "Rework passes",
      })
      const passedProgress = yield* record()
      expect(passedProgress.items[0]?.nextAction).toBe(
        `${AGENTS.reviewer} must approve reviewed work item ${item.taskId}`,
      )
      yield* workflow.approve({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.reviewer,
        evidence: ["review://projection/passed"],
      })
      const awaiting = yield* record()
      expect(awaiting.items[0]?.nextAction).toBe(
        `${HUMAN} must approve or reject work item ${item.taskId} at the human checkpoint`,
      )
      expect(awaiting.pendingHumanApprovals.length).toBe(1)
      yield* humanApprove(workflow, { runId: run.id, taskId: item.taskId })
      const finished = yield* record()
      expect(finished.nextActions).toEqual([])
      expect(finished.pendingHumanApprovals).toEqual([])
      expect(finished.items[0]?.nextAction).toBeUndefined()

      expect(snapshots).toEqual([
        { stage: "planning", percent: 0 },
        { stage: "active", phase: "planned", percent: 0 },
        { stage: "active", phase: "implemented", percent: 20 },
        { stage: "active", phase: "tested", percent: 35 },
        { stage: "active", phase: "in_review", percent: 50 },
        { stage: "active", phase: "revision_required", percent: 30 },
        { stage: "active", phase: "in_review", percent: 50 },
        { stage: "active", phase: "review_passed", percent: 65 },
        { stage: "active", phase: "awaiting_human", percent: 85 },
        { stage: "completed", phase: "human_approved", percent: 100 },
      ])
    }),
  )

  it.effect("audit entries retain actor, role, target, effect, reason and metadata for allow and deny", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const { project, run } = yield* setupRun(workflow)
      yield* failureMessage(workflow.plan({ runId: run.id, actorId: AGENTS.engineer }))
      const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
      const item = planned.items[0]!
      yield* workflow.implement({
        runId: run.id,
        taskId: item.taskId,
        actorId: AGENTS.engineer,
        result: "Implementation for audit",
      })

      const entries = yield* audit.list({ action: "workflow.plan", effect: "deny" })
      expect(entries.length).toBe(1)
      expect(entries[0]).toMatchObject({
        actorID: AGENTS.engineer,
        actorRole: "engineer",
        action: "workflow.plan",
        target: run.id,
        effect: "deny",
      })
      expect(entries[0]?.reason).toContain("not the assigned architect")
      expect(entries[0]?.metadata).toMatchObject({ runId: run.id, architectId: AGENTS.architect })

      const projectRows = yield* audit.list({ action: "workflow.project_created", effect: "allow" })
      const projectRow = projectRows.find((entry) => entry.target === project.id)
      expect(projectRow).toMatchObject({ actorID: HUMAN, actorRole: null, effect: "allow" })
      expect(projectRow?.metadata).toMatchObject({ projectId: project.id, name: "Phase 25 project" })

      const implementRows = yield* audit.list({ action: "workflow.implement", effect: "allow" })
      const implementRow = implementRows.find((entry) => entry.target === item.taskId)
      expect(implementRow).toMatchObject({
        actorID: AGENTS.engineer,
        actorRole: "engineer",
        target: item.taskId,
        effect: "allow",
      })
      expect(implementRow?.metadata).toMatchObject({
        runId: run.id,
        role: "engineer",
        fromState: "planned",
        toState: "implemented",
      })
    }),
  )
})

// ---------------------------------------------------------------------------
// Restart persistence
// ---------------------------------------------------------------------------

describe("Phase25 workflow — restart persistence", () => {
  fileIt.effect("workflow state, tests, human queue and audit survive a service restart", () =>
    Effect.gen(function* () {
      const root = (yield* tmpdirScoped()).path
      const file = path.join(root, "phase25-workflow.sqlite")
      const databaseLayer = Database.layer({ path: file }).pipe(
        Layer.provide(Global.layerWith({ data: path.join(root, "data"), config: path.join(root, "config") })),
      )

      const ids = yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(fileGraph(database))
          const workflow = Context.get(context, Workflow.Service)
          const project = yield* workflow.createProject({
            name: "Restart project",
            description: "Persisted across restart",
            createdBy: HUMAN,
          })
          const run = yield* workflow.startRun({
            projectId: project.id,
            title: "Persistent workflow",
            requirement: "Add authentication security checks with docs and README",
            createdBy: HUMAN,
            supervisorId: HUMAN,
            actors: { ...baseActors, docs: AGENTS.docs, security: AGENTS.security },
          })
          const planned = yield* workflow.plan({ runId: run.id, actorId: AGENTS.architect })
          const [engineerItem, docsItem, securityItem] = planned.items as [Workflow.Item, Workflow.Item, Workflow.Item]
          yield* workflow.implement({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
            result: "Implemented persistent auth (attempt 1)",
          })
          yield* workflow.recordTests({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
            tests: [{ name: "persisted-test", status: "passed", evidenceRef: "test-results://persisted" }],
          })
          yield* workflow.requestReview({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
          })
          yield* workflow.review({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: AGENTS.reviewer,
            decision: "revision_required",
            reason: "Needs persisted rework",
          })
          yield* workflow.implement({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
            result: "Reworked persistent auth",
          })
          yield* workflow.recordTests({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
            tests: [{ name: "persisted-rework-test", status: "passed", evidenceRef: "test-results://persisted-2" }],
          })
          yield* workflow.requestReview({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: engineerItem.assigneeId,
          })
          yield* workflow.review({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: AGENTS.reviewer,
            decision: "passed",
            reason: "Rework passed before restart",
          })
          yield* workflow.approve({
            runId: run.id,
            taskId: engineerItem.taskId,
            actorId: AGENTS.reviewer,
            evidence: ["review://persisted/passed"],
          })
          yield* workflow.implement({
            runId: run.id,
            taskId: docsItem.taskId,
            actorId: docsItem.assigneeId,
            result: "Docs in progress before restart",
          })
          return {
            projectId: project.id,
            runId: run.id,
            engineerTaskId: engineerItem.taskId,
            docsTaskId: docsItem.taskId,
            securityTaskId: securityItem.taskId,
          }
        }),
      )

      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(fileGraph(database))
          const workflow = Context.get(context, Workflow.Service)
          const audit = Context.get(context, Audit.Service)
          const delegation = Context.get(context, Delegation.Service)
          const qc = Context.get(context, QC.Service)

          const project = yield* workflow.getProject(ids.projectId)
          expect(project?.name).toBe("Restart project")
          const run = yield* workflow.getRun(ids.runId)
          expect(run?.stage).toBe("active")
          expect(run?.actors).toMatchObject({ docs: AGENTS.docs, security: AGENTS.security })

          const progress = yield* workflow.progress(ids.runId)
          expect(progress?.items.map((entry) => entry.phase)).toEqual(["awaiting_human", "implemented", "planned"])
          expect(progress?.items[0]?.revisionCount).toBe(1)
          expect(progress?.items[0]?.currentAttempt).toBe(2)
          expect(progress?.items[0]?.tests).toMatchObject({ attempt: 2, total: 1, passed: 1, failed: 0 })
          expect(progress?.pendingHumanApprovals.map((entry) => entry.taskId)).toEqual([ids.engineerTaskId])

          const queue = yield* workflow.humanQueue()
          expect(queue.map((entry) => entry.taskId)).toEqual([ids.engineerTaskId])
          expect((yield* workflow.listTests(ids.engineerTaskId)).map((entry) => entry.name)).toEqual([
            "persisted-test",
            "persisted-rework-test",
          ])
          expect((yield* delegation.getTask(ids.engineerTaskId))?.state).toBe("approved")
          expect((yield* qc.getVerification(ids.engineerTaskId))?.status).toBe("passed")
          expect((yield* delegation.getTask(ids.docsTaskId))?.state).toBe("implemented")
          expect((yield* workflow.getItem(ids.securityTaskId))?.humanApproval).toBe("pending")

          const persistedAudit = workflowAudits(yield* audit.list())
          expect(persistedAudit.some((entry) => entry.action === "workflow.plan")).toBe(true)
          expect(
            persistedAudit.some((entry) => entry.action === "workflow.review" && entry.metadata?.runId === ids.runId),
          ).toBe(true)

          // The recovered run continues to human approval and completion.
          yield* humanApprove(workflow, { runId: ids.runId, taskId: ids.engineerTaskId })
          yield* workflow.recordTests({
            runId: ids.runId,
            taskId: ids.docsTaskId,
            actorId: AGENTS.docs,
            tests: [{ name: "docs-check", status: "passed", evidenceRef: "test-results://docs" }],
          })
          yield* workflow.requestReview({
            runId: ids.runId,
            taskId: ids.docsTaskId,
            actorId: AGENTS.docs,
          })
          yield* workflow.review({
            runId: ids.runId,
            taskId: ids.docsTaskId,
            actorId: AGENTS.reviewer,
            decision: "passed",
            reason: "Docs reviewed after restart",
          })
          yield* workflow.approve({
            runId: ids.runId,
            taskId: ids.docsTaskId,
            actorId: AGENTS.reviewer,
            evidence: ["review://docs/passed"],
          })
          yield* humanApprove(workflow, { runId: ids.runId, taskId: ids.docsTaskId })
          yield* deliverToHuman(workflow, {
            runId: ids.runId,
            taskId: ids.securityTaskId,
            assigneeId: AGENTS.security,
            testName: "security-check",
          })
          yield* humanApprove(workflow, { runId: ids.runId, taskId: ids.securityTaskId })
          const done = yield* workflow.progress(ids.runId)
          expect(done?.run.stage).toBe("completed")
          expect(done?.percent).toBe(100)
          expect((yield* workflow.humanQueue()).length).toBe(0)
        }),
      )
    }),
  )
})

// ---------------------------------------------------------------------------
// Internal simulated pilot
// ---------------------------------------------------------------------------

describe("Phase25 workflow — internal simulated pilot", () => {
  it.effect("runs every deterministic scenario and labels results as internal simulation", () =>
    Effect.gen(function* () {
      const workflow = yield* Workflow.Service
      const audit = yield* Audit.Service
      const report = yield* runPilot({ workflow, audit })

      expect(report.kind).toBe("internal-simulated-pilot")
      expect(report.disclaimer).toBe(PILOT_DISCLAIMER)
      expect(report.disclaimer).toContain("Internal simulated engineering pilot")
      expect(report.disclaimer).toContain("Not real user results")
      expect(report.total).toBe(6)
      expect(report.passed).toBe(6)
      expect(report.failed).toBe(0)
      expect(report.passed + report.failed).toBe(report.total)
      expect(report.durationMs).toBeGreaterThanOrEqual(0)
      expect(report.generatedAt.length).toBeGreaterThan(0)
      expect(report.performance.totalDurationMs).toBeGreaterThanOrEqual(0)
      expect(report.performance.steps.length).toBeGreaterThan(0)

      expect(report.scenarios.map((scenario) => scenario.name)).toEqual([
        "happy-path-single-role",
        "rework-loop",
        "multi-role-docs-security",
        "human-rejection-terminal",
        "authorization-denials-and-recovery",
        "decomposition-role-gap-denied",
      ])
      for (const scenario of report.scenarios) {
        expect(scenario.status).toBe("passed")
        expect(scenario.durationMs).toBeGreaterThanOrEqual(0)
        expect(scenario.metrics.length).toBeGreaterThan(0)
        expect(scenario.metrics.every((metric) => metric.calls > 0 && metric.totalMs >= 0 && metric.maxMs >= 0)).toBe(
          true,
        )
      }

      const happy = report.scenarios.find((scenario) => scenario.name === "happy-path-single-role")
      expect(happy?.details).toMatchObject({ stage: "completed", percent: 100, items: 1, phase: "human_approved" })
      const rework = report.scenarios.find((scenario) => scenario.name === "rework-loop")
      expect(rework?.details).toMatchObject({ stage: "completed", revisions: 1, currentTests: 2, testHistory: 3 })
      const multi = report.scenarios.find((scenario) => scenario.name === "multi-role-docs-security")
      expect(multi?.details).toMatchObject({ stage: "completed", items: 3, roles: ["engineer", "docs", "security"] })
      const rejection = report.scenarios.find((scenario) => scenario.name === "human-rejection-terminal")
      expect(rejection?.details).toMatchObject({ stage: "rejected", phase: "human_rejected", retryDenied: true })
      const recovery = report.scenarios.find((scenario) => scenario.name === "authorization-denials-and-recovery")
      expect(recovery?.details).toMatchObject({
        stage: "completed",
        wrongPlanDenied: true,
        prematureHumanDenied: true,
      })
      expect(recovery?.details.auditDeny).toBeGreaterThanOrEqual(2)
      const gap = report.scenarios.find((scenario) => scenario.name === "decomposition-role-gap-denied")
      expect(gap?.details).toMatchObject({ stage: "planning", items: 0, planDenied: true })

      const formatted = formatPilotReport(report)
      expect(formatted).toContain("WARNING:")
      expect(formatted).toContain("not an external pilot")
      expect(formatted).toContain("Not real user results")
      expect(formatted).toContain("Result: 6/6 passed, 0 failed")
      for (const scenario of report.scenarios) expect(formatted).toContain(scenario.name)

      // Pilot runs are durable and leave no pending human checkpoints behind.
      expect((yield* workflow.listProjects()).length).toBe(6)
      expect((yield* workflow.listRuns()).length).toBe(6)
      expect(yield* workflow.humanQueue()).toEqual([])
      const auditEntries = workflowAudits(yield* audit.list())
      expect(auditEntries.some((entry) => entry.action === "workflow.human_decision" && entry.effect === "deny")).toBe(
        true,
      )
    }),
  )
})
