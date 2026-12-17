export * as QC from "./qc.js"

import { randomUUID } from "node:crypto"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { eq } from "drizzle-orm"
import { ephemeral } from "@opencode/schema/event"
import { optional } from "@opencode/schema/schema"
import { Audit } from "./audit.js"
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

const VerificationReviewed = ephemeral({
  type: "qc.verification.reviewed",
  schema: {},
})
const VerificationAccepted = ephemeral({
  type: "qc.verification.accepted",
  schema: {},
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

    const requireVerification = (taskId: string): Effect.Effect<QcRow, Error> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(QcVerificationTable)
          .where(eq(QcVerificationTable.task_id, taskId))
          .get()
          .pipe(Effect.orDie)
        if (!row) return yield* Effect.fail(new Error(`No verification for task ${taskId}`))
        return row
      })

    const submitEvidence = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly evidenceRefs: readonly string[]
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const now = Date.now()
        const existing = yield* db
          .select()
          .from(QcVerificationTable)
          .where(eq(QcVerificationTable.task_id, input.taskId))
          .get()
          .pipe(Effect.orDie)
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
        if (existing) {
          yield* db
            .update(QcVerificationTable)
            .set({ ...values, time_created: existing.time_created })
            .where(eq(QcVerificationTable.task_id, input.taskId))
            .run()
            .pipe(Effect.orDie)
        } else {
          yield* db
            .insert(QcVerificationTable)
            .values({ id: randomUUID(), ...values, time_created: now })
            .pipe(Effect.orDie)
        }

        const auditInput =
          audit === undefined
            ? Effect.void
            : audit.add({
                actorID: input.actorId,
                actorRole: null,
                action: "qc.submit_evidence",
                target: input.taskId,
                effect: "allow",
                reason: null,
                metadata: { taskId: input.taskId, evidenceRefs: input.evidenceRefs },
              })
        yield* auditInput
      })

    const review = (input: {
      readonly taskId: string
      readonly actorId: string
      readonly decision: QcDecision
      readonly reason?: string | null
    }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const row = yield* requireVerification(input.taskId)
        if (row.submitter_id === input.actorId)
          return yield* Effect.fail(new Error(`Reviewer ${input.actorId} is the submitter; no self-review`))
        const now = Date.now()
        yield* db
          .update(QcVerificationTable)
          .set({
            reviewer_id: input.actorId,
            decision: input.decision,
            reason: input.reason ?? null,
            status: input.decision,
            reviewed_at: now,
            time_updated: now,
          })
          .where(eq(QcVerificationTable.task_id, input.taskId))
          .run()
          .pipe(Effect.orDie)

        const auditInput =
          audit === undefined
            ? Effect.void
            : audit.add({
                actorID: input.actorId,
                actorRole: null,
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
        yield* auditInput

        yield* bus.publish(VerificationReviewed, {})
      })

    const accept = (input: { readonly taskId: string; readonly actorId: string }): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const row = yield* requireVerification(input.taskId)
        if (row.status !== "passed")
          return yield* Effect.fail(new Error(`Task ${input.taskId} has no passed review to accept`))
        const now = Date.now()
        yield* db
          .update(QcVerificationTable)
          .set({ status: "accepted", time_updated: now })
          .where(eq(QcVerificationTable.task_id, input.taskId))
          .run()
          .pipe(Effect.orDie)

        const auditInput =
          audit === undefined
            ? Effect.void
            : audit.add({
                actorID: input.actorId,
                actorRole: null,
                action: "qc.accept",
                target: input.taskId,
                effect: "allow",
                reason: null,
                metadata: { taskId: input.taskId, reviewerId: row.reviewer_id },
              })
        yield* auditInput

        yield* bus.publish(VerificationAccepted, {})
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
      Effect.gen(function* () {
        // No durable change feed on QC yet; expose an empty stream. Subscribers poll getVerification.
        return Stream.empty as Stream.Stream<Verification>
      })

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
