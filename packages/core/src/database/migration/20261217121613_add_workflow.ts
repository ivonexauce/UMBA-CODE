import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261217121613_add_workflow",
  statements: [
    `
        CREATE TABLE \`workflow_item\` (
          \`id\` text PRIMARY KEY,
          \`run_id\` text NOT NULL,
          \`task_id\` text NOT NULL UNIQUE,
          \`title\` text NOT NULL,
          \`description\` text NOT NULL,
          \`role\` text NOT NULL,
          \`assignee_id\` text NOT NULL,
          \`required_capabilities\` text NOT NULL,
          \`position\` integer NOT NULL,
          \`revision_count\` integer DEFAULT 0 NOT NULL,
          \`test_batch\` integer DEFAULT 0 NOT NULL,
          \`human_approval\` text DEFAULT 'pending' NOT NULL,
          \`human_approved_by\` text,
          \`human_approval_reason\` text,
          \`human_approval_evidence\` text,
          \`human_decided_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
    `
        CREATE TABLE \`workflow_project\` (
          \`id\` text PRIMARY KEY,
          \`name\` text NOT NULL,
          \`description\` text NOT NULL,
          \`created_by\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
    `
        CREATE TABLE \`workflow_run\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`title\` text NOT NULL,
          \`requirement\` text NOT NULL,
          \`created_by\` text NOT NULL,
          \`supervisor_id\` text NOT NULL,
          \`actors\` text NOT NULL,
          \`stage\` text DEFAULT 'planning' NOT NULL,
          \`max_revisions\` integer DEFAULT 2 NOT NULL,
          \`planned_at\` integer,
          \`created_at\` integer NOT NULL,
          \`updated_at\` integer NOT NULL,
          \`completed_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
    `
        CREATE TABLE \`workflow_test\` (
          \`id\` text PRIMARY KEY,
          \`item_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`attempt\` integer NOT NULL,
          \`batch\` integer NOT NULL,
          \`name\` text NOT NULL,
          \`status\` text NOT NULL,
          \`evidence_ref\` text NOT NULL,
          \`position\` integer NOT NULL,
          \`actor_id\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
  ],
}

export default migration
