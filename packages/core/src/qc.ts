export * as QC from "./qc.js"

import { randomUUID } from "node:crypto"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { and, eq, ne } from "drizzle-orm"
import { ephemeral } from "@opencode/schema/event"
import { optional } from "@opencode/schema/schema"
import { AgentRole } from "./agent-role.js"
import { Agent } from "./agent.js"
import { Audit } from "./audit.js"
import { AuditTable } from "./audit/sql.js"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { QcVerificationTable, type QcStatus, type QcDecision } from "./qc/sql.js"

export const Verification = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  submitterId: Schema.String,
  evidenceRefs: Schema.Array(Schema.String),
  status: Schema.Literals(["pending", "passed", "failed", "revision_required", "accepted"]),
  reviewerId: Schema.Union([Schema.String, Schema.Null]),
  decision: Schema.Union([Schema.Literals(["passed", "failed", "revision_required"]), Schema.Null]),
  reason: Schema.Union([Schema.String, Schema.Null]),
  reviewedAt: Schema.Number.pipe(optional),
  createdAt: Schema.Number,
})
export type Verification = typeof Verification.Type

type QcRow = {
  readonly id: string
  readonly task_id: string
  readonly submitter_id: string
  readonly evidence_refs: readonly string[]
  readonly status: QcStatus
  readonly reviewer_id: string | null
  readonly decision: QcDecision | null
  readonly reason: string | null
  readonly reviewed_at: number | null
  readonly time_created: number
  readonly time_updated: number
}

/** Roles permitted to independently review evidence or accept finished work. */
const REVIEWER_ROLES: readonly AgentRole.Role[] = ["reviewer", "architect", "security"]

/** Raised inside a verification transaction when the compare-and-set update matches no row (concurrent change). */
class QcConflict extends Error {
  readonly _tag = "QcConflict"
}

const VerificationSubmitted = ephemeral({
  type: "qc.verification.submitted",
  schema: Verification.fields,
})
const VerificationReviewed = ephemeral({
  type: "qc.verification.reviewed",
  schema: Verification.fields,
})
const VerificationAccepted = ephemeral({
  type: "qc.verification.accepted",
  schema: Verification.fields,
})

export interface Interface {
  /** Submit implementation evidence for a task (implementer). Status → pending. */
  readonly submitEvidence: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly evidenceRefs: readonly string[]
  }) => Effect.Effect<void, Error>
  /**
   * Independently review the evidence (reviewer must differ from the submitter). decision: passed | failed |
   * revision_required.
   */
  readonly review: (input: {
    readonly taskId: string
    readonly actorId: string
    readonly decision: QcDecision
    readonly reason?: string | null
  }) => Effect.Effect<void, Error>
  /** Final acceptance. Requires a passed review. Status → accepted. */
  readonly accept: (input: { readonly taskId: string; readonly actorId: string }) => Effect.Effect<void, Error>
  readonly getVerification: (taskId: string) => Effect.Effect<Verification | undefined>
  readonly listVerifications: () => Effect.Effect<Verification[]>
  readonly subscribe: () => Effect.Effect<Stream.Stream<Verification>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/QC") {}

const toVerification = (row: QcRow): Verification => ({
  id: row.id,
  taskId: row.task_id,
  submitterId: row.submitter_id,
  evidenceRefs: row.evidence_refs,
  status: row.status,
  reviewerId: row.reviewer_id,
  decision: row.decision,
  reason: row.reason,
  ...(row.reviewed_at !== null ? { reviewedAt: row.reviewed_at } : {}),
  createdAt: row.time_created,
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const bus = yield* Bus.Service
    const audit = Option.getOrUndefined(yield* Effect.serviceOption(Audit.Service))
    const agents = Option.getOrUndefined(yield* Effect.serviceOption(Agent.Service))

    const actorRole = (actorId: string): Effect.Effect<AgentRole.Role | undefined> =>
      agents === undefined
        ? Effect.succeed(undefined)
        : agents.get(actorId as Agent.ID).pipe(Effect.map((info) => info?.role))

    const auditDeny = (
      action: string,
      taskId: string,
      actorId: string,
      role: AgentRole.Role | undefined,
      reason: string,
      metadata?: Record<string, unknown>,
    ) =>
      audit === undefined
        ? Effect.void
        : audit
            .add({
              actorID: actorId,
              actorRole: role ?? null,
              action,
              target: taskId,
              effect: "deny",
              reason,
              metadata,
            })
            .pipe(Effect.asVoid)

    const deny = (
      message: string,
      action: string,
      taskId: string,
      actorId: string,
      role: AgentRole.Role | undefined,
      metadata?: Record<string, unknown>,
    ): Effect.Effect<never, Error> =>
      Effect.gen(function* () {
        yield* auditDeny(action, taskId, actorId, role, message, metadata)
        return yield* Effect.fail(new Error(message))
      })

    const requireVerification = (
      taskId: string,
      action: string,
      actorId: string,
      role: AgentRole.Role | undefined,
    ): Effect.Effect<QcRow, Error> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(QcVerificationTable)
          .where(eq(QcVerificationTable.task_id, taskId))
          .get()
          .pipe(Effect.orDie)
        if (!row)
          return yield* deny(
            `No verification for task ${taskId}`,
            action,
            taskId,
            actorId,
            role,
            { taskId },
          )
        return row
      })

    const submitEvidence = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly evidenceRefs: readonly string[]
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const role = yield* actorRole(input.actorId)
        if (input.evidenceRefs.length === 0 || input.evidenceRefs.some((ref) => ref.trim().length === 0))
          return yield* deny(
            `Task ${input.taskId} evidence submission requires at least one non-empty evidence reference`,
            "qc.submit_evidence",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId },
          )
        const now = Date.now()
        const existing = yield* db
          .select()
          .from(QcVerificationTable)
          .where(eq(QcVerificationTable.task_id, input.taskId))
          .get()
          .pipe(Effect.orDie)
        if (existing?.status === "accepted")
          return yield* deny(
            `Task ${input.taskId} verification is already accepted`,
            "qc.submit_evidence",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, status: existing.status },
          )
        const id = existing?.id ?? randomUUID()
        const createdAt = existing?.time_created ?? now
        const values = {
          task_id: input.taskId,
          submitter_id: input.actorId,
          evidence_refs: input.evidenceRefs,
          status: "pending" as const,
          reviewer_id: null as string | null,
          decision: null as QcDecision | null,
          reason: null as string | null,
          reviewed_at: null as number | null,
          time_updated: now,
        }
        const verification: Verification = {
          id,
          taskId: input.taskId,
          submitterId: input.actorId,
          evidenceRefs: [...input.evidenceRefs],
          status: "pending",
          reviewerId: null,
          decision: null,
          reason: null,
          createdAt,
        }
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              if (existing) {
                const updated = yield* tx
                  .update(QcVerificationTable)
                  .set({ ...values, time_created: createdAt })
                  .where(
                    and(
                      eq(QcVerificationTable.task_id, input.taskId),
                      ne(QcVerificationTable.status, "accepted"),
                    ),
                  )
                  .returning({ id: QcVerificationTable.id })
                  .get()
                  .pipe(Effect.orDie)
                if (!updated)
                  return yield* Effect.fail(
                    new QcConflict(`Task ${input.taskId} verification changed concurrently during evidence submission`),
                  )
              } else {
                yield* tx
                  .insert(QcVerificationTable)
                  .values({ id, ...values, time_created: now })
                  .run()
                  .pipe(Effect.orDie)
              }
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action: "qc.submit_evidence",
                    target: input.taskId,
                    effect: "allow",
                    reason: null,
                    metadata: { taskId: input.taskId, evidenceRefs: [...input.evidenceRefs] },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof QcConflict
                ? auditDeny(
                    "qc.submit_evidence",
                    input.taskId,
                    input.actorId,
                    role,
                    error.message,
                    { taskId: input.taskId, concurrentConflict: true },
                  ).pipe(Effect.andThen(Effect.fail(new Error(error.message))))
                : Effect.fail(
                    error instanceof Error
                      ? error
                      : new Error(`Evidence submission failed: ${String(error)}`),
                  ),
            ),
          )

        yield* bus.publish(VerificationSubmitted, verification)
      })

    const review = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly decision: QcDecision
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const role = yield* actorRole(input.actorId)
        const row = yield* requireVerification(input.taskId, "qc.review", input.actorId, role)
        if (row.status === "accepted")
          return yield* deny(
            `Task ${input.taskId} verification is already accepted and cannot be re-reviewed`,
            "qc.review",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, status: row.status },
          )
        if (row.status !== "pending")
          return yield* deny(
            `Task ${input.taskId} verification is ${row.status}; review requires pending evidence`,
            "qc.review",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, status: row.status },
          )
        if (row.submitter_id === input.actorId)
          return yield* deny(
            `Reviewer ${input.actorId} is the submitter; no self-review`,
            "qc.review",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, submitterId: row.submitter_id },
          )
        if (role !== undefined && !REVIEWER_ROLES.includes(role))
          return yield* deny(
            `Actor ${input.actorId} (role ${role}) cannot review task ${input.taskId}`,
            "qc.review",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId },
          )
        const now = Date.now()
        const verification: Verification = {
          ...toVerification(row),
          status: input.decision,
          reviewerId: input.actorId,
          decision: input.decision,
          reason: input.reason ?? null,
          reviewedAt: now,
        }
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const updated = yield* tx
                .update(QcVerificationTable)
                .set({
                  reviewer_id: input.actorId,
                  decision: input.decision,
                  reason: input.reason ?? null,
                  status: input.decision,
                  reviewed_at: now,
                  time_updated: now,
                })
                .where(
                  and(
                    eq(QcVerificationTable.task_id, input.taskId),
                    eq(QcVerificationTable.status, row.status),
                    ne(QcVerificationTable.status, "accepted"),
                  ),
                )
                .returning({ id: QcVerificationTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new QcConflict(`Task ${input.taskId} verification changed concurrently during review`),
                )
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action: "qc.review",
                    target: input.taskId,
                    effect: "allow",
                    reason: input.reason ?? null,
                    metadata: {
                      taskId: input.taskId,
                      reviewerId: input.actorId,
                      decision: input.decision,
                      submitterId: row.submitter_id,
                    },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof QcConflict
                ? auditDeny("qc.review", input.taskId, input.actorId, role, error.message, {
                    taskId: input.taskId,
                    concurrentConflict: true,
                  }).pipe(Effect.andThen(Effect.fail(new Error(error.message))))
                : Effect.fail(
                    error instanceof Error ? error : new Error(`QC review failed: ${String(error)}`),
                  ),
            ),
          )

        yield* bus.publish(VerificationReviewed, verification)
      })

    const accept = (input: { readonly taskId: string; readonly actorId: string }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const role = yield* actorRole(input.actorId)
        const row = yield* requireVerification(input.taskId, "qc.accept", input.actorId, role)
        if (row.status === "accepted")
          return yield* deny(
            `Task ${input.taskId} verification is already accepted`,
            "qc.accept",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, status: row.status },
          )
        if (row.status !== "passed")
          return yield* deny(
            `Task ${input.taskId} has no passed review to accept`,
            "qc.accept",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, status: row.status },
          )
        if (row.submitter_id === input.actorId)
          return yield* deny(
            `Actor ${input.actorId} is the submitter; cannot accept own work`,
            "qc.accept",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId, submitterId: row.submitter_id },
          )
        if (role !== undefined && !REVIEWER_ROLES.includes(role))
          return yield* deny(
            `Actor ${input.actorId} (role ${role}) cannot accept task ${input.taskId}`,
            "qc.accept",
            input.taskId,
            input.actorId,
            role,
            { taskId: input.taskId },
          )
        const now = Date.now()
        const verification: Verification = {
          ...toVerification(row),
          status: "accepted",
        }
        yield* db
          .transaction((tx) =>
            Effect.gen(function* () {
              const updated = yield* tx
                .update(QcVerificationTable)
                .set({ status: "accepted", time_updated: now })
                .where(
                  and(
                    eq(QcVerificationTable.task_id, input.taskId),
                    eq(QcVerificationTable.status, "passed"),
                  ),
                )
                .returning({ id: QcVerificationTable.id })
                .get()
                .pipe(Effect.orDie)
              if (!updated)
                return yield* Effect.fail(
                  new QcConflict(`Task ${input.taskId} verification changed concurrently during acceptance`),
                )
              if (audit !== undefined)
                yield* tx
                  .insert(AuditTable)
                  .values({
                    id: Audit.ID.create(),
                    actor_id: input.actorId,
                    actor_role: role ?? null,
                    action: "qc.accept",
                    target: input.taskId,
                    effect: "allow",
                    reason: null,
                    metadata: { taskId: input.taskId, reviewerId: row.reviewer_id },
                  })
                  .run()
                  .pipe(Effect.orDie)
            }),
          )
          .pipe(
            Effect.catch((error) =>
              error instanceof QcConflict
                ? auditDeny("qc.accept", input.taskId, input.actorId, role, error.message, {
                    taskId: input.taskId,
                    concurrentConflict: true,
                  }).pipe(Effect.andThen(Effect.fail(new Error(error.message))))
                : Effect.fail(
                    error instanceof Error ? error : new Error(`QC acceptance failed: ${String(error)}`),
                  ),
            ),
          )

        yield* bus.publish(VerificationAccepted, verification)
      })

    const getVerification = (taskId: string): Effect.Effect<Verification | undefined> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(QcVerificationTable)
          .where(eq(QcVerificationTable.task_id, taskId))
          .get()
          .pipe(Effect.orDie)
        if (!row) return undefined
        return toVerification(row)
      })

    const listVerifications = (): Effect.Effect<Verification[]> =>
      Effect.gen(function* () {
        const rows = yield* db.select().from(QcVerificationTable).all().pipe(Effect.orDie)
        return rows.map(toVerification)
      })

    const subscribe = (): Effect.Effect<Stream.Stream<Verification>> =>
      Effect.succeed(
        // One subscription across all three types preserves publish order; merging per-type streams does not.
        bus
          .subscribe([VerificationSubmitted, VerificationReviewed, VerificationAccepted])
          .pipe(Stream.map((event) => event.data)),
      )

    return Service.of({
      submitEvidence,
      review,
      accept,
      getVerification,
      listVerifications,
      subscribe,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Database.node, Bus.node],
})
