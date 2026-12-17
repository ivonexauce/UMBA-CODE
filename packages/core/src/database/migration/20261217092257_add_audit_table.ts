import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261217092257_add_audit_table",
  statements: [
    `
        CREATE TABLE \`audit\` (
          \`id\` text PRIMARY KEY,
          \`actor_id\` text NOT NULL,
          \`actor_role\` text,
          \`action\` text NOT NULL,
          \`target\` text NOT NULL,
          \`effect\` text NOT NULL,
          \`reason\` text,
          \`metadata\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
  ],
}

export default migration
