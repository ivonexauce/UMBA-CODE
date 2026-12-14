export type SqlValue = string | number | null

export interface Database {
  readonly dialect: "sqlite" | "postgres"
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>
  execute(sql: string, params?: readonly SqlValue[]): Promise<void>
  close(): Promise<void>
}

export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gateway_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    revoked_at BIGINT,
    ip TEXT,
    user_agent TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS gateway_sessions_user_idx ON gateway_sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS gateway_sessions_expiry_idx ON gateway_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    engine_url TEXT NOT NULL,
    credentials TEXT NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS workspace_members (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (workspace_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS workspace_members_user_idx ON workspace_members(user_id)`,
  `CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    at BIGINT NOT NULL,
    request_id TEXT,
    actor_user_id TEXT,
    action TEXT NOT NULL,
    workspace_id TEXT,
    outcome TEXT NOT NULL,
    detail TEXT,
    ip TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS audit_events_at_idx ON audit_events(at)`,
  `CREATE INDEX IF NOT EXISTS audit_events_workspace_idx ON audit_events(workspace_id, at)`,
]

export async function migrate(db: Database): Promise<void> {
  for (const statement of MIGRATIONS) await db.execute(statement)
}
