import { Effect } from "effect"
import { describe, expect, test } from "bun:test"
import { testEffect } from "./lib/effect"
import { Delegation } from "../src/delegation"
import { AgentRole } from "../src/agent-role"
import { Bus } from "../src/bus"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"

const testLayer = AppNodeBuilder.build(LayerNode.group([AgentRole.node, Bus.node, Delegation.node]))
const it = testEffect(testLayer)

describe("Delegation", () => {
  it.effect("createTask creates a task in planned state", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Review engine code",
        description: "Review the gateway proxy implementation",
        delegatorId: "agent_architect",
        delegateeId: "agent_reviewer",
        role: "reviewer",
      })
      expect(id).toBeDefined()
      expect(typeof id).toBe("string")

      const task = yield* delegation.getTask(id)
      expect(task).toBeDefined()
      expect(task?.id).toBe(id)
      expect(task?.state).toBe("planned")
      expect(task?.title).toBe("Review engine code")
      expect(task?.role).toBe("reviewer")
    }))

  it.effect("transitionTask advances state from planned to implemented", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Implement feature",
        description: "Implement the new feature",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.transitionTask(id, "implemented", "Feature implemented")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("implemented")
      expect(task?.error).toBe("Feature implemented")
    }))

  it.effect("transitionTask rejects invalid transitions", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Test task",
        description: "A test task",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      // planned -> deployed is invalid
      const result = yield* delegation
        .transitionTask(id, "deployed")
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")

      // Task should still be in planned state
      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("planned")
    }))

  it.effect("completeTask transitions to implemented", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Complete task",
        description: "Complete the task",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask(id, "Feature complete")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("implemented")
      expect(task?.result).toBe("Feature complete")
      expect(task?.completedAt).toBeDefined()
    }))

  it.effect("failTask transitions to failed", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Failing task",
        description: "A task that will fail",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.failTask(id, "Build error")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("failed")
      expect(task?.error).toBe("Build error")
    }))

  it.effect("cancelTask transitions to cancelled", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Cancellable task",
        description: "A task that will be cancelled",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.cancelTask(id, "No longer needed")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("cancelled")
      expect(task?.cancellationReason).toBe("No longer needed")
    }))

  it.effect("transitionTask from implemented to reviewed is valid", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Ready for review",
        description: "Task ready for review",
        delegatorId: "agent_engineer",
        delegateeId: "agent_reviewer",
        role: "engineer",
      })

      yield* delegation.completeTask(id, "Feature complete")
      yield* delegation.transitionTask(id, "reviewed", "Ready for review")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("reviewed")
    }))

  it.effect("transitionTask from reviewed to approved is valid", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Ready for approval",
        description: "Task ready for approval",
        delegatorId: "agent_engineer",
        delegateeId: "agent_reviewer",
        role: "engineer",
      })

      yield* delegation.completeTask(id, "Feature complete")
      yield* delegation.transitionTask(id, "reviewed", "Reviewed")
      yield* delegation.transitionTask(id, "approved", "Approved")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("approved")
    }))

  it.effect("transitionTask from approved to deployed is valid", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Ready for deployment",
        description: "Task ready for deployment",
        delegatorId: "agent_engineer",
        delegateeId: "agent_operator",
        role: "engineer",
      })

      yield* delegation.completeTask(id, "Feature complete")
      yield* delegation.transitionTask(id, "reviewed", "Reviewed")
      yield* delegation.transitionTask(id, "approved", "Approved")
      yield* delegation.transitionTask(id, "deployed", "Deployed")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("deployed")
    }))

  it.effect("listTasks returns all tasks", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      yield* delegation.createTask({
        title: "Task 1",
        description: "First task",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })
      yield* delegation.createTask({
        title: "Task 2",
        description: "Second task",
        delegatorId: "agent_architect",
        delegateeId: "agent_reviewer",
        role: "reviewer",
      })

      const tasks = yield* delegation.listTasks()
      expect(tasks.length).toBeGreaterThanOrEqual(2)
    }))
})
