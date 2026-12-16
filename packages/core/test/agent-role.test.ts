import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { AgentRole } from "../src/agent-role"
import { Bus } from "../src/bus"

describe("AgentRole", () => {
  test("getBinding returns the default binding for a known role", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const binding = yield* roleService.getBinding("engineer")
      expect(binding).toBeDefined()
      expect(binding.role).toBe("engineer")
      expect(binding.capabilities).toContain("filesystem")
      expect(binding.capabilities).toContain("subprocess")
      expect(binding.capabilities).not.toContain("deploy")
    }))

  test("getBinding returns undefined for unknown role", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const binding = yield* roleService.getBinding("nonexistent" as AgentRole.Role)
      expect(binding).toBeUndefined()
    }))

  test("canUse returns true for allowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUse("engineer", "filesystem")
      expect(allowed).toBe(true)
    }))

  test("canUse returns false for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUse("engineer", "deploy")
      expect(allowed).toBe(false)
    }))

  test("canUseAll returns true when all capabilities are allowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem", "subprocess"])
      expect(allowed).toBe(true)
    }))

  test("canUseAll returns false when any capability is disallowed", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const allowed = yield* roleService.canUseAll("engineer", ["filesystem", "deploy"])
      expect(allowed).toBe(false)
    }))

  test("assertCanUse succeeds for allowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUse("reviewer", "filesystem")
    }))

  test("assertCanUse fails for disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService.assertCanUse("reviewer", "deploy").pipe(
        Effect.exit,
      )
      expect(result._tag).toBe("Failure")
    }))

  test("assertCanUseAll succeeds for all allowed capabilities", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      yield* roleService.assertCanUseAll("architect", ["network", "filesystem"])
    }))

  test("assertCanUseAll fails for any disallowed capability", () =>
    Effect.gen(function* () {
      const roleService = yield* AgentRole.Service
      const result = yield* roleService
        .assertCanUseAll("docs", ["filesystem", "admin"])
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))
})

