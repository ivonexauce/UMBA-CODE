import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"
import type { AgentRole } from "../agent-role.js"

export type WorkflowStage = "planning" | "active" | "completed" | "rejected"
export type HumanApproval = "pending" | "approved" | "rejected"
export type TestStatus = "passed" | "failed"

/** A durable engineering project container for one or more controlled workflow runs. */
export const WorkflowProjectTable = sqliteTable("workflow_project", {
  id: text().primaryKey(),
  name: text().notNull(),
  description: text().notNull(),
  created_by: text().notNull(),
  ...Timestamps,
})

/** A single end-to-end engineering workflow run against a project. */
export const WorkflowRunTable = sqliteTable("workflow_run", {
  id: text().primaryKey(),
  project_id: text().notNull(),
  title: text().notNull(),
  requirement: text().notNull(),
  created_by: text().notNull(),
  /** Designated human supervisor: the only actor permitted to make the final human decision. */
  supervisor_id: text().notNull(),
  /** Role → actor ID assignments. Required: architect, engineer, reviewer; optional: docs, security. */
  actors: text({ mode: "json" }).$type<Record<string, string>>().notNull(),
  stage: text().$type<WorkflowStage>().notNull().default("planning"),
  max_revisions: integer().notNull().default(2),
  /** Set when planning is claimed, preventing duplicate concurrent decomposition. */
  planned_at: integer(),
  created_at: integer().notNull(),
  updated_at: integer().notNull(),
  completed_at: integer(),
  ...Timestamps,
})

/** A decomposed work item linked 1:1 to a durable delegation task. */
export const WorkflowItemTable = sqliteTable("workflow_item", {
  id: text().primaryKey(),
  run_id: text().notNull(),
  task_id: text().notNull().unique(),
  title: text().notNull(),
  description: text().notNull(),
  role: text().$type<AgentRole.Role>().notNull(),
  assignee_id: text().notNull(),
  required_capabilities: text({ mode: "json" }).$type<readonly AgentRole.Capability[]>().notNull(),
  position: integer().notNull(),
  revision_count: integer().notNull().default(0),
  /** Monotonic batch number of recorded verification tests within the item. */
  test_batch: integer().notNull().default(0),
  human_approval: text().$type<HumanApproval>().notNull().default("pending"),
  human_approved_by: text(),
  human_approval_reason: text(),
  human_approval_evidence: text({ mode: "json" }).$type<readonly string[]>(),
  human_decided_at: integer(),
  ...Timestamps,
})

/** Append-only verification test/check records. Each recordTests call creates a new batch for the current attempt. */
export const WorkflowTestTable = sqliteTable("workflow_test", {
  id: text().primaryKey(),
  item_id: text().notNull(),
  task_id: text().notNull(),
  /** 1-based attempt: revision_count + 1 at record time. */
  attempt: integer().notNull(),
  batch: integer().notNull(),
  name: text().notNull(),
  status: text().$type<TestStatus>().notNull(),
  evidence_ref: text().notNull(),
  position: integer().notNull(),
  actor_id: text().notNull(),
  ...Timestamps,
})
