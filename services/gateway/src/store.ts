import { randomUUID } from "node:crypto"
import { conflict } from "./errors"
import type { Database, SqlValue } from "./db/types"

export const ROLES = ["owner", "admin", "member", "viewer"] as const
export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value)
}

export type User = {
  id: string
  email: string
  name: string
  role: Role
  disabled: boolean
  createdAt: number
  updatedAt: number
}

export type UserWithSecret = User & { passwordHash: string }

export type Workspace = {
  id: string
  name: string
  engineUrl: string
  createdBy: string
  createdAt: number
  updatedAt: number
}

export type Membership = {
  workspaceId: string
  userId: string
  role: Role
  createdAt: number
}

export type WorkspaceAccess = { workspace: Workspace; role: Role; membership: Membership | null }

export type AuthSession = {
  tokenHash: string
  csrfHash: string
  expiresAt: number
  user: User
}

export type AuthSessionRecord = {
  tokenHash: string
  createdAt: number
  expiresAt: number
  revokedAt: number | null
  ip: string | null
  userAgent: string | null
  active: boolean
}

export type AuditEvent = {
  id: string
  at: number
  requestId: string | null
  actorUserId: string | null
  action: string
  workspaceId: string | null
  outcome: string
  detail: Record<string, unknown> | null
  ip: string | null
}

type UserRow = {
  id: string
  email: string
  name: string
  password_hash: string
  role: string
  disabled: number
  created_at: number
  updated_at: number
}

type WorkspaceRow = {
  id: string
  name: string
  engine_url: string
  created_by: string
  created_at: number
  updated_at: number
}

type MembershipRow = {
  workspace_id: string
  user_id: string
  role: string
  created_at: number
}

type SessionRow = {
  token_hash: string
  user_id: string
  csrf_hash: string
  expires_at: number
  user_email: string
  user_name: string
  user_password_hash: string
  user_role: string
  user_disabled: number
  user_created_at: number
  user_updated_at: number
}

type AuditRow = {
  id: string
  at: number
  request_id: string | null
  actor_user_id: string | null
  action: string
  workspace_id: string | null
  outcome: string
  detail: string | null
  ip: string | null
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as Role,
    disabled: Number(row.disabled) !== 0,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function toWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.id,
    name: row.name,
    engineUrl: row.engine_url,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function toMembership(row: MembershipRow): Membership {
  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    role: row.role as Role,
    createdAt: Number(row.created_at),
  }
}

function parseDetail(value: string | null): Record<string, unknown> | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export class GatewayStore {
  constructor(
    readonly database: Database,
    private readonly now: () => number = Date.now,
  ) {}

  async ping(): Promise<void> {
    await this.database.query("SELECT 1 AS ok")
  }

  async countUsers(): Promise<number> {
    const rows = await this.database.query<{ count: number }>("SELECT COUNT(*) AS count FROM users")
    return Number(rows[0]?.count ?? 0)
  }

  async countOwners(): Promise<number> {
    const rows = await this.database.query<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role = ? AND disabled = 0", [
      "owner",
    ])
    return Number(rows[0]?.count ?? 0)
  }

  async createUser(input: { email: string; name: string; passwordHash: string; role: Role }): Promise<User> {
    const id = randomUUID()
    const at = this.now()
    try {
      await this.database.execute(
        "INSERT INTO users (id, email, name, password_hash, role, disabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
        [id, input.email, input.name, input.passwordHash, input.role, at, at],
      )
    } catch (error) {
      if (/unique|duplicate/i.test(String(error))) throw conflict("A user with that email already exists.")
      throw error
    }
    const user = await this.findUserById(id)
    if (!user) throw new Error("Created user could not be read back.")
    return user
  }

  async findUserById(id: string): Promise<User | undefined> {
    const rows = await this.database.query<UserRow>("SELECT * FROM users WHERE id = ? LIMIT 1", [id])
    return rows[0] ? toUser(rows[0]) : undefined
  }

  async findUserByEmail(email: string): Promise<UserWithSecret | undefined> {
    const rows = await this.database.query<UserRow>("SELECT * FROM users WHERE email = ? LIMIT 1", [email])
    const row = rows[0]
    return row ? { ...toUser(row), passwordHash: row.password_hash } : undefined
  }

  async listUsers(): Promise<User[]> {
    const rows = await this.database.query<UserRow>("SELECT * FROM users ORDER BY created_at ASC")
    return rows.map(toUser)
  }

  async updateUser(id: string, patch: { role?: Role; disabled?: boolean; passwordHash?: string }): Promise<User | undefined> {
    const current = await this.findUserById(id)
    if (!current) return undefined
    const role = patch.role ?? current.role
    const disabled = patch.disabled ?? current.disabled
    const passwordHash = patch.passwordHash
    const at = this.now()
    if (passwordHash) {
      await this.database.execute("UPDATE users SET role = ?, disabled = ?, password_hash = ?, updated_at = ? WHERE id = ?", [
        role,
        disabled ? 1 : 0,
        passwordHash,
        at,
        id,
      ])
    } else {
      await this.database.execute("UPDATE users SET role = ?, disabled = ?, updated_at = ? WHERE id = ?", [
        role,
        disabled ? 1 : 0,
        at,
        id,
      ])
    }
    return this.findUserById(id)
  }

  async createAuthSession(input: {
    tokenHash: string
    csrfHash: string
    userId: string
    expiresAt: number
    ip: string
    userAgent: string
  }): Promise<void> {
    await this.database.execute("DELETE FROM gateway_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL", [this.now()])
    await this.database.execute(
      "INSERT INTO gateway_sessions (token_hash, user_id, csrf_hash, created_at, expires_at, revoked_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)",
      [input.tokenHash, input.userId, input.csrfHash, this.now(), input.expiresAt, input.ip, input.userAgent.slice(0, 512)],
    )
  }

  async findAuthSession(tokenHash: string): Promise<AuthSession | undefined> {
    const rows = await this.database.query<SessionRow>(
      `SELECT s.token_hash, s.user_id, s.csrf_hash, s.expires_at,
              u.email AS user_email, u.name AS user_name, u.password_hash AS user_password_hash,
              u.role AS user_role, u.disabled AS user_disabled, u.created_at AS user_created_at, u.updated_at AS user_updated_at
         FROM gateway_sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
        LIMIT 1`,
      [tokenHash, this.now()],
    )
    const row = rows[0]
    if (!row) return undefined
    return {
      tokenHash: row.token_hash,
      csrfHash: row.csrf_hash,
      expiresAt: Number(row.expires_at),
      user: toUser({
        id: row.user_id,
        email: row.user_email,
        name: row.user_name,
        password_hash: row.user_password_hash,
        role: row.user_role,
        disabled: row.user_disabled,
        created_at: row.user_created_at,
        updated_at: row.user_updated_at,
      }),
    }
  }

  async revokeAuthSession(tokenHash: string): Promise<void> {
    await this.database.execute("UPDATE gateway_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL", [
      this.now(),
      tokenHash,
    ])
  }

  async revokeUserSessions(userId: string): Promise<void> {
    await this.database.execute("UPDATE gateway_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [
      this.now(),
      userId,
    ])
  }

  async listAuthSessions(userId: string): Promise<AuthSessionRecord[]> {
    const now = this.now()
    const rows = await this.database.query<{
      token_hash: string
      created_at: number
      expires_at: number
      revoked_at: number | null
      ip: string | null
      user_agent: string | null
    }>(
      `SELECT token_hash, created_at, expires_at, revoked_at, ip, user_agent
         FROM gateway_sessions
        WHERE user_id = ?
        ORDER BY created_at DESC`,
      [userId],
    )
    return rows.map((row) => ({
      tokenHash: row.token_hash,
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      revokedAt: row.revoked_at === null ? null : Number(row.revoked_at),
      ip: row.ip,
      userAgent: row.user_agent,
      active: row.revoked_at === null && Number(row.expires_at) > now,
    }))
  }

  async createWorkspace(input: { name: string; engineUrl: string; credentials: string; createdBy: string }): Promise<Workspace> {
    const id = randomUUID()
    const at = this.now()
    await this.database.execute(
      "INSERT INTO workspaces (id, name, engine_url, credentials, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [id, input.name, input.engineUrl, input.credentials, input.createdBy, at, at],
    )
    const workspace = await this.findWorkspace(id)
    if (!workspace) throw new Error("Created workspace could not be read back.")
    return workspace
  }

  async findWorkspace(id: string): Promise<Workspace | undefined> {
    const rows = await this.database.query<WorkspaceRow>("SELECT * FROM workspaces WHERE id = ? LIMIT 1", [id])
    return rows[0] ? toWorkspace(rows[0]) : undefined
  }

  async findWorkspaceCredentials(id: string): Promise<string | undefined> {
    const rows = await this.database.query<{ credentials: string }>("SELECT credentials FROM workspaces WHERE id = ? LIMIT 1", [id])
    return rows[0]?.credentials
  }

  async updateWorkspace(
    id: string,
    patch: { name?: string; engineUrl?: string; credentials?: string },
  ): Promise<Workspace | undefined> {
    const current = await this.findWorkspace(id)
    if (!current) return undefined
    await this.database.execute("UPDATE workspaces SET name = ?, engine_url = ?, credentials = ?, updated_at = ? WHERE id = ?", [
      patch.name ?? current.name,
      patch.engineUrl ?? current.engineUrl,
      patch.credentials ?? (await this.findWorkspaceCredentials(id)) ?? "",
      this.now(),
      id,
    ])
    return this.findWorkspace(id)
  }

  async deleteWorkspace(id: string): Promise<void> {
    await this.database.execute("DELETE FROM workspace_members WHERE workspace_id = ?", [id])
    await this.database.execute("DELETE FROM workspaces WHERE id = ?", [id])
  }

  async listAllWorkspaces(): Promise<Workspace[]> {
    const rows = await this.database.query<WorkspaceRow>("SELECT * FROM workspaces ORDER BY created_at ASC")
    return rows.map(toWorkspace)
  }

  async listWorkspacesForUser(userId: string): Promise<Array<{ workspace: Workspace; role: Role }>> {
    const rows = await this.database.query<WorkspaceRow & { member_role: string }>(
      `SELECT w.*, m.role AS member_role
         FROM workspaces w
         JOIN workspace_members m ON m.workspace_id = w.id
        WHERE m.user_id = ?
        ORDER BY w.created_at ASC`,
      [userId],
    )
    return rows.map((row) => ({ workspace: toWorkspace(row), role: row.member_role as Role }))
  }

  async addMember(input: { workspaceId: string; userId: string; role: Role }): Promise<Membership> {
    await this.database.execute(
      `INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = excluded.role`,
      [input.workspaceId, input.userId, input.role, this.now()],
    )
    const membership = await this.findMembership(input.workspaceId, input.userId)
    if (!membership) throw new Error("Created membership could not be read back.")
    return membership
  }

  async findMembership(workspaceId: string, userId: string): Promise<Membership | undefined> {
    const rows = await this.database.query<MembershipRow>(
      "SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ? LIMIT 1",
      [workspaceId, userId],
    )
    return rows[0] ? toMembership(rows[0]) : undefined
  }

  async removeMember(workspaceId: string, userId: string): Promise<void> {
    await this.database.execute("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?", [workspaceId, userId])
  }

  async countWorkspaceAdmins(workspaceId: string): Promise<number> {
    const rows = await this.database.query<{ count: number }>(
      "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND role = ?",
      [workspaceId, "admin"],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async listMembers(workspaceId: string): Promise<Array<Membership & { user: User }>> {
    const rows = await this.database.query<MembershipRow & { user_email: string; user_name: string }>(
      `SELECT m.*, u.email AS user_email, u.name AS user_name
         FROM workspace_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.workspace_id = ?
        ORDER BY m.created_at ASC`,
      [workspaceId],
    )
    const users = await this.listUsers()
    const byId = new Map(users.map((user) => [user.id, user]))
    return rows.flatMap((row) => {
      const membership = toMembership(row)
      const user = byId.get(row.user_id)
      return user ? [{ ...membership, user }] : []
    })
  }

  async appendAudit(input: {
    requestId?: string | null
    actorUserId?: string | null
    action: string
    workspaceId?: string | null
    outcome: string
    detail?: Record<string, unknown> | null
    ip?: string | null
  }): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: randomUUID(),
      at: this.now(),
      requestId: input.requestId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      workspaceId: input.workspaceId ?? null,
      outcome: input.outcome,
      detail: input.detail ?? null,
      ip: input.ip ?? null,
    }
    await this.database.execute(
      "INSERT INTO audit_events (id, at, request_id, actor_user_id, action, workspace_id, outcome, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        event.id,
        event.at,
        event.requestId,
        event.actorUserId,
        event.action,
        event.workspaceId,
        event.outcome,
        event.detail ? JSON.stringify(event.detail) : null,
        event.ip,
      ] as SqlValue[],
    )
    return event
  }

  async listAudit(options: { workspaceId?: string; limit?: number } = {}): Promise<AuditEvent[]> {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500)
    const rows = options.workspaceId
      ? await this.database.query<AuditRow>("SELECT * FROM audit_events WHERE workspace_id = ? ORDER BY at DESC LIMIT ?", [
          options.workspaceId,
          limit,
        ])
      : await this.database.query<AuditRow>("SELECT * FROM audit_events ORDER BY at DESC LIMIT ?", [limit])
    return rows.map((row) => ({
      id: row.id,
      at: Number(row.at),
      requestId: row.request_id,
      actorUserId: row.actor_user_id,
      action: row.action,
      workspaceId: row.workspace_id,
      outcome: row.outcome,
      detail: parseDetail(row.detail),
      ip: row.ip,
    }))
  }
}
