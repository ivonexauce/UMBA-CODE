import { Effect } from "effect"
import { describe, expect } from "bun:test"
import { testEffect } from "./lib/effect"
import { AgentRole } from "../src/agent-role"
import { Bus } from "../src/bus"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"

const testLayer = AppNodeBuilder.build(LayerNode.group([AgentRole.node, Bus.node]))
const it = testEffect(testLayer)

describe("AgentRole", () => {
  it.effect("getBinding returns the default binding for a known role", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const binding = yield* roleService.getBinding("engineer")
      expect(binding).toBeDefined()
      if (binding) {
        expect(binding.role).toBe("engineer")
        expect(binding.capabilities).toContain("filesystem:read")
        expect(binding.capabilities).toContain("filesystem:write")
        expect(binding.capabilities).toContain("terminal:execute")
        expect(binding.capabilities).not.toContain("network:access")
        expect(binding.capabilities).not.toContain("deployment:request")
      }
    }))

  it.effect("getBinding returns undefined for unknown role", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const binding = yield* roleService.getBinding("nonexistent" as AgentRole.Role)
      expect(binding).toBeUndefined()
    }))

  it.effect("canUse returns true for allowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUse("engineer", "filesystem:write")
      expect(allowed).toBe(true)
    }))

  it.effect("canUse returns false for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUse("engineer", "deployment:request")
      expect(allowed).toBe(false)
    }))

  it.effect("canUseAll returns true when all capabilities are allowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem:read", "filesystem:write"])
      expect(allowed).toBe(true)
    }))

  it.effect("canUseAll returns false when any capability is disallowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem:write", "deployment:request"])
      expect(allowed).toBe(false)
    }))

  it.effect("assertCanUse succeeds for allowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUse("reviewer", "filesystem:read")
    }))

  it.effect("assertCanUse fails for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService.assertCanUse("reviewer", "filesystem:write").pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("assertCanUseAll succeeds for all allowed capabilities", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUseAll("architect", ["filesystem:read", "network:access"])
    }))

  it.effect("assertCanUseAll fails for any disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService.assertCanUseAll("docs", ["filesystem:write", "terminal:execute"]).pipe(
        Effect.exit,
      )
      expect(result._tag).toBe("Failure")
    }))

  it.effect("assertCanUseTool grants a mapped capability the role allows", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const capability = yield* roleService.assertCanUseTool({
        agent: "agent_engineer",
        role: "engineer",
        tool: "write",
      })
      expect(capability).toBe("filesystem:write")
    }))

  it.effect("assertCanUseTool denies a tool with no capability mapping", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService
        .assertCanUseTool({ agent: "agent_engineer", role: "engineer", tool: "unknown_tool" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("assertCanUseTool denies a capability the role lacks", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      // reviewer has no filesystem:write
      const result = yield* roleService
        .assertCanUseTool({ agent: "agent_reviewer", role: "reviewer", tool: "write" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("read-only roles cannot use write or execute capabilities", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      for (const role of ["reviewer", "architect", "security"] as const) {
        expect(yield* roleService.canUse(role, "filesystem:write")).toBe(false)
        expect(yield* roleService.canUse(role, "terminal:execute")).toBe(false)
        expect(yield* roleService.canUse(role, "deployment:request")).toBe(false)
      }
    }))

  it.effect("operator cannot write files or execute commands", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      expect(yield* roleService.canUse("operator", "filesystem:write")).toBe(false)
      expect(yield* roleService.canUse("operator", "terminal:execute")).toBe(false)
      expect(yield* roleService.canUse("operator", "deployment:request")).toBe(true)
    }))

  it.effect("default bindings are immutable and unchanged by lookup", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const first = yield* roleService.getBinding("engineer")
      const second = yield* roleService.getBinding("engineer")
      expect(first).toEqual(second)
    }))
})
