export * as Delegation from "./delegation.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Ref, Schema, Stream } from "effect"
import { ephemeral } from "@opencode/schema/event"
import { optional } from "@opencode/schema/schema"
import { AgentRole } from "./agent-role.js"
import { Bus } from "./bus.js"

export const Task = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  description: Schema.String,
  delegatorId: Schema.String,
  delegateeId: Schema.String,
  role: AgentRole.Role,
  state: AgentRole.DelegationState,
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  completedAt: Schema.Number.pipe(optional),
  result: Schema.String.pipe(optional),
  error: Schema.String.pipe(optional),
  cancellationReason: Schema.String.pipe(optional),
})
export type Task = typeof Task.Type

type TaskState = {
  readonly tasks: Map<string, Task>
}

export interface Interface {
  readonly createTask: (input: {
    title: string
    description: string
    delegatorId: string
    delegateeId: string
    role: AgentRole.Role
  }) => Effect.Effect<string>
  readonly transitionTask: (taskId: string, toState: AgentRole.DelegationState, reason?: string) => Effect.Effect<void, Error>
  readonly completeTask: (taskId: string, result: string) => Effect.Effect<void, Error>
  readonly failTask: (taskId: string, error: string) => Effect.Effect<void, Error>
  readonly cancelTask: (taskId: string, reason: string) => Effect.Effect<void, Error>
  readonly getTask: (taskId: string) => Effect.Effect<Task | undefined>
  readonly listTasks: () => Effect.Effect<Task[]>
  readonly subscribe: () => Effect.Effect<Stream.Stream<AgentRole.DelegationEvent>>
}

const DelegationStarted = ephemeral({
  type: "delegation.started",
  schema: AgentRole.DelegationEvent.fields,
})
const DelegationTransitioned = ephemeral({
  type: "delegation.transitioned",
  schema: AgentRole.DelegationEvent.fields,
})

export class Service extends Context.Service<Service, Interface>()("@opencode/Delegation") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service

    const state = yield* Ref.make<TaskState>({ tasks: new Map() })

    const createTask = (input: {
      title: string
      description: string
      delegatorId: string
      delegateeId: string
      role: AgentRole.Role
    }): Effect.Effect<string> =>
      Effect.gen(function* () {
        const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
        const now = Date.now()
        const task: Task = {
          id,
          title: input.title,
          description: input.description,
          delegatorId: input.delegatorId,
          delegateeId: input.delegateeId,
          role: input.role,
          state: "planned",
          createdAt: now,
          updatedAt: now,
        }

        yield* Ref.update(state, (s) => {
          s.tasks.set(task.id, task)
          return s
        })

        yield* bus.publish(DelegationStarted, {
          id,
          delegatorId: input.delegatorId,
          delegateeId: input.delegateeId,
          taskId: id,
          fromState: null,
          toState: "planned",
          reason: null,
          timestamp: now,
        })

        return id
      })

    const transitionTask = (
      taskId: string,
      toState: AgentRole.DelegationState,
      reason?: string,
    ): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = (yield* Ref.get(state)).tasks.get(taskId)
        if (!task) {
          return yield* Effect.fail(new Error(`Task ${taskId} not found`))
        }

        const fromState = task.state

        const validTransitions: Record<AgentRole.DelegationState, readonly AgentRole.DelegationState[]> = {
          planned: ["implemented", "rejected", "cancelled", "failed"],
          implemented: ["reviewed", "rejected", "cancelled", "failed"],
          reviewed: ["approved", "rejected", "revision_required"],
          approved: ["deployed", "rejected", "cancelled"],
          rejected: [],
          revision_required: [],
          deployed: [],
          failed: [],
          cancelled: [],
        }

        const allowed = validTransitions[task.state] ?? []
        if (!allowed.includes(toState)) {
          return yield* Effect.fail(
            new Error(`Invalid transition from "${task.state}" to "${toState}" for task ${taskId}`),
          )
        }

        yield* Ref.update(state, (s) => {
          const t = s.tasks.get(taskId)
          if (!t) return s
          s.tasks.set(taskId, {
            ...t,
            state: toState,
            updatedAt: Date.now(),
            ...(reason ? { error: reason } : {}),
          })
          return s
        })

        const updatedTask = (yield* Ref.get(state)).tasks.get(taskId)
        if (!updatedTask) return

        yield* bus.publish(DelegationTransitioned, {
          id: taskId,
          delegatorId: task.delegatorId,
          delegateeId: task.delegateeId,
          taskId,
          fromState,
          toState,
          reason: reason ?? null,
          timestamp: Date.now(),
        })
      })

    const completeTask = (taskId: string, result: string): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = (yield* Ref.get(state)).tasks.get(taskId)
        if (!task) {
          return yield* Effect.fail(new Error(`Task ${taskId} not found`))
        }
        if (task.state !== "implemented" && task.state !== "planned") {
          return yield* Effect.fail(
            new Error(`Task ${taskId} is in state "${task.state}", cannot complete`),
          )
        }

        yield* Ref.update(state, (s) => {
          const t = s.tasks.get(taskId)
          if (!t) return s
          s.tasks.set(taskId, {
            ...t,
            state: "implemented",
            result,
            completedAt: Date.now(),
            updatedAt: Date.now(),
          })
          return s
        })

        yield* bus.publish(DelegationTransitioned, {
          id: taskId,
          delegatorId: task.delegatorId,
          delegateeId: task.delegateeId,
          taskId,
          fromState: task.state,
          toState: "implemented",
          reason: null,
          timestamp: Date.now(),
        })
      })

    const failTask = (taskId: string, error: string): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = (yield* Ref.get(state)).tasks.get(taskId)
        if (!task) {
          return yield* Effect.fail(new Error(`Task ${taskId} not found`))
        }

        yield* Ref.update(state, (s) => {
          const t = s.tasks.get(taskId)
          if (!t) return s
          s.tasks.set(taskId, {
            ...t,
            state: "failed",
            error,
            updatedAt: Date.now(),
          })
          return s
        })

        yield* bus.publish(DelegationTransitioned, {
          id: taskId,
          delegatorId: task.delegatorId,
          delegateeId: task.delegateeId,
          taskId,
          fromState: task.state,
          toState: "failed",
          reason: error,
          timestamp: Date.now(),
        })
      })

    const cancelTask = (taskId: string, reason: string): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const task = (yield* Ref.get(state)).tasks.get(taskId)
        if (!task) {
          return yield* Effect.fail(new Error(`Task ${taskId} not found`))
        }

        yield* Ref.update(state, (s) => {
          const t = s.tasks.get(taskId)
          if (!t) return s
          s.tasks.set(taskId, {
            ...t,
            state: "cancelled",
            cancellationReason: reason,
            updatedAt: Date.now(),
          })
          return s
        })

        yield* bus.publish(DelegationTransitioned, {
          id: taskId,
          delegatorId: task.delegatorId,
          delegateeId: task.delegateeId,
          taskId,
          fromState: task.state,
          toState: "cancelled",
          reason,
          timestamp: Date.now(),
        })
      })

    const getTask = (taskId: string): Effect.Effect<Task | undefined> =>
      Effect.gen(function* () {
        return (yield* Ref.get(state)).tasks.get(taskId)
      })

    const listTasks = (): Effect.Effect<Task[]> =>
      Effect.gen(function* () {
        return [...(yield* Ref.get(state)).tasks.values()]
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
      transitionTask,
      completeTask,
      failTask,
      cancelTask,
      getTask,
      listTasks,
      subscribe,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Bus.node],
})
