import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"

/** A quality-control verification record for a delegated task. Verifications are append-only per task: a new
 * verification supersedes the previous one, and the history is retained in the audit trail. */
export const QcVerificationTable = sqliteTable("qc_verification", {
  id: text().primaryKey(),
  task_id: text().notNull().unique(),
  /** The actor who submitted the implementation evidence (the implementer). */
  submitter_id: text().notNull(),
  /** Evidence references: test result ids, build outputs, lint reports, etc. */
  evidence_refs: text({ mode: "json" }).$type<readonly string[]>().notNull().default([]),
  status: text().$type<QcStatus>().notNull().default("pending"),
  /** The independent reviewer who last reviewed. */
  reviewer_id: text(),
  decision: text().$type<QcDecision>(),
  reason: text(),
  reviewed_at: integer(),
  ...Timestamps,
})

export type QcStatus = "pending" | "passed" | "failed" | "revision_required" | "accepted"
export type QcDecision = "passed" | "failed" | "revision_required"
