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
        expect(binding.capabilities).toContain("filesystem")
        expect(binding.capabilities).toContain("subprocess")
        expect(binding.capabilities).not.toContain("deploy")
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
      const allowed = yield* roleService.canUse("engineer", "filesystem")
      expect(allowed).toBe(true)
    }))

  it.effect("canUse returns false for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUse("engineer", "deploy")
      expect(allowed).toBe(false)
    }))

  it.effect("canUseAll returns true when all capabilities are allowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem", "subprocess"])
      expect(allowed).toBe(true)
    }))

  it.effect("canUseAll returns false when any capability is disallowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem", "deploy"])
      expect(allowed).toBe(false)
    }))

  it.effect("assertCanUse succeeds for allowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUse("reviewer", "filesystem")
    }))

  it.effect("assertCanUse fails for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService.assertCanUse("reviewer", "deploy").pipe(
        Effect.exit,
      )
      expect(result._tag).toBe("Failure")
    }))

  it.effect("assertCanUseAll succeeds for all allowed capabilities", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUseAll("architect", ["network", "filesystem"])
    }))

  it.effect("assertCanUseAll fails for any disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService
        .assertCanUseAll("docs", ["filesystem", "admin"])
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))
})
