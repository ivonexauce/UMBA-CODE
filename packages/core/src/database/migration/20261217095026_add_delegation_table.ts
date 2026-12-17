import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261217095026_add_delegation_table",
  statements: [
    `
        CREATE TABLE \`delegation\` (
          \`id\` text PRIMARY KEY,
          \`title\` text NOT NULL,
          \`description\` text NOT NULL,
          \`delegator_id\` text NOT NULL,
          \`delegatee_id\` text NOT NULL,
          \`role\` text NOT NULL,
          \`state\` text NOT NULL,
          \`result\` text,
          \`error\` text,
          \`created_at\` integer NOT NULL,
          \`updated_at\` integer NOT NULL,
          \`completed_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
  ],
}

export default migration
