import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"
import type { AgentRole } from "../agent-role.js"

/** Durable task-delegation state machine. One row per delegated engineering task. */
export const DelegationTable = sqliteTable("delegation", {
  id: text().primaryKey(),
  title: text().notNull(),
  description: text().notNull(),
  delegator_id: text().notNull(),
  delegatee_id: text().notNull(),
  /** The role the delegatee holds for this task. */
  role: text().$type<AgentRole.Role>().notNull(),
  state: text().$type<AgentRole.DelegationState>().notNull(),
  result: text(),
  error: text(),
  created_at: integer().notNull(),
  updated_at: integer().notNull(),
  completed_at: integer(),
  ...Timestamps,
})
