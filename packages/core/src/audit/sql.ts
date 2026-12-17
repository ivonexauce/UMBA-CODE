import { sqliteTable, text } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"

/** Durable, append-only audit trail for privileged capability and delegation events. */
export const AuditTable = sqliteTable("audit", {
  id: text().primaryKey(),
  /** The actor (agent ID) whose action was audited. */
  actor_id: text().notNull(),
  /** The role the actor held at the time. */
  actor_role: text(),
  /** The action performed, e.g. `tool.execute` or `delegation.transition`. */
  action: text().notNull(),
  /** The target resource, e.g. the tool name or task ID. */
  target: text().notNull(),
  /** Whether the action was permitted (`allow`) or denied (`deny`). */
  effect: text().notNull(),
  /** Structured reason for denial or grant details. */
  reason: text(),
  /** Additional JSON-serializable context. */
  metadata: text({ mode: "json" }).$type<Record<string, unknown> | undefined>(),
  ...Timestamps,
})
