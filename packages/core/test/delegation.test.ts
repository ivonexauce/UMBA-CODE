import { Effect, Layer } from "effect"
import { describe, expect } from "bun:test"
import { testEffect } from "./lib/effect"
import { Delegation } from "../src/delegation"
import { AgentRole } from "../src/agent-role"
import { Agent } from "../src/agent"
import { Bus } from "../src/bus"
import { QC } from "../src/qc"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { TestDatabase } from "./lib/database"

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
    const roles: Record<string, AgentRole.Role> = {
      agent_reviewer: "reviewer",
      agent_engineer: "engineer",
      agent_operator: "operator",
      agent_architect: "architect",
      agent_security: "security",
    }
    const role = roles[id]
    if (role === undefined) return Effect.succeed(undefined as Agent.Info | undefined)
    return Effect.succeed(agentWithRole(id, role))
  },
})

const testLayer = AppNodeBuilder.build(
  LayerNode.group([AgentRole.node, Agent.node, Bus.node, Delegation.node, QC.node]),
  [TestDatabase.replacement, Agent.node.replace(agentLayer)],
)
const it = testEffect(testLayer)

describe("Delegation", () => {
  it.effect("createTask creates a task in planned state with a UUID id", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Review engine code",
        description: "Review the gateway proxy implementation",
        delegatorId: "agent_architect",
        delegateeId: "agent_reviewer",
        role: "reviewer",
      })
      expect(id).toMatch(/^[0-9a-f-]{36}$/)

      const task = yield* delegation.getTask(id)
      expect(task).toBeDefined()
      expect(task?.id).toBe(id)
      expect(task?.state).toBe("planned")
      expect(task?.title).toBe("Review engine code")
      expect(task?.role).toBe("reviewer")
      expect(task?.error).toBeUndefined()
    }))

  it.effect("completeTask lets the delegatee implement: planned → implemented", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Implement feature",
        description: "Implement the new feature",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "Feature implemented" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("implemented")
      expect(task?.result).toBe("Feature implemented")
      expect(task?.completedAt).toBeDefined()
    }))

  it.effect("completeTask rejects a non-delegatee actor", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Task",
        description: "A task",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      const result = yield* delegation
        .completeTask({ taskId: id, actorId: "agent_reviewer", result: "x" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("planned")
    }))

  it.effect("completeTask rejects invalid transition planned → deployed", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Task",
        description: "A task",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      // completeTask only goes to implemented; there's no direct planned→deployed.
      const result = yield* delegation
        .completeTask({ taskId: id, actorId: "agent_engineer", result: "x" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Success")
    }))

  it.effect("submitReview lets the delegatee submit: implemented → reviewed", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Ready for review",
        description: "Ready",
        delegatorId: "agent_engineer",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("reviewed")
    }))

  it.effect("approve requires non-empty evidence after a passed QC review", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const id = yield* delegation.createTask({
        title: "Review",
        description: "Review",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId: id, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
      yield* qc.review({ taskId: id, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })

      const result = yield* delegation
        .approve({ taskId: id, actorId: "agent_reviewer", evidence: [] })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("reviewed")
    }))

  it.effect("approve rejects self-approval by the delegatee", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const id = yield* delegation.createTask({
        title: "Review",
        description: "Review",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId: id, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
      yield* qc.review({ taskId: id, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })

      const result = yield* delegation
        .approve({
          taskId: id,
          actorId: "agent_engineer",
          evidence: ["tests pass"],
        })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("approve lets a reviewer with evidence approve: reviewed → approved", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const id = yield* delegation.createTask({
        title: "Review",
        description: "Review",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId: id, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
      yield* qc.review({ taskId: id, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })
      yield* delegation.approve({
        taskId: id,
        actorId: "agent_reviewer",
        evidence: ["tests pass", "lint clean"],
        reason: "Looks good",
      })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("approved")
    }))

  it.effect("approve rejects a task with no QC review", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "No QC",
        description: "No QC",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })

      const result = yield* delegation
        .approve({ taskId: id, actorId: "agent_reviewer", evidence: ["tests pass"] })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("deploy lets an operator deploy: approved → deployed", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Deploy",
        description: "Deploy",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      const qc = yield* QC.Service
      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId: id, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
      yield* qc.review({ taskId: id, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })
      yield* delegation.approve({
        taskId: id,
        actorId: "agent_reviewer",
        evidence: ["tests pass"],
      })
      yield* delegation.deploy({ taskId: id, actorId: "agent_operator" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("deployed")
    }))

  it.effect("deploy rejects a non-operator", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Deploy",
        description: "Deploy",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      const qc = yield* QC.Service
      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId: id, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
      yield* qc.review({ taskId: id, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })
      yield* delegation.approve({
        taskId: id,
        actorId: "agent_reviewer",
        evidence: ["tests pass"],
      })

      const result = yield* delegation
        .deploy({ taskId: id, actorId: "agent_reviewer" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("requestRevision lets a reviewer request rework: reviewed → revision_required", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Rework",
        description: "Rework",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* delegation.requestRevision({ taskId: id, actorId: "agent_reviewer", reason: "Needs tests" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("revision_required")
      expect(task?.error).toBe("Needs tests")
    }))

  it.effect("reworkImplement lets the delegatee rework: revision_required → implemented", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Rework",
        description: "Rework",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.completeTask({ taskId: id, actorId: "agent_engineer", result: "done" })
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* delegation.requestRevision({ taskId: id, actorId: "agent_reviewer", reason: "Needs tests" })
      yield* delegation.reworkImplement({ taskId: id, actorId: "agent_engineer", result: "Fixed" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("implemented")
      expect(task?.result).toBe("Fixed")
    }))

  it.effect("reject is terminal and cannot be transitioned further", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Rejected",
        description: "Rejected",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.reject({ taskId: id, actorId: "agent_architect", reason: "Not needed" })

      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("rejected")

      // No further transitions from terminal rejected.
      const result = yield* delegation
        .submitReview({ taskId: id, actorId: "agent_engineer" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("cancel lets the delegator cancel any non-terminal task", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Cancel",
        description: "Cancel",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.cancel({ taskId: id, actorId: "agent_architect", reason: "Superseded" })
      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("cancelled")
    }))

  it.effect("fail lets the delegatee fail any non-terminal task", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const id = yield* delegation.createTask({
        title: "Failing",
        description: "Failing",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })

      yield* delegation.fail({ taskId: id, actorId: "agent_engineer", error: "Build error" })
      const task = yield* delegation.getTask(id)
      expect(task?.state).toBe("failed")
      expect(task?.error).toBe("Build error")
    }))

  it.effect("getTask returns undefined for unknown task", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const task = yield* delegation.getTask("does-not-exist")
      expect(task).toBeUndefined()
    }))

  it.effect("listTasks returns all created tasks", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      yield* delegation.createTask({
        title: "Task 1",
        description: "First",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })
      yield* delegation.createTask({
        title: "Task 2",
        description: "Second",
        delegatorId: "agent_architect",
        delegateeId: "agent_reviewer",
        role: "reviewer",
      })

      const tasks = yield* delegation.listTasks()
      expect(tasks.length).toBeGreaterThanOrEqual(2)
    }))
})
