import { Effect } from "effect"
import { describe, expect } from "bun:test"
import { testEffect } from "./lib/effect"
import { QC } from "../src/qc"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { TestDatabase } from "./lib/database"

const testLayer = AppNodeBuilder.build(LayerNode.group([QC.node]), [TestDatabase.replacement])
const it = testEffect(testLayer)

describe("QC", () => {
  it.effect("submitEvidence creates a pending verification", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_1",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json", "lint.json"],
      })

      const verification = yield* qc.getVerification("task_1")
      expect(verification).toBeDefined()
      expect(verification?.taskId).toBe("task_1")
      expect(verification?.status).toBe("pending")
      expect(verification?.submitterId).toBe("agent_engineer")
      expect(verification?.evidenceRefs).toEqual(["test-results.json", "lint.json"])
      expect(verification?.reviewerId).toBeNull()
    }))

  it.effect("submitEvidence upserts: re-submitting keeps the original created time", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_2",
        actorId: "agent_engineer",
        evidenceRefs: ["a.json"],
      })
      const first = yield* qc.getVerification("task_2")
      yield* qc.submitEvidence({
        taskId: "task_2",
        actorId: "agent_engineer",
        evidenceRefs: ["a.json", "b.json"],
      })
      const second = yield* qc.getVerification("task_2")
      expect(second?.evidenceRefs).toEqual(["a.json", "b.json"])
      expect(second?.status).toBe("pending")
      expect(second?.createdAt).toEqual(first?.createdAt)
    }))

  it.effect("review requires a verifier different from the submitter (no self-review)", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_3",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json"],
      })

      const result = yield* qc
        .review({ taskId: "task_3", actorId: "agent_engineer", decision: "passed" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("review lets an independent reviewer pass evidence: pending → passed", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_4",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json"],
      })
      yield* qc.review({
        taskId: "task_4",
        actorId: "agent_reviewer",
        decision: "passed",
        reason: "All green",
      })

      const verification = yield* qc.getVerification("task_4")
      expect(verification?.status).toBe("passed")
      expect(verification?.reviewerId).toBe("agent_reviewer")
      expect(verification?.decision).toBe("passed")
      expect(verification?.reviewedAt).toBeDefined()
    }))

  it.effect("review can fail evidence: pending → failed", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_5",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json"],
      })
      yield* qc.review({
        taskId: "task_5",
        actorId: "agent_reviewer",
        decision: "failed",
        reason: "Tests red",
      })

      const verification = yield* qc.getVerification("task_5")
      expect(verification?.status).toBe("failed")
      expect(verification?.decision).toBe("failed")
    }))

  it.effect("accept requires a passed review", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_6",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json"],
      })
      yield* qc.review({
        taskId: "task_6",
        actorId: "agent_reviewer",
        decision: "failed",
        reason: "Tests red",
      })

      const result = yield* qc.accept({ taskId: "task_6", actorId: "agent_operator" }).pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
    }))

  it.effect("accept accepts a passed review: passed → accepted", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({
        taskId: "task_7",
        actorId: "agent_engineer",
        evidenceRefs: ["test-results.json"],
      })
      yield* qc.review({
        taskId: "task_7",
        actorId: "agent_reviewer",
        decision: "passed",
        reason: "All green",
      })
      yield* qc.accept({ taskId: "task_7", actorId: "agent_operator" })

      const verification = yield* qc.getVerification("task_7")
      expect(verification?.status).toBe("accepted")
    }))

  it.effect("getVerification returns undefined for unknown task", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const verification = yield* qc.getVerification("no-such-task")
      expect(verification).toBeUndefined()
    }))

  it.effect("listVerifications returns all verifications", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({ taskId: "task_a", actorId: "agent_engineer", evidenceRefs: ["x.json"] })
      yield* qc.submitEvidence({ taskId: "task_b", actorId: "agent_engineer", evidenceRefs: ["y.json"] })
      const verifications = yield* qc.listVerifications()
      expect(verifications.length).toBeGreaterThanOrEqual(2)
    }))
})
