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
  // Phase 26 enterprise control-plane tables. All additive and idempotent.
  `CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    plan TEXT NOT NULL,
    status TEXT NOT NULL,
    quota_users INTEGER NOT NULL,
    quota_workspaces INTEGER NOT NULL,
    quota_monthly_engine_requests INTEGER NOT NULL,
    quota_monthly_model_tokens INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tenant_members (
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (tenant_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS tenant_members_user_idx ON tenant_members(user_id)`,
  `CREATE TABLE IF NOT EXISTS tenant_workspaces (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS tenant_workspaces_tenant_idx ON tenant_workspaces(tenant_id)`,
  `CREATE TABLE IF NOT EXISTS sso_providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    issuer TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_secret TEXT NOT NULL,
    scopes TEXT NOT NULL,
    allowed_domains TEXT NOT NULL,
    default_role TEXT NOT NULL,
    auto_provision INTEGER NOT NULL,
    allow_unverified_email INTEGER NOT NULL,
    enabled INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_identities (
    provider_id TEXT NOT NULL REFERENCES sso_providers(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    last_login_at BIGINT NOT NULL,
    PRIMARY KEY (provider_id, subject)
  )`,
  `CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities(user_id)`,
  `CREATE TABLE IF NOT EXISTS oidc_login_states (
    state_hash TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL REFERENCES sso_providers(id) ON DELETE CASCADE,
    nonce TEXT NOT NULL,
    code_verifier_encrypted TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    return_to TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS model_providers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    base_url TEXT,
    api_key_encrypted TEXT,
    models TEXT NOT NULL,
    default_model TEXT,
    enabled INTEGER NOT NULL,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS model_providers_tenant_idx ON model_providers(tenant_id)`,
  `CREATE TABLE IF NOT EXISTS workspace_model_routes (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES model_providers(id) ON DELETE CASCADE,
    model TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS workspace_ides (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    upstream_url TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS ide_tickets (
    token_hash TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ide_tickets_workspace_idx ON ide_tickets(workspace_id)`,
  `CREATE TABLE IF NOT EXISTS ide_sessions (
    token_hash TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL,
    revoked_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ide_sessions_workspace_idx ON ide_sessions(workspace_id)`,
  `CREATE INDEX IF NOT EXISTS ide_sessions_expiry_idx ON ide_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    at BIGINT NOT NULL,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    workspace_id TEXT,
    user_id TEXT,
    kind TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    metadata TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS usage_events_tenant_at_idx ON usage_events(tenant_id, at)`,
  `CREATE INDEX IF NOT EXISTS usage_events_tenant_kind_at_idx ON usage_events(tenant_id, kind, at)`,
  `CREATE TABLE IF NOT EXISTS billing_accounts (
    tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    mode TEXT NOT NULL,
    plan TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS billing_checkouts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL,
    provider TEXT NOT NULL,
    mode TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    completed_at BIGINT
  )`,
  `CREATE INDEX IF NOT EXISTS billing_checkouts_tenant_idx ON billing_checkouts(tenant_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS billing_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    provider_event_id TEXT NOT NULL UNIQUE,
    detail TEXT NOT NULL,
    at BIGINT NOT NULL
  )`,
]

export async function migrate(db: Database): Promise<void> {
  for (const statement of MIGRATIONS) await db.execute(statement)
}
