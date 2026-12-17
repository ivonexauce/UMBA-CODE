import { randomUUID } from "node:crypto"
import { badRequest, conflict, quotaExceeded } from "./errors"
import { sha256 } from "./crypto"
import type { GatewayStore } from "./store"
import type { Tenant } from "./tenancy"

export const USAGE_KINDS = ["engine_request", "model_tokens"] as const
export type UsageKind = (typeof USAGE_KINDS)[number]

export type UsageEvent = {
  id: string
  at: number
  tenantId: string
  workspaceId: string | null
  userId: string | null
  kind: UsageKind
  quantity: number
  metadata: Record<string, unknown> | null
}

export type UsageSummary = {
  tenantId: string
  month: string
  usage: Record<UsageKind, number>
  quotas: { monthlyEngineRequests: number; monthlyModelTokens: number }
  remaining: Record<UsageKind, number>
}

export function isUsageKind(value: unknown): value is UsageKind {
  return typeof value === "string" && (USAGE_KINDS as readonly string[]).includes(value)
}

export function parseUsageKind(value: unknown): UsageKind {
  if (!isUsageKind(value)) throw badRequest("Usage kind must be engine_request or model_tokens.")
  return value
}

export function parseUsageQuantity(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 1_000_000_000_000) {
    throw badRequest("Usage quantity must be an integer between 1 and 1000000000000.")
  }
  return value
}

export function parseUsageMonth(value: string | null | undefined, now = Date.now()): { label: string; start: number; end: number } {
  const current = new Date(now)
  const label = value?.trim() || `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, "0")}`
  const match = label.match(/^(\d{4})-(0[1-9]|1[0-2])$/)
  if (!match) throw badRequest("month must use YYYY-MM in UTC.")
  const year = Number(match[1])
  const month = Number(match[2])
  return { label, start: Date.UTC(year, month - 1, 1), end: Date.UTC(year, month, 1) }
}

export function usageQuota(tenant: Tenant, kind: UsageKind): number {
  return kind === "engine_request" ? tenant.quotas.monthlyEngineRequests : tenant.quotas.monthlyModelTokens
}

export async function monthlyUsage(
  store: GatewayStore,
  tenantId: string,
  month = parseUsageMonth(undefined),
): Promise<Record<UsageKind, number>> {
  const rows = await store.database.query<{ kind: string; total: number }>(
    `SELECT kind, COALESCE(SUM(quantity), 0) AS total
       FROM usage_events
      WHERE tenant_id = ? AND at >= ? AND at < ?
      GROUP BY kind`,
    [tenantId, month.start, month.end],
  )
  const totals: Record<UsageKind, number> = { engine_request: 0, model_tokens: 0 }
  for (const row of rows) {
    if (isUsageKind(row.kind)) totals[row.kind] = Number(row.total)
  }
  return totals
}

export async function usageSummary(
  store: GatewayStore,
  tenant: Tenant,
  monthLabel?: string,
  now = Date.now(),
): Promise<UsageSummary> {
  const month = parseUsageMonth(monthLabel, now)
  const usage = await monthlyUsage(store, tenant.id, month)
  const engineQuota = tenant.quotas.monthlyEngineRequests
  const tokenQuota = tenant.quotas.monthlyModelTokens
  return {
    tenantId: tenant.id,
    month: month.label,
    usage,
    quotas: { monthlyEngineRequests: engineQuota, monthlyModelTokens: tokenQuota },
    remaining: {
      engine_request: Math.max(0, engineQuota - usage.engine_request),
      model_tokens: Math.max(0, tokenQuota - usage.model_tokens),
    },
  }
}

export async function assertUsageQuota(
  store: GatewayStore,
  tenant: Tenant,
  kind: UsageKind,
  quantity = 1,
  now = Date.now(),
): Promise<void> {
  const month = parseUsageMonth(undefined, now)
  const usage = await monthlyUsage(store, tenant.id, month)
  const limit = usageQuota(tenant, kind)
  if (usage[kind] + quantity > limit) {
    throw quotaExceeded(`The ${kind === "engine_request" ? "monthly engine request" : "monthly model token"} quota has been reached.`)
  }
}

export async function recordUsage(
  store: GatewayStore,
  input: {
    tenantId: string
    workspaceId?: string | null
    userId?: string | null
    kind: UsageKind
    quantity: number
    metadata?: Record<string, unknown> | null
    idempotencyKey?: string | null
  },
  now = Date.now(),
): Promise<{ recorded: boolean; event: UsageEvent }> {
  const quantity = parseUsageQuantity(input.quantity)
  const metadata = input.metadata && Object.keys(input.metadata).length > 0 ? input.metadata : null
  const event: UsageEvent = {
    id: input.idempotencyKey ? `usage_${sha256(input.idempotencyKey).slice(0, 40)}` : randomUUID(),
    at: now,
    tenantId: input.tenantId,
    workspaceId: input.workspaceId ?? null,
    userId: input.userId ?? null,
    kind: input.kind,
    quantity,
    metadata,
  }
  const existing = await store.database.query<{ id: string; tenant_id: string }>(
    "SELECT id, tenant_id FROM usage_events WHERE id = ? LIMIT 1",
    [event.id],
  )
  if (existing[0]) {
    if (existing[0].tenant_id !== event.tenantId) throw conflict("That idempotency key was used for another tenant.")
    return { recorded: false, event }
  }
  await store.database.execute(
    `INSERT INTO usage_events (id, at, tenant_id, workspace_id, user_id, kind, quantity, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    [
      event.id,
      event.at,
      event.tenantId,
      event.workspaceId,
      event.userId,
      event.kind,
      event.quantity,
      metadata ? JSON.stringify(metadata) : null,
    ],
  )
  return { recorded: true, event }
}

export async function listUsageEvents(
  store: GatewayStore,
  tenantId: string,
  monthLabel?: string,
  limit = 100,
  now = Date.now(),
): Promise<UsageEvent[]> {
  const month = parseUsageMonth(monthLabel, now)
  const bounded = Math.min(Math.max(Math.trunc(limit), 1), 500)
  const rows = await store.database.query<{
    id: string
    at: number
    tenant_id: string
    workspace_id: string | null
    user_id: string | null
    kind: string
    quantity: number
    metadata: string | null
  }>(
    `SELECT * FROM usage_events
      WHERE tenant_id = ? AND at >= ? AND at < ?
      ORDER BY at DESC
      LIMIT ?`,
    [tenantId, month.start, month.end, bounded],
  )
  return rows.map((row) => ({
    id: row.id,
    at: Number(row.at),
    tenantId: row.tenant_id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    kind: isUsageKind(row.kind) ? row.kind : "engine_request",
    quantity: Number(row.quantity),
    metadata: parseMetadata(row.metadata),
  }))
}

function parseMetadata(value: string | null): Record<string, unknown> | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}
