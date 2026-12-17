import { Context, Effect, Exit, Fiber, Layer, Schema, Stream } from "effect"
import { describe, expect } from "bun:test"
import { Database as Sqlite } from "bun:sqlite"
import path from "node:path"
import { sql } from "drizzle-orm"
import { testEffect } from "./lib/effect"
import { TestDatabase } from "./lib/database"
import { tmpdirScoped } from "./fixture/tmpdir"
import { toolNodeReplacements } from "./lib/tool"
import { AgentRole } from "../src/agent-role"
import { Agent } from "../src/agent"
import { Audit } from "../src/audit"
import { Bus } from "../src/bus"
import { Database } from "../src/database/database"
import { Delegation } from "../src/delegation"
import { QC } from "../src/qc"
import { Tool } from "../src/tool"
import { Permission } from "../src/permission"
import { PluginHooks } from "../src/plugin/hooks"
import { CodeModeSnapshotFile } from "../src/codemode/snapshot-file"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Global } from "@opencode/util/global"
import { Session } from "../src/session"
import { SessionMessage } from "../src/session/message"
import type { Info } from "@opencode/schema/tool"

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

const agentRoles: Record<string, AgentRole.Role> = {
  agent_engineer: "engineer",
  agent_reviewer: "reviewer",
  agent_architect: "architect",
  agent_operator: "operator",
  agent_security: "security",
  agent_docs: "docs",
}

const agentLayer = Layer.mock(Agent.Service, {
  get: (id: string) => {
    const role = agentRoles[id]
    if (role === undefined) return Effect.succeed(undefined as Agent.Info | undefined)
    return Effect.succeed(agentWithRole(id, role))
  },
})

const coreLayer = AppNodeBuilder.build(
  LayerNode.group([AgentRole.node, Agent.node, Bus.node, Audit.node, Delegation.node, QC.node]),
  [TestDatabase.replacement, Agent.node.replace(agentLayer)],
)
const it = testEffect(coreLayer)
const live = it.live

const toolLayer = AppNodeBuilder.build(
  LayerNode.group([
    Tool.node,
    PluginHooks.node,
    Bus.node,
    CodeModeSnapshotFile.node,
    AgentRole.node,
    Audit.node,
    Agent.node,
  ]),
  [...toolNodeReplacements(), TestDatabase.replacement, Agent.node.replace(agentLayer)],
)
const toolIt = testEffect(toolLayer)
// File-backed graphs must not run inside the shared in-memory test graph: global nodes memoize across nested builds.
const fileIt = testEffect(Layer.empty as Layer.Layer<never>)

const auditFor = (entries: ReadonlyArray<Audit.Info>, target: string) =>
  entries.filter((entry) => entry.target === target)

const readyForApproval = (delegation: Delegation.Interface, qc: QC.Interface, taskId: string) =>
  Effect.gen(function* () {
    yield* delegation.completeTask({ taskId, actorId: "agent_engineer", result: "implemented" })
    yield* delegation.submitReview({ taskId, actorId: "agent_engineer" })
    yield* qc.submitEvidence({ taskId, actorId: "agent_engineer", evidenceRefs: ["test-results.json"] })
    yield* qc.review({ taskId, actorId: "agent_reviewer", decision: "passed", reason: "Tests pass" })
  })

const createEngineerTask = (delegation: Delegation.Interface) =>
  delegation.createTask({
    title: "Implement feature",
    description: "Implement and test the feature",
    delegatorId: "agent_architect",
    delegateeId: "agent_engineer",
    role: "engineer",
  })

const fileGraph = (context: Context.Context<Database.Service>) =>
  AppNodeBuilder.build(
    LayerNode.group([AgentRole.node, Agent.node, Bus.node, Audit.node, Delegation.node, QC.node]),
    [Database.node.replace(Layer.succeedContext(context)), Agent.node.replace(agentLayer)],
  )

// ---------------------------------------------------------------------------
// Workforce qualification: runtime tool-capability enforcement (Stage 1)
// ---------------------------------------------------------------------------

const sessionID = Session.ID.make("ses_phase24")
const messageID = SessionMessage.ID.make("msg_phase24")
const writeCalls: string[] = []
const nestedWriteCalls: string[] = []

const simpleTool = (name: string, onExecute?: () => void): Info => ({
  name,
  description: `${name} tool`,
  input: Schema.Struct({ text: Schema.String }),
  output: Schema.Struct({ text: Schema.String }),
  execute: ({ text }) =>
    Effect.sync(() => {
      onExecute?.()
      return { output: { text }, content: text }
    }),
})

const register = (registry: Tool.Interface, tools: ReadonlyArray<Info>) =>
  registry.transform((editor) => {
    for (const tool of tools) editor.add(tool)
  })

const attempt = (
  registry: Tool.Interface,
  agent: string,
  name: string,
  input: unknown,
  id = `call-${name}`,
) =>
  registry.snapshot().pipe(
    Effect.flatMap((snapshot) =>
      snapshot.execute({
        sessionID,
        agent: Agent.ID.make(agent),
        messageID,
        call: { type: "tool-call", id: Tool.CallID.make(id), name, input },
      }),
    ),
    Effect.map((result) => ({ ok: true as const, result })),
    Effect.catchTag("Tool.Error", (error) => Effect.succeed({ ok: false as const, message: error.message })),
  )

describe("Phase24 workforce qualification — tool boundary", () => {
  toolIt.effect("engineer can execute a mapped write tool and the grant is audited", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      const audit = yield* Audit.Service
      writeCalls.length = 0
      yield* register(registry, [simpleTool("write", () => writeCalls.push("write"))])

      const result = yield* attempt(registry, "agent_engineer", "write", { text: "ok" })
      expect(result.ok).toBe(true)
      expect(writeCalls).toEqual(["write"])

      const entries = yield* audit.list({ action: "tool.execute", actorID: "agent_engineer" })
      const allow = entries.find((entry) => entry.effect === "allow")
      expect(allow?.actorRole).toBe("engineer")
      expect(allow?.target).toBe("write")
    }),
  )

  toolIt.effect("read-only reviewer cannot execute a write tool; denial is audited and the tool never runs", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      const audit = yield* Audit.Service
      writeCalls.length = 0
      yield* register(registry, [simpleTool("write", () => writeCalls.push("write"))])

      const result = yield* attempt(registry, "agent_reviewer", "write", { text: "no" })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.message).toContain("filesystem:write")
      expect(writeCalls).toEqual([])

      const entries = yield* audit.list({ action: "tool.execute", actorID: "agent_reviewer" })
      expect(entries.some((entry) => entry.effect === "deny" && entry.reason === "capability_not_granted")).toBe(true)
    }),
  )

  toolIt.effect("unmapped tools are denied by default with tool_not_mapped", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      const audit = yield* Audit.Service
      yield* register(registry, [simpleTool("mystery_tool")])

      const result = yield* attempt(registry, "agent_engineer", "mystery_tool", { text: "x" })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.message).toContain("no capability mapping")

      const entries = yield* audit.list({ action: "tool.execute", actorID: "agent_engineer" })
      expect(entries.some((entry) => entry.effect === "deny" && entry.reason === "tool_not_mapped")).toBe(true)
    }),
  )

  toolIt.effect("agents without a declared role are not enforced (legacy compatibility)", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      writeCalls.length = 0
      yield* register(registry, [simpleTool("write", () => writeCalls.push("legacy"))])

      const result = yield* attempt(registry, "agent_unroled", "write", { text: "legacy" })
      expect(result.ok).toBe(true)
      expect(writeCalls).toEqual(["legacy"])
    }),
  )

  toolIt.effect("nested tool.call from an allowed tool is still capability-checked", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      nestedWriteCalls.length = 0
      const readWithNestedWrite: Info = {
        name: "read",
        description: "Reads then calls a nested write",
        input: Schema.Struct({ text: Schema.String }),
        output: Schema.Struct({ text: Schema.String }),
        execute: (_input, context) =>
          Effect.gen(function* () {
            const nested = yield* context.tool.call("write", { text: "nested" })
            return { output: { text: "read" }, content: typeof nested.content === "string" ? nested.content : "nested" }
          }),
      }
      yield* register(registry, [
        simpleTool("write", () => nestedWriteCalls.push("write")),
        readWithNestedWrite,
      ])

      const reviewer = yield* attempt(registry, "agent_reviewer", "read", { text: "x" })
      expect(reviewer.ok).toBe(false)
      expect(nestedWriteCalls).toEqual([])

      const engineer = yield* attempt(registry, "agent_engineer", "read", { text: "x" })
      expect(engineer.ok).toBe(true)
      expect(nestedWriteCalls).toEqual(["write"])
    }),
  )

  toolIt.effect("Code Mode execution is capability-checked per tool", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      writeCalls.length = 0
      yield* register(registry, [simpleTool("write", () => writeCalls.push("codemode"))])

      const run = (agent: string) =>
        registry.check({
          code: 'return await tools.write({ text: "cm" })',
          tools: ["write"],
          bindings: {},
          policy: Permission.Policy.empty,
          limits: {},
          context: {
            sessionID,
            agent: Agent.ID.make(agent),
            messageID,
            progress: () => Effect.void,
          },
        })

      const denied = yield* run("agent_reviewer")
      expect(denied.ok).toBe(false)
      expect(JSON.stringify(denied)).toContain("filesystem:write")
      expect(writeCalls).toEqual([])

      const allowed = yield* run("agent_engineer")
      expect(allowed.ok).toBe(true)
      expect(writeCalls).toEqual(["codemode"])
    }),
  )

  toolIt.effect("durable tools are denied before their start phase runs", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      let started = 0
      const durableShell: Info = {
        name: "shell",
        description: "Durable shell",
        input: Schema.Struct({ text: Schema.String }),
        output: undefined,
        execute: Tool.durable({
          start: ({ text }) =>
            Effect.sync(() => {
              started += 1
              return { text }
            }),
          wait: (data) => Effect.succeed({ content: data.text }),
          cancel: () => Effect.void,
        }),
      }
      yield* register(registry, [durableShell])

      const denied = yield* attempt(registry, "agent_reviewer", "shell", { text: "x" })
      expect(denied.ok).toBe(false)
      expect(started).toBe(0)

      const allowed = yield* attempt(registry, "agent_engineer", "shell", { text: "ran" })
      expect(allowed.ok).toBe(true)
      expect(started).toBe(1)
    }),
  )

  toolIt.effect("operator cannot write or execute (no filesystem:write / terminal:execute)", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      writeCalls.length = 0
      yield* register(registry, [simpleTool("write", () => writeCalls.push("write"))])
      const write = yield* attempt(registry, "agent_operator", "write", { text: "x" })
      const shell = yield* attempt(registry, "agent_operator", "shell", { text: "x" })
      expect(write.ok).toBe(false)
      expect(shell.ok).toBe(false)
      expect(writeCalls).toEqual([])
    }),
  )
})

// ---------------------------------------------------------------------------
// Delegation reliability (Stage 2)
// ---------------------------------------------------------------------------

describe("Phase24 delegation reliability", () => {
  it.effect("concurrent completeTask calls have exactly one winner (duplicate operation protection)", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)

      const exits = yield* Effect.all(
        [
          delegation.completeTask({ taskId, actorId: "agent_engineer", result: "first" }).pipe(Effect.exit),
          delegation.completeTask({ taskId, actorId: "agent_engineer", result: "second" }).pipe(Effect.exit),
        ],
        { concurrency: 2 },
      )
      const successes = exits.filter((exit) => Exit.isSuccess(exit)).length
      expect(successes).toBe(1)

      const task = yield* delegation.getTask(taskId)
      expect(task?.state).toBe("implemented")

      const entries = auditFor(yield* audit.list({ action: "delegation.transition" }), taskId)
      expect(entries.filter((entry) => entry.effect === "allow").length).toBe(1)
      expect(entries.filter((entry) => entry.effect === "deny").length).toBeGreaterThanOrEqual(1)
    }),
  )

  it.effect("a repeated transition is rejected as a duplicate and does not duplicate audit", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)

      yield* delegation.completeTask({ taskId, actorId: "agent_engineer", result: "done" })
      const duplicate = yield* delegation
        .completeTask({ taskId, actorId: "agent_engineer", result: "again" })
        .pipe(Effect.exit)
      expect(duplicate._tag).toBe("Failure")
      expect((yield* delegation.getTask(taskId))?.result).toBe("done")

      const entries = auditFor(yield* audit.list({ action: "delegation.transition" }), taskId)
      expect(entries.filter((entry) => entry.effect === "allow").length).toBe(1)
      const denied = entries.find((entry) => entry.effect === "deny")
      expect(denied?.reason).toContain("duplicate transition")
    }),
  )

  it.effect("retrying a terminal transition is rejected and keeps a single allow audit", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)

      yield* delegation.cancel({ taskId, actorId: "agent_architect", reason: "Superseded" })
      const retry = yield* delegation
        .cancel({ taskId, actorId: "agent_architect", reason: "Retried" })
        .pipe(Effect.exit)
      expect(retry._tag).toBe("Failure")

      const entries = auditFor(yield* audit.list({ action: "delegation.transition" }), taskId)
      expect(
        entries.filter((entry) => entry.effect === "allow" && entry.metadata?.toState === "cancelled").length,
      ).toBe(1)
      expect(entries.some((entry) => entry.effect === "deny" && entry.reason?.includes("terminal"))).toBe(true)
    }),
  )

  it.effect("every transition audit records the actor's resolved role", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)
      yield* delegation.completeTask({ taskId, actorId: "agent_engineer", result: "done" })

      const start = auditFor(yield* audit.list({ action: "delegation.start" }), taskId)
      expect(start[0]?.actorID).toBe("agent_architect")
      expect(start[0]?.actorRole).toBe("architect")

      const transition = auditFor(yield* audit.list({ action: "delegation.transition" }), taskId)
      const implemented = transition.find((entry) => entry.metadata?.toState === "implemented")
      expect(implemented?.actorID).toBe("agent_engineer")
      expect(implemented?.actorRole).toBe("engineer")
    }),
  )

  it.effect("an unauthorized actor is denied and the denial is audited with the actor role", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)

      const result = yield* delegation
        .completeTask({ taskId, actorId: "agent_reviewer", result: "not mine" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
      expect((yield* delegation.getTask(taskId))?.state).toBe("planned")

      const denied = auditFor(yield* audit.list({ action: "delegation.authorize" }), taskId)
      expect(denied.length).toBe(1)
      expect(denied[0]?.effect).toBe("deny")
      expect(denied[0]?.actorID).toBe("agent_reviewer")
      expect(denied[0]?.actorRole).toBe("reviewer")
    }),
  )

  it.effect("bounded rework loop works and terminal states protect against further transitions", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const taskId = yield* createEngineerTask(delegation)

      yield* delegation.completeTask({ taskId, actorId: "agent_engineer", result: "v1" })
      yield* delegation.submitReview({ taskId, actorId: "agent_engineer" })
      yield* delegation.requestRevision({ taskId, actorId: "agent_reviewer", reason: "Add tests" })
      expect((yield* delegation.getTask(taskId))?.state).toBe("revision_required")
      yield* delegation.reworkImplement({ taskId, actorId: "agent_engineer", result: "v2" })

      // Second rework cycle is bounded by the same validated transitions.
      yield* delegation.submitReview({ taskId, actorId: "agent_engineer" })
      yield* delegation.requestRevision({ taskId, actorId: "agent_reviewer", reason: "Still failing" })
      yield* delegation.reworkImplement({ taskId, actorId: "agent_engineer", result: "v3" })
      yield* delegation.submitReview({ taskId, actorId: "agent_engineer" })
      yield* qc.submitEvidence({ taskId, actorId: "agent_engineer", evidenceRefs: ["tests.json"] })
      yield* qc.review({ taskId, actorId: "agent_reviewer", decision: "passed", reason: "Green" })
      yield* delegation.approve({ taskId, actorId: "agent_reviewer", evidence: ["tests.json"] })
      expect((yield* delegation.getTask(taskId))?.state).toBe("approved")

      // Approved cannot go backwards to rework; only reject/cancel/deploy are allowed.
      const backwards = yield* delegation
        .requestRevision({ taskId, actorId: "agent_reviewer", reason: "late" })
        .pipe(Effect.exit)
      expect(backwards._tag).toBe("Failure")

      yield* delegation.deploy({ taskId, actorId: "agent_operator" })
      expect((yield* delegation.getTask(taskId))?.state).toBe("deployed")

      const afterTerminal = yield* delegation
        .reject({ taskId, actorId: "agent_architect", reason: "late" })
        .pipe(Effect.exit)
      expect(afterTerminal._tag).toBe("Failure")
      expect((yield* delegation.getTask(taskId))?.state).toBe("deployed")
    }),
  )

  it.effect("approval rejects empty or blank evidence and stays in reviewed", () =>
    Effect.gen(function* () {
      const delegation = yield* Delegation.Service
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      const taskId = yield* createEngineerTask(delegation)
      yield* readyForApproval(delegation, qc, taskId)

      const empty = yield* delegation
        .approve({ taskId, actorId: "agent_reviewer", evidence: [] })
        .pipe(Effect.exit)
      expect(empty._tag).toBe("Failure")
      const blank = yield* delegation
        .approve({ taskId, actorId: "agent_reviewer", evidence: ["   "] })
        .pipe(Effect.exit)
      expect(blank._tag).toBe("Failure")
      expect((yield* delegation.getTask(taskId))?.state).toBe("reviewed")

      const denies = yield* audit.list({ action: "delegation.approve", effect: "deny" })
      expect(denies.filter((entry) => entry.target === taskId).length).toBe(2)

      yield* delegation.approve({ taskId, actorId: "agent_reviewer", evidence: ["tests.json"] })
      expect((yield* delegation.getTask(taskId))?.state).toBe("approved")
    }),
  )

  fileIt.effect("delegation, QC verification and audit survive a service restart", () =>
    Effect.gen(function* () {
      const root = (yield* tmpdirScoped()).path
      const file = path.join(root, "phase24.sqlite")
      const databaseLayer = Database.layer({ path: file }).pipe(
        Layer.provide(Global.layerWith({ data: path.join(root, "data"), config: path.join(root, "config") })),
      )
      const taskId = yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(fileGraph(database))
          const delegation = Context.get(context, Delegation.Service)
          const qc = Context.get(context, QC.Service)
          const id = yield* createEngineerTask(delegation)
          yield* readyForApproval(delegation, qc, id)
          return id
        }),
      )

      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(fileGraph(database))
          const delegation = Context.get(context, Delegation.Service)
          const qc = Context.get(context, QC.Service)
          const audit = Context.get(context, Audit.Service)

          expect((yield* delegation.getTask(taskId))?.state).toBe("reviewed")
          const verification = yield* qc.getVerification(taskId)
          expect(verification?.status).toBe("passed")
          expect(verification?.reviewerId).toBe("agent_reviewer")

          const audits = yield* audit.list()
          expect(audits.some((entry) => entry.action === "delegation.start" && entry.target === taskId)).toBe(true)
          expect(audits.some((entry) => entry.action === "qc.review" && entry.target === taskId)).toBe(true)

          // Operations continue from the recovered state.
          yield* delegation.approve({ taskId, actorId: "agent_reviewer", evidence: ["tests.json"] })
          expect((yield* delegation.getTask(taskId))?.state).toBe("approved")
        }),
      )
    }),
  )

  fileIt.effect("a database write failure is surfaced and leaves no partial state", () =>
    Effect.gen(function* () {
      const root = (yield* tmpdirScoped()).path
      const file = path.join(root, "phase24-lock.sqlite")
      const databaseLayer = Database.layer({ path: file }).pipe(
        Layer.provide(Global.layerWith({ data: path.join(root, "data"), config: path.join(root, "config") })),
      )
      yield* Effect.scoped(
        Effect.gen(function* () {
          const database = yield* Layer.build(databaseLayer)
          const context = yield* Layer.build(fileGraph(database))
          const delegation = Context.get(context, Delegation.Service)
          const audit = Context.get(context, Audit.Service)
          const db = Context.get(database, Database.Service).db
          yield* db.run(sql`PRAGMA busy_timeout = 0`).pipe(Effect.orDie)

          const holder = new Sqlite(file)
          holder.run("PRAGMA busy_timeout = 0")
          holder.run("BEGIN IMMEDIATE")
          const failure = yield* createEngineerTask(delegation).pipe(Effect.exit)
          holder.run("ROLLBACK")
          holder.close()
          expect(failure._tag).toBe("Failure")

          expect((yield* delegation.listTasks()).length).toBe(0)
          expect((yield* audit.list({ action: "delegation.start" })).length).toBe(0)

          const id = yield* createEngineerTask(delegation)
          expect((yield* delegation.getTask(id))?.state).toBe("planned")
        }),
      )
    }),
  )
})

// ---------------------------------------------------------------------------
// QC qualification restrictions (Stages 3 & 24.4)
// ---------------------------------------------------------------------------

describe("Phase24 QC qualification", () => {
  it.effect("evidence submission requires at least one evidence reference", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      const result = yield* qc
        .submitEvidence({ taskId: "qc_empty", actorId: "agent_engineer", evidenceRefs: [] })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
      expect(yield* qc.getVerification("qc_empty")).toBeUndefined()

      const blank = yield* qc
        .submitEvidence({ taskId: "qc_blank", actorId: "agent_engineer", evidenceRefs: ["  "] })
        .pipe(Effect.exit)
      expect(blank._tag).toBe("Failure")
      expect(yield* qc.getVerification("qc_blank")).toBeUndefined()

      const deny = yield* audit.list({ action: "qc.submit_evidence", effect: "deny" })
      expect(deny.some((entry) => entry.target === "qc_empty")).toBe(true)
      expect(deny.some((entry) => entry.target === "qc_blank")).toBe(true)
    }),
  )

  it.effect("self-review is denied and audited", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      yield* qc.submitEvidence({ taskId: "qc_self", actorId: "agent_reviewer", evidenceRefs: ["report.json"] })

      const result = yield* qc
        .review({ taskId: "qc_self", actorId: "agent_reviewer", decision: "passed" })
        .pipe(Effect.exit)
      expect(result._tag).toBe("Failure")
      expect((yield* qc.getVerification("qc_self"))?.status).toBe("pending")

      const deny = yield* audit.list({ action: "qc.review", effect: "deny" })
      expect(deny.some((entry) => entry.actorID === "agent_reviewer" && entry.actorRole === "reviewer")).toBe(true)
    }),
  )

  it.effect("roles outside reviewer/architect/security cannot review", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      yield* qc.submitEvidence({ taskId: "qc_role", actorId: "agent_engineer", evidenceRefs: ["tests.json"] })
      const operator = yield* qc
        .review({ taskId: "qc_role", actorId: "agent_operator", decision: "passed" })
        .pipe(Effect.exit)
      expect(operator._tag).toBe("Failure")

      yield* qc.review({ taskId: "qc_role", actorId: "agent_architect", decision: "passed", reason: "ok" })
      expect((yield* qc.getVerification("qc_role"))?.reviewerId).toBe("agent_architect")
    }),
  )

  it.effect("acceptance is restricted and accepted is terminal", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      yield* qc.submitEvidence({ taskId: "qc_accept", actorId: "agent_engineer", evidenceRefs: ["tests.json"] })

      // No passed review yet.
      const noPass = yield* qc.accept({ taskId: "qc_accept", actorId: "agent_reviewer" }).pipe(Effect.exit)
      expect(noPass._tag).toBe("Failure")

      yield* qc.review({ taskId: "qc_accept", actorId: "agent_reviewer", decision: "passed", reason: "ok" })

      // Submitter cannot accept own work; non-reviewer roles cannot accept.
      const selfAccept = yield* qc.accept({ taskId: "qc_accept", actorId: "agent_engineer" }).pipe(Effect.exit)
      expect(selfAccept._tag).toBe("Failure")
      const operatorAccept = yield* qc.accept({ taskId: "qc_accept", actorId: "agent_operator" }).pipe(Effect.exit)
      expect(operatorAccept._tag).toBe("Failure")

      yield* qc.accept({ taskId: "qc_accept", actorId: "agent_reviewer" })
      expect((yield* qc.getVerification("qc_accept"))?.status).toBe("accepted")

      const secondAccept = yield* qc.accept({ taskId: "qc_accept", actorId: "agent_reviewer" }).pipe(Effect.exit)
      expect(secondAccept._tag).toBe("Failure")
      const reReview = yield* qc
        .review({ taskId: "qc_accept", actorId: "agent_reviewer", decision: "failed" })
        .pipe(Effect.exit)
      expect(reReview._tag).toBe("Failure")
      const resubmit = yield* qc
        .submitEvidence({ taskId: "qc_accept", actorId: "agent_engineer", evidenceRefs: ["more.json"] })
        .pipe(Effect.exit)
      expect(resubmit._tag).toBe("Failure")
      expect((yield* qc.getVerification("qc_accept"))?.status).toBe("accepted")

      const acceptAudits = yield* audit.list({ action: "qc.accept" })
      const allowed = acceptAudits.find((entry) => entry.effect === "allow")
      expect(allowed?.actorID).toBe("agent_reviewer")
      expect(allowed?.actorRole).toBe("reviewer")
      expect(acceptAudits.filter((entry) => entry.effect === "deny").length).toBeGreaterThanOrEqual(3)
    }),
  )

  it.effect("concurrent reviews have exactly one winner and the loser denial is audited", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      yield* qc.submitEvidence({ taskId: "qc_race_review", actorId: "agent_engineer", evidenceRefs: ["t.json"] })

      const exits = yield* Effect.all(
        [
          qc.review({ taskId: "qc_race_review", actorId: "agent_reviewer", decision: "passed" }).pipe(Effect.exit),
          qc.review({ taskId: "qc_race_review", actorId: "agent_security", decision: "failed" }).pipe(Effect.exit),
        ],
        { concurrency: 2 },
      )
      expect(exits.filter((exit) => Exit.isSuccess(exit)).length).toBe(1)

      const verification = yield* qc.getVerification("qc_race_review")
      expect(["passed", "failed"]).toContain(verification?.status ?? "")
      expect(["agent_reviewer", "agent_security"]).toContain(verification?.reviewerId ?? "")

      const entries = (yield* audit.list({ action: "qc.review" })).filter((e) => e.target === "qc_race_review")
      expect(entries.filter((entry) => entry.effect === "allow").length).toBe(1)
      expect(entries.filter((entry) => entry.effect === "deny").length).toBeGreaterThanOrEqual(1)
    }),
  )

  it.effect("concurrent acceptances have exactly one winner and the loser denial is audited", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      yield* qc.submitEvidence({ taskId: "qc_race_accept", actorId: "agent_engineer", evidenceRefs: ["t.json"] })
      yield* qc.review({ taskId: "qc_race_accept", actorId: "agent_reviewer", decision: "passed", reason: "ok" })

      const exits = yield* Effect.all(
        [
          qc.accept({ taskId: "qc_race_accept", actorId: "agent_reviewer" }).pipe(Effect.exit),
          qc.accept({ taskId: "qc_race_accept", actorId: "agent_security" }).pipe(Effect.exit),
        ],
        { concurrency: 2 },
      )
      expect(exits.filter((exit) => Exit.isSuccess(exit)).length).toBe(1)
      expect((yield* qc.getVerification("qc_race_accept"))?.status).toBe("accepted")

      const entries = (yield* audit.list({ action: "qc.accept" })).filter((e) => e.target === "qc_race_accept")
      expect(entries.filter((entry) => entry.effect === "allow").length).toBe(1)
      expect(entries.filter((entry) => entry.effect === "deny").length).toBeGreaterThanOrEqual(1)
    }),
  )

  it.effect("review and accept audit rows carry actor role, reviewer identity and decision", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const audit = yield* Audit.Service
      yield* qc.submitEvidence({ taskId: "qc_audit", actorId: "agent_engineer", evidenceRefs: ["tests.json"] })
      yield* qc.review({ taskId: "qc_audit", actorId: "agent_security", decision: "passed", reason: "Secure" })
      yield* qc.accept({ taskId: "qc_audit", actorId: "agent_reviewer" })

      const reviews = (yield* audit.list({ action: "qc.review" })).filter((e) => e.target === "qc_audit")
      expect(reviews.length).toBe(1)
      expect(reviews[0]?.actorRole).toBe("security")
      expect(reviews[0]?.metadata).toMatchObject({ decision: "passed", submitterId: "agent_engineer" })

      const accepts = (yield* audit.list({ action: "qc.accept" })).filter((e) => e.target === "qc_audit")
      expect(accepts.length).toBe(1)
      expect(accepts[0]?.actorRole).toBe("reviewer")
      expect(accepts[0]?.metadata).toMatchObject({ reviewerId: "agent_security" })
    }),
  )

  live("QC subscribe streams verification changes", () =>
    Effect.gen(function* () {
      const qc = yield* QC.Service
      const stream = yield* qc.subscribe()
      const fiber = yield* stream.pipe(Stream.take(3), Stream.runCollect, Effect.forkScoped)
      yield* Effect.sleep("50 millis")
      yield* qc.submitEvidence({ taskId: "qc_stream", actorId: "agent_engineer", evidenceRefs: ["t.json"] })
      yield* qc.review({ taskId: "qc_stream", actorId: "agent_reviewer", decision: "passed", reason: "ok" })
      yield* qc.accept({ taskId: "qc_stream", actorId: "agent_reviewer" })
      const events = yield* Fiber.join(fiber)
      expect(events.map((event) => event.status)).toEqual(["pending", "passed", "accepted"])
    }),
  )
})
