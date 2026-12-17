import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261217100116_add_qc_verification",
  statements: [
    `
        CREATE TABLE \`qc_verification\` (
          \`id\` text PRIMARY KEY,
          \`task_id\` text NOT NULL UNIQUE,
          \`submitter_id\` text NOT NULL,
          \`evidence_refs\` text DEFAULT '[]' NOT NULL,
          \`status\` text DEFAULT 'pending' NOT NULL,
          \`reviewer_id\` text,
          \`decision\` text,
          \`reason\` text,
          \`reviewed_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `,
  ],
}

export default migration
