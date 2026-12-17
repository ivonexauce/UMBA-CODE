import { Effect, Layer } from "effect"
import { describe, expect } from "bun:test"
import { testEffect } from "./lib/effect"
import { AgentRole } from "../src/agent-role"
import { Delegation } from "../src/delegation"
import { QC } from "../src/qc"
import { Agent } from "../src/agent"
import { Bus } from "../src/bus"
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
      agent_engineer: "engineer",
      agent_reviewer: "reviewer",
      agent_architect: "architect",
      agent_operator: "operator",
      agent_security: "security",
      agent_docs: "docs",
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

describe("Phase23 Enforcement", () => {
  it.effect("assertCanUseTool grants a mapped capability the role allows", () =>
    Effect.gen(function* () {
      const roles = yield* AgentRole.Service
      expect(yield* roles.assertCanUseTool({ agent: "agent_engineer", role: "engineer", tool: "write" })).toBe(
        "filesystem:write",
      )
      expect(yield* roles.assertCanUseTool({ agent: "agent_engineer", role: "engineer", tool: "shell" })).toBe(
        "terminal:execute",
      )
      expect(yield* roles.assertCanUseTool({ agent: "agent_engineer", role: "engineer", tool: "read" })).toBe(
        "filesystem:read",
      )
      expect(yield* roles.assertCanUseTool({ agent: "agent_operator", role: "operator", tool: "webfetch" })).toBe(
        "network:access",
      )
    }))

  it.effect("assertCanUseTool denies a capability the role lacks (tool_not_mapped for unknown)", () =>
    Effect.gen(function* () {
      const roles = yield* AgentRole.Service
      // Unknown tool: no mapping at all.
      const unknown = yield* roles
        .assertCanUseTool({ agent: "agent_engineer", role: "engineer", tool: "no_such_tool" })
        .pipe(Effect.exit)
      expect(unknown._tag).toBe("Failure")

      // Known tool but capability not granted to the role.
      const denied = yield* roles
        .assertCanUseTool({ agent: "agent_reviewer", role: "reviewer", tool: "write" })
        .pipe(Effect.exit)
      expect(denied._tag).toBe("Failure")
    }))

  it.effect("read-only roles cannot use write, execute, or deployment capabilities", () =>
    Effect.gen(function* () {
      const roles = yield* AgentRole.Service
      for (const role of ["reviewer", "architect", "security"] as const) {
        expect(yield* roles.canUse(role, "filesystem:write")).toBe(false)
        expect(yield* roles.canUse(role, "terminal:execute")).toBe(false)
        expect(yield* roles.canUse(role, "deployment:request")).toBe(false)
        expect(yield* roles.canUse(role, "filesystem:read")).toBe(true)
      }
      // docs may write documentation but cannot execute or deploy.
      expect(yield* roles.canUse("docs", "filesystem:write")).toBe(true)
      expect(yield* roles.canUse("docs", "terminal:execute")).toBe(false)
      expect(yield* roles.canUse("docs", "deployment:request")).toBe(false)
    }))

  it.effect("operator can request deployment but cannot write or execute", () =>
    Effect.gen(function* () {
      const roles = yield* AgentRole.Service
      expect(yield* roles.canUse("operator", "deployment:request")).toBe(true)
      expect(yield* roles.canUse("operator", "filesystem:write")).toBe(false)
      expect(yield* roles.canUse("operator", "terminal:execute")).toBe(false)
    }))

  it.effect("deny by default: escalation to deploy/admin is not possible for any default role", () =>
    Effect.gen(function* () {
      const roles = yield* AgentRole.Service
      for (const role of ["architect", "engineer", "reviewer", "operator", "security", "docs"] as const) {
        expect(yield* roles.canUse(role, "deployment:request")).toBe(role === "operator")
        // No default role has a deploy-capable tool mapped; deployment:request only for operator.
      }
    }))

  it.effect("successful end-to-end delegated task: implement → QC review → acceptance → deploy", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service

      // 1. Architect delegates implementation to the engineer.
      const id = yield* delegation.createTask({
        title: "Implement feature",
        description: "Implement the new feature and add tests",
        delegatorId: "agent_architect",
        delegateeId: "agent_engineer",
        role: "engineer",
      })
      expect((yield* delegation.getTask(id))?.state).toBe("planned")

      // 2. Engineer implements the work.
      yield* delegation.completeTask({
        taskId: id,
        actorId: "agent_engineer",
        result: "Feature implemented with tests",
      })
      expect((yield* delegation.getTask(id))?.state).toBe("implemented")

      // 3. Engineer submits for review and submits QC evidence.
      yield* delegation.submitReview({ taskId: id, actorId: "agent_engineer" })
      yield* qc.submitEvidence({
        taskId: id,
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json", "build.log"],
      })

      // 4. Independent reviewer reviews the QC evidence (passes).
      yield* qc.review({
        taskId: id,
        actorId: "agent_reviewer",
        decision: "passed",
        reason: "Tests pass, lint clean",
      })
      const verification = yield* qc.getVerification(id)
      expect(verification?.status).toBe("passed")
      expect(verification?.reviewerId).toBe("agent_reviewer")

      // 5. Reviewer accepts (delegation approve requires passed QC + evidence + non-delegatee).
      yield* delegation.approve({
        taskId: id,
        actorId: "agent_reviewer",
        evidence: ["independent review notes"],
        reason: "Approved",
      })
      expect((yield* delegation.getTask(id))?.state).toBe("approved")

      // 6. Operator deploys.
      yield* delegation.deploy({ taskId: id, actorId: "agent_operator" })
      expect((yield* delegation.getTask(id))?.state).toBe("deployed")
    }))
})
