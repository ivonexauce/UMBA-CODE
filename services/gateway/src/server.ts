import type { Server } from "bun"
import { join } from "node:path"
import { loadConfig, type GatewayConfig } from "./config"
import { decryptSecret, encryptSecret, hashPassword, loadMasterKey, randomToken, safeEqualText, sha256, verifyPassword } from "./crypto"
import { openDatabase, type Database } from "./db"
import { engineApiPath, matchEngineRoute, normalizeEngineSegments } from "./engine-routes"
import { badRequest, conflict, forbidden, GatewayError, notFound, quotaExceeded, unauthorized } from "./errors"
import {
  FixedWindowLimiter,
  json,
  nextRequestId,
  parseCookies,
  parseEmail,
  parseEnginePassword,
  parseName,
  parsePassword,
  readBody,
  readJson,
  serializeCookie,
  stringField,
} from "./http"
import { proxyEngine } from "./proxy"
import {
  canAdminWorkspace,
  canCreateUser,
  canGrantWorkspaceRole,
  canManageUsers,
  canModifyUser,
  canReadWorkspace,
  canViewAudit,
  canWriteWorkspace,
  resolveWorkspaceAccess,
} from "./rbac"
import { GatewayStore, isRole, type AuthSession, type Role, type User, type Workspace, type WorkspaceAccess } from "./store"
import { validateEngineUrl, isLoopbackAddress, isPrivateAddress } from "./workspace-url"
import { atLeast } from "./rbac"
import {
  addTenantMember,
  bindWorkspaceToTenant,
  canGrantTenantRole,
  canManageTenantBilling,
  canViewTenantUsage,
  countTenantMembers,
  countTenantOwners,
  countTenantWorkspaces,
  createTenant,
  findTenant,
  findTenantMembership,
  listTenantsForUser,
  listTenantMembers,
  parseTenantName,
  parseTenantPlan,
  parseTenantRole,
  PLAN_CATALOG,
  removeTenantMember,
  requireTenantAccess,
  assertTenantActive,
  tenantAccess,
  tenantForWorkspace,
  tenantIdForWorkspace,
  tenantView,
  updateTenant,
  updateTenantMember,
  type AccessibleWorkspace,
  type Tenant,
  type TenantAccess,
  type TenantMemberView,
  type TenantPlan,
  type TenantRole,
  type TenantStatus,
  type TenantQuotas,
} from "./tenancy"
import {
  configureIDE,
  consumeIDETicket,
  createIDESession,
  createIDETicket,
  deleteIDEWorkspace,
  findIDEWorkspace,
  findIDESession,
  ideWorkspaceView,
  listIDESessions,
  listIDETickets,
  revokeIDESession,
  revokeIDETicket,
  validateIDEOrigin,
  type IDEKind,
  type IDEWorkspace,
} from "./ide"
import {
  assertUsageQuota,
  listUsageEvents,
  recordUsage,
  usageSummary,
  type UsageKind,
} from "./usage"
import { collectMetrics, GatewayMetrics } from "./metrics"
import {
  clearWorkspaceModelRoute,
  createModelProvider,
  deleteModelProvider,
  findModelProvider,
  findWorkspaceModelRoute,
  listModelProviders,
  modelProviderView,
  setWorkspaceModelRoute,
  updateModelProvider,
  validateModelBaseUrl,
} from "./models"
import {
  beginSsoLogin,
  completeSsoLogin,
  createSsoProvider,
  deleteSsoProvider,
  findSsoProvider,
  listSsoProviders,
  ssoProviderView,
  updateSsoProvider,
} from "./sso"
import { getBillingState, sandboxCheckout } from "./billing"
import { startBackup, listBackups, restoreBackup, backupIntegrity, BACKUP_FILE_PREFIX, type BackupResult } from "./backup"
import type { SsoProvider } from "./sso"

const SESSION_COOKIE = "umba_gateway_session"
const CSRF_COOKIE = "umba_gateway_csrf"
const GATEWAY_VERSION = "0.1.0"
const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const BOOTSTRAP_LIMIT = 5
const PROXY_LIMIT = 240
const PROXY_WINDOW_MS = 60 * 1000
const METRICS_LIMIT = 60
const METRICS_WINDOW_MS = 60 * 1000
const SSO_LOGIN_LIMIT = 20
const SSO_LOGIN_WINDOW_MS = 5 * 60 * 1000
const IDE_TICKET_LIMIT = 60
const IDE_TICKET_WINDOW_MS = 60 * 1000

type AuthMode = "cookie" | "bearer"

type AuthContext = {
  user: User
  session: AuthSession
  mode: AuthMode
}

type CreateOptions = {
  config?: GatewayConfig
  database?: Database
  encryptionKey?: Buffer
  fetchImpl?: typeof fetch
  log?: (entry: Record<string, unknown>) => void
  now?: () => number
  allowEmptyUsers?: boolean
  autoBootstrap?: boolean
}

export type Gateway = {
  server: Server<unknown>
  port: number
  url: string
  config: GatewayConfig
  store: GatewayStore
  close: () => Promise<void>
}

function publicUser(user: User): Omit<User, "passwordHash"> {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    disabled: user.disabled,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

function workspaceView(workspace: Workspace, role: Role): Record<string, unknown> {
  return {
    id: workspace.id,
    name: workspace.name,
    role,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    ...(canAdminWorkspace(role) ? { engineUrl: workspace.engineUrl } : {}),
  }
}

function requiredMethod(req: Request, method: string): void {
  if (req.method !== method) throw new GatewayError(405, "bad_request", `Use ${method} for this endpoint.`)
}

function parseRole(value: unknown, fallback?: Role): Role {
  if (value === undefined && fallback) return fallback
  if (!isRole(value)) throw badRequest("Role must be owner, admin, member or viewer.")
  return value
}

function parseId(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw notFound()
  return value
}

function parseLimit(value: string | null): number {
  if (value === null) return 100
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 500) throw badRequest("limit must be between 1 and 500.")
  return parsed
}

export async function createGateway(options: CreateOptions = {}): Promise<Gateway> {
  const config = options.config ?? loadConfig()
  const log = options.log ?? ((entry) => console.log(JSON.stringify(entry)))
  const store = new GatewayStore(options.database ?? (await openDatabase(config)), options.now)
  const encryptionKey = options.encryptionKey ?? (await loadMasterKey(config.dataDir, config.encryptionKey))
  const limiter = new FixedWindowLimiter()
  const metrics = new GatewayMetrics()
  const startedAt = Date.now()
  let server: Server<unknown> | undefined

  if ((await store.countUsers()) === 0) {
    if (config.admin) {
      const passwordHash = await hashPassword(config.admin.password)
      const created = await store.createUser({ email: config.admin.email, name: config.admin.name, passwordHash, role: "owner" })
      await store.appendAudit({ action: "user_created", outcome: "success", detail: { role: "owner", bootstrap: "environment" } })
      await ensureDefaultWorkspace(created)
    } else if (!config.bootstrapToken && !options.allowEmptyUsers) {
      await store.database.close()
      throw new Error(
        "The gateway has no users. Set UMBA_GATEWAY_ADMIN_EMAIL and UMBA_GATEWAY_ADMIN_PASSWORD, or set UMBA_GATEWAY_BOOTSTRAP_TOKEN and bootstrap the owner.",
      )
    }
  } else if (config.defaultWorkspace) {
    const owner = (await store.listUsers()).find((user) => user.role === "owner" && !user.disabled)
    if (owner) await ensureDefaultWorkspace(owner)
  }

  async function ensureDefaultWorkspace(owner: User): Promise<void> {
    if (!config.defaultWorkspace) return
    if ((await store.listAllWorkspaces()).length > 0) return
    const engineUrl = validateEngineUrl(config.defaultWorkspace.engineUrl, {
      allowLoopback: config.allowLoopbackEngines,
      allowHttp: config.allowInsecureEngines,
      allowPrivateRanges: config.allowPrivateRanges,
    })
    const workspace = await store.createWorkspace({
      name: config.defaultWorkspace.name,
      engineUrl,
      credentials: encryptSecret(encryptionKey, config.defaultWorkspace.enginePassword),
      createdBy: owner.id,
    })
    try {
      await store.addMember({ workspaceId: workspace.id, userId: owner.id, role: "admin" })
    } catch (error) {
      await store.deleteWorkspace(workspace.id)
      throw error
    }
    await store.appendAudit({
      action: "workspace_created",
      actorUserId: owner.id,
      workspaceId: workspace.id,
      outcome: "success",
      detail: { name: workspace.name, source: "environment" },
    })
  }

  const dummyHash = await hashPassword(randomToken(32))

  async function authenticate(req: Request): Promise<AuthContext | undefined> {
    const cookies = parseCookies(req.headers.get("cookie"))
    const authorization = req.headers.get("authorization") ?? ""
    const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : ""
    const token = bearer || cookies[SESSION_COOKIE] || ""
    if (!token) return undefined
    const session = await store.findAuthSession(sha256(token))
    if (!session || session.user.disabled) return undefined
    return { user: session.user, session, mode: bearer ? "bearer" : "cookie" }
  }

  async function requireAuth(req: Request): Promise<AuthContext> {
    const auth = await authenticate(req)
    if (!auth) throw unauthorized()
    return auth
  }

  function requireCsrf(req: Request, auth: AuthContext, cookies: Record<string, string>): void {
    if (auth.mode === "bearer") return
    const header = req.headers.get("x-umba-csrf") ?? ""
    const cookie = cookies[CSRF_COOKIE] ?? ""
    if (!header || !cookie || !safeEqualText(header, cookie) || !safeEqualText(sha256(header), auth.session.csrfHash)) {
      throw new GatewayError(403, "csrf_rejected", "The CSRF token is missing or invalid. Reload and sign in again.")
    }
  }

  function assertOrigin(req: Request, url: URL): void {
    if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return
    const origin = req.headers.get("origin")
    if (!origin) return
    const same = origin === `${url.protocol}//${url.host}`
    const configured = config.publicOrigin === origin || config.allowedOrigins.includes(origin)
    if (!same && !configured) throw new GatewayError(403, "origin_rejected", "The request origin is not allowed.")
  }

  function corsHeaders(req: Request, url: URL): Headers {
    const origin = req.headers.get("origin")
    const headers = new Headers()
    if (!origin) return headers
    const same = origin === `${url.protocol}//${url.host}`
    if (!same && config.publicOrigin !== origin && !config.allowedOrigins.includes(origin)) return headers
    headers.set("access-control-allow-origin", origin)
    headers.set("access-control-allow-credentials", "true")
    headers.set("vary", "Origin")
    return headers
  }

  function securityHeaders(): Headers {
    const headers = new Headers({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      "cache-control": "no-store",
    })
    if (config.publicOrigin?.startsWith("https://")) {
      headers.set("strict-transport-security", "max-age=31536000; includeSubDomains")
    }
    return headers
  }

  async function audit(input: {
    requestId: string
    actor?: User
    action: string
    workspaceId?: string | null
    outcome: string
    detail?: Record<string, unknown> | null
    ip: string
  }): Promise<void> {
    await store.appendAudit({
      requestId: input.requestId,
      actorUserId: input.actor?.id ?? null,
      action: input.action,
      workspaceId: input.workspaceId ?? null,
      outcome: input.outcome,
      detail: input.detail ?? null,
      ip: input.ip,
    })
  }

  async function accessibleWorkspaces(user: User): Promise<Array<{ workspace: Workspace; role: Role }>> {
    if (user.role === "owner") {
      return (await store.listAllWorkspaces()).map((workspace) => ({ workspace, role: "owner" as Role }))
    }
    return store.listWorkspacesForUser(user.id)
  }

  async function workspaceAccess(user: User, workspaceId: string): Promise<WorkspaceAccess | undefined> {
    const workspace = await store.findWorkspace(workspaceId)
    if (!workspace) return undefined
    const membership = await store.findMembership(workspaceId, user.id)
    return resolveWorkspaceAccess(user, workspace, membership)
  }

  async function requireWorkspaceAccess(user: User, workspaceId: string): Promise<WorkspaceAccess> {
    const access = await workspaceAccess(user, workspaceId)
    if (!access) throw notFound("Workspace not found.")
    return access
  }

  async function handleLogin(req: Request, url: URL, ip: string, request: string): Promise<Response> {
    requiredMethod(req, "POST")
    const body = await readJson(req, config.maxBodyBytes)
    const email = parseEmail(body.email)
    const password = typeof body.password === "string" ? body.password : ""
    const mode: AuthMode = body.mode === "bearer" ? "bearer" : "cookie"
    const key = `login:${ip}:${email}`
    const allowance = limiter.check(key, LOGIN_LIMIT, LOGIN_WINDOW_MS)
    if (!allowance.allowed) {
      await audit({ requestId: request, action: "login", outcome: "rate_limited", detail: { email }, ip })
      return json(429, { error: { code: "rate_limited", message: "Too many sign-in attempts. Wait and try again.", requestId: request } }, {
        "retry-after": String(allowance.retryAfterSeconds),
      })
    }
    const found = await store.findUserByEmail(email)
    const valid = await verifyPassword(password, found?.passwordHash ?? dummyHash)
    if (!found || !valid || found.disabled) {
      await audit({ requestId: request, action: "login", outcome: "denied", detail: { email }, ip })
      throw unauthorized("Email or password is incorrect.")
    }
    limiter.reset(key)
    const token = randomToken(32)
    const csrf = randomToken(32)
    const expiresAt = Date.now() + config.sessionTtlMs
    await store.createAuthSession({
      tokenHash: sha256(token),
      csrfHash: sha256(csrf),
      userId: found.id,
      expiresAt,
      ip,
      userAgent: req.headers.get("user-agent") ?? "",
    })
    await audit({ requestId: request, actor: found, action: "login", outcome: "success", detail: { mode }, ip })

    const headers = new Headers()
    const maxAge = Math.max(1, Math.floor(config.sessionTtlMs / 1000))
    if (mode === "cookie") {
      headers.append(
        "set-cookie",
        serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: maxAge, secure: config.cookieSecure, httpOnly: true }),
      )
      headers.append(
        "set-cookie",
        serializeCookie(CSRF_COOKIE, csrf, { maxAgeSeconds: maxAge, secure: config.cookieSecure, httpOnly: false }),
      )
      return json(200, { user: publicUser(found), csrfToken: csrf, expiresAt, mode }, headers)
    }
    return json(200, { user: publicUser(found), token, expiresAt, mode }, headers)
  }

  async function handleBootstrap(req: Request, ip: string, request: string): Promise<Response> {
    requiredMethod(req, "POST")
    if ((await store.countUsers()) > 0) throw new GatewayError(409, "conflict", "The gateway is already initialised.")
    const allowance = limiter.check(`bootstrap:${ip}`, BOOTSTRAP_LIMIT, LOGIN_WINDOW_MS)
    if (!allowance.allowed) throw new GatewayError(429, "rate_limited", "Too many bootstrap attempts.")
    const body = await readJson(req, config.maxBodyBytes)
    if (!config.bootstrapToken) throw forbidden("Bootstrap is not configured.")
    const token = typeof body.token === "string" ? body.token : ""
    if (!safeEqualText(token, config.bootstrapToken)) {
      await audit({ requestId: request, action: "bootstrap", outcome: "denied", ip })
      throw forbidden("The bootstrap token is invalid.")
    }
    const email = parseEmail(body.email)
    const name = parseName(body.name, "Owner name")
    const password = parsePassword(body.password)
    const passwordHash = await hashPassword(password)
    const user = await store.createUser({ email, name, passwordHash, role: "owner" })
    await ensureDefaultWorkspace(user)
    await audit({ requestId: request, actor: user, action: "user_created", outcome: "success", detail: { role: "owner", bootstrap: true }, ip })
    return json(201, { user: publicUser(user) })
  }

  async function handleMe(req: Request, auth: AuthContext, cookies: Record<string, string>): Promise<Response> {
    requiredMethod(req, "GET")
    const workspaces = (await accessibleWorkspaces(auth.user)).map(({ workspace, role }) => workspaceView(workspace, role))
    const cookieCsrf = cookies[CSRF_COOKIE] ?? ""
    const csrfToken =
      auth.mode === "cookie" && cookieCsrf && safeEqualText(sha256(cookieCsrf), auth.session.csrfHash) ? cookieCsrf : undefined
    return json(200, {
      user: publicUser(auth.user),
      workspaces,
      expiresAt: auth.session.expiresAt,
      ...(csrfToken ? { csrfToken } : {}),
    })
  }

  async function handleLogout(req: Request, auth: AuthContext, cookies: Record<string, string>): Promise<Response> {
    requiredMethod(req, "POST")
    requireCsrf(req, auth, cookies)
    await store.revokeAuthSession(auth.session.tokenHash)
    const headers = new Headers()
    headers.append("set-cookie", serializeCookie(SESSION_COOKIE, "", { maxAgeSeconds: 0, secure: config.cookieSecure, httpOnly: true }))
    headers.append("set-cookie", serializeCookie(CSRF_COOKIE, "", { maxAgeSeconds: 0, secure: config.cookieSecure, httpOnly: false }))
    return new Response(null, { status: 204, headers })
  }

  async function handleUsers(req: Request, url: URL, auth: AuthContext, ip: string, request: string): Promise<Response> {
    if (!canManageUsers(auth.user)) throw forbidden("Only administrators can manage users.")
    if (req.method === "GET" && url.pathname === "/api/gateway/users") {
      const users = (await store.listUsers()).map(publicUser)
      return json(200, { users })
    }
    if (req.method === "POST" && url.pathname === "/api/gateway/users") {
      const body = await readJson(req, config.maxBodyBytes)
      const email = parseEmail(body.email)
      const name = parseName(body.name)
      const password = parsePassword(body.password)
      const role = parseRole(body.role, "member")
      if (!canCreateUser(auth.user, role)) throw forbidden("You cannot create a user with that role.")
      if (await store.findUserByEmail(email)) throw new GatewayError(409, "conflict", "A user with that email already exists.")
      const passwordHash = await hashPassword(password)
      const user = await store.createUser({ email, name, passwordHash, role })
      await audit({ requestId: request, actor: auth.user, action: "user_created", outcome: "success", detail: { userId: user.id, role }, ip })
      return json(201, { user: publicUser(user) })
    }
    const match = url.pathname.match(/^\/api\/gateway\/users\/([^/]+)$/)
    if (!match) throw notFound()
    const targetId = parseId(match[1])
    const target = await store.findUserById(targetId)
    if (!target) throw notFound("User not found.")
    if (req.method === "GET") return json(200, { user: publicUser(target) })
    if (req.method !== "PATCH") throw notFound()
    const body = await readJson(req, config.maxBodyBytes)
    const patch: { role?: Role; disabled?: boolean } = {}
    if (body.role !== undefined) patch.role = parseRole(body.role)
    if (body.disabled !== undefined) {
      if (typeof body.disabled !== "boolean") throw badRequest("disabled must be true or false.")
      patch.disabled = body.disabled
    }
    if (patch.role === undefined && patch.disabled === undefined) throw badRequest("Nothing to update.")
    if (!canModifyUser(auth.user, target, patch)) throw forbidden("You cannot modify that user.")
    const removesLastOwner =
      target.role === "owner" && (patch.role !== undefined && patch.role !== "owner" || patch.disabled === true) && (await store.countOwners()) <= 1
    if (removesLastOwner) throw new GatewayError(409, "conflict", "The last owner cannot be demoted or disabled.")
    const updated = await store.updateUser(target.id, patch)
    if (!updated) throw notFound("User not found.")
    if (patch.disabled === true) await store.revokeUserSessions(updated.id)
    await audit({ requestId: request, actor: auth.user, action: "user_updated", outcome: "success", detail: { userId: updated.id, ...patch }, ip })
    return json(200, { user: publicUser(updated) })
  }

  async function handleWorkspaces(req: Request, url: URL, auth: AuthContext, ip: string, request: string): Promise<Response> {
    if (req.method === "GET" && url.pathname === "/api/gateway/workspaces") {
      const rows = await accessibleWorkspaces(auth.user)
      return json(200, { workspaces: rows.map(({ workspace, role }) => workspaceView(workspace, role)) })
    }
    if (req.method === "POST" && url.pathname === "/api/gateway/workspaces") {
      if (!atLeast(auth.user.role, "admin")) throw forbidden("Only administrators can add workspaces.")
      const body = await readJson(req, config.maxBodyBytes)
      const name = stringField(body.name, "Workspace name", 80)
      const engineUrl = validateEngineUrl(
        typeof body.engineUrl === "string" ? body.engineUrl : "",
        { allowLoopback: config.allowLoopbackEngines, allowHttp: config.allowInsecureEngines, allowPrivateRanges: config.allowPrivateRanges },
      )
      const enginePassword = parseEnginePassword(body.enginePassword)
      const workspace = await store.createWorkspace({
        name,
        engineUrl,
        credentials: encryptSecret(encryptionKey, enginePassword),
        createdBy: auth.user.id,
      })
      try {
        await store.addMember({ workspaceId: workspace.id, userId: auth.user.id, role: "admin" })
      } catch (error) {
        await store.deleteWorkspace(workspace.id)
        throw error
      }
      await audit({
        requestId: request,
        actor: auth.user,
        action: "workspace_created",
        workspaceId: workspace.id,
        outcome: "success",
        detail: { name },
        ip,
      })
      return json(201, { workspace: workspaceView(workspace, "admin") })
    }

    const memberMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/members(?:\/([^/]+))?$/)
    if (memberMatch) {
      const workspaceId = parseId(memberMatch[1])
      const access = await requireWorkspaceAccess(auth.user, workspaceId)
      if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can manage members.")
      if (req.method === "GET" && !memberMatch[2]) {
        const members = (await store.listMembers(workspaceId)).map((member) => ({
          role: member.role,
          user: publicUser(member.user),
          createdAt: member.createdAt,
        }))
        return json(200, { members })
      }
      if (req.method === "POST" && !memberMatch[2]) {
        const body = await readJson(req, config.maxBodyBytes)
        const email = parseEmail(body.email)
        const role = parseRole(body.role, "member")
        if (role === "owner") throw badRequest("Workspace owners are managed by the gateway owner.")
        if (!canGrantWorkspaceRole(access.role, role)) throw forbidden("You cannot grant that workspace role.")
        const user = await store.findUserByEmail(email)
        if (!user) throw notFound("User not found.")
        if (user.disabled) throw conflict("That user is disabled.")
        const membership = await store.addMember({ workspaceId, userId: user.id, role })
        await audit({
          requestId: request,
          actor: auth.user,
          action: "workspace_member_added",
          workspaceId,
          outcome: "success",
          detail: { userId: user.id, role },
          ip,
        })
        return json(201, { member: { role: membership.role, user: publicUser(user), createdAt: membership.createdAt } })
      }
      if (req.method === "DELETE" && memberMatch[2]) {
        const targetId = parseId(memberMatch[2])
        const target = await store.findMembership(workspaceId, targetId)
        if (!target) throw notFound("Membership not found.")
        if (target.role === "admin" && (await store.countWorkspaceAdmins(workspaceId)) <= 1) {
          throw conflict("The last workspace administrator cannot be removed.")
        }
        await store.removeMember(workspaceId, targetId)
        await audit({
          requestId: request,
          actor: auth.user,
          action: "workspace_member_removed",
          workspaceId,
          outcome: "success",
          detail: { userId: targetId },
          ip,
        })
        return new Response(null, { status: 204 })
      }
      throw notFound()
    }

    const match = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)$/)
    if (!match) throw notFound()
    const workspaceId = parseId(match[1])
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (req.method === "GET") {
      const body: Record<string, unknown> = { workspace: workspaceView(access.workspace, access.role) }
      if (canAdminWorkspace(access.role)) {
        body.members = (await store.listMembers(workspaceId)).map((member) => ({
          role: member.role,
          user: publicUser(member.user),
          createdAt: member.createdAt,
        }))
      }
      return json(200, body)
    }
    if (req.method !== "PATCH") throw notFound()
    if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can change this workspace.")
    const body = await readJson(req, config.maxBodyBytes)
    const patch: { name?: string; engineUrl?: string; credentials?: string } = {}
    if (body.name !== undefined) patch.name = stringField(body.name, "Workspace name", 80)
    if (body.engineUrl !== undefined) {
      patch.engineUrl = validateEngineUrl(
        typeof body.engineUrl === "string" ? body.engineUrl : "",
        { allowLoopback: config.allowLoopbackEngines, allowHttp: config.allowInsecureEngines, allowPrivateRanges: config.allowPrivateRanges },
      )
    }
    if (body.enginePassword !== undefined) patch.credentials = encryptSecret(encryptionKey, parseEnginePassword(body.enginePassword))
    if (Object.keys(patch).length === 0) throw badRequest("Nothing to update.")
    const updated = await store.updateWorkspace(workspaceId, patch)
    if (!updated) throw notFound("Workspace not found.")
    await audit({
      requestId: request,
      actor: auth.user,
      action: "workspace_updated",
      workspaceId,
      outcome: "success",
      detail: { fields: Object.keys(patch).filter((field) => field !== "credentials") },
      ip,
    })
    return json(200, { workspace: workspaceView(updated, access.role) })
  }

  async function handleAudit(req: Request, url: URL, auth: AuthContext): Promise<Response> {
    if (req.method !== "GET") throw notFound()
    const workspaceId = url.searchParams.get("workspaceId")
    if (workspaceId) {
      const access = await requireWorkspaceAccess(auth.user, parseId(workspaceId))
      if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can read this audit log.")
      const events = await store.listAudit({ workspaceId, limit: parseLimit(url.searchParams.get("limit")) })
      return json(200, { events })
    }
    if (!canViewAudit(auth.user)) throw forbidden("Only administrators can read the audit log.")
    const events = await store.listAudit({ limit: parseLimit(url.searchParams.get("limit")) })
    return json(200, { events })
  }

  async function handleProxy(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    rawPath: string,
    cookies: Record<string, string>,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    const segments = normalizeEngineSegments(rawPath)
    if (!segments) throw notFound("Unknown engine endpoint.")
    const route = matchEngineRoute(req.method, segments)
    if (!route) throw new GatewayError(404, "endpoint_not_allowed", "That engine endpoint is not exposed by the gateway.")
    if (route.permission === "write") {
      if (!canWriteWorkspace(access.role)) throw forbidden("Viewers have read-only access to this workspace.")
      requireCsrf(req, auth, cookies)
    }
    const allowance = limiter.check(`proxy:${auth.user.id}`, PROXY_LIMIT, PROXY_WINDOW_MS)
    if (!allowance.allowed) throw new GatewayError(429, "rate_limited", "Too many workspace requests. Slow down.")
    const engineHostname = new URL(access.workspace.engineUrl).hostname
    if (!config.allowLoopbackEngines && isLoopbackAddress(engineHostname)) {
      throw forbidden("This workspace URL is not permitted.")
    }
    if (!config.allowPrivateRanges && isPrivateAddress(engineHostname)) {
      throw forbidden("This workspace URL is not permitted.")
    }

    const body = req.method === "GET" ? undefined : await readBody(req, config.maxBodyBytes)
    const encrypted = await store.findWorkspaceCredentials(workspaceId)
    if (!encrypted) throw new GatewayError(500, "internal_error", "The workspace credential is missing.")
    let enginePassword: string
    try {
      enginePassword = decryptSecret(encryptionKey, encrypted)
    } catch {
      throw new GatewayError(500, "internal_error", "The workspace credential could not be opened.")
    }

    let result
    try {
      result = await proxyEngine({
        engineUrl: access.workspace.engineUrl,
        enginePassword,
        method: route.method,
        segments,
        query: url.search,
        body,
        sse: route.sse === true,
        timeoutMs: config.proxyTimeoutMs,
        allowLoopback: config.allowLoopbackEngines,
        allowPrivateRanges: config.allowPrivateRanges,
        clientSignal: req.signal,
        requestId: request,
        fetchImpl: options.fetchImpl,
      })
    } catch (error) {
      await audit({
        requestId: request,
        actor: auth.user,
        action: "engine_proxy",
        workspaceId,
        outcome: "failed",
        detail: {
          method: route.method,
          path: engineApiPath(segments),
          error: error instanceof GatewayError ? error.code : "internal_error",
        },
        ip,
      })
      throw error
    }
    await audit({
      requestId: request,
      actor: auth.user,
      action: "engine_proxy",
      workspaceId,
      outcome: result.response.ok ? (route.sse ? "stream_opened" : "success") : "rejected",
      detail: {
        method: route.method,
        path: engineApiPath(segments),
        status: result.upstreamStatus,
        durationMs: result.durationMs,
      },
      ip,
    })
    const outcome = result.response.ok ? (route.sse ? "stream_opened" : "success") : "rejected"
    metrics.observeProxy(outcome)
    if (result.response.ok) {
      const tenant = await tenantForWorkspace(store, workspaceId).catch(() => undefined)
      if (tenant) {
        await recordUsage(
          store,
          {
            tenantId: tenant.id,
            workspaceId,
            userId: auth.user.id,
            kind: "engine_request",
            quantity: 1,
            metadata: { method: route.method, path: engineApiPath(segments), status: result.upstreamStatus },
          },
          Date.now(),
        ).catch(() => undefined)
      }
    }
    return result.response
  }

  /* ======================== Tenants ======================== */

  async function handleTenants(
    req: Request,
    url: URL,
    auth: AuthContext,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method === "GET" && url.pathname === "/api/gateway/tenants") {
      const rows = await listTenantsForUser(store, auth.user)
      return json(200, { tenants: rows.map(({ tenant, role }) => tenantView(tenant, role)) })
    }
    if (req.method === "POST" && url.pathname === "/api/gateway/tenants") {
      if (!atLeast(auth.user.role, "admin")) throw forbidden("Only administrators can create tenants.")
      const body = await readJson(req, config.maxBodyBytes)
      const slug = stringField(body.slug, "Tenant slug", 40)
      const name = parseTenantName(body.name)
      const plan = parseTenantPlan(body.plan, "sandbox")
      const tenant = await createTenant(store, { slug, name, plan, createdBy: auth.user })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "tenant_created",
        outcome: "success",
        detail: { tenantId: tenant.id, slug, plan },
        ip,
      })
      return json(201, { tenant: tenantView(tenant, "owner") })
    }
    throw notFound()
  }

  async function handleTenant(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (req.method === "GET") {
      return json(200, { tenant: tenantView(access.tenant, access.role) })
    }
    if (req.method === "PATCH") {
      if (!canAdminTenant(access.role) && !access.platformOwner) {
        throw forbidden("Only tenant administrators can update this tenant.")
      }
      const body = await readJson(req, config.maxBodyBytes)
      const patch: { name?: string; plan?: TenantPlan; status?: TenantStatus; quotas?: Partial<TenantQuotas> } = {}
      if (body.name !== undefined) patch.name = parseTenantName(body.name)
      if (body.plan !== undefined) patch.plan = parseTenantPlan(body.plan)
      if (body.status !== undefined) patch.status = body.status === "suspended" ? "suspended" : "active"
      if (body.quotas !== undefined) {
        if (typeof body.quotas !== "object" || Array.isArray(body.quotas) || body.quotas === null) {
          throw badRequest("quotas must be an object.")
        }
        patch.quotas = body.quotas as Partial<TenantQuotas>
      }
      const tenant = await updateTenant(store, access.tenant, patch)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "tenant_updated",
        outcome: "success",
        detail: { tenantId, fields: Object.keys(patch) },
        ip,
      })
      return json(200, { tenant: tenantView(tenant, access.role) })
    }
    throw notFound()
  }

  function canAdminTenant(role: TenantRole): boolean {
    return role === "owner" || role === "admin"
  }

  async function handleTenantMembers(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (!canAdminTenant(access.role) && !access.platformOwner) {
      throw forbidden("Only tenant administrators can manage members.")
    }
    if (req.method === "GET" && !url.pathname.endsWith("/members")) {
      return notFoundResponse()
    }
    if (req.method === "GET") {
      const members: TenantMemberView[] = await listTenantMembers(store, tenantId)
      return json(
        200,
        { members: members.map(({ email, name, role, createdAt, disabled }) => ({ email, name, role, createdAt, disabled })) },
      )
    }
    if (req.method === "POST") {
      const body = await readJson(req, config.maxBodyBytes)
      const email = parseEmail(body.email)
      const role = parseTenantRole(body.role, "member")
      const actorRole = access.platformOwner ? ("owner" as TenantRole) : access.role
      if (!canGrantTenantRole(actorRole, role)) throw forbidden("You cannot grant that tenant role.")
      const user = await store.findUserByEmail(email)
      if (!user) throw notFound("User not found.")
      if (user.disabled) throw conflict("That user is disabled.")
      const memberCount = await countTenantMembers(store, tenantId)
      const plan = PLAN_CATALOG[access.tenant.plan]
      if (memberCount >= plan.quotas.users) {
        await assertUsageQuota(store, access.tenant, "engine_request", 0)
        throw quotaExceeded("The tenant's user quota has been reached.")
      }
      const membership = await addTenantMember(store, { tenantId, userId: user.id, role })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "tenant_member_added",
        outcome: "success",
        detail: { tenantId, userId: user.id, role },
        ip,
      })
      return json(201, { member: { tenantId, userId: membership.userId, role: membership.role, createdAt: membership.createdAt } })
    }
    throw notFound()
  }

  async function handleTenantMember(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    userId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (!canAdminTenant(access.role) && !access.platformOwner) {
      throw forbidden("Only tenant administrators can manage members.")
    }
    if (req.method === "PATCH") {
      const body = await readJson(req, config.maxBodyBytes)
      const role = parseTenantRole(body.role)
      const actorRole = access.platformOwner ? ("owner" as TenantRole) : access.role
      if (!canGrantTenantRole(actorRole, role)) throw forbidden("You cannot grant that tenant role.")
      const ownerCount = await countTenantOwners(store, tenantId)
      const current = await findTenantMembership(store, tenantId, userId)
      if (!current) throw notFound("Membership not found.")
      if (current.role === "owner" && role !== "owner" && ownerCount <= 1) {
        throw conflict("The last tenant owner cannot be demoted.")
      }
      const membership = await updateTenantMember(store, tenantId, userId, role)
      if (!membership) throw notFound("Membership not found.")
      await audit({
        requestId: request,
        actor: auth.user,
        action: "tenant_member_updated",
        outcome: "success",
        detail: { tenantId, userId, role },
        ip,
      })
      return json(200, { member: { tenantId, userId: membership.userId, role: membership.role, updatedAt: membership.updatedAt } })
    }
    if (req.method === "DELETE") {
      const ownerCount = await countTenantOwners(store, tenantId)
      const current = await findTenantMembership(store, tenantId, userId)
      if (!current) throw notFound("Membership not found.")
      if (current.role === "owner" && ownerCount <= 1) {
        throw conflict("The last tenant owner cannot be removed.")
      }
      if (userId === auth.user.id) throw badRequest("You cannot remove yourself from a tenant.")
      await removeTenantMember(store, tenantId, userId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "tenant_member_removed",
        outcome: "success",
        detail: { tenantId, userId },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  function notFoundResponse(): Response {
    return json(404, { error: { code: "not_found", message: "Not found.", requestId: "" } })
  }

  async function handleWorkspaceTenant(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can manage the tenant binding.")
    if (req.method === "GET") {
      const tenant = await tenantForWorkspace(store, workspaceId)
      return json(200, { tenant: tenant ? tenantView(tenant) : null })
    }
    if (req.method === "POST") {
      const body = await readJson(req, config.maxBodyBytes)
      const tenantId = stringField(body.tenantId, "Tenant ID", 64)
      const tenantAccessResult = await requireTenantAccess(store, auth.user, tenantId)
      assertTenantActive(tenantAccessResult)
      if (!canAdminTenant(tenantAccessResult.role) && !tenantAccessResult.platformOwner) {
        throw forbidden("Only tenant administrators can bind workspaces.")
      }
      const workspaceCount = await countTenantWorkspaces(store, tenantId)
      const plan = PLAN_CATALOG[tenantAccessResult.tenant.plan]
      if (workspaceCount >= plan.quotas.workspaces) {
        throw quotaExceeded("The tenant's workspace quota has been reached.")
      }
      await bindWorkspaceToTenant(store, { tenantId, workspaceId })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "workspace_bound_to_tenant",
        workspaceId,
        outcome: "success",
        detail: { tenantId },
        ip,
      })
      return json(201, { workspaceId, tenantId })
    }
    if (req.method === "DELETE") {
      const tenantId = await tenantIdForWorkspace(store, workspaceId)
      if (!tenantId) throw notFound("This workspace is not bound to a tenant.")
      const tenantAccessResult = await requireTenantAccess(store, auth.user, tenantId)
      if (!canAdminTenant(tenantAccessResult.role) && !tenantAccessResult.platformOwner) {
        throw forbidden("Only tenant administrators can unbind workspaces.")
      }
      await store.database.execute("DELETE FROM tenant_workspaces WHERE workspace_id = ?", [workspaceId])
      await audit({
        requestId: request,
        actor: auth.user,
        action: "workspace_unbound_from_tenant",
        workspaceId,
        outcome: "success",
        detail: { tenantId },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  /* ======================== SSO providers ======================== */

  async function handleSsoProviders(
    req: Request,
    url: URL,
    auth: AuthContext,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method === "GET" && url.pathname === "/api/gateway/sso/providers") {
      const providers = await listSsoProviders(store)
      return json(200, { providers: providers.map(ssoProviderView) })
    }
    if (req.method === "POST" && url.pathname === "/api/gateway/sso/providers") {
      if (!atLeast(auth.user.role, "admin")) throw forbidden("Only administrators can configure SSO providers.")
      const body = await readJson(req, config.maxBodyBytes)
      const provider = await createSsoProvider(store, encryptionKey, body)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "sso_provider_created",
        outcome: "success",
        detail: { providerId: provider.id, name: provider.name },
        ip,
      })
      return json(201, { provider: ssoProviderView(provider) })
    }
    throw notFound()
  }

  async function handleSsoProvider(
    req: Request,
    url: URL,
    auth: AuthContext,
    providerId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const provider = await findSsoProvider(store, providerId)
    if (!provider) throw notFound("SSO provider not found.")
    if (!atLeast(auth.user.role, "admin")) throw forbidden("Only administrators can manage SSO providers.")
    if (req.method === "PATCH") {
      const body = await readJson(req, config.maxBodyBytes)
      const updated = await updateSsoProvider(store, encryptionKey, provider, body)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "sso_provider_updated",
        outcome: "success",
        detail: { providerId, fields: Object.keys(body) },
        ip,
      })
      return json(200, { provider: ssoProviderView(updated) })
    }
    if (req.method === "DELETE") {
      await deleteSsoProvider(store, providerId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "sso_provider_deleted",
        outcome: "success",
        detail: { providerId },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  async function handleSsoLogin(
    req: Request,
    url: URL,
    auth: AuthContext | undefined,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method !== "GET") throw notFound()
    const providerId = url.searchParams.get("provider")
    if (!providerId) throw badRequest("provider is required.")
    const provider = await findSsoProvider(store, providerId)
    if (!provider) throw notFound("SSO provider not found.")
    const redirectUri = url.searchParams.get("redirectUri") || config.publicOrigin || `${url.protocol}//${url.host}`
    const returnTo = url.searchParams.get("returnTo") || "/"
    const allowance = limiter.check(`sso_login:${ip}`, SSO_LOGIN_LIMIT, SSO_LOGIN_WINDOW_MS)
    if (!allowance.allowed) {
      throw new GatewayError(429, "rate_limited", "Too many SSO sign-in attempts. Wait and try again.")
    }
    const { url: authorizationUrl, expiresAt } = await beginSsoLogin(
      store,
      encryptionKey,
      provider,
      { redirectUri, returnTo, now: Date.now() },
    )
    await audit({
      requestId: request,
      actor: auth?.user,
      action: "sso_login_begin",
      outcome: "success",
      detail: { providerId },
      ip,
    })
    return json(200, { url: authorizationUrl, expiresAt })
  }

  async function handleSsoCallback(
    req: Request,
    url: URL,
    auth: AuthContext | undefined,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method !== "GET") throw notFound()
    const providerId = url.searchParams.get("provider")
    const code = url.searchParams.get("code")
    const state = url.searchParams.get("state")
    const redirectUri = url.searchParams.get("redirectUri") || config.publicOrigin || `${url.protocol}//${url.host}`
    if (!providerId || !code || !state) throw badRequest("provider, code and state are required.")
    const provider = await findSsoProvider(store, providerId)
    if (!provider) throw notFound("SSO provider not found.")
    const { user, token, csrf, expiresAt, returnTo } = await completeSsoLogin(
      store,
      encryptionKey,
      {
        provider,
        code,
        state,
        redirectUri,
        now: Date.now(),
        sessionTtlMs: config.sessionTtlMs,
        clientIp: ip,
        userAgent: req.headers.get("user-agent") ?? "",
      },
    )
    await audit({
      requestId: request,
      actor: user,
      action: "sso_login_complete",
      outcome: "success",
      detail: { providerId, userId: user.id },
      ip,
    })
    const headers = new Headers()
    headers.set("location", returnTo)
    headers.append(
      "set-cookie",
      serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: Math.max(1, Math.floor(config.sessionTtlMs / 1000)), secure: config.cookieSecure, httpOnly: true }),
    )
    headers.append(
      "set-cookie",
      serializeCookie(CSRF_COOKIE, csrf, { maxAgeSeconds: Math.max(1, Math.floor(config.sessionTtlMs / 1000)), secure: config.cookieSecure, httpOnly: false }),
    )
    return new Response(null, { status: 303, headers })
  }

  /* ======================== Sessions (listing + revocation) ======================== */

  async function handleSessions(
    req: Request,
    url: URL,
    auth: AuthContext,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method === "GET" && url.pathname === "/api/gateway/sessions") {
      const sessions = await store.listAuthSessions(auth.user.id)
      return json(200, { sessions: sessions.map((session) => ({ ...session, tokenHash: session.tokenHash.slice(0, 12) + "…" })) })
    }
    if (req.method === "DELETE") {
      const match = url.pathname.match(/^\/api\/gateway\/sessions\/([^/]+)$/)
      if (!match) throw notFound()
      const tokenHash = sha256(match[1])
      const session = await store.findAuthSession(tokenHash)
      if (!session) throw notFound("Session not found.")
      if (session.user.id !== auth.user.id && !canManageUsers(auth.user)) {
        throw forbidden("You can only revoke your own sessions.")
      }
      await store.revokeAuthSession(tokenHash)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "session_revoked",
        outcome: "success",
        detail: { targetUserId: session.user.id },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  async function handleUserSessions(
    req: Request,
    url: URL,
    auth: AuthContext,
    userId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (!canManageUsers(auth.user)) throw forbidden("Only administrators can revoke user sessions.")
    const target = await store.findUserById(userId)
    if (!target) throw notFound("User not found.")
    if (req.method === "DELETE" && url.pathname === `/api/gateway/users/${userId}/sessions`) {
      await store.revokeUserSessions(userId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "user_sessions_revoked",
        outcome: "success",
        detail: { targetUserId: userId },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  /* ======================== Model providers ======================== */

  async function handleModelProviders(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (req.method === "GET" && url.pathname === `/api/gateway/tenants/${tenantId}/models/providers`) {
      const providers = await listModelProviders(store, tenantId)
      return json(200, { providers: providers.map(modelProviderView) })
    }
    if (req.method === "POST" && url.pathname === `/api/gateway/tenants/${tenantId}/models/providers`) {
      if (!canAdminTenant(access.role) && !access.platformOwner) {
        throw forbidden("Only tenant administrators can configure model providers.")
      }
      const body = await readJson(req, config.maxBodyBytes)
      const provider = await createModelProvider(
        store,
        encryptionKey,
        {
          tenantId,
          name: body.name,
          kind: body.kind,
          baseUrl: body.baseUrl,
          apiKey: body.apiKey,
          models: body.models,
          defaultModel: body.defaultModel,
          enabled: body.enabled,
          createdBy: auth.user.id,
          policy: {
            allowLoopback: config.allowLoopbackEngines,
            allowInsecure: config.allowInsecureEngines,
            allowPrivateRanges: config.allowPrivateRanges,
          },
        },
      )
      await audit({
        requestId: request,
        actor: auth.user,
        action: "model_provider_created",
        outcome: "success",
        detail: { tenantId, providerId: provider.id, name: provider.name, kind: provider.kind },
        ip,
      })
      return json(201, { provider: modelProviderView(provider) })
    }
    throw notFound()
  }

  async function handleModelProvider(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    providerId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    const provider = await findModelProvider(store, providerId)
    if (!provider || provider.tenantId !== tenantId) throw notFound("Model provider not found.")
    if (!canAdminTenant(access.role) && !access.platformOwner) {
      throw forbidden("Only tenant administrators can manage model providers.")
    }
    if (req.method === "PATCH") {
      const body = await readJson(req, config.maxBodyBytes)
      const updated = await updateModelProvider(store, encryptionKey, provider, body, {
        allowLoopback: config.allowLoopbackEngines,
        allowInsecure: config.allowInsecureEngines,
        allowPrivateRanges: config.allowPrivateRanges,
      })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "model_provider_updated",
        outcome: "success",
        detail: { tenantId, providerId, fields: Object.keys(body) },
        ip,
      })
      return json(200, { provider: modelProviderView(updated) })
    }
    if (req.method === "DELETE") {
      await deleteModelProvider(store, providerId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "model_provider_deleted",
        outcome: "success",
        detail: { tenantId, providerId },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  async function handleWorkspaceModelRoute(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    const tenant = await tenantForWorkspace(store, workspaceId)
    if (!tenant) throw notFound("This workspace is not bound to a tenant.")
    const tenantAccessResult = await tenantAccess(store, auth.user, tenant.id)
    if (!tenantAccessResult) throw forbidden("You are not a member of this workspace's tenant.")
    if (req.method === "GET") {
      const route = await findWorkspaceModelRoute(store, workspaceId)
      return json(200, { route: route ? { ...route, provider: route.provider ? modelProviderView(route.provider) : null } : null })
    }
    if (req.method === "PUT") {
      if (!canWriteWorkspace(access.role)) throw forbidden("Viewers cannot set the model route.")
      const body = await readJson(req, config.maxBodyBytes)
      const providerId = stringField(body.providerId, "Provider ID", 64)
      const model = stringField(body.model, "Model", 200)
      const route = await setWorkspaceModelRoute(store, {
        workspaceId,
        providerId,
        model,
        updatedBy: auth.user.id,
        workspaceTenantId: tenant.id,
      })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "workspace_model_route_set",
        workspaceId,
        outcome: "success",
        detail: { tenantId: tenant.id, providerId, model },
        ip,
      })
      return json(200, { route })
    }
    if (req.method === "DELETE") {
      if (!canWriteWorkspace(access.role)) throw forbidden("Viewers cannot clear the model route.")
      await clearWorkspaceModelRoute(store, workspaceId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "workspace_model_route_cleared",
        workspaceId,
        outcome: "success",
        detail: { tenantId: tenant.id },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  /* ======================== Usage ======================== */

  async function handleUsage(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (!canViewTenantUsage(access.role) && !access.platformOwner) {
      throw forbidden("You cannot view this tenant's usage.")
    }
    if (req.method === "GET" && url.pathname === `/api/gateway/tenants/${tenantId}/usage`) {
      const summary = await usageSummary(store, access.tenant, url.searchParams.get("month") ?? undefined, Date.now())
      return json(200, { usage: summary })
    }
    if (req.method === "GET" && url.pathname === `/api/gateway/tenants/${tenantId}/usage/events`) {
      const events = await listUsageEvents(store, tenantId, url.searchParams.get("month") ?? undefined, parseLimit(url.searchParams.get("limit")), Date.now())
      return json(200, { events })
    }
    throw notFound()
  }

  /* ======================== Billing ======================== */

  async function handleBilling(
    req: Request,
    url: URL,
    auth: AuthContext,
    tenantId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireTenantAccess(store, auth.user, tenantId)
    assertTenantActive(access)
    if (!canManageTenantBilling(access.role) && !access.platformOwner) {
      throw forbidden("You cannot manage this tenant's billing.")
    }
    if (req.method === "GET" && url.pathname === `/api/gateway/tenants/${tenantId}/billing`) {
      const state = await getBillingState(store, access.tenant, config.billingMode ?? "disabled", Date.now())
      return json(200, { billing: state })
    }
    if (req.method === "POST" && url.pathname === `/api/gateway/tenants/${tenantId}/billing/checkout`) {
      if (!canManageTenantBilling(access.role) && !access.platformOwner) {
        throw forbidden("You cannot manage this tenant's billing.")
      }
      const body = await readJson(req, config.maxBodyBytes)
      const result = await sandboxCheckout(store, {
        tenant: access.tenant,
        plan: body.plan,
        actorId: auth.user.id,
        mode: config.billingMode ?? "disabled",
        now: Date.now(),
      })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "billing_checkout_created",
        outcome: "success",
        detail: { tenantId, plan: result.tenant.plan, simulated: result.simulated },
        ip,
      })
      return json(201, { checkout: result.checkout, tenant: tenantView(result.tenant, access.role), simulated: result.simulated })
    }
    throw notFound()
  }

  /* ======================== Backup / restore ======================== */

  async function handleBackup(
    req: Request,
    url: URL,
    auth: AuthContext,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (!atLeast(auth.user.role, "admin")) throw forbidden("Only administrators can manage backups.")
    const backupDir = join(config.dataDir, "backups")
    if (req.method === "GET") {
      const backups = await listBackups(backupDir)
      return json(200, { backups })
    }
    if (req.method === "POST") {
      const result = await startBackup(config.database.kind === "sqlite" ? config.database.path : "", backupDir)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "backup_created",
        outcome: "success",
        detail: { backupId: result.id, size: result.size, integrity: result.integrity },
        ip,
      })
      return json(201, { backup: result })
    }
    throw notFound()
  }

  async function handleRestore(
    req: Request,
    url: URL,
    auth: AuthContext,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (auth.user.role !== "owner") throw forbidden("Only the platform owner can restore backups.")
    const body = await readJson(req, config.maxBodyBytes)
    const backupId = stringField(body.backupId, "Backup ID", 64)
    const backupDir = join(config.dataDir, "backups")
    const backupPath = join(backupDir, `${BACKUP_FILE_PREFIX}${backupId}.sqlite`)
    const integrity = await backupIntegrity(backupPath)
    if (integrity !== "ok") throw new GatewayError(400, "bad_request", "The backup failed integrity verification.")
    await restoreBackup(backupPath, config.database.kind === "sqlite" ? config.database.path : "")
    await audit({
      requestId: request,
      actor: auth.user,
      action: "backup_restored",
      outcome: "success",
      detail: { backupId },
      ip,
    })
    return new Response(null, { status: 204 })
  }

  /* ======================== IDE gateway ======================== */

  async function handleIDEConfigure(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can configure the IDE.")
    const tenant = await tenantForWorkspace(store, workspaceId)
    if (!tenant) throw notFound("This workspace is not bound to a tenant.")
    const tenantAccessResult = await tenantAccess(store, auth.user, tenant.id)
    if (!tenantAccessResult) throw forbidden("You are not a member of this workspace's tenant.")
    assertTenantActive(tenantAccessResult)
    if (req.method === "GET") {
      const ide = await findIDEWorkspace(store, workspaceId)
      return json(200, { ide: ide ? ideWorkspaceView(ide) : null })
    }
    if (req.method === "PUT") {
      const body = await readJson(req, config.maxBodyBytes)
      const ide = await configureIDE(
        store,
        {
          workspaceId,
          kind: body.kind,
          upstreamUrl: body.upstreamUrl,
          enabled: body.enabled,
          createdBy: auth.user.id,
          policy: {
            allowLoopback: config.allowLoopbackEngines,
            allowInsecure: config.allowInsecureEngines,
            allowPrivateRanges: config.allowPrivateRanges,
          },
        },
      )
      await audit({
        requestId: request,
        actor: auth.user,
        action: "ide_configured",
        workspaceId,
        outcome: "success",
        detail: { tenantId: tenant.id, kind: ide.kind, upstreamUrl: ide.upstreamUrl, enabled: ide.enabled },
        ip,
      })
      return json(200, { ide: ideWorkspaceView(ide) })
    }
    if (req.method === "DELETE") {
      await deleteIDEWorkspace(store, workspaceId)
      await audit({
        requestId: request,
        actor: auth.user,
        action: "ide_deconfigured",
        workspaceId,
        outcome: "success",
        detail: { tenantId: tenant.id },
        ip,
      })
      return new Response(null, { status: 204 })
    }
    throw notFound()
  }

  async function handleIDETicket(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canWriteWorkspace(access.role)) throw forbidden("Only workspace members can request IDE tickets.")
    const tenant = await tenantForWorkspace(store, workspaceId)
    if (!tenant) throw notFound("This workspace is not bound to a tenant.")
    const tenantAccessResult = await tenantAccess(store, auth.user, tenant.id)
    if (!tenantAccessResult) throw forbidden("You are not a member of this workspace's tenant.")
    assertTenantActive(tenantAccessResult)
    const ide = await findIDEWorkspace(store, workspaceId)
    if (!ide || !ide.enabled) throw notFound("IDE is not configured for this workspace.")
    if (req.method === "POST") {
      const body = await readJson(req, config.maxBodyBytes)
      const ttlMs = typeof body.ttlMs === "number" ? body.ttlMs : undefined
      if (ttlMs !== undefined && (!Number.isSafeInteger(ttlMs) || ttlMs < 60_000 || ttlMs > 8 * 60 * 60 * 1000)) {
        throw badRequest("ttlMs must be between 60000 and 28800000 milliseconds.")
      }
      const ticket = await createIDETicket(store, { workspaceId, userId: auth.user.id, ttlMs })
      await audit({
        requestId: request,
        actor: auth.user,
        action: "ide_ticket_created",
        workspaceId,
        outcome: "success",
        detail: { tenantId: tenant.id, expiresAt: ticket.expiresAt },
        ip,
      })
      return json(201, { ticket: { token: ticket.token, expiresAt: ticket.expiresAt } })
    }
    if (req.method === "GET") {
      const tickets = await listIDETickets(store, workspaceId)
      return json(200, { tickets })
    }
    throw notFound()
  }

  async function handleIDETicketRevoke(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    tokenHash: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can revoke IDE tickets.")
    const existing = await store.database.query<{ token_hash: string }>(
      "SELECT token_hash FROM ide_tickets WHERE token_hash = ? AND workspace_id = ? LIMIT 1",
      [tokenHash, workspaceId],
    )
    if (!existing[0]) throw notFound("IDE ticket not found.")
    await revokeIDETicket(store, tokenHash)
    await audit({
      requestId: request,
      actor: auth.user,
      action: "ide_ticket_revoked",
      workspaceId,
      outcome: "success",
      detail: { tokenHash: tokenHash.slice(0, 12) },
      ip,
    })
    return new Response(null, { status: 204 })
  }

  async function handleIDESession(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canWriteWorkspace(access.role)) throw forbidden("Only workspace members can manage IDE sessions.")
    if (req.method === "GET") {
      const sessions = await listIDESessions(store, workspaceId)
      return json(200, { sessions })
    }
    throw notFound()
  }

  async function handleIDESessionRevoke(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    tokenHash: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canAdminWorkspace(access.role)) throw forbidden("Only workspace administrators can revoke IDE sessions.")
    const session = await findIDESession(store, tokenHash)
    if (!session || session.workspaceId !== workspaceId) throw notFound("IDE session not found.")
    await revokeIDESession(store, tokenHash)
    await audit({
      requestId: request,
      actor: auth.user,
      action: "ide_session_revoked",
      workspaceId,
      outcome: "success",
      detail: { targetUserId: session.userId, tokenHash: tokenHash.slice(0, 12) },
      ip,
    })
    return new Response(null, { status: 204 })
  }

  async function handleIDEProxy(
    req: Request,
    url: URL,
    auth: AuthContext,
    workspaceId: string,
    rawPath: string,
    ip: string,
    request: string,
  ): Promise<Response> {
    const access = await requireWorkspaceAccess(auth.user, workspaceId)
    if (!canReadWorkspace(access.role)) throw forbidden("You do not have access to this workspace's IDE.")
    const tenant = await tenantForWorkspace(store, workspaceId)
    if (!tenant) throw notFound("This workspace is not bound to a tenant.")
    const tenantAccessResult = await tenantAccess(store, auth.user, tenant.id)
    if (!tenantAccessResult) throw forbidden("You are not a member of this workspace's tenant.")
    assertTenantActive(tenantAccessResult)
    const ide = await findIDEWorkspace(store, workspaceId)
    if (!ide || !ide.enabled) throw notFound("IDE is not configured for this workspace.")

    // Validate the IDE access ticket or session.
    const ticket = req.headers.get("x-umba-ide-ticket") ?? ""
    const sessionCookie = req.headers.get("cookie") ?? ""
    let sessionValid = false
    if (ticket) {
      const bound = await consumeIDETicket(store, ticket)
      if (!bound || bound.workspaceId !== workspaceId) {
        throw new GatewayError(401, "unauthorized", "Invalid or expired IDE ticket.")
      }
      sessionValid = true
    } else {
      // Fall back to session cookie validation for browser-based IDE access.
      const match = sessionCookie.match(/umba_ide_session=([^;]+)/)
      if (match) {
        const session = await findIDESession(store, sha256(decodeURIComponent(match[1])))
        if (!session || !session.active || session.workspaceId !== workspaceId) {
          throw new GatewayError(401, "unauthorized", "Invalid or expired IDE session.")
        }
        sessionValid = true
      }
    }
    if (!sessionValid) {
      throw new GatewayError(401, "unauthorized", "An IDE access ticket or session is required.")
    }

    // Strict origin validation.
    const origin = req.headers.get("origin")
    if (origin && !validateIDEOrigin(origin, config.ideProxy?.publicOrigin ?? null)) {
      throw new GatewayError(403, "origin_rejected", "The request origin is not allowed for IDE access.")
    }

    const segments = normalizeEngineSegments(rawPath)
    if (!segments) throw notFound("Unknown IDE endpoint.")

    const allowance = limiter.check(`ide_proxy:${auth.user.id}`, PROXY_LIMIT, PROXY_WINDOW_MS)
    if (!allowance.allowed) {
      throw new GatewayError(429, "rate_limited", "Too many IDE requests. Slow down.")
    }

    let upstream: Response
    try {
      upstream = await fetch(`${ide.upstreamUrl}/${segments.join("/")}${url.search}`, {
        method: req.method,
        headers: {
          "user-agent": "umba-gateway/0.1",
          "accept": req.headers.get("accept") ?? "*/*",
          ...(req.headers.get("content-type") ? { "content-type": req.headers.get("content-type")! } : {}),
        },
        body: req.method === "GET" ? undefined : req.body,
        redirect: "manual",
        signal: req.signal,
        cache: "no-store",
      })
    } catch {
      throw new GatewayError(503, "workspace_offline", "The IDE upstream is offline or unreachable.")
    }

    const responseHeaders = new Headers()
    for (const [name, value] of upstream.headers) {
      if (name.toLowerCase() === "connection" || name.toLowerCase() === "keep-alive") continue
      responseHeaders.set(name, value)
    }
    responseHeaders.set("cache-control", "no-store")
    responseHeaders.set("x-content-type-options", "nosniff")
    responseHeaders.set("x-frame-options", "DENY")

    await audit({
      requestId: request,
      actor: auth.user,
      action: "ide_proxy",
      workspaceId,
      outcome: upstream.ok ? "success" : "rejected",
      detail: { tenantId: tenant.id, kind: ide.kind, path: segments.join("/"), status: upstream.status },
      ip,
    })

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    })
  }

  /* ======================== Metrics ======================== */

  async function handleMetrics(
    req: Request,
    url: URL,
    ip: string,
    request: string,
  ): Promise<Response> {
    if (req.method !== "GET") throw notFound()
    if (config.metricsToken) {
      const authorization = req.headers.get("authorization") ?? ""
      const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : ""
      if (!safeEqualText(bearer, config.metricsToken)) throw unauthorized("Invalid metrics token.")
    }
    const allowance = limiter.check(`metrics:${ip}`, METRICS_LIMIT, METRICS_WINDOW_MS)
    if (!allowance.allowed) {
      throw new GatewayError(429, "rate_limited", "Too many metrics requests. Wait and try again.")
    }
    const output = await collectMetrics(store, metrics, {
      version: GATEWAY_VERSION,
      database: store.database.dialect,
      startedAt,
    })
    metrics.observeRequest("GET", 200)
    return new Response(output, {
      status: 200,
      headers: { "content-type": "text/plain; version=0.0.4; charset=utf-8", "cache-control": "no-store" },
    })
  }

  type RequestMeta = { userId?: string; workspaceId?: string }

  async function route(
    req: Request,
    url: URL,
    ip: string,
    cookies: Record<string, string>,
    request: string,
    meta: RequestMeta,
  ): Promise<Response> {
    assertOrigin(req, url)
    if (req.method === "OPTIONS") {
      const headers = corsHeaders(req, url)
      if (!headers.has("access-control-allow-origin")) throw new GatewayError(403, "origin_rejected", "The request origin is not allowed.")
      headers.set("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS")
      headers.set("access-control-allow-headers", "content-type, authorization, x-umba-csrf, x-request-id")
      headers.set("access-control-max-age", "600")
      return new Response(null, { status: 204, headers })
    }

    if (req.method === "GET" && (url.pathname === "/healthz" || url.pathname === "/readyz")) {
      await store.ping()
      return json(200, {
        status: "ok",
        version: GATEWAY_VERSION,
        database: store.database.dialect,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      })
    }

    if (url.pathname === "/api/gateway/auth/login" && req.method === "POST") return handleLogin(req, url, ip, request)
    if (url.pathname === "/api/gateway/auth/bootstrap" && req.method === "POST") return handleBootstrap(req, ip, request)

    if (url.pathname === "/metrics" && req.method === "GET") return handleMetrics(req, url, ip, request)
    if (url.pathname === "/api/gateway/sso/login" && req.method === "GET") return handleSsoLogin(req, url, undefined, ip, request)
    if (url.pathname === "/api/gateway/sso/callback" && req.method === "GET") return handleSsoCallback(req, url, undefined, ip, request)

    const auth = await requireAuth(req)
    meta.userId = auth.user.id
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) requireCsrf(req, auth, cookies)

    if (url.pathname === "/api/gateway/auth/logout" && req.method === "POST") return handleLogout(req, auth, cookies)
    if (url.pathname === "/api/gateway/me" && req.method === "GET") return handleMe(req, auth, cookies)
    if (url.pathname === "/api/gateway/users" || url.pathname.startsWith("/api/gateway/users/")) {
      const sessionRevokeMatch = url.pathname.match(/^\/api\/gateway\/users\/([^/]+)\/sessions$/)
      if (sessionRevokeMatch && req.method === "DELETE") {
        return handleUserSessions(req, url, auth, sessionRevokeMatch[1], ip, request)
      }
      return handleUsers(req, url, auth, ip, request)
    }
    if (url.pathname === "/api/gateway/audit" && req.method === "GET") return handleAudit(req, url, auth)

    if (url.pathname === "/api/gateway/sessions" || url.pathname.startsWith("/api/gateway/sessions/")) {
      return handleSessions(req, url, auth, ip, request)
    }

    const proxyMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/engine(?:\/(.*))?$/)
    if (proxyMatch) {
      meta.workspaceId = proxyMatch[1]
      return handleProxy(req, url, auth, parseId(proxyMatch[1]), proxyMatch[2] ?? "", cookies, ip, request)
    }
    if (url.pathname === "/api/gateway/workspaces" || url.pathname.startsWith("/api/gateway/workspaces/")) {
      const tenantMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/tenant$/)
      if (tenantMatch) {
        return handleWorkspaceTenant(req, url, auth, parseId(tenantMatch[1]), ip, request)
      }
      const modelRouteMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/model-route$/)
      if (modelRouteMatch) {
        return handleWorkspaceModelRoute(req, url, auth, parseId(modelRouteMatch[1]), ip, request)
      }
      const ideConfigMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/ide$/)
      if (ideConfigMatch) {
        return handleIDEConfigure(req, url, auth, parseId(ideConfigMatch[1]), ip, request)
      }
      const ideTicketMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/ide\/tickets(?:\/([^/]+))?$/)
      if (ideTicketMatch) {
        if (ideTicketMatch[2]) {
          return handleIDETicketRevoke(req, url, auth, ideTicketMatch[1], ideTicketMatch[2], ip, request)
        }
        return handleIDETicket(req, url, auth, ideTicketMatch[1], ip, request)
      }
      const ideSessionMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/ide\/sessions(?:\/([^/]+))?$/)
      if (ideSessionMatch) {
        if (ideSessionMatch[2]) {
          return handleIDESessionRevoke(req, url, auth, ideSessionMatch[1], ideSessionMatch[2], ip, request)
        }
        return handleIDESession(req, url, auth, ideSessionMatch[1], ip, request)
      }
      const ideProxyMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/ide\/proxy(?:\/(.*))?$/)
      if (ideProxyMatch) {
        return handleIDEProxy(req, url, auth, parseId(ideProxyMatch[1]), ideProxyMatch[2] ?? "", ip, request)
      }
      return handleWorkspaces(req, url, auth, ip, request)
    }

    if (url.pathname === "/api/gateway/tenants" || url.pathname.startsWith("/api/gateway/tenants/")) {
      const membersMatch = url.pathname.match(/^\/api\/gateway\/tenants\/([^/]+)\/members(?:\/([^/]+))?$/)
      if (membersMatch) {
        if (membersMatch[2]) {
          return handleTenantMember(req, url, auth, membersMatch[1], membersMatch[2], ip, request)
        }
        return handleTenantMembers(req, url, auth, membersMatch[1], ip, request)
      }
      const modelsMatch = url.pathname.match(/^\/api\/gateway\/tenants\/([^/]+)\/models\/providers(?:\/([^/]+))?$/)
      if (modelsMatch) {
        if (modelsMatch[2]) {
          return handleModelProvider(req, url, auth, modelsMatch[1], modelsMatch[2], ip, request)
        }
        return handleModelProviders(req, url, auth, modelsMatch[1], ip, request)
      }
      const usageMatch = url.pathname.match(/^\/api\/gateway\/tenants\/([^/]+)\/usage(?:\/events)?$/)
      if (usageMatch) {
        return handleUsage(req, url, auth, usageMatch[1], ip, request)
      }
      const billingMatch = url.pathname.match(/^\/api\/gateway\/tenants\/([^/]+)\/billing(?:\/checkout)?$/)
      if (billingMatch) {
        if (billingMatch[1] && url.pathname.endsWith("/checkout")) {
          return handleBilling(req, url, auth, billingMatch[1], ip, request)
        }
        return handleBilling(req, url, auth, billingMatch[1], ip, request)
      }
      const tenantMatch = url.pathname.match(/^\/api\/gateway\/tenants\/([^/]+)$/)
      if (tenantMatch) {
        return handleTenant(req, url, auth, tenantMatch[1], ip, request)
      }
      return handleTenants(req, url, auth, ip, request)
    }

    if (url.pathname === "/api/gateway/sso/providers" || url.pathname.startsWith("/api/gateway/sso/providers/")) {
      const providerMatch = url.pathname.match(/^\/api\/gateway\/sso\/providers\/([^/]+)$/)
      if (providerMatch) {
        return handleSsoProvider(req, url, auth, providerMatch[1], ip, request)
      }
      return handleSsoProviders(req, url, auth, ip, request)
    }

    if (url.pathname === "/api/gateway/backup" || url.pathname.startsWith("/api/gateway/backup/")) {
      if (url.pathname === "/api/gateway/backup/restore" && req.method === "POST") {
        return handleRestore(req, url, auth, ip, request)
      }
      return handleBackup(req, url, auth, ip, request)
    }

    throw notFound()
  }

  async function handle(req: Request): Promise<Response> {
    const request = nextRequestId(req)
    const started = Date.now()
    const url = new URL(req.url)
    const ip = config.trustProxy
      ? (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown")
      : (server?.requestIP(req)?.address ?? "unknown")
    const cookies = parseCookies(req.headers.get("cookie"))
    const meta: RequestMeta = {}
    let response: Response
    try {
      response = await route(req, url, ip, cookies, request, meta)
    } catch (error) {
      if (error instanceof GatewayError) {
        response = json(error.code === "workspace_timeout" ? 504 : error.status, {
          error: { code: error.code, message: error.message, requestId: request },
        })
      } else {
        response = json(500, { error: { code: "internal_error", message: "The gateway could not complete the request.", requestId: request } })
        log({
          level: "error",
          at: Date.now(),
          requestId: request,
          method: req.method,
          path: url.pathname,
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        })
      }
    }

    const headers = securityHeaders()
    for (const [name, value] of corsHeaders(req, url)) headers.set(name, value)
    headers.set("x-request-id", request)
    for (const [name, value] of headers) {
      try {
        response.headers.set(name, value)
      } catch {
        // A streaming body can lock the response; routes set their own headers.
      }
    }

    log({
      level: response.status >= 500 ? "error" : "info",
      at: Date.now(),
      requestId: request,
      method: req.method,
      path: url.pathname,
      status: response.status,
      durationMs: Date.now() - started,
      ...(meta.userId ? { userId: meta.userId } : {}),
      ...(meta.workspaceId ? { workspaceId: meta.workspaceId } : {}),
      ip,
    })
    return response
  }

  server = Bun.serve({
    hostname: config.host,
    port: config.port,
    idleTimeout: 255,
    fetch: (req) => handle(req),
  })

  return {
    server,
    port: server.port ?? config.port,
    url: `http://${config.host === "0.0.0.0" ? "127.0.0.1" : config.host}:${server.port ?? config.port}`,
    config,
    store,
    close: async () => {
      server.stop(true)
      await store.database.close()
    },
  }
}

export { SESSION_COOKIE, CSRF_COOKIE, GATEWAY_VERSION }
