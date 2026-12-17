import { randomUUID } from "node:crypto"
import { conflict, GatewayError, notFound } from "./errors"
import { resolveWorkspaceAccess } from "./rbac"
import type { GatewayStore, Membership, Role, User, Workspace, WorkspaceAccess } from "./store"

export const TENANT_ROLES = ["owner", "admin", "member", "billing", "viewer"] as const
export type TenantRole = (typeof TENANT_ROLES)[number]

export const TENANT_PLANS = ["sandbox", "team", "enterprise"] as const
export type TenantPlan = (typeof TENANT_PLANS)[number]

export const TENANT_STATUSES = ["active", "suspended"] as const
export type TenantStatus = (typeof TENANT_STATUSES)[number]

export type TenantQuotas = {
  users: number
  workspaces: number
  monthlyEngineRequests: number
  monthlyModelTokens: number
}

export type Tenant = {
  id: string
  slug: string
  name: string
  plan: TenantPlan
  status: TenantStatus
  quotas: TenantQuotas
  createdAt: number
  updatedAt: number
}

export type TenantMembership = {
  tenantId: string
  userId: string
  role: TenantRole
  createdAt: number
  updatedAt: number
}

export type TenantMemberView = TenantMembership & {
  email: string
  name: string
  disabled: boolean
}

export type TenantAccess = {
  tenant: Tenant
  role: TenantRole
  platformOwner: boolean
}

export type PlanDefinition = {
  id: TenantPlan
  name: string
  pricePerMonthCents: number
  currency: "USD"
  quotas: TenantQuotas
}

const SANDBOX_QUOTAS: TenantQuotas = {
  users: 5,
  workspaces: 3,
  monthlyEngineRequests: 10_000,
  monthlyModelTokens: 1_000_000,
}

export const PLAN_CATALOG: Record<TenantPlan, PlanDefinition> = {
  sandbox: {
    id: "sandbox",
    name: "Sandbox",
    pricePerMonthCents: 0,
    currency: "USD",
    quotas: SANDBOX_QUOTAS,
  },
  team: {
    id: "team",
    name: "Team",
    pricePerMonthCents: 4900,
    currency: "USD",
    quotas: {
      users: 50,
      workspaces: 25,
      monthlyEngineRequests: 1_000_000,
      monthlyModelTokens: 100_000_000,
    },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    pricePerMonthCents: 19_900,
    currency: "USD",
    quotas: {
      users: 1_000,
      workspaces: 200,
      monthlyEngineRequests: 100_000_000,
      monthlyModelTokens: 10_000_000_000,
    },
  },
}

const TENANT_ROLE_RANK: Record<TenantRole, number> = {
  viewer: 1,
  billing: 1,
  member: 2,
  admin: 3,
  owner: 4,
}

type TenantRow = {
  id: string
  slug: string
  name: string
  plan: string
  status: string
  quota_users: number
  quota_workspaces: number
  quota_monthly_engine_requests: number
  quota_monthly_model_tokens: number
  created_at: number
  updated_at: number
}

type TenantMemberRow = {
  tenant_id: string
  user_id: string
  role: string
  created_at: number
  updated_at: number
  email: string
  name: string
  disabled: number
}

type TenantBindingRow = {
  workspace_id: string
  tenant_id: string
  tenant_role: string | null
  tenant_status: string
}

export function isTenantRole(value: unknown): value is TenantRole {
  return typeof value === "string" && (TENANT_ROLES as readonly string[]).includes(value)
}

export function isTenantPlan(value: unknown): value is TenantPlan {
  return typeof value === "string" && (TENANT_PLANS as readonly string[]).includes(value)
}

export function isTenantStatus(value: unknown): value is TenantStatus {
  return typeof value === "string" && (TENANT_STATUSES as readonly string[]).includes(value)
}

export function parseTenantName(value: unknown): string {
  if (typeof value !== "string") throw new GatewayError(400, "bad_request", "Tenant name is required.")
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, "")
  if (name.length < 1 || name.length > 80) {
    throw new GatewayError(400, "bad_request", "Tenant name must contain 1 to 80 characters.")
  }
  return name
}

export function parseTenantSlug(value: unknown): string {
  if (typeof value !== "string") throw new GatewayError(400, "bad_request", "Tenant slug is required.")
  const slug = value.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) {
    throw new GatewayError(400, "bad_request", "Tenant slug must be 3 to 40 lowercase letters, digits or hyphens.")
  }
  return slug
}

export function parseTenantRole(value: unknown, fallback?: TenantRole): TenantRole {
  if (value === undefined && fallback) return fallback
  if (!isTenantRole(value)) throw new GatewayError(400, "bad_request", "Tenant role must be owner, admin, member, billing or viewer.")
  return value
}

export function parseTenantPlan(value: unknown, fallback?: TenantPlan): TenantPlan {
  if (value === undefined && fallback) return fallback
  if (!isTenantPlan(value)) throw new GatewayError(400, "bad_request", "Tenant plan must be sandbox, team or enterprise.")
  return value
}

export function tenantRoleAtLeast(role: TenantRole, minimum: TenantRole): boolean {
  return TENANT_ROLE_RANK[role] >= TENANT_ROLE_RANK[minimum]
}

export function canAdminTenant(role: TenantRole): boolean {
  return tenantRoleAtLeast(role, "admin")
}

export function canManageTenantBilling(role: TenantRole): boolean {
  return role === "owner" || role === "admin" || role === "billing"
}

export function canViewTenantUsage(role: TenantRole): boolean {
  return role === "owner" || role === "admin" || role === "billing" || role === "viewer"
}

export function canGrantTenantRole(actor: TenantRole, role: TenantRole): boolean {
  if (actor === "owner") return true
  if (actor !== "admin") return false
  return TENANT_ROLE_RANK[role] < TENANT_ROLE_RANK.admin
}

function toTenant(row: TenantRow): Tenant {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    plan: isTenantPlan(row.plan) ? row.plan : "sandbox",
    status: isTenantStatus(row.status) ? row.status : "active",
    quotas: {
      users: Number(row.quota_users),
      workspaces: Number(row.quota_workspaces),
      monthlyEngineRequests: Number(row.quota_monthly_engine_requests),
      monthlyModelTokens: Number(row.quota_monthly_model_tokens),
    },
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function toTenantMembership(row: TenantMemberRow): TenantMembership {
  return {
    tenantId: row.tenant_id,
    userId: row.user_id,
    role: isTenantRole(row.role) ? row.role : "viewer",
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

export function tenantView(tenant: Tenant, role?: TenantRole): Record<string, unknown> {
  return {
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    plan: tenant.plan,
    status: tenant.status,
    quotas: tenant.quotas,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
    ...(role ? { role } : {}),
  }
}

export async function createTenant(
  store: GatewayStore,
  input: { slug: string; name: string; plan: TenantPlan; createdBy: User },
): Promise<Tenant> {
  const id = randomUUID()
  const at = Date.now()
  const quotas = PLAN_CATALOG[input.plan].quotas
  try {
    await store.database.execute(
      `INSERT INTO tenants (id, slug, name, plan, status, quota_users, quota_workspaces,
         quota_monthly_engine_requests, quota_monthly_model_tokens, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.slug,
        input.name,
        input.plan,
        quotas.users,
        quotas.workspaces,
        quotas.monthlyEngineRequests,
        quotas.monthlyModelTokens,
        at,
        at,
      ],
    )
  } catch (error) {
    if (/unique|duplicate/i.test(String(error))) throw conflict("A tenant with that slug already exists.")
    throw error
  }
  try {
    await store.database.execute(
      "INSERT INTO tenant_members (tenant_id, user_id, role, created_at, updated_at) VALUES (?, ?, 'owner', ?, ?)",
      [id, input.createdBy.id, at, at],
    )
  } catch (error) {
    await store.database.execute("DELETE FROM tenants WHERE id = ?", [id]).catch(() => undefined)
    throw error
  }
  const tenant = await findTenant(store, id)
  if (!tenant) throw new Error("Created tenant could not be read back.")
  return tenant
}

export async function findTenant(store: GatewayStore, id: string): Promise<Tenant | undefined> {
  const rows = await store.database.query<TenantRow>("SELECT * FROM tenants WHERE id = ? LIMIT 1", [id])
  return rows[0] ? toTenant(rows[0]) : undefined
}

export async function listTenantsForUser(
  store: GatewayStore,
  user: User,
): Promise<Array<{ tenant: Tenant; role: TenantRole; platformOwner: boolean }>> {
  if (user.role === "owner") {
    const rows = await store.database.query<TenantRow>("SELECT * FROM tenants ORDER BY created_at ASC")
    return rows.map((row) => ({ tenant: toTenant(row), role: "owner" as const, platformOwner: true }))
  }
  const rows = await store.database.query<TenantRow & { member_role: string }>(
    `SELECT t.*, m.role AS member_role
       FROM tenants t
       JOIN tenant_members m ON m.tenant_id = t.id
      WHERE m.user_id = ?
      ORDER BY t.created_at ASC`,
    [user.id],
  )
  return rows.map((row) => ({
    tenant: toTenant(row),
    role: isTenantRole(row.member_role) ? row.member_role : "viewer",
    platformOwner: false,
  }))
}

export async function tenantAccess(
  store: GatewayStore,
  user: User,
  tenantId: string,
): Promise<TenantAccess | undefined> {
  const tenant = await findTenant(store, tenantId)
  if (!tenant) return undefined
  if (user.role === "owner") return { tenant, role: "owner", platformOwner: true }
  const membership = await findTenantMembership(store, tenantId, user.id)
  if (!membership) return undefined
  return { tenant, role: membership.role, platformOwner: false }
}

export async function findTenantMembership(
  store: GatewayStore,
  tenantId: string,
  userId: string,
): Promise<TenantMembership | undefined> {
  const rows = await store.database.query<TenantMemberRow>(
    `SELECT m.*, u.email AS email, u.name AS name, u.disabled AS disabled
       FROM tenant_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = ? AND m.user_id = ?
      LIMIT 1`,
    [tenantId, userId],
  )
  return rows[0] ? toTenantMembership(rows[0]) : undefined
}

export async function listTenantMembers(store: GatewayStore, tenantId: string): Promise<TenantMemberView[]> {
  const rows = await store.database.query<TenantMemberRow>(
    `SELECT m.*, u.email AS email, u.name AS name, u.disabled AS disabled
       FROM tenant_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = ?
      ORDER BY m.created_at ASC`,
    [tenantId],
  )
  return rows.map((row) => ({
    ...toTenantMembership(row),
    email: row.email,
    name: row.name,
    disabled: Number(row.disabled) !== 0,
  }))
}

export async function countTenantMembers(store: GatewayStore, tenantId: string): Promise<number> {
  const rows = await store.database.query<{ count: number }>(
    "SELECT COUNT(*) AS count FROM tenant_members WHERE tenant_id = ?",
    [tenantId],
  )
  return Number(rows[0]?.count ?? 0)
}

export async function countTenantOwners(store: GatewayStore, tenantId: string): Promise<number> {
  const rows = await store.database.query<{ count: number }>(
    "SELECT COUNT(*) AS count FROM tenant_members WHERE tenant_id = ? AND role = 'owner'",
    [tenantId],
  )
  return Number(rows[0]?.count ?? 0)
}

export async function addTenantMember(
  store: GatewayStore,
  input: { tenantId: string; userId: string; role: TenantRole },
): Promise<TenantMembership> {
  const at = Date.now()
  try {
    await store.database.execute(
      "INSERT INTO tenant_members (tenant_id, user_id, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      [input.tenantId, input.userId, input.role, at, at],
    )
  } catch (error) {
    if (/unique|duplicate/i.test(String(error))) throw conflict("That user is already a tenant member.")
    throw error
  }
  const membership = await findTenantMembership(store, input.tenantId, input.userId)
  if (!membership) throw new Error("Created tenant membership could not be read back.")
  return membership
}

export async function updateTenantMember(
  store: GatewayStore,
  tenantId: string,
  userId: string,
  role: TenantRole,
): Promise<TenantMembership | undefined> {
  await store.database.execute(
    "UPDATE tenant_members SET role = ?, updated_at = ? WHERE tenant_id = ? AND user_id = ?",
    [role, Date.now(), tenantId, userId],
  )
  return findTenantMembership(store, tenantId, userId)
}

export async function removeTenantMember(store: GatewayStore, tenantId: string, userId: string): Promise<void> {
  await store.database.execute("DELETE FROM tenant_members WHERE tenant_id = ? AND user_id = ?", [tenantId, userId])
}

export async function updateTenant(
  store: GatewayStore,
  tenant: Tenant,
  patch: {
    name?: string
    plan?: TenantPlan
    status?: TenantStatus
    quotas?: Partial<TenantQuotas>
  },
): Promise<Tenant> {
  const plan = patch.plan ?? tenant.plan
  const planQuotas = PLAN_CATALOG[plan].quotas
  const resetQuotas = patch.plan !== undefined && patch.quotas === undefined
  const quotas: TenantQuotas = resetQuotas
    ? planQuotas
    : {
        users: patch.quotas?.users ?? tenant.quotas.users,
        workspaces: patch.quotas?.workspaces ?? tenant.quotas.workspaces,
        monthlyEngineRequests: patch.quotas?.monthlyEngineRequests ?? tenant.quotas.monthlyEngineRequests,
        monthlyModelTokens: patch.quotas?.monthlyModelTokens ?? tenant.quotas.monthlyModelTokens,
      }
  await store.database.execute(
    `UPDATE tenants
        SET name = ?, plan = ?, status = ?, quota_users = ?, quota_workspaces = ?,
            quota_monthly_engine_requests = ?, quota_monthly_model_tokens = ?, updated_at = ?
      WHERE id = ?`,
    [
      patch.name ?? tenant.name,
      plan,
      patch.status ?? tenant.status,
      quotas.users,
      quotas.workspaces,
      quotas.monthlyEngineRequests,
      quotas.monthlyModelTokens,
      Date.now(),
      tenant.id,
    ],
  )
  const updated = await findTenant(store, tenant.id)
  if (!updated) throw new Error("Updated tenant could not be read back.")
  return updated
}

export async function bindWorkspaceToTenant(
  store: GatewayStore,
  input: { tenantId: string; workspaceId: string },
): Promise<void> {
  try {
    await store.database.execute(
      "INSERT INTO tenant_workspaces (workspace_id, tenant_id, created_at) VALUES (?, ?, ?)",
      [input.workspaceId, input.tenantId, Date.now()],
    )
  } catch (error) {
    if (/unique|duplicate/i.test(String(error))) throw conflict("That workspace already belongs to a tenant.")
    throw error
  }
}

export async function tenantIdForWorkspace(store: GatewayStore, workspaceId: string): Promise<string | undefined> {
  const rows = await store.database.query<{ tenant_id: string }>(
    "SELECT tenant_id FROM tenant_workspaces WHERE workspace_id = ? LIMIT 1",
    [workspaceId],
  )
  return rows[0]?.tenant_id
}

export async function tenantForWorkspace(store: GatewayStore, workspaceId: string): Promise<Tenant | undefined> {
  const tenantId = await tenantIdForWorkspace(store, workspaceId)
  return tenantId ? findTenant(store, tenantId) : undefined
}

export async function countTenantWorkspaces(store: GatewayStore, tenantId: string): Promise<number> {
  const rows = await store.database.query<{ count: number }>(
    "SELECT COUNT(*) AS count FROM tenant_workspaces WHERE tenant_id = ?",
    [tenantId],
  )
  return Number(rows[0]?.count ?? 0)
}

export async function listTenantWorkspaces(store: GatewayStore, tenantId: string): Promise<Workspace[]> {
  const rows = await store.database.query<{
    id: string
    name: string
    engine_url: string
    created_by: string
    created_at: number
    updated_at: number
  }>(
    `SELECT w.*
       FROM workspaces w
       JOIN tenant_workspaces tw ON tw.workspace_id = w.id
      WHERE tw.tenant_id = ?
      ORDER BY w.created_at ASC`,
    [tenantId],
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    engineUrl: row.engine_url,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }))
}

export type AccessibleWorkspace = { workspace: Workspace; role: Role; tenantId?: string }

export async function listTenantAccessibleWorkspaces(
  store: GatewayStore,
  user: User,
): Promise<AccessibleWorkspace[]> {
  const workspaces = await store.listAllWorkspaces()
  const bindings = await store.database.query<TenantBindingRow>(
    `SELECT tw.workspace_id, tw.tenant_id, tm.role AS tenant_role, t.status AS tenant_status
       FROM tenant_workspaces tw
       JOIN tenants t ON t.id = tw.tenant_id
       LEFT JOIN tenant_members tm ON tm.tenant_id = tw.tenant_id AND tm.user_id = ?`,
    [user.id],
  )
  const bindingByWorkspace = new Map(bindings.map((row) => [row.workspace_id, row]))
  if (user.role === "owner") {
    return workspaces.map((workspace) => {
      const binding = bindingByWorkspace.get(workspace.id)
      return {
        workspace,
        role: "owner" as Role,
        ...(binding ? { tenantId: binding.tenant_id } : {}),
      }
    })
  }

  const memberships = await store.database.query<{ workspace_id: string; role: string }>(
    "SELECT workspace_id, role FROM workspace_members WHERE user_id = ?",
    [user.id],
  )
  const membershipRoles = new Map(memberships.map((row) => [row.workspace_id, row.role as Role]))
  const output: AccessibleWorkspace[] = []
  for (const workspace of workspaces) {
    const binding = bindingByWorkspace.get(workspace.id)
    if (!binding) {
      const role = membershipRoles.get(workspace.id)
      if (role) output.push({ workspace, role })
      continue
    }
    if (binding.tenant_status !== "active") continue
    const tenantRole = binding.tenant_role && isTenantRole(binding.tenant_role) ? binding.tenant_role : undefined
    if (!tenantRole) continue
    if (canAdminTenant(tenantRole)) {
      output.push({ workspace, role: "admin", tenantId: binding.tenant_id })
      continue
    }
    const role = membershipRoles.get(workspace.id)
    if (role) output.push({ workspace, role, tenantId: binding.tenant_id })
  }
  return output
}

export async function resolveTenantWorkspaceAccess(
  store: GatewayStore,
  user: User,
  workspaceId: string,
): Promise<WorkspaceAccess | undefined> {
  const workspace = await store.findWorkspace(workspaceId)
  if (!workspace) return undefined
  if (user.role === "owner") {
    return { workspace, role: "owner", membership: (await store.findMembership(workspaceId, user.id)) ?? null }
  }
  const bindingRows = await store.database.query<TenantBindingRow>(
    `SELECT tw.workspace_id, tw.tenant_id, tm.role AS tenant_role, t.status AS tenant_status
       FROM tenant_workspaces tw
       JOIN tenants t ON t.id = tw.tenant_id
       LEFT JOIN tenant_members tm ON tm.tenant_id = tw.tenant_id AND tm.user_id = ?
      WHERE tw.workspace_id = ?
      LIMIT 1`,
    [user.id, workspaceId],
  )
  const binding = bindingRows[0]
  if (!binding) {
    const membership = await store.findMembership(workspaceId, user.id)
    return resolveWorkspaceAccess(user, workspace, membership)
  }
  if (binding.tenant_status !== "active") return undefined
  const tenantRole = binding.tenant_role && isTenantRole(binding.tenant_role) ? binding.tenant_role : undefined
  if (!tenantRole) return undefined
  const membership = await store.findMembership(workspaceId, user.id)
  if (canAdminTenant(tenantRole)) {
    return { workspace, role: "admin", membership: membership ?? null }
  }
  return membership ? { workspace, role: membership.role, membership } : undefined
}

export async function requireTenantAccess(
  store: GatewayStore,
  user: User,
  tenantId: string,
): Promise<TenantAccess> {
  const access = await tenantAccess(store, user, tenantId)
  if (!access) throw notFound("Tenant not found.")
  return access
}

export function assertTenantActive(access: TenantAccess): void {
  if (access.tenant.status !== "active" && !access.platformOwner) {
    throw new GatewayError(403, "forbidden", "This tenant is suspended. Contact the platform owner.")
  }
}
