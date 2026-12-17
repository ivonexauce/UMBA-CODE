import { randomUUID } from "node:crypto"
import { randomToken, sha256 } from "./crypto"
import { badRequest, conflict, forbidden, GatewayError, notFound } from "./errors"
import { stringField } from "./http"
import { parseOrigin } from "./config"
import type { Role, User, Workspace } from "./store"
import type { GatewayStore } from "./store"
import { canAdminWorkspace, canWriteWorkspace } from "./rbac"
import { validateModelBaseUrl, type UrlPolicy } from "./models"

export const IDE_KINDS = ["code-server", "remix"] as const
export type IDEKind = (typeof IDE_KINDS)[number]

export type IDEWorkspace = {
  workspaceId: string
  kind: IDEKind
  upstreamUrl: string
  enabled: boolean
  createdBy: string
  createdAt: number
  updatedAt: number
}

export type IDEConfigView = {
  workspaceId: string
  kind: string
  upstreamUrl: string
  enabled: boolean
}

export type IDETicket = {
  token: string
  workspaceId: string
  userId: string
  expiresAt: number
}

export type IDESessionView = {
  tokenHash: string
  workspaceId: string
  userId: string
  createdAt: number
  expiresAt: number
  revokedAt: number | null
  active: boolean
}

type IDEWorkspaceRow = {
  workspace_id: string
  kind: string
  upstream_url: string
  enabled: number
  created_by: string
  created_at: number
  updated_at: number
}

type IDETicketRow = {
  token_hash: string
  workspace_id: string
  user_id: string
  expires_at: number
  used_at: number | null
  created_at: number
}

type IDESessionRow = {
  token_hash: string
  workspace_id: string
  user_id: string
  expires_at: number
  revoked_at: number | null
  created_at: number
}

const IDE_TICKET_TTL_MS = 5 * 60 * 1000 // 5 minutes
const IDE_SESSION_TTL_MS = 8 * 60 * 60 * 1000 // 8 hours

export function isIDEKind(value: unknown): value is IDEKind {
  return typeof value === "string" && (IDE_KINDS as readonly string[]).includes(value)
}

export function parseIDEKind(value: unknown): IDEKind {
  if (!isIDEKind(value)) throw badRequest(`kind must be one of: ${IDE_KINDS.join(", ")}.`)
  return value
}

function parseIDEUpstreamUrl(value: unknown, policy: UrlPolicy): string {
  if (typeof value !== "string") throw badRequest("upstreamUrl is required.")
  const result = validateModelBaseUrl(value, policy)
  if (result === null) throw badRequest("upstreamUrl is required.")
  return result
}

function toIDEWorkspace(row: IDEWorkspaceRow): IDEWorkspace {
  return {
    workspaceId: row.workspace_id,
    kind: isIDEKind(row.kind) ? row.kind : "code-server",
    upstreamUrl: row.upstream_url,
    enabled: Number(row.enabled) !== 0,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

export function ideWorkspaceView(ide: IDEWorkspace): IDEConfigView {
  return {
    workspaceId: ide.workspaceId,
    kind: ide.kind,
    upstreamUrl: ide.upstreamUrl,
    enabled: ide.enabled,
  }
}

export async function configureIDE(
  store: GatewayStore,
  input: {
    workspaceId: string
    kind: unknown
    upstreamUrl: unknown
    enabled?: unknown
    createdBy: string
    policy: UrlPolicy
  },
): Promise<IDEWorkspace> {
  const kind = parseIDEKind(input.kind)
  const upstreamUrl = parseIDEUpstreamUrl(input.upstreamUrl, input.policy)
  const enabled = input.enabled === undefined || input.enabled === true
  const at = Date.now()
  try {
    await store.database.execute(
      `INSERT INTO workspace_ides (workspace_id, kind, upstream_url, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id) DO UPDATE SET
         kind = excluded.kind, upstream_url = excluded.upstream_url, enabled = excluded.enabled,
         created_by = excluded.created_by, updated_at = excluded.updated_at`,
      [input.workspaceId, kind, upstreamUrl, enabled ? 1 : 0, input.createdBy, at, at],
    )
  } catch (error) {
    throw new GatewayError(500, "internal_error", "The IDE configuration could not be stored.")
  }
  const created = await findIDEWorkspace(store, input.workspaceId)
  if (!created) throw new Error("Created IDE configuration could not be read back.")
  return created
}

export async function findIDEWorkspace(store: GatewayStore, workspaceId: string): Promise<IDEWorkspace | undefined> {
  const rows = await store.database.query<IDEWorkspaceRow>(
    "SELECT * FROM workspace_ides WHERE workspace_id = ? LIMIT 1",
    [workspaceId],
  )
  return rows[0] ? toIDEWorkspace(rows[0]) : undefined
}

export async function deleteIDEWorkspace(store: GatewayStore, workspaceId: string): Promise<void> {
  await store.database.execute("DELETE FROM workspace_ides WHERE workspace_id = ?", [workspaceId])
}

/** Create a short-lived, single-use IDE access ticket bound to a workspace and user. */
export async function createIDETicket(
  store: GatewayStore,
  input: {
    workspaceId: string
    userId: string
    ttlMs?: number
    now?: number
  },
): Promise<IDETicket> {
  const now = input.now ?? Date.now()
  const ttlMs = input.ttlMs ?? IDE_TICKET_TTL_MS
  const token = randomToken(32)
  const tokenHash = sha256(token)
  const expiresAt = now + ttlMs
  try {
    await store.database.execute(
      `INSERT INTO ide_tickets (token_hash, workspace_id, user_id, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [tokenHash, input.workspaceId, input.userId, expiresAt, now],
    )
  } catch (error) {
    throw new GatewayError(500, "internal_error", "The IDE ticket could not be created.")
  }
  return { token, workspaceId: input.workspaceId, userId: input.userId, expiresAt }
}

/** Consume a ticket, returning the bound workspace/user if valid and unused. Returns undefined if invalid/expired/used. */
export async function consumeIDETicket(
  store: GatewayStore,
  token: string,
  now = Date.now(),
): Promise<{ workspaceId: string; userId: string } | undefined> {
  const tokenHash = sha256(token)
  const rows = await store.database.query<IDETicketRow>(
    "SELECT * FROM ide_tickets WHERE token_hash = ? LIMIT 1",
    [tokenHash],
  )
  const row = rows[0]
  if (!row) return undefined
  if (Number(row.used_at) !== 0 && row.used_at !== null) return undefined // already used
  if (Number(row.expires_at) <= now) return undefined // expired
  // Mark as used atomically.
  await store.database.execute(
    "UPDATE ide_tickets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL",
    [now, tokenHash],
  )
  return { workspaceId: row.workspace_id, userId: row.user_id }
}

export async function revokeIDETicket(store: GatewayStore, tokenHash: string): Promise<void> {
  await store.database.execute("DELETE FROM ide_tickets WHERE token_hash = ?", [tokenHash])
}

export async function listIDETickets(store: GatewayStore, workspaceId: string): Promise<Array<{ createdAt: number; expiresAt: number; usedAt: number | null }>> {
  const rows = await store.database.query<IDETicketRow>(
    "SELECT created_at, expires_at, used_at FROM ide_tickets WHERE workspace_id = ? ORDER BY created_at DESC",
    [workspaceId],
  )
  return rows.map((row) => ({
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    usedAt: row.used_at === null ? null : Number(row.used_at),
  }))
}

/** Create an IDE session bound to a workspace and user (after ticket validation). */
export async function createIDESession(
  store: GatewayStore,
  input: {
    workspaceId: string
    userId: string
    token: string
    now?: number
  },
): Promise<{ tokenHash: string; expiresAt: number }> {
  const now = input.now ?? Date.now()
  const tokenHash = sha256(input.token)
  const expiresAt = now + IDE_SESSION_TTL_MS
  try {
    await store.database.execute(
      `INSERT INTO ide_sessions (token_hash, workspace_id, user_id, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [tokenHash, input.workspaceId, input.userId, expiresAt, now],
    )
  } catch (error) {
    throw new GatewayError(500, "internal_error", "The IDE session could not be created.")
  }
  return { tokenHash, expiresAt }
}

export async function findIDESession(
  store: GatewayStore,
  tokenHash: string,
  now = Date.now(),
): Promise<IDESessionView | undefined> {
  const rows = await store.database.query<IDESessionRow>(
    "SELECT * FROM ide_sessions WHERE token_hash = ? LIMIT 1",
    [tokenHash],
  )
  const row = rows[0]
  if (!row) return undefined
  const revokedAt = row.revoked_at === null ? null : Number(row.revoked_at)
  return {
    tokenHash: row.token_hash,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    revokedAt,
    active: revokedAt === null && Number(row.expires_at) > now,
  }
}

export async function revokeIDESession(store: GatewayStore, tokenHash: string): Promise<void> {
  await store.database.execute(
    "UPDATE ide_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
    [Date.now(), tokenHash],
  )
}

export async function listIDESessions(
  store: GatewayStore,
  workspaceId: string,
): Promise<IDESessionView[]> {
  const now = Date.now()
  const rows = await store.database.query<IDESessionRow>(
    "SELECT * FROM ide_sessions WHERE workspace_id = ? ORDER BY created_at DESC",
    [workspaceId],
  )
  return rows.map((row) => {
    const revokedAt = row.revoked_at === null ? null : Number(row.revoked_at)
    return {
      tokenHash: row.token_hash,
      workspaceId: row.workspace_id,
      userId: row.user_id,
      createdAt: Number(row.created_at),
      expiresAt: Number(row.expires_at),
      revokedAt,
      active: revokedAt === null && Number(row.expires_at) > now,
    }
  })
}

/** Strict origin validation for IDE proxy requests. */
export function validateIDEOrigin(origin: string | null, configuredOrigin: string | null): boolean {
  if (!origin) return false
  if (!configuredOrigin) return false
  try {
    const o = new URL(origin)
    const c = new URL(configuredOrigin)
    return o.protocol === c.protocol && o.host === c.host
  } catch {
    return false
  }
}
