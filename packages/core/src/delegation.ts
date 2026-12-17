export * as Delegation from "./delegation.js"

import { randomUUID } from "node:crypto"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { and, eq } from "drizzle-orm"
import { ephemeral } from "@opencode/schema/event"
import { optional } from "@opencode/schema/schema"
import { AgentRole } from "./agent-role.js"
import { Agent } from "./agent.js"
import { Audit } from "./audit.js"
import { AuditTable } from "./audit/sql.js"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { DelegationTable } from "./delegation/sql.js"
import { QC } from "./qc.js"

export const Task = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  description: Schema.String,
  delegatorId: Schema.String,
  delegateeId: Schema.String,
  role: AgentRole.Role,
  state: AgentRole.DelegationState,
  result: Schema.String.pipe(optional),
  error: Schema.String.pipe(optional),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  completedAt: Schema.Number.pipe(optional),
})
export type Task = typeof Task.Type

type TaskRow = {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly delegator_id: string
  readonly delegatee_id: string
  readonly role: AgentRole.Role
  readonly state: AgentRole.DelegationState
  readonly result: string | null
  readonly error: string | null
  readonly created_at: number
  readonly updated_at: number
  readonly completed_at: number | null
}

const DelegationStarted = ephemeral({
  type: "delegation.started",
  schema: AgentRole.DelegationEvent.fields,
})
const DelegationTransitioned = ephemeral({
  type: "delegation.transitioned",
  schema: AgentRole.DelegationEvent.fields,
})

/** Roles permitted to approve a reviewed task. Approvers must never be the task's delegatee (no self-approval). */
const APPROVER_ROLES: readonly AgentRole.Role[] = ["reviewer", "architect", "security"]

/** Roles permitted to reject a task alongside the delegator. */
const REJECTOR_ROLES: readonly AgentRole.Role[] = ["reviewer", "architect", "security"]

/** Valid state transitions: from state → to states. Terminal states map to []. */
const validTransitions: ReadonlyMap<AgentRole.DelegationState, readonly AgentRole.DelegationState[]> = new Map([
  ["planned", ["implemented", "rejected", "cancelled", "failed"]],
  ["implemented", ["reviewed", "rejected", "cancelled", "failed"]],
  ["reviewed", ["approved", "rejected", "revision_required"]],
  ["revision_required", ["implemented", "rejected", "cancelled", "failed"]],
  ["approved", ["deployed", "rejected", "cancelled"]],
  ["rejected", []],
  ["deployed", []],
  ["failed", []],
  ["cancelled", []],
])

const terminalStates: ReadonlySet<AgentRole.DelegationState> = new Set(["rejected", "deployed", "failed", "cancelled"])

const isTerminal = (state: AgentRole.DelegationState) => terminalStates.has(state)

/** Raised inside a transition transaction when the compare-and-set update matches no row (concurrent change). */
class TransitionConflict extends Error {
  readonly _tag = "TransitionConflict"
}

export interface Interface {
  readonly createTask: (input: {
    readonly title: string
    readonly description: string
    readonly delegatorId: string
    readonly delegateeId: string
    readonly role: AgentRole.Role
  }) => Effect.Effect<string>
  /** Delegatee implements the task: planned → implemented. */
  readonly completeTask: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly result: string
  }) => Effect.Effect<void, Error>
  /** Delegatee submits implemented work for review: implemented → reviewed. */
  readonly submitReview: (input: { readonly taskId: string; readonly actorId: string }) => Effect.Effect<void, Error>
  /**
   * Reviewer/architect/security approves reviewed work: reviewed → approved. Requires non-empty evidence; the
   * delegatee may not approve their own task (no self-approval).
   */
  readonly approve: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly evidence: readonly string[]
    readonly reason?: string | null
  }) => Effect.Effect<void, Error>
  /** Reviewer requests rework: reviewed → revision_required. */
  readonly requestRevision: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly reason: string
  }) => Effect.Effect<void, Error>
  /** Delegatee reworks after revision: revision_required → implemented. */
  readonly reworkImplement: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly result: string
  }) => Effect.Effect<void, Error>
  /** Operator deploys approved work: approved → deployed. */
  readonly deploy: (input: { readonly taskId: string; readonly actorId: string }) => Effect.Effect<void, Error>
  /** Delegator or rejector role rejects a task (terminal). */
  readonly reject: (input: { readonly taskId: string; readonly actorId: string; readonly reason: string }) => Effect.Effect<void, Error>
  /** Delegator cancels a task (terminal). */
  readonly cancel: (input: { readonly taskId: string; readonly actorId: string; readonly reason: string }) => Effect.Effect<void, Error>
  /** Delegatee marks a task failed (terminal). */
  readonly fail: (input: { readonly taskId: string; readonly actorId: string; readonly error: string }) => Effect.Effect<void, Error>
  readonly getTask: (taskId: string) => Effect.Effect<Task | undefined>
  readonly listTasks: () => Effect.Effect<Task[]>
  readonly subscribe: () => Effect.Effect<Stream.Stream<AgentRole.DelegationEvent>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Delegation") {}

const toTask = (row: TaskRow): Task => ({
  id: row.id,
  title: row.title,
  description: row.description,
  delegatorId: row.delegator_id,
  delegateeId: row.delegatee_id,
  role: row.role,
  state: row.state,
  ...(row.result !== null ? { result: row.result } : {}),
  ...(row.error !== null ? { error: row.error } : {}),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  ...(row.completed_at !== null ? { completedAt: row.completed_at } : {}),
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const bus = yield* Bus.Service
    const audit = Option.getOrUndefined(yield* Effect.serviceOption(Audit.Service))
    const agents = Option.getOrUndefined(yield* Effect.serviceOption(Agent.Service))
    const qc = yield* QC.Service

    const actorRole = (actorId: string): Effect.Effect<AgentRole.Role | undefined> =>
      agents === undefined
        ? Effect.succeed(undefined)
        : agents.get(actorId as Agent.ID).pipe(Effect.map((info) => info?.role))

    const isDelegator = (task: TaskRow, actorId: string) => task.delegator_id === actorId
    const isDelegatee = (task: TaskRow, actorId: string) => task.delegatee_id === actorId

    const auditDeny = (
      action: string,
      taskId: string,
      actorId: string,
      actorRoleValue: AgentRole.Role | undefined,
      reason: string,
      metadata?: Record<string, unknown>,
    ) =>
      audit === undefined
        ? Effect.void
        : audit
            .add({
              actorID: actorId,
              actorRole: actorRoleValue ?? null,
              action,
              target: taskId,
              effect: "deny",
              reason,
              metadata,
            })
            .pipe(Effect.asVoid)

    const deny = (
      message: string,
      action: string,
      taskId: string,
      actorId: string,
      actorRoleValue: AgentRole.Role | undefined,
      metadata?: Record<string, unknown>,
    ): Effect.Effect<never, Error> =>
      Effect.gen(function* () {
        yield* auditDeny(action, taskId, actorId, actorRoleValue, message, metadata)
        return yield* Effect.fail(new Error(message))
      })

    /**
     * Persist a state transition atomically. The conditional update only matches the row in the state we validated,
     * so two concurrent transitions from the same state cannot both succeed (duplicate operation protection). The
     * durable audit row is written in the same transaction as the state change, so state and audit cannot diverge.
     */
    const persistTransition = (
      task: TaskRow,
      toState: AgentRole.DelegationState,
      reason: string | null,
      actorId: string,
      actorRoleValue: AgentRole.Role | undefined,
      extra: Partial<Pick<TaskRow, "result" | "error" | "completed_at">>,
    ): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const now = Date.now()
        const updates: {
          state: AgentRole.DelegationState
          updated_at: number
          error?: string | null
          result?: string | null
          completed_at?: number | null
        } = { state: toState, updated_at: now, ...extra }
        // A non-null reason on a non-implementation transition is recorded as the task error/reason.
        if (reason !== null && toState !== "implemented") updates.error = reason

        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const updated = yield* tx
                .update(DelegationTable)
                .set(updates)
                .where(and(eq(DelegationTable.id, task.id), eq(DelegationTable.state, task.state)))
                .returning({ id: DelegationTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new TransitionConflict(
                    `Task ${task.id} transition aborted: state changed concurrently from "${task.state}"`,
                  ),
                )
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: actorId,
                    actor_role: actorRoleValue ?? null,
                    action: "delegation.transition",
                    target: task.id,
                    effect: "allow",
                    reason,
                    metadata: {
                      taskId: task.id,
                      fromState: task.state,
                      toState,
                      delegatorId: task.delegator_id,
                      delegateeId: task.delegatee_id,
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof TransitionConflict
                ? auditDeny(
                    "delegation.transition",
                    task.id,
                    actorId,
                    actorRoleValue,
                    error.message,
                    { taskId: task.id, fromState: task.state, toState, concurrentConflict: true },
                  ).pipe(Effect.andThen(Effect.fail(new Error(error.message))))
                : Effect.fail(
                    error instanceof Error
                      ? error
                      : new Error(`Delegation transition failed: ${String(error)}`),
                  ),
            ),
          )

        const event: AgentRole.DelegationEvent = {
          id: randomUUID(),
          delegatorId: task.delegator_id,
          delegateeId: task.delegatee_id,
          taskId: task.id,
          fromState: task.state,
          toState,
          reason,
          timestamp: now,
        }
        yield* bus.publish(DelegationTransitioned, event)
      })

    const requireTask = (taskId: string): Effect.Effect<TaskRow, Error> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(DelegationTable)
          .where(eq(DelegationTable.id, taskId))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* Effect.fail(new Error(`Task ${taskId} not found`))
        return row
      })

    const requireNonTerminal = (
      task: TaskRow,
      actorId: string,
      role: AgentRole.Role | undefined,
    ): Effect.Effect<TaskRow, Error> =>
      Effect.gen(function* () {
        if (isTerminal(task.state))
          return yield* deny(
            `Task ${task.id} is in terminal state "${task.state}"`,
            "delegation.transition",
            task.id,
            actorId,
            role,
            { taskId: task.id, fromState: task.state },
          )
        return task
      })

    const requireTransition = (
      task: TaskRow,
      toState: AgentRole.DelegationState,
      actorId: string,
      role: AgentRole.Role | undefined,
    ): Effect.Effect<TaskRow, Error> =>
      Effect.gen(function* () {
        if (task.state === toState)
          return yield* deny(
            `Task ${task.id} is already in state "${toState}" (duplicate transition)`,
            "delegation.transition",
            task.id,
            actorId,
            role,
            { taskId: task.id, fromState: task.state, toState },
          )
        const allowed = validTransitions.get(task.state) ?? []
        if (!allowed.includes(toState))
          return yield* deny(
            `Invalid transition from "${task.state}" to "${toState}" for task ${task.id}`,
            "delegation.transition",
            task.id,
            actorId,
            role,
            { taskId: task.id, fromState: task.state, toState },
          )
        return task
      })

    const requireActor = (
      task: TaskRow,
      actorId: string,
      role: AgentRole.Role | undefined,
      predicate: (task: TaskRow, actorId: string, actorRoleValue: AgentRole.Role | undefined) => boolean,
    ): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        if (predicate(task, actorId, role)) return
        yield* deny(
          `Actor ${actorId}${role === undefined ? "" : ` (role ${role})`} is not authorized for task ${task.id}`,
          "delegation.authorize",
          task.id,
          actorId,
          role,
          {
            taskId: task.id,
            state: task.state,
            delegatorId: task.delegator_id,
            delegateeId: task.delegatee_id,
          },
        )
      })

    const createTask = (input: {
      readonly title: string
      readonly description: string
      readonly delegatorId: string
      readonly delegateeId: string
      readonly role: AgentRole.Role
    }): Effect.Effect<string> =>
      Effect.gen(function* () {
        const id = randomUUID()
        const now = Date.now()
        const delegatorRole = yield* actorRole(input.delegatorId)
        const row: TaskRow = {
          id,
          title: input.title,
          description: input.description,
          delegator_id: input.delegatorId,
          delegatee_id: input.delegateeId,
          role: input.role,
          state: "planned",
          result: null,
          error: null,
          created_at: now,
          updated_at: now,
          completed_at: null,
        }
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              yield* tx.insert(DelegationTable).values(row).run().pipe(Effect.orDie)
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.delegatorId,
                    actor_role: delegatorRole ?? null,
                    action: "delegation.start",
                    target: id,
                    effect: "allow",
                    reason: null,
                    metadata: {
                      taskId: id,
                      fromState: null,
                      toState: "planned",
                      delegatorId: input.delegatorId,
                      delegateeId: input.delegateeId,
                      role: input.role,
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(Effect.orDie)

        const event: AgentRole.DelegationEvent = {
          id: randomUUID(),
          delegatorId: input.delegatorId,
          delegateeId: input.delegateeId,
          taskId: id,
          fromState: null,
          toState: "planned",
          reason: null,
          timestamp: now,
        }
        yield* bus.publish(DelegationStarted, event)
        return id
      })

    const completeTask = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly result: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "implemented", input.actorId, role)
        yield* requireActor(task, input.actorId, role, (t, a) => isDelegatee(t, a))
        const now = Date.now()
        yield* persistTransition(task, "implemented", null, input.actorId, role, {
          result: input.result,
          completed_at: now,
        })
      })

    const submitReview = (input: { readonly taskId: string; readonly actorId: string }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "reviewed", input.actorId, role)
        yield* requireActor(task, input.actorId, role, (t, a) => isDelegatee(t, a))
        yield* persistTransition(task, "reviewed", null, input.actorId, role, {})
      })

    const approve = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly evidence: readonly string[]
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "approved", input.actorId, role)
        // QC acceptance is mandatory: acceptance is rejected when evidence/authorization is missing.
        const verification = yield* qc.getVerification(task.id)
        if (!verification || verification.status !== "passed")
          return yield* deny(
            `Task ${task.id} cannot be approved without a passed QC review`,
            "delegation.approve",
            task.id,
            input.actorId,
            role,
            { taskId: task.id, qcStatus: verification?.status ?? null },
          )
        if (input.evidence.length === 0 || input.evidence.some((entry) => entry.trim().length === 0))
          return yield* deny(
            `Task ${task.id} approval requires non-empty evidence`,
            "delegation.approve",
            task.id,
            input.actorId,
            role,
            { taskId: task.id },
          )
        yield* requireActor(
          task,
          input.actorId,
          role,
          (t, a, r) => r !== undefined && APPROVER_ROLES.includes(r) && !isDelegatee(t, a),
        )
        yield* persistTransition(task, "approved", input.reason ?? null, input.actorId, role, {})
      })

    const requestRevision = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly reason: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "revision_required", input.actorId, role)
        yield* requireActor(
          task,
          input.actorId,
          role,
          (t, a, r) => r === "reviewer" && !isDelegatee(t, a),
        )
        yield* persistTransition(task, "revision_required", input.reason, input.actorId, role, {})
      })

    const reworkImplement = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly result: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "implemented", input.actorId, role)
        yield* requireActor(task, input.actorId, role, (t, a) => isDelegatee(t, a))
        const now = Date.now()
        yield* persistTransition(task, "implemented", null, input.actorId, role, {
          result: input.result,
          completed_at: now,
        })
      })

    const deploy = (input: { readonly taskId: string; readonly actorId: string }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        yield* requireTransition(task, "deployed", input.actorId, role)
        yield* requireActor(task, input.actorId, role, (t, a, r) => r === "operator" && !isDelegatee(t, a))
        yield* persistTransition(task, "deployed", null, input.actorId, role, {})
      })

    const reject = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly reason: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        const toState = "rejected"
        yield* requireTransition(task, toState, input.actorId, role)
        const allowed = isDelegator(task, input.actorId) || (role !== undefined && REJECTOR_ROLES.includes(role))
        if (!allowed)
          return yield* deny(
            `Actor ${input.actorId} is not authorized to reject task ${task.id}`,
            "delegation.authorize",
            task.id,
            input.actorId,
            role,
            { taskId: task.id, state: task.state },
          )
        yield* persistTransition(task, toState, input.reason, input.actorId, role, {})
      })

    const cancel = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly reason: string
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        const toState = "cancelled"
        yield* requireTransition(task, toState, input.actorId, role)
        if (!isDelegator(task, input.actorId))
          return yield* deny(
            `Only the delegator may cancel task ${task.id}`,
            "delegation.authorize",
            task.id,
            input.actorId,
            role,
            { taskId: task.id, state: task.state },
          )
        yield* persistTransition(task, toState, input.reason, input.actorId, role, {})
      })

    const fail = (input: { readonly taskId: string; readonly actorId: string; readonly error: string }) =>
      Effect.gen(function* () {
        const task = yield* requireTask(input.taskId)
        const role = yield* actorRole(input.actorId)
        yield* requireNonTerminal(task, input.actorId, role)
        const toState = "failed"
        yield* requireTransition(task, toState, input.actorId, role)
        yield* requireActor(task, input.actorId, role, (t, a) => isDelegatee(t, a))
        yield* persistTransition(task, toState, input.error, input.actorId, role, { error: input.error })
      })

    const getTask = (taskId: string): Effect.Effect<Task | undefined> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(DelegationTable)
          .where(eq(DelegationTable.id, taskId))
          .get()
          .pipe(Effect.orDie)
        if (!row) return undefined
        return toTask(row)
      })

    const listTasks = (): Effect.Effect<Task[]> =>
      Effect.gen(function* () {
        const rows = yield* db.select().from(DelegationTable).all().pipe(Effect.orDie)
        return rows.map(toTask)
      })

    const subscribe = (): Effect.Effect<Stream.Stream<AgentRole.DelegationEvent>> =>
      Effect.gen(function* () {
        const events = bus.subscribe(DelegationTransitioned)
        return events.pipe(
          Stream.map((event) => event as unknown as AgentRole.DelegationEvent),
        )
      })

    return Service.of({
      createTask,
      completeTask,
      submitReview,
      approve,
      requestRevision,
      reworkImplement,
      deploy,
      reject,
      cancel,
      fail,
      getTask,
      listTasks,
      subscribe,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Database.node, Bus.node, QC.node],
})
