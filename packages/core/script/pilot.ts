#!/usr/bin/env bun
/**
 * Phase 25 internal simulated pilot runner.
 *
 * Executes deterministic synthetic workflow scenarios against a temporary local SQLite file and prints progress,
 * audit, and wall-clock metrics. This is an internal engineering validation harness, NOT a real-user or external
 * customer pilot. It never contacts production, billing, DNS, or external services.
 */
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Context, Effect, Layer } from "effect"
import { Agent } from "../src/agent.js"
import { AgentRole } from "../src/agent-role.js"
import { Audit } from "../src/audit.js"
import { Bus } from "../src/bus.js"
import { Database } from "../src/database/database.js"
import { Delegation } from "../src/delegation.js"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { QC } from "../src/qc.js"
import { Workflow } from "../src/workflow.js"
import { formatPilotReport, PILOT_AGENT_ROLES, runPilot } from "../src/workflow/pilot.js"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"

const json = process.argv.includes("--json")

const pilotAgentLayer = Layer.mock(Agent.Service, {
  get: (id: string) => {
    const role = PILOT_AGENT_ROLES[id]
    if (role === undefined) return Effect.succeed(undefined as Agent.Info | undefined)
    return Effect.succeed(
      Agent.Info.make({
        id: Agent.ID.make(id),
        name: Agent.Name.make(id),
        request: { settings: {}, headers: {}, body: {} },
        mode: "primary",
        hidden: false,
        permissions: [],
        role,
      }),
    )
  },
})

const graphLayer = (database: Context.Context<Database.Service>) =>
  AppNodeBuilder.build(
    LayerNode.group([AgentRole.node, Agent.node, Bus.node, Audit.node, Delegation.node, QC.node, Workflow.node]),
    [Database.node.replace(Layer.succeedContext(database)), Agent.node.replace(pilotAgentLayer)],
  )

const program = Effect.gen(function* () {
  const root = yield* Effect.promise(() => mkdtemp(path.join(tmpdir(), "umba-phase25-pilot-")))
  try {
    return yield* Effect.gen(function* () {
      const file = path.join(root, "pilot.sqlite")
      const databaseLayer = Database.layer({ path: file }).pipe(
        Layer.provide(Global.layerWith({ data: path.join(root, "data"), config: path.join(root, "config") })),
      )
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(graphLayer(database))
          const workflow = Context.get(context, Workflow.Service)
          const audit = Context.get(context, Audit.Service)
          return yield* runPilot({ workflow, audit })
        }),
      )
    }).pipe(Effect.ensuring(Effect.promise(() => rm(root, { recursive: true, force: true }).catch(() => undefined))))
  } catch (error) {
    yield* Effect.promise(() => rm(root, { recursive: true, force: true }).catch(() => undefined))
    return yield* Effect.fail(error)
  }
})

const report = await Effect.runPromise(program)
console.log(json ? JSON.stringify(report, null, 2) : formatPilotReport(report))
if (report.failed > 0) process.exitCode = 1
