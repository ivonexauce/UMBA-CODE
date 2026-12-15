import type { Server } from "bun"
import { loadConfig, type GatewayConfig } from "./config"
import { decryptSecret, encryptSecret, hashPassword, loadMasterKey, randomToken, safeEqualText, sha256, verifyPassword } from "./crypto"
import { openDatabase, type Database } from "./db"
import { engineApiPath, matchEngineRoute, normalizeEngineSegments } from "./engine-routes"
import { badRequest, conflict, forbidden, GatewayError, notFound, unauthorized } from "./errors"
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
  canViewAudit,
  canWriteWorkspace,
  resolveWorkspaceAccess,
} from "./rbac"
import { GatewayStore, isRole, type AuthSession, type Role, type User, type Workspace, type WorkspaceAccess } from "./store"
import { validateEngineUrl, isLoopbackAddress, isPrivateAddress } from "./workspace-url"
import { atLeast } from "./rbac"

const SESSION_COOKIE = "umba_gateway_session"
const CSRF_COOKIE = "umba_gateway_csrf"
const GATEWAY_VERSION = "0.1.0"
const LOGIN_LIMIT = 10
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const BOOTSTRAP_LIMIT = 5
const PROXY_LIMIT = 240
const PROXY_WINDOW_MS = 60 * 1000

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
    return result.response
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

    const auth = await requireAuth(req)
    meta.userId = auth.user.id
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) requireCsrf(req, auth, cookies)

    if (url.pathname === "/api/gateway/auth/logout" && req.method === "POST") return handleLogout(req, auth, cookies)
    if (url.pathname === "/api/gateway/me" && req.method === "GET") return handleMe(req, auth, cookies)
    if (url.pathname === "/api/gateway/users" || url.pathname.startsWith("/api/gateway/users/")) {
      return handleUsers(req, url, auth, ip, request)
    }
    if (url.pathname === "/api/gateway/audit" && req.method === "GET") return handleAudit(req, url, auth)

    const proxyMatch = url.pathname.match(/^\/api\/gateway\/workspaces\/([^/]+)\/engine(?:\/(.*))?$/)
    if (proxyMatch) {
      meta.workspaceId = proxyMatch[1]
      return handleProxy(req, url, auth, parseId(proxyMatch[1]), proxyMatch[2] ?? "", cookies, ip, request)
    }
    if (url.pathname === "/api/gateway/workspaces" || url.pathname.startsWith("/api/gateway/workspaces/")) {
      return handleWorkspaces(req, url, auth, ip, request)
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
