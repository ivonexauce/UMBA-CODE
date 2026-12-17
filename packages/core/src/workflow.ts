export * as Workflow from "./workflow.js"

import { randomUUID } from "node:crypto"
import { Context, Effect, Layer, Option } from "effect"
import { and, asc, eq, isNull } from "drizzle-orm"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { AgentRole } from "./agent-role.js"
import { Agent } from "./agent.js"
import { Audit } from "./audit.js"
import { AuditTable } from "./audit/sql.js"
import { Database } from "./database/database.js"
import { Delegation } from "./delegation.js"
import { QC } from "./qc.js"
import type { QcDecision } from "./qc/sql.js"
export type { QcDecision } from "./qc/sql.js"
import {
  WorkflowItemTable,
  WorkflowProjectTable,
  WorkflowRunTable,
  WorkflowTestTable,
  type HumanApproval,
  type TestStatus,
  type WorkflowStage,
} from "./workflow/sql.js"

/** Roles a workflow run may assign. Each maps to the matching AgentRole identity. */
export type ActorRoleKey = "architect" | "engineer" | "reviewer" | "docs" | "security"

export type RunActors = {
  readonly architect: string
  readonly engineer: string
  readonly reviewer: string
  readonly docs?: string
  readonly security?: string
}

export const REQUIRED_ACTOR_ROLES: readonly ActorRoleKey[] = ["architect", "engineer", "reviewer"]

export interface Project {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly createdBy: string
  readonly createdAt: number
  readonly updatedAt: number
}

export interface Run {
  readonly id: string
  readonly projectId: string
  readonly title: string
  readonly requirement: string
  readonly createdBy: string
  readonly supervisorId: string
  readonly actors: RunActors
  readonly stage: WorkflowStage
  readonly maxRevisions: number
  readonly createdAt: number
  readonly updatedAt: number
  readonly completedAt?: number
}

export interface Item {
  readonly id: string
  readonly runId: string
  readonly taskId: string
  readonly title: string
  readonly description: string
  readonly role: AgentRole.Role
  readonly assigneeId: string
  readonly requiredCapabilities: readonly AgentRole.Capability[]
  readonly position: number
  readonly revisionCount: number
  readonly testBatch: number
  readonly humanApproval: HumanApproval
  readonly humanApprovedBy?: string
  readonly humanApprovalReason?: string
  readonly humanApprovalEvidence?: readonly string[]
  readonly humanDecidedAt?: number
  readonly createdAt: number
  readonly updatedAt: number
}

export interface TestResultInput {
  readonly name: string
  readonly status: TestStatus
  readonly evidenceRef: string
}

export interface TestRecord extends TestResultInput {
  readonly id: string
  readonly taskId: string
  readonly attempt: number
  readonly batch: number
  readonly actorId: string
  readonly createdAt: number
}

export type ItemPhase =
  | "planned"
  | "implemented"
  | "tested"
  | "in_review"
  | "review_passed"
  | "revision_required"
  | "awaiting_human"
  | "human_approved"
  | "human_rejected"
  | "rejected"
  | "cancelled"
  | "failed"
  | "deployed"

export interface PlannedItem {
  readonly key: string
  readonly title: string
  readonly description: string
  readonly role: AgentRole.Role
  readonly requiredCapabilities: readonly AgentRole.Capability[]
  readonly requiresTests: boolean
}

export interface RequirementAnalysis {
  readonly intelligence: "deterministic-rule-based-v1"
  readonly summary: string
  readonly items: readonly PlannedItem[]
}

export interface Plan {
  readonly runId: string
  readonly analysis: RequirementAnalysis
  readonly items: readonly Item[]
}

export interface ItemProgress {
  readonly id: string
  readonly taskId: string
  readonly title: string
  readonly description: string
  readonly role: AgentRole.Role
  readonly assigneeId: string
  readonly requiredCapabilities: readonly AgentRole.Capability[]
  readonly phase: ItemPhase
  readonly delegationState?: AgentRole.DelegationState
  readonly qcStatus?: string
  readonly revisionCount: number
  readonly revisionLimitReached: boolean
  readonly currentAttempt: number
  readonly testBatch: number
  readonly tests: {
    readonly attempt: number
    readonly batch: number
    readonly total: number
    readonly passed: number
    readonly failed: number
    readonly records: readonly TestRecord[]
  }
  readonly humanApproval: HumanApproval
  readonly humanApprovedBy?: string
  readonly humanApprovalReason?: string
  readonly nextAction?: string
}

export interface PendingHumanApproval {
  readonly runId: string
  readonly projectId: string
  readonly supervisorId: string
  readonly taskId: string
  readonly title: string
  readonly role: AgentRole.Role
  readonly assigneeId: string
  readonly reviewerId: string
  readonly revisionCount: number
}

export interface RunProgress {
  readonly run: Run
  readonly percent: number
  /** Progress percentage reflects workflow progression, not acceptance success. */
  readonly elapsedMs: number
  readonly items: readonly ItemProgress[]
  readonly pendingHumanApprovals: readonly PendingHumanApproval[]
  readonly nextActions: readonly string[]
}

export interface Interface {
  readonly createProject: (input: {
    readonly name: string
    readonly description?: string
    readonly createdBy: string
  }) => Effect.Effect<Project, Error>
  readonly getProject: (projectId: string) => Effect.Effect<Project | undefined>
  readonly listProjects: () => Effect.Effect<Project[]>
  readonly startRun: (input: {
    readonly projectId: string
    readonly title: string
    readonly requirement: string
    readonly createdBy: string
    readonly supervisorId: string
    readonly actors: Partial<Record<ActorRoleKey, string>>
    readonly maxRevisions?: number
  }) => Effect.Effect<Run, Error>
  readonly getRun: (runId: string) => Effect.Effect<Run | undefined>
  readonly listRuns: (projectId?: string) => Effect.Effect<Run[]>
  readonly plan: (input: { readonly runId: string; readonly actorId: string }) => Effect.Effect<Plan, Error>
  readonly implement: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly result: string
  }) => Effect.Effect<void, Error>
  readonly recordTests: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly tests: readonly TestResultInput[]
  }) => Effect.Effect<void, Error>
  readonly requestReview: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly evidenceRefs?: readonly string[]
  }) => Effect.Effect<void, Error>
  readonly review: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly decision: QcDecision
    readonly reason?: string | null
  }) => Effect.Effect<void, Error>
  readonly approve: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly evidence: readonly string[]
    readonly reason?: string | null
  }) => Effect.Effect<void, Error>
  readonly humanDecision: (input: {
    readonly runId: string
    readonly taskId: string
    readonly actorId: string
    readonly decision: "approved" | "rejected"
    readonly evidence: readonly string[]
    readonly reason?: string | null
  }) => Effect.Effect<void, Error>
  readonly getItem: (taskId: string) => Effect.Effect<Item | undefined>
  readonly listItems: (runId: string) => Effect.Effect<Item[]>
  readonly listTests: (taskId: string) => Effect.Effect<TestRecord[]>
  readonly progress: (runId: string) => Effect.Effect<RunProgress | undefined>
  readonly humanQueue: () => Effect.Effect<PendingHumanApproval[]>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Workflow") {}

/**
 * Deterministic architect/intelligence analysis for the controlled pilot. It classifies the requirement into role
 * work items and required capabilities. It is intentionally rule-based and reproducible; an LLM-backed planner can
 * be integrated behind the same Workflow interface in a later phase without changing the state machine.
 */
export const analyzeRequirement = (input: {
  readonly title: string
  readonly requirement: string
}): RequirementAnalysis => {
  const title = input.title.trim()
  const requirement = input.requirement.trim()
  const items: PlannedItem[] = [
    {
      key: "implementation",
      title: `Implement: ${title}`,
      description: requirement,
      role: "engineer",
      requiredCapabilities: ["filesystem:read", "filesystem:write", "terminal:execute"],
      requiresTests: true,
    },
  ]
  if (/\b(docs?|documentation|readme|guides?)\b/i.test(requirement)) {
    items.push({
      key: "documentation",
      title: `Document: ${title}`,
      description: `Update documentation, README, and operator guidance for: ${requirement}`,
      role: "docs",
      requiredCapabilities: ["filesystem:read", "filesystem:write"],
      requiresTests: true,
    })
  }
  if (
    /\b(security|auth(?:entication|orization)?|secrets?|credentials?|permissions?|tenants?|encrypt(?:ion)?|vulnerabilit(?:y|ies)|audit)\b/i.test(
      requirement,
    )
  ) {
    items.push({
      key: "security",
      title: `Security review: ${title}`,
      description: `Independently audit security impact, secrets, authorization, and evidence for: ${requirement}`,
      role: "security",
      requiredCapabilities: ["filesystem:read", "network:access"],
      requiresTests: true,
    })
  }
  return {
    intelligence: "deterministic-rule-based-v1",
    summary: `${items.length} work item(s): ${items.map((item) => item.role).join(", ")}.`,
    items,
  }
}

export const PHASE_SCORE: Readonly<Record<ItemPhase, number>> = {
  planned: 0,
  implemented: 20,
  tested: 35,
  in_review: 50,
  revision_required: 30,
  review_passed: 65,
  awaiting_human: 85,
  human_approved: 100,
  human_rejected: 100,
  rejected: 100,
  cancelled: 100,
  failed: 100,
  deployed: 100,
}

export const phaseFrom = (input: {
  readonly humanApproval: HumanApproval
  readonly delegationState?: AgentRole.DelegationState
  readonly qcStatus?: string
  readonly hasPassingTests: boolean
}): ItemPhase => {
  if (input.humanApproval === "rejected") return "human_rejected"
  if (input.humanApproval === "approved") return "human_approved"
  switch (input.delegationState) {
    case undefined:
    case "planned":
      return "planned"
    case "implemented":
      return input.hasPassingTests ? "tested" : "implemented"
    case "reviewed":
      if (input.qcStatus === "passed") return "review_passed"
      if (input.qcStatus === "failed" || input.qcStatus === "revision_required") return "revision_required"
      return "in_review"
    case "revision_required":
      return "revision_required"
    case "approved":
      return "awaiting_human"
    case "rejected":
    case "cancelled":
    case "failed":
    case "deployed":
      return input.delegationState
  }
}

type ProjectRow = typeof WorkflowProjectTable.$inferSelect
type RunRow = typeof WorkflowRunTable.$inferSelect
type ItemRow = typeof WorkflowItemTable.$inferSelect
type TestRow = typeof WorkflowTestTable.$inferSelect

const toProject = (row: ProjectRow): Project => ({
  id: row.id,
  name: row.name,
  description: row.description,
  createdBy: row.created_by,
  createdAt: row.time_created,
  updatedAt: row.time_updated,
})

const toRun = (row: RunRow): Run => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  requirement: row.requirement,
  createdBy: row.created_by,
  supervisorId: row.supervisor_id,
  actors: row.actors as RunActors,
  stage: row.stage,
  maxRevisions: row.max_revisions,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  ...(row.completed_at !== null ? { completedAt: row.completed_at } : {}),
})

const toItem = (row: ItemRow): Item => ({
  id: row.id,
  runId: row.run_id,
  taskId: row.task_id,
  title: row.title,
  description: row.description,
  role: row.role,
  assigneeId: row.assignee_id,
  requiredCapabilities: row.required_capabilities,
  position: row.position,
  revisionCount: row.revision_count,
  testBatch: row.test_batch,
  humanApproval: row.human_approval,
  ...(row.human_approved_by !== null ? { humanApprovedBy: row.human_approved_by } : {}),
  ...(row.human_approval_reason !== null ? { humanApprovalReason: row.human_approval_reason } : {}),
  ...(row.human_approval_evidence !== null ? { humanApprovalEvidence: row.human_approval_evidence } : {}),
  ...(row.human_decided_at !== null ? { humanDecidedAt: row.human_decided_at } : {}),
  createdAt: row.time_created,
  updatedAt: row.time_updated,
})

const toTest = (row: TestRow): TestRecord => ({
  id: row.id,
  taskId: row.task_id,
  attempt: row.attempt,
  batch: row.batch,
  name: row.name,
  status: row.status,
  evidenceRef: row.evidence_ref,
  actorId: row.actor_id,
  createdAt: row.time_created,
})

/** Raised inside a workflow transaction when a compare-and-set update matches no row. */
class WorkflowConflict extends Error {
  readonly _tag = "WorkflowConflict"
}

/** Marker for errors already durably audited by a workflow deny helper. */
class WorkflowDenied extends Error {
  readonly _tag = "WorkflowDenied"
}

const actorId = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const validateTestInputs = (
  tests: readonly TestResultInput[],
):
  | { readonly ok: true; readonly tests: readonly TestResultInput[] }
  | { readonly ok: false; readonly reason: string } => {
  if (!Array.isArray(tests) || tests.length === 0)
    return { ok: false, reason: "At least one verification test/check must be recorded" }
  const names = new Set<string>()
  const cleaned: TestResultInput[] = []
  for (const test of tests) {
    const name = typeof test?.name === "string" ? test.name.trim() : ""
    const evidenceRef = typeof test?.evidenceRef === "string" ? test.evidenceRef.trim() : ""
    if (name.length === 0) return { ok: false, reason: "Every recorded test requires a non-empty name" }
    if (evidenceRef.length === 0) return { ok: false, reason: `Test "${name}" requires a non-empty evidence reference` }
    if (test.status !== "passed" && test.status !== "failed")
      return { ok: false, reason: `Test "${name}" has an invalid status` }
    if (names.has(name)) return { ok: false, reason: `Duplicate test name "${name}" in one recording` }
    names.add(name)
    cleaned.push({ name, status: test.status, evidenceRef })
  }
  return { ok: true, tests: cleaned }
}

const validateEvidence = (
  evidence: readonly string[],
): { readonly ok: true; readonly evidence: readonly string[] } | { readonly ok: false; readonly reason: string } => {
  if (!Array.isArray(evidence) || evidence.length === 0)
    return { ok: false, reason: "At least one non-empty evidence reference is required" }
  const cleaned: string[] = []
  for (const entry of evidence) {
    if (typeof entry !== "string" || entry.trim().length === 0)
      return { ok: false, reason: "Evidence references must be non-empty strings" }
    cleaned.push(entry.trim())
  }
  return { ok: true, evidence: cleaned }
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const delegation = yield* Delegation.Service
    const qc = yield* QC.Service
    const agentRole = yield* AgentRole.Service
    const audit = Option.getOrUndefined(yield* Effect.serviceOption(Audit.Service))
    const agents = Option.getOrUndefined(yield* Effect.serviceOption(Agent.Service))

    const resolveActorRole = (id: string): Effect.Effect<AgentRole.Role | undefined> =>
      agents === undefined
        ? Effect.succeed(undefined)
        : agents.get(id as Agent.ID).pipe(Effect.map((info) => info?.role))

    const auditAllow = (
      action: string,
      target: string,
      id: string,
      role: AgentRole.Role | undefined,
      metadata?: Record<string, unknown>,
    ): Effect.Effect<void> =>
      audit === undefined
        ? Effect.void
        : audit
            .add({
              actorID: id,
              actorRole: role ?? null,
              action,
              target,
              effect: "allow",
              reason: null,
              metadata,
            })
            .pipe(Effect.asVoid)

    const auditDeny = (
      action: string,
      target: string,
      id: string,
      role: AgentRole.Role | undefined,
      reason: string,
      metadata?: Record<string, unknown>,
    ): Effect.Effect<void> =>
      audit === undefined
        ? Effect.void
        : audit
            .add({
              actorID: id,
              actorRole: role ?? null,
              action,
              target,
              effect: "deny",
              reason,
              metadata,
            })
            .pipe(Effect.asVoid)

    const deny = (
      action: string,
      target: string,
      id: string,
      role: AgentRole.Role | undefined,
      reason: string,
      metadata?: Record<string, unknown>,
    ): Effect.Effect<never, Error> =>
      Effect.gen(function* () {
        yield* auditDeny(action, target, id, role, reason, metadata)
        return yield* Effect.fail(new WorkflowDenied(reason))
      })

    const requireRun = (runId: string): Effect.Effect<RunRow, Error> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(WorkflowRunTable)
          .where(eq(WorkflowRunTable.id, runId))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* Effect.fail(new Error(`Workflow run ${runId} not found`))
        return row
      })

    const loadActive = (
      input: { readonly runId: string; readonly taskId: string; readonly actorId: string },
      action: string,
    ): Effect.Effect<
      { readonly run: RunRow; readonly item: ItemRow; readonly role: AgentRole.Role | undefined },
      Error
    > =>
      Effect.gen(function* () {
        const role = yield* resolveActorRole(input.actorId)
        const run = yield* db
          .select()
          .from(WorkflowRunTable)
          .where(eq(WorkflowRunTable.id, input.runId))
          .get()
          .pipe(Effect.orDie)
        if (!run)
          return yield* deny(action, input.runId, input.actorId, role, `Workflow run ${input.runId} not found`, {
            runId: input.runId,
            taskId: input.taskId,
          })
        if (run.stage !== "active")
          return yield* deny(
            action,
            input.taskId,
            input.actorId,
            role,
            `Workflow run ${input.runId} is ${run.stage} and cannot accept further actions`,
            { runId: run.id, stage: run.stage },
          )
        const item = yield* db
          .select()
          .from(WorkflowItemTable)
          .where(and(eq(WorkflowItemTable.task_id, input.taskId), eq(WorkflowItemTable.run_id, input.runId)))
          .get()
          .pipe(Effect.orDie)
        if (!item)
          return yield* deny(
            action,
            input.taskId,
            input.actorId,
            role,
            `Task ${input.taskId} is not part of workflow run ${input.runId}`,
            { runId: input.runId, taskId: input.taskId },
          )
        return { run, item, role }
      })

    const currentTests = (item: ItemRow): Effect.Effect<TestRow[]> =>
      db
        .select()
        .from(WorkflowTestTable)
        .where(
          and(
            eq(WorkflowTestTable.task_id, item.task_id),
            eq(WorkflowTestTable.attempt, item.revision_count + 1),
            eq(WorkflowTestTable.batch, item.test_batch),
          ),
        )
        .orderBy(asc(WorkflowTestTable.position))
        .all()
        .pipe(Effect.orDie)

    const progressOf = (input: { readonly run: RunRow; readonly item: ItemRow }): Effect.Effect<ItemProgress> =>
      Effect.gen(function* () {
        const task = yield* delegation.getTask(input.item.task_id)
        const verification = yield* qc.getVerification(input.item.task_id)
        const tests = yield* currentTests(input.item)
        const attempt = input.item.revision_count + 1
        const passed = tests.filter((test) => test.status === "passed").length
        const failed = tests.filter((test) => test.status === "failed").length
        const hasPassingTests = tests.length > 0 && failed === 0 && passed === tests.length
        const phase = phaseFrom({
          humanApproval: input.item.human_approval,
          delegationState: task?.state,
          qcStatus: verification?.status,
          hasPassingTests,
        })
        const revisionLimitReached = input.item.revision_count >= input.run.max_revisions
        const nextAction = nextActionFor({
          phase,
          run: input.run,
          item: input.item,
          taskId: input.item.task_id,
        })
        return {
          id: input.item.id,
          taskId: input.item.task_id,
          title: input.item.title,
          description: input.item.description,
          role: input.item.role,
          assigneeId: input.item.assignee_id,
          requiredCapabilities: input.item.required_capabilities,
          phase,
          ...(task ? { delegationState: task.state } : {}),
          ...(verification ? { qcStatus: verification.status } : {}),
          revisionCount: input.item.revision_count,
          revisionLimitReached,
          currentAttempt: attempt,
          testBatch: input.item.test_batch,
          tests: {
            attempt,
            batch: input.item.test_batch,
            total: tests.length,
            passed,
            failed,
            records: tests.map(toTest),
          },
          humanApproval: input.item.human_approval,
          ...(input.item.human_approved_by !== null ? { humanApprovedBy: input.item.human_approved_by } : {}),
          ...(input.item.human_approval_reason !== null
            ? { humanApprovalReason: input.item.human_approval_reason }
            : {}),
          ...(nextAction === undefined ? {} : { nextAction }),
        }
      })

    const nextActionFor = (input: {
      readonly phase: ItemPhase
      readonly run: RunRow
      readonly item: ItemRow
      readonly taskId: string
    }): string | undefined => {
      switch (input.phase) {
        case "planned":
          return `${input.item.assignee_id} must implement work item ${input.taskId}`
        case "implemented":
          return `${input.item.assignee_id} must record passing verification tests for work item ${input.taskId}`
        case "tested":
          return `${input.item.assignee_id} must request independent review for work item ${input.taskId}`
        case "in_review":
          return `${input.run.actors.reviewer} must review evidence independently for work item ${input.taskId}`
        case "revision_required":
          return `${input.item.assignee_id} must rework work item ${input.taskId} and record new passing tests`
        case "review_passed":
          return `${input.run.actors.reviewer} must approve reviewed work item ${input.taskId}`
        case "awaiting_human":
          return `${input.run.supervisor_id} must approve or reject work item ${input.taskId} at the human checkpoint`
        default:
          return undefined
      }
    }

    const createProject = (input: {
      readonly name: string
      readonly description?: string
      readonly createdBy: string
    }): Effect.Effect<Project, Error> =>
      Effect.gen(function* () {
        const name = typeof input.name === "string" ? input.name.trim() : ""
        const description = typeof input.description === "string" ? input.description.trim() : ""
        const createdBy = actorId(input.createdBy)
        const role = yield* resolveActorRole(createdBy ?? "")
        if (name.length === 0)
          return yield* deny("workflow.project_created", "-", createdBy ?? "", role, "Project name must not be empty")
        if (!createdBy)
          return yield* deny("workflow.project_created", "-", "", role, "Project requires a creator identity")
        const now = Date.now()
        const id = randomUUID()
        const row: ProjectRow = {
          id,
          name,
          description,
          created_by: createdBy,
          time_created: now,
          time_updated: now,
        }
        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(WorkflowProjectTable).values(row).run().pipe(Effect.orDie)
            if (audit !== undefined)
              yield* tx
                .insert(AuditTable)
                .values({
                  id: Audit.ID.create(),
                  actor_id: createdBy,
                  actor_role: role ?? null,
                  action: "workflow.project_created",
                  target: id,
                  effect: "allow",
                  reason: null,
                  metadata: { projectId: id, name },
                })
                .run()
                .pipe(Effect.orDie)
          }),
        )
        return toProject(row)
      })

    const getProject = (projectId: string): Effect.Effect<Project | undefined> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(WorkflowProjectTable)
          .where(eq(WorkflowProjectTable.id, projectId))
          .get()
          .pipe(Effect.orDie)
        return row ? toProject(row) : undefined
      })

    const listProjects = (): Effect.Effect<Project[]> =>
      Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(WorkflowProjectTable)
          .orderBy(asc(WorkflowProjectTable.time_created))
          .all()
          .pipe(Effect.orDie)
        return rows.map(toProject)
      })

    const startRun = (input: {
      readonly projectId: string
      readonly title: string
      readonly requirement: string
      readonly createdBy: string
      readonly supervisorId: string
      readonly actors: Partial<Record<ActorRoleKey, string>>
      readonly maxRevisions?: number
    }): Effect.Effect<Run, Error> =>
      Effect.gen(function* () {
        const title = typeof input.title === "string" ? input.title.trim() : ""
        const requirement = typeof input.requirement === "string" ? input.requirement.trim() : ""
        const createdBy = actorId(input.createdBy)
        const supervisorId = actorId(input.supervisorId)
        const role = yield* resolveActorRole(createdBy ?? "")
        const metadata = { projectId: input.projectId }
        if (!createdBy)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            "",
            role,
            "Run requires a creator identity",
            metadata,
          )
        if (title.length === 0)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            "Run title must not be empty",
            metadata,
          )
        if (requirement.length === 0)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            "Run requirement must not be empty",
            metadata,
          )
        const project = yield* getProject(input.projectId)
        if (!project)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            `Project ${input.projectId} not found`,
            metadata,
          )
        if (!supervisorId)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            "Run requires a designated human supervisor identity",
            metadata,
          )
        const actors: Partial<Record<ActorRoleKey, string>> = {}
        const seen = new Map<string, ActorRoleKey>()
        for (const key of ["architect", "engineer", "reviewer", "docs", "security"] as const) {
          const raw = input.actors?.[key]
          if (raw === undefined) {
            if (REQUIRED_ACTOR_ROLES.includes(key))
              return yield* deny(
                "workflow.run_started",
                input.projectId,
                createdBy,
                role,
                `Run requires an assigned "${key}" actor`,
                { ...metadata, role: key },
              )
            continue
          }
          const id = actorId(raw)
          if (!id)
            return yield* deny(
              "workflow.run_started",
              input.projectId,
              createdBy,
              role,
              `Actor assigned to "${key}" must be a non-empty identity`,
              metadata,
            )
          const prior = seen.get(id)
          if (prior)
            return yield* deny(
              "workflow.run_started",
              input.projectId,
              createdBy,
              role,
              `Actor ${id} cannot fill both "${prior}" and "${key}" roles`,
              { ...metadata, actorId: id },
            )
          seen.set(id, key)
          const actualRole = yield* resolveActorRole(id)
          if (agents !== undefined && actualRole !== key)
            return yield* deny(
              "workflow.run_started",
              input.projectId,
              createdBy,
              role,
              `Actor ${id} role ${actualRole ?? "unregistered"} does not match required role "${key}"`,
              { ...metadata, actorId: id, requiredRole: key, actualRole: actualRole ?? null },
            )
          actors[key] = id
        }
        if (seen.has(supervisorId))
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            `Supervisor ${supervisorId} cannot be an assigned worker actor; human supervision must be independent`,
            { ...metadata, supervisorId },
          )
        if (agents !== undefined) {
          const supervisorAgent = yield* agents.get(supervisorId as Agent.ID)
          if (supervisorAgent)
            return yield* deny(
              "workflow.run_started",
              input.projectId,
              createdBy,
              role,
              `Supervisor ${supervisorId} is a registered agent; the human checkpoint requires an independent human supervisor`,
              { ...metadata, supervisorId },
            )
        }
        const maxRevisions = input.maxRevisions ?? 2
        if (!Number.isInteger(maxRevisions) || maxRevisions < 0 || maxRevisions > 10)
          return yield* deny(
            "workflow.run_started",
            input.projectId,
            createdBy,
            role,
            "maxRevisions must be an integer between 0 and 10",
            metadata,
          )
        const now = Date.now()
        const id = randomUUID()
        const row: RunRow = {
          id,
          project_id: project.id,
          title,
          requirement,
          created_by: createdBy,
          supervisor_id: supervisorId,
          actors: actors as Record<string, string>,
          stage: "planning",
          max_revisions: maxRevisions,
          planned_at: null,
          created_at: now,
          updated_at: now,
          completed_at: null,
          time_created: now,
          time_updated: now,
        }
        yield* db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(WorkflowRunTable).values(row).run().pipe(Effect.orDie)
            if (audit !== undefined)
              yield* tx
                .insert(AuditTable)
                .values({
                  id: Audit.ID.create(),
                  actor_id: createdBy,
                  actor_role: role ?? null,
                  action: "workflow.run_started",
                  target: id,
                  effect: "allow",
                  reason: null,
                  metadata: {
                    runId: id,
                    projectId: project.id,
                    supervisorId,
                    actors,
                    maxRevisions,
                  },
                })
                .run()
                .pipe(Effect.orDie)
          }),
        )
        return toRun(row)
      })

    const getRun = (runId: string): Effect.Effect<Run | undefined> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(WorkflowRunTable)
          .where(eq(WorkflowRunTable.id, runId))
          .get()
          .pipe(Effect.orDie)
        return row ? toRun(row) : undefined
      })

    const listRuns = (projectId?: string): Effect.Effect<Run[]> =>
      Effect.gen(function* () {
        const base = db.select().from(WorkflowRunTable)
        const filtered = projectId === undefined ? base : base.where(eq(WorkflowRunTable.project_id, projectId))
        const rows = yield* filtered.orderBy(asc(WorkflowRunTable.created_at)).all().pipe(Effect.orDie)
        return rows.map(toRun)
      })

    const plan = (input: { readonly runId: string; readonly actorId: string }): Effect.Effect<Plan, Error> =>
      Effect.gen(function* () {
        const role = yield* resolveActorRole(input.actorId)
        const run = yield* requireRun(input.runId)
        if (input.actorId !== run.actors.architect)
          return yield* deny(
            "workflow.plan",
            run.id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not the assigned architect for run ${run.id}`,
            { runId: run.id, architectId: run.actors.architect },
          )
        if (agents !== undefined && role !== "architect")
          return yield* deny(
            "workflow.plan",
            run.id,
            input.actorId,
            role,
            `Actor ${input.actorId} must hold the architect role to plan run ${run.id}`,
            { runId: run.id },
          )
        if (run.stage !== "planning")
          return yield* deny(
            "workflow.plan",
            run.id,
            input.actorId,
            role,
            `Workflow run ${run.id} is already ${run.stage}`,
            { runId: run.id, stage: run.stage },
          )
        const now = Date.now()
        const claimed = yield* db.transaction((tx) =>
          Effect.gen(function* () {
            const updated = yield* tx
              .update(WorkflowRunTable)
              .set({ planned_at: now, updated_at: now, time_updated: now })
              .where(
                and(
                  eq(WorkflowRunTable.id, run.id),
                  eq(WorkflowRunTable.stage, "planning"),
                  isNull(WorkflowRunTable.planned_at),
                ),
              )
              .returning({ id: WorkflowRunTable.id })
              .get()
              .pipe(Effect.orDie)
            return updated !== undefined
          }),
        )
        if (!claimed)
          return yield* deny(
            "workflow.plan",
            run.id,
            input.actorId,
            role,
            `Workflow run ${run.id} planning is already claimed or completed`,
            { runId: run.id, stage: run.stage },
          )

        const createdTaskIds: string[] = []
        const body = Effect.gen(function* () {
          const analysis = analyzeRequirement({ title: run.title, requirement: run.requirement })
          const actors = run.actors as RunActors
          const prepared: Array<{
            readonly planned: PlannedItem
            readonly assigneeId: string
          }> = []
          for (const planned of analysis.items) {
            const key = planned.role as ActorRoleKey
            const assigneeId = actors[key]
            if (!assigneeId)
              return yield* deny(
                "workflow.plan",
                run.id,
                input.actorId,
                role,
                `Decomposition requires a "${planned.role}" actor, but none is assigned to run ${run.id}`,
                { runId: run.id, role: planned.role, workItem: planned.key },
              )
            const permitted = yield* agentRole.canUseAll(planned.role, planned.requiredCapabilities)
            if (!permitted)
              return yield* deny(
                "workflow.plan",
                run.id,
                input.actorId,
                role,
                `Role "${planned.role}" lacks required capabilities ${planned.requiredCapabilities.join(", ")}`,
                { runId: run.id, role: planned.role, requiredCapabilities: planned.requiredCapabilities },
              )
            prepared.push({ planned, assigneeId })
          }
          for (const entry of prepared) {
            const taskId = yield* delegation.createTask({
              title: entry.planned.title,
              description: entry.planned.description,
              delegatorId: run.actors.architect,
              delegateeId: entry.assigneeId,
              role: entry.planned.role,
            })
            createdTaskIds.push(taskId)
          }
          const items = yield* db.transaction((tx) =>
            Effect.gen(function* () {
              const inserted: ItemRow[] = []
              let index = 0
              for (const entry of prepared) {
                const taskId = createdTaskIds[index]!
                const itemRow: ItemRow = {
                  id: randomUUID(),
                  run_id: run.id,
                  task_id: taskId,
                  title: entry.planned.title,
                  description: entry.planned.description,
                  role: entry.planned.role,
                  assignee_id: entry.assigneeId,
                  required_capabilities: entry.planned.requiredCapabilities,
                  position: index,
                  revision_count: 0,
                  test_batch: 0,
                  human_approval: "pending",
                  human_approved_by: null,
                  human_approval_reason: null,
                  human_approval_evidence: null,
                  human_decided_at: null,
                  time_created: now,
                  time_updated: now,
                }
                yield* tx.insert(WorkflowItemTable).values(itemRow).run().pipe(Effect.orDie)
                inserted.push(itemRow)
                index += 1
              }
              const updated = yield* tx
                .update(WorkflowRunTable)
                .set({ stage: "active", planned_at: now, updated_at: now, time_updated: now })
                .where(and(eq(WorkflowRunTable.id, run.id), eq(WorkflowRunTable.stage, "planning")))
                .returning({ id: WorkflowRunTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new WorkflowConflict(`Workflow run ${run.id} changed concurrently during planning`),
                )
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action: "workflow.plan",
                    target: run.id,
                    effect: "allow",
                    reason: null,
                    metadata: {
                      runId: run.id,
                      intelligence: analysis.intelligence,
                      summary: analysis.summary,
                      items: inserted.map((item) => ({
                        taskId: item.task_id,
                        role: item.role,
                        assigneeId: item.assignee_id,
                        requiredCapabilities: item.required_capabilities,
                      })),
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
              return inserted
            }),
          )
          return { runId: run.id, analysis, items: items.map(toItem) }
        })

        return yield* body.pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              for (const taskId of createdTaskIds) {
                yield* delegation
                  .cancel({
                    taskId,
                    actorId: run.actors.architect,
                    reason: "Workflow planning failed; delegated task cancelled",
                  })
                  .pipe(Effect.ignore)
              }
              yield* db
                .update(WorkflowRunTable)
                .set({ planned_at: null })
                .where(and(eq(WorkflowRunTable.id, run.id), eq(WorkflowRunTable.stage, "planning")))
                .run()
                .pipe(Effect.ignore)
              if (!(error instanceof WorkflowDenied)) {
                yield* auditDeny(
                  "workflow.plan",
                  run.id,
                  input.actorId,
                  role,
                  error instanceof Error ? error.message : String(error),
                  { runId: run.id },
                )
              }
              return yield* Effect.fail(error instanceof Error ? error : new Error(String(error)))
            }),
          ),
        )
      })

    const implement = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly result: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const { run, item, role } = yield* loadActive(input, "workflow.implement")
        if (input.actorId !== item.assignee_id)
          return yield* deny(
            "workflow.implement",
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not assigned to implement task ${item.task_id}`,
            { runId: run.id, assigneeId: item.assignee_id },
          )
        if (typeof input.result !== "string" || input.result.trim().length === 0)
          return yield* deny(
            "workflow.implement",
            item.task_id,
            input.actorId,
            role,
            "Implementation result must not be empty",
            { runId: run.id },
          )
        const task = yield* delegation.getTask(item.task_id)
        if (!task) return yield* Effect.fail(new Error(`Delegation task ${item.task_id} not found for workflow item`))
        let fromState: AgentRole.DelegationState
        if (task.state === "planned") {
          fromState = "planned"
          yield* delegation.completeTask({ taskId: item.task_id, actorId: input.actorId, result: input.result })
        } else if (task.state === "revision_required") {
          fromState = "revision_required"
          yield* delegation.reworkImplement({ taskId: item.task_id, actorId: input.actorId, result: input.result })
        } else {
          return yield* deny(
            "workflow.implement",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} cannot be implemented from state "${task.state}"`,
            { runId: run.id, state: task.state },
          )
        }
        yield* db
          .update(WorkflowItemTable)
          .set({ time_updated: Date.now() })
          .where(eq(WorkflowItemTable.id, item.id))
          .run()
          .pipe(Effect.orDie)
        yield* auditAllow("workflow.implement", item.task_id, input.actorId, role, {
          runId: run.id,
          role: item.role,
          fromState,
          toState: "implemented",
        })
      })

    const recordTests = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly tests: readonly TestResultInput[]
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const { run, item, role } = yield* loadActive(input, "workflow.record_tests")
        if (input.actorId !== item.assignee_id)
          return yield* deny(
            "workflow.record_tests",
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not assigned to test task ${item.task_id}`,
            { runId: run.id, assigneeId: item.assignee_id },
          )
        const task = yield* delegation.getTask(item.task_id)
        if (task?.state !== "implemented")
          return yield* deny(
            "workflow.record_tests",
            item.task_id,
            input.actorId,
            role,
            `Tests can only be recorded while task ${item.task_id} is implemented (state: ${task?.state ?? "missing"})`,
            { runId: run.id, state: task?.state ?? null },
          )
        const validated = validateTestInputs(input.tests)
        if (!validated.ok)
          return yield* deny("workflow.record_tests", item.task_id, input.actorId, role, validated.reason, {
            runId: run.id,
          })
        const now = Date.now()
        const attempt = item.revision_count + 1
        const nextBatch = item.test_batch + 1
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const updated = yield* tx
                .update(WorkflowItemTable)
                .set({ test_batch: nextBatch, time_updated: now })
                .where(
                  and(
                    eq(WorkflowItemTable.id, item.id),
                    eq(WorkflowItemTable.test_batch, item.test_batch),
                    eq(WorkflowItemTable.human_approval, "pending"),
                  ),
                )
                .returning({ id: WorkflowItemTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new WorkflowConflict(`Task ${item.task_id} changed concurrently during test recording`),
                )
              let position = 0
              for (const test of validated.tests) {
                yield* tx
                  .insert(WorkflowTestTable)
                  .values({
                    id: randomUUID(),
                    item_id: item.id,
                    task_id: item.task_id,
                    attempt,
                    batch: nextBatch,
                    name: test.name,
                    status: test.status,
                    evidence_ref: test.evidenceRef,
                    position,
                    actor_id: input.actorId,
                    time_created: now,
                    time_updated: now,
                  })
                  .run()
                  .pipe(Effect.orDie)
                position += 1
              }
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action: "workflow.record_tests",
                    target: item.task_id,
                    effect: "allow",
                    reason: null,
                    metadata: {
                      runId: run.id,
                      attempt,
                      batch: nextBatch,
                      tests: validated.tests.map((test) => ({
                        name: test.name,
                        status: test.status,
                        evidenceRef: test.evidenceRef,
                      })),
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof WorkflowConflict
                ? auditDeny("workflow.record_tests", item.task_id, input.actorId, role, error.message, {
                    runId: run.id,
                    concurrentConflict: true,
                  }).pipe(Effect.andThen(Effect.fail(error)))
                : Effect.fail(error instanceof Error ? error : new Error(String(error))),
            ),
          )
      })

    const requestReview = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly evidenceRefs?: readonly string[]
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const { run, item, role } = yield* loadActive(input, "workflow.request_review")
        if (input.actorId !== item.assignee_id)
          return yield* deny(
            "workflow.request_review",
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not assigned to submit task ${item.task_id} for review`,
            { runId: run.id, assigneeId: item.assignee_id },
          )
        const task = yield* delegation.getTask(item.task_id)
        if (task?.state !== "implemented")
          return yield* deny(
            "workflow.request_review",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} must be implemented and tested before review (state: ${task?.state ?? "missing"})`,
            { runId: run.id, state: task?.state ?? null },
          )
        const tests = yield* currentTests(item)
        const passed = tests.filter((test) => test.status === "passed").length
        const failed = tests.length - passed
        if (tests.length === 0 || failed > 0)
          return yield* deny(
            "workflow.request_review",
            item.task_id,
            input.actorId,
            role,
            tests.length === 0
              ? `Task ${item.task_id} requires recorded verification tests before review`
              : `Task ${item.task_id} has ${failed} failing test(s); passing tests are required before review`,
            { runId: run.id, attempt: item.revision_count + 1, total: tests.length, passed, failed },
          )
        const extra = input.evidenceRefs ?? []
        const extraCheck =
          extra.length === 0 ? { ok: true as const, evidence: [] as string[] } : validateEvidence(extra)
        if (!extraCheck.ok)
          return yield* deny("workflow.request_review", item.task_id, input.actorId, role, extraCheck.reason, {
            runId: run.id,
          })
        const evidenceRefs = [
          ...tests.map((test) => `test:${test.name}:${test.status}:${test.evidence_ref}`),
          ...extraCheck.evidence,
        ]
        // Submit QC evidence first so a failure in task submission can be retried without stranding pending evidence.
        yield* qc.submitEvidence({ taskId: item.task_id, actorId: input.actorId, evidenceRefs })
        yield* delegation.submitReview({ taskId: item.task_id, actorId: input.actorId })
        yield* db
          .update(WorkflowItemTable)
          .set({ time_updated: Date.now() })
          .where(eq(WorkflowItemTable.id, item.id))
          .run()
          .pipe(Effect.orDie)
        yield* auditAllow("workflow.request_review", item.task_id, input.actorId, role, {
          runId: run.id,
          role: item.role,
          attempt: item.revision_count + 1,
          evidenceRefs,
        })
      })

    const review = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly decision: QcDecision
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const { run, item, role } = yield* loadActive(input, "workflow.review")
        if (input.actorId !== run.actors.reviewer)
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not the designated independent reviewer for run ${run.id}`,
            { runId: run.id, reviewerId: run.actors.reviewer },
          )
        if (input.decision !== "passed" && input.decision !== "failed" && input.decision !== "revision_required")
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            `Invalid review decision "${String(input.decision)}"`,
            { runId: run.id },
          )
        const reason = typeof input.reason === "string" ? input.reason.trim() : ""
        if (input.decision !== "passed" && reason.length === 0)
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            "Failed or revision-required reviews require a non-empty reason",
            { runId: run.id, decision: input.decision },
          )
        if (input.decision !== "passed" && item.revision_count >= run.max_revisions)
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            `Revision limit (${run.max_revisions}) reached for task ${item.task_id}; reviewer must pass or escalate`,
            { runId: run.id, revisionCount: item.revision_count, maxRevisions: run.max_revisions },
          )
        const task = yield* delegation.getTask(item.task_id)
        if (task?.state !== "reviewed")
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} must be submitted for review before a review decision (state: ${task?.state ?? "missing"})`,
            { runId: run.id, state: task?.state ?? null },
          )
        const verification = yield* qc.getVerification(item.task_id)
        if (!verification || verification.status !== "pending")
          return yield* deny(
            "workflow.review",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} has no pending verification to review (status: ${verification?.status ?? "missing"})`,
            { runId: run.id, status: verification?.status ?? null },
          )
        yield* qc.review({
          taskId: item.task_id,
          actorId: input.actorId,
          decision: input.decision,
          reason: input.decision === "passed" ? (input.reason ?? null) : reason,
        })
        let revisionCount = item.revision_count
        if (input.decision !== "passed") {
          yield* delegation.requestRevision({
            taskId: item.task_id,
            actorId: input.actorId,
            reason,
          })
          const now = Date.now()
          revisionCount = item.revision_count + 1
          const updated = yield* db
            .update(WorkflowItemTable)
            .set({ revision_count: revisionCount, time_updated: now })
            .where(and(eq(WorkflowItemTable.id, item.id), eq(WorkflowItemTable.revision_count, item.revision_count)))
            .returning({ id: WorkflowItemTable.id })
            .get()
            .pipe(Effect.orDie)
          if (!updated) {
            const conflict = new WorkflowConflict(`Task ${item.task_id} changed concurrently while recording revision`)
            yield* auditDeny("workflow.review", item.task_id, input.actorId, role, conflict.message, {
              runId: run.id,
              concurrentConflict: true,
            })
            return yield* Effect.fail(conflict)
          }
        } else {
          yield* db
            .update(WorkflowItemTable)
            .set({ time_updated: Date.now() })
            .where(eq(WorkflowItemTable.id, item.id))
            .run()
            .pipe(Effect.orDie)
        }
        yield* auditAllow("workflow.review", item.task_id, input.actorId, role, {
          runId: run.id,
          role: item.role,
          decision: input.decision,
          reason: reason.length > 0 ? reason : null,
          revisionCount,
          maxRevisions: run.max_revisions,
        })
      })

    const approve = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly evidence: readonly string[]
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const { run, item, role } = yield* loadActive(input, "workflow.approve")
        if (input.actorId !== run.actors.reviewer)
          return yield* deny(
            "workflow.approve",
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not the designated independent approver for run ${run.id}`,
            { runId: run.id, reviewerId: run.actors.reviewer },
          )
        const evidence = validateEvidence(input.evidence)
        if (!evidence.ok)
          return yield* deny("workflow.approve", item.task_id, input.actorId, role, evidence.reason, {
            runId: run.id,
          })
        const task = yield* delegation.getTask(item.task_id)
        if (task?.state !== "reviewed")
          return yield* deny(
            "workflow.approve",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} must be reviewed before approval (state: ${task?.state ?? "missing"})`,
            { runId: run.id, state: task?.state ?? null },
          )
        const verification = yield* qc.getVerification(item.task_id)
        if (!verification || verification.status !== "passed")
          return yield* deny(
            "workflow.approve",
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} requires a passed independent QC review before approval (status: ${verification?.status ?? "missing"})`,
            { runId: run.id, status: verification?.status ?? null },
          )
        yield* delegation.approve({
          taskId: item.task_id,
          actorId: input.actorId,
          evidence: evidence.evidence,
          reason: input.reason ?? null,
        })
        yield* db
          .update(WorkflowItemTable)
          .set({ time_updated: Date.now() })
          .where(eq(WorkflowItemTable.id, item.id))
          .run()
          .pipe(Effect.orDie)
        yield* auditAllow("workflow.approve", item.task_id, input.actorId, role, {
          runId: run.id,
          role: item.role,
          evidence: evidence.evidence,
          reason: input.reason ?? null,
        })
      })

    const humanDecision = (input: {
      readonly runId: string
      readonly taskId: string
      readonly actorId: string
      readonly decision: "approved" | "rejected"
      readonly evidence: readonly string[]
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const role = yield* resolveActorRole(input.actorId)
        const run = yield* db
          .select()
          .from(WorkflowRunTable)
          .where(eq(WorkflowRunTable.id, input.runId))
          .get()
          .pipe(Effect.orDie)
        const action = "workflow.human_decision"
        if (!run)
          return yield* deny(action, input.taskId, input.actorId, role, `Workflow run ${input.runId} not found`, {
            runId: input.runId,
          })
        if (run.stage !== "active")
          return yield* deny(
            action,
            input.taskId,
            input.actorId,
            role,
            `Workflow run ${input.runId} is ${run.stage} and cannot accept a human decision`,
            { runId: run.id, stage: run.stage },
          )
        const item = yield* db
          .select()
          .from(WorkflowItemTable)
          .where(and(eq(WorkflowItemTable.task_id, input.taskId), eq(WorkflowItemTable.run_id, run.id)))
          .get()
          .pipe(Effect.orDie)
        if (!item)
          return yield* deny(
            action,
            input.taskId,
            input.actorId,
            role,
            `Task ${input.taskId} is not part of workflow run ${run.id}`,
            { runId: run.id, taskId: input.taskId },
          )
        if (input.actorId !== run.supervisor_id)
          return yield* deny(
            action,
            item.task_id,
            input.actorId,
            role,
            `Actor ${input.actorId} is not the designated human supervisor for run ${run.id}`,
            { runId: run.id, supervisorId: run.supervisor_id },
          )
        if (input.decision !== "approved" && input.decision !== "rejected")
          return yield* deny(action, item.task_id, input.actorId, role, "Human decision must be approved or rejected", {
            runId: run.id,
          })
        if (item.human_approval !== "pending")
          return yield* deny(
            action,
            item.task_id,
            input.actorId,
            role,
            `Work item ${item.task_id} already has human decision "${item.human_approval}"`,
            { runId: run.id, humanApproval: item.human_approval },
          )
        const evidence = validateEvidence(input.evidence)
        if (!evidence.ok)
          return yield* deny(action, item.task_id, input.actorId, role, evidence.reason, { runId: run.id })
        const reason = typeof input.reason === "string" ? input.reason.trim() : ""
        if (input.decision === "rejected" && reason.length === 0)
          return yield* deny(action, item.task_id, input.actorId, role, "Human rejection requires a non-empty reason", {
            runId: run.id,
          })
        const task = yield* delegation.getTask(item.task_id)
        if (task?.state !== "approved")
          return yield* deny(
            action,
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} must be approved after independent review before the human checkpoint (state: ${task?.state ?? "missing"})`,
            { runId: run.id, state: task?.state ?? null },
          )
        const verification = yield* qc.getVerification(item.task_id)
        if (!verification || verification.status !== "passed")
          return yield* deny(
            action,
            item.task_id,
            input.actorId,
            role,
            `Task ${item.task_id} requires a passed independent QC review before human approval (status: ${verification?.status ?? "missing"})`,
            { runId: run.id, status: verification?.status ?? null },
          )
        if (input.actorId === item.assignee_id || input.actorId === run.actors.reviewer)
          return yield* deny(
            action,
            item.task_id,
            input.actorId,
            role,
            "Human supervisor must be independent from the implementer and reviewer",
            { runId: run.id },
          )

        const now = Date.now()
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const updated = yield* tx
                .update(WorkflowItemTable)
                .set({
                  human_approval: input.decision,
                  human_approved_by: input.actorId,
                  human_approval_reason: reason.length > 0 ? reason : null,
                  human_approval_evidence: evidence.evidence,
                  human_decided_at: now,
                  time_updated: now,
                })
                .where(and(eq(WorkflowItemTable.id, item.id), eq(WorkflowItemTable.human_approval, "pending")))
                .returning({ id: WorkflowItemTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new WorkflowConflict(`Work item ${item.task_id} human decision changed concurrently`),
                )
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action,
                    target: item.task_id,
                    effect: "allow",
                    reason: reason.length > 0 ? reason : null,
                    metadata: {
                      runId: run.id,
                      taskId: item.task_id,
                      decision: input.decision,
                      evidence: evidence.evidence,
                      supervisorId: run.supervisor_id,
                      role: item.role,
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
              if (input.decision === "rejected") {
                yield* tx
                  .update(WorkflowRunTable)
                  .set({ stage: "rejected", updated_at: now, time_updated: now })
                  .where(and(eq(WorkflowRunTable.id, run.id), eq(WorkflowRunTable.stage, "active")))
                  .run()
                  .pipe(Effect.orDie)
              } else {
                const siblings = yield* tx
                  .select({ human_approval: WorkflowItemTable.human_approval })
                  .from(WorkflowItemTable)
                  .where(eq(WorkflowItemTable.run_id, run.id))
                  .all()
                  .pipe(Effect.orDie)
                const allApproved = siblings.every((row) => row.human_approval === "approved")
                yield* tx
                  .update(WorkflowRunTable)
                  .set(
                    allApproved
                      ? { stage: "completed", updated_at: now, completed_at: now, time_updated: now }
                      : { updated_at: now, time_updated: now },
                  )
                  .where(and(eq(WorkflowRunTable.id, run.id), eq(WorkflowRunTable.stage, "active")))
                  .run()
                  .pipe(Effect.orDie)
              }
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof WorkflowConflict
                ? auditDeny(action, item.task_id, input.actorId, role, error.message, {
                    runId: run.id,
                    concurrentConflict: true,
                  }).pipe(Effect.andThen(Effect.fail(error)))
                : Effect.fail(error instanceof Error ? error : new Error(String(error))),
            ),
          )
      })

    const getItem = (taskId: string): Effect.Effect<Item | undefined> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(WorkflowItemTable)
          .where(eq(WorkflowItemTable.task_id, taskId))
          .get()
          .pipe(Effect.orDie)
        return row ? toItem(row) : undefined
      })

    const listItems = (runId: string): Effect.Effect<Item[]> =>
      Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(WorkflowItemTable)
          .where(eq(WorkflowItemTable.run_id, runId))
          .orderBy(asc(WorkflowItemTable.position))
          .all()
          .pipe(Effect.orDie)
        return rows.map(toItem)
      })

    const listTests = (taskId: string): Effect.Effect<TestRecord[]> =>
      Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(WorkflowTestTable)
          .where(eq(WorkflowTestTable.task_id, taskId))
          .orderBy(asc(WorkflowTestTable.attempt), asc(WorkflowTestTable.batch), asc(WorkflowTestTable.position))
          .all()
          .pipe(Effect.orDie)
        return rows.map(toTest)
      })

    const progress = (runId: string): Effect.Effect<RunProgress | undefined> =>
      Effect.gen(function* () {
        const runRow = yield* db
          .select()
          .from(WorkflowRunTable)
          .where(eq(WorkflowRunTable.id, runId))
          .get()
          .pipe(Effect.orDie)
        if (!runRow) return undefined
        const run = toRun(runRow)
        const itemRows = yield* db
          .select()
          .from(WorkflowItemTable)
          .where(eq(WorkflowItemTable.run_id, runId))
          .orderBy(asc(WorkflowItemTable.position))
          .all()
          .pipe(Effect.orDie)
        const items: ItemProgress[] = []
        for (const item of itemRows) items.push(yield* progressOf({ run: runRow, item }))
        const percent =
          items.length === 0
            ? run.stage === "completed"
              ? 100
              : 0
            : Math.round(items.reduce((sum, item) => sum + PHASE_SCORE[item.phase], 0) / items.length)
        const pendingHumanApprovals: PendingHumanApproval[] = items
          .filter((item) => item.phase === "awaiting_human")
          .map((item) => ({
            runId: run.id,
            projectId: run.projectId,
            supervisorId: run.supervisorId,
            taskId: item.taskId,
            title: item.title,
            role: item.role,
            assigneeId: item.assigneeId,
            reviewerId: run.actors.reviewer,
            revisionCount: item.revisionCount,
          }))
        const actions = items.map((item) => item.nextAction).filter((action): action is string => action !== undefined)
        if (run.stage === "planning") actions.unshift(`${run.actors.architect} must plan and decompose the requirement`)
        return {
          run,
          percent,
          elapsedMs: (run.completedAt ?? Date.now()) - run.createdAt,
          items,
          pendingHumanApprovals,
          nextActions: [...new Set(actions)],
        }
      })

    const humanQueue = (): Effect.Effect<PendingHumanApproval[]> =>
      Effect.gen(function* () {
        const runs = yield* listRuns()
        const queue: PendingHumanApproval[] = []
        for (const run of runs) {
          if (run.stage !== "active") continue
          const runProgress = yield* progress(run.id)
          if (runProgress) queue.push(...runProgress.pendingHumanApprovals)
        }
        return queue
      })

    return Service.of({
      createProject,
      getProject,
      listProjects,
      startRun,
      getRun,
      listRuns,
      plan,
      implement,
      recordTests,
      requestReview,
      review,
      approve,
      humanDecision,
      getItem,
      listItems,
      listTests,
      progress,
      humanQueue,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Database.node, Delegation.node, QC.node, AgentRole.node],
})
