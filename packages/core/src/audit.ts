export * as Audit from "./audit.js"

import { and, eq } from "drizzle-orm"
import { Context, Effect, Layer, Schema } from "effect"
import { Database } from "./database/database.js"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { AuditTable } from "./audit/sql.js"
import { ascending } from "@opencode/schema/identifier"
import { statics } from "./schema.js"

export const ID = Schema.String.pipe(
  Schema.brand("Audit.ID"),
  Schema.annotate({ identifier: "Audit.ID" }),
  statics((schema) => ({ create: () => schema.make("aud_" + ascending()) })),
)
export type ID = typeof ID.Type

export const Info = Schema.Struct({
  id: ID,
  actorID: Schema.String,
  actorRole: Schema.Union([Schema.String, Schema.Null]),
  action: Schema.String,
  target: Schema.String,
  effect: Schema.Literals(["allow", "deny"]),
  reason: Schema.Union([Schema.String, Schema.Null]),
  metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  timeCreated: Schema.Number,
  timeUpdated: Schema.Number,
})
export type Info = typeof Info.Type

export interface AddInput {
  readonly actorID: string
  readonly actorRole?: string | null
  readonly action: string
  readonly target: string
  readonly effect: "allow" | "deny"
  readonly reason?: string | null
  readonly metadata?: Record<string, unknown>
}

export interface ListInput {
  readonly actorID?: string
  readonly action?: string
  readonly effect?: "allow" | "deny"
  readonly limit?: number
}

export interface Interface {
  readonly add: (input: AddInput) => Effect.Effect<ID>
  readonly list: (input?: ListInput) => Effect.Effect<ReadonlyArray<Info>>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Audit") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db

    const add = Effect.fn("Audit.add")(function* (input: AddInput) {
      const id = ID.create()
      yield* db
        .insert(AuditTable)
        .values({
          id,
          actor_id: input.actorID,
          actor_role: input.actorRole ?? null,
          action: input.action,
          target: input.target,
          effect: input.effect,
          reason: input.reason ?? null,
          metadata: input.metadata ?? null,
        })
        .run()
        .pipe(Effect.orDie)
      return id
    })

    const list = Effect.fnUntraced(function* (input?: ListInput) {
      const conditions: ReturnType<typeof eq>[] = []
      if (input?.actorID !== undefined) conditions.push(eq(AuditTable.actor_id, input.actorID))
      if (input?.action !== undefined) conditions.push(eq(AuditTable.action, input.action))
      if (input?.effect !== undefined) conditions.push(eq(AuditTable.effect, input.effect))
      const base = db.select().from(AuditTable)
      const limited = input?.limit !== undefined ? base.limit(input.limit) : base
      const query = conditions.length > 0 ? limited.where(and(...conditions)) : limited
      const rows = yield* query.all().pipe(Effect.orDie)
      return rows.map(info)
    })

    return Service.of({ add, list })
  }),
)

const info = (row: typeof AuditTable.$inferSelect): Info => ({
  id: row.id as ID,
  actorID: row.actor_id,
  actorRole: row.actor_role,
  action: row.action,
  target: row.target,
  effect: row.effect as "allow" | "deny",
  reason: row.reason,
  metadata: (row.metadata ?? undefined) as Info["metadata"],
  timeCreated: row.time_created,
  timeUpdated: row.time_updated,
})

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
