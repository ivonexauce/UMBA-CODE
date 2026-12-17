/**
 * Web console API helpers.
 *
 * Pure functions so URL, credential and response handling can be tested without
 * a browser. The console itself is served from a static build.
 *
 * Two client families are provided:
 * - Engine API (serverInfo, listSessions, listMessages, ...) — talks directly
 *   to an opencode engine using Basic auth.
 * - Gateway API (gatewayLogin, gatewayMe, gatewayTenants, ...) — talks to the
 *   UMBA gateway using cookie sessions + CSRF tokens.
 */

export type ServerInfo = {
  version: string
  pid: number
  hostname?: string
  urls: string[]
  paths: { tmp: string }
  capabilities?: { persistentPty?: boolean }
}

export type SessionRow = {
  id: string
  title: string
  updated?: number
  directory?: string
  archived?: boolean
  parentID?: string
}

export type TranscriptEntry = {
  id: string
  role: string
  created?: number
  text: string
}

const CREDENTIAL_FIELDS = /token|secret|password|passwd|api[_-]?key|authorization/i

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

/** Normalise an API base URL. Only http(s), no embedded credentials or fragment. */
export function normalizeBaseUrl(input: string): string {
  const value = input.trim()
  if (!value) throw new ApiError("Enter the server URL.")
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ApiError("The server URL is not valid. Use https://host or http://127.0.0.1:4096.")
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ApiError("Only http and https URLs are supported.")
  const loopback =
    url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]" || url.hostname === "::1"
  if (url.protocol === "http:" && !loopback) {
    throw new ApiError("Use HTTPS for remote servers. Plain HTTP is only allowed for loopback addresses.")
  }
  if (url.username || url.password) throw new ApiError("Do not put credentials in the server URL.")
  if (url.hash) throw new ApiError("Remove the fragment from the server URL.")
  url.pathname = url.pathname.replace(/\/+$/, "")
  url.search = ""
  return url.toString().replace(/\/$/, "")
}

export function authorization(password: string): string {
  if (!password) throw new ApiError("Enter the server password.")
  const bytes = new TextEncoder().encode(`opencode:${password}`)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

async function request(
  fetchImpl: typeof fetch,
  base: string,
  password: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers = new Headers(init.headers)
  headers.set("authorization", authorization(password))
  headers.set("accept", "application/json")
  let response: Response
  try {
    response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
    })
  } catch (cause) {
    throw new ApiError(`Cannot reach ${base}. Check that the server is running and the URL is correct.`)
  }
  if (response.status === 401 || response.status === 403) {
    throw new ApiError("The server rejected the password.", response.status)
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "")
    throw new ApiError(`Request failed (${response.status}). ${body.slice(0, 300)}`.trim(), response.status)
  }
  const type = response.headers.get("content-type") ?? ""
  if (!type.includes("application/json")) {
    const body = await response.text().catch(() => "")
    throw new ApiError(`Expected JSON from ${path}, received ${type || "no content type"}. ${body.slice(0, 200)}`)
  }
  return response.json()
}

export async function serverInfo(fetchImpl: typeof fetch, base: string, password: string): Promise<ServerInfo> {
  const data = (await request(fetchImpl, base, password, "/api/info")) as Record<string, unknown>
  if (!data || typeof data.version !== "string") throw new ApiError("The server returned an unexpected /api/info payload.")
  return {
    version: data.version,
    pid: typeof data.pid === "number" ? data.pid : -1,
    hostname: typeof data.hostname === "string" ? data.hostname : undefined,
    urls: Array.isArray(data.urls) ? data.urls.filter((url): url is string => typeof url === "string") : [],
    paths: { tmp: typeof data.paths === "object" && data.paths && typeof (data.paths as any).tmp === "string" ? (data.paths as any).tmp : "" },
    capabilities:
      data.capabilities && typeof data.capabilities === "object"
        ? { persistentPty: (data.capabilities as any).persistentPty === true }
        : undefined,
  }
}

export async function listSessions(
  fetchImpl: typeof fetch,
  base: string,
  password: string,
): Promise<SessionRow[]> {
  const data = (await request(fetchImpl, base, password, "/api/session")) as Record<string, unknown>
  const rows = Array.isArray(data?.data) ? data.data : []
  return rows
    .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
    .map((row) => ({
      id: typeof row.id === "string" ? row.id : "",
      title: typeof row.title === "string" && row.title.trim() ? row.title : "Untitled session",
      updated: typeof (row.time as any)?.updated === "number" ? (row.time as any).updated : undefined,
      directory: typeof row.directory === "string" ? row.directory : undefined,
      archived: row.archived === true,
      parentID: typeof row.parentID === "string" ? row.parentID : undefined,
    }))
    .filter((row) => row.id.length > 0)
}

export async function listMessages(
  fetchImpl: typeof fetch,
  base: string,
  password: string,
  sessionID: string,
): Promise<TranscriptEntry[]> {
  if (!/^[A-Za-z0-9._:-]{1,200}$/.test(sessionID)) throw new ApiError("Invalid session id.")
  const data = (await request(
    fetchImpl,
    base,
    password,
    `/api/session/${encodeURIComponent(sessionID)}/message`,
  )) as Record<string, unknown>
  const rows = Array.isArray(data?.data) ? data.data : []
  return rows
    .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
    .map((row, index) => ({
      id: typeof row.id === "string" ? row.id : `message-${index}`,
      role: typeof row.role === "string" ? row.role : "unknown",
      created: typeof (row.time as any)?.created === "number" ? (row.time as any).created : undefined,
      text: messageText(row),
    }))
}

/** Extract plain text parts, never tool output or reasoning internals. */
export function messageText(message: unknown): string {
  if (typeof message !== "object" || message === null) return ""
  const parts = (message as Record<string, unknown>).parts
  if (!Array.isArray(parts)) return ""
  const lines: string[] = []
  for (const part of parts) {
    if (typeof part !== "object" || part === null) continue
    const record = part as Record<string, unknown>
    if (record.type === "text" && typeof record.text === "string") lines.push(record.text)
  }
  return lines.join("\n\n").slice(0, 20_000)
}

/** Remove values whose key looks like a credential before displaying JSON. */
export function redactInfo<T>(value: T): T {
  const visit = (node: unknown, key?: string): unknown => {
    if (key && CREDENTIAL_FIELDS.test(key)) return "[redacted]"
    if (Array.isArray(node)) return node.map((item) => visit(item))
    if (!node || typeof node !== "object") return node
    const out: Record<string, unknown> = {}
    for (const [childKey, child] of Object.entries(node as Record<string, unknown>)) out[childKey] = visit(child, childKey)
    return out
  }
  return visit(value) as T
}

/* ======================== Gateway API client ======================== */

export type GatewayUser = {
  id: string
  email: string
  name: string
  role: string
  disabled: boolean
  createdAt: number
  updatedAt: number
}

export type GatewayWorkspace = {
  id: string
  name: string
  engineUrl: string
  role: string
  createdAt: number
  updatedAt: number
  engineUrlVisible?: boolean
}

export type GatewayTenant = {
  id: string
  slug: string
  name: string
  plan: string
  status: string
  quotas: { users: number; workspaces: number; monthlyEngineRequests: number; monthlyModelTokens: number }
  role?: string
  createdAt: number
  updatedAt: number
}

export type GatewayTenantMember = {
  email: string
  name: string
  role: string
  createdAt: number
  disabled: boolean
}

export type GatewayIDEConfig = {
  workspaceId: string
  kind: string
  upstreamUrl: string
  enabled: boolean
}

export type GatewayIDETicket = {
  token: string
  expiresAt: number
}

export type GatewayIDESession = {
  tokenHash: string
  userId: string
  createdAt: number
  expiresAt: number
  revokedAt: number | null
  active: boolean
}

export type GatewayUsage = {
  tenantId: string
  month: string
  usage: { engine_request: number; model_tokens: number }
  quotas: { monthlyEngineRequests: number; monthlyModelTokens: number }
  remaining: { engine_request: number; model_tokens: number }
}

export type GatewayBilling = {
  tenantId: string
  mode: string
  enabled: boolean
  sandbox: boolean
  livePayments: boolean
  notice: string
  plans: Record<string, unknown>
  account: Record<string, unknown>
  checkouts: Array<Record<string, unknown>>
  events: Array<Record<string, unknown>>
}

export type GatewaySession = {
  tokenHash: string
  createdAt: number
  expiresAt: number
  revokedAt: number | null
  ip: string | null
  userAgent: string | null
  active: boolean
}

export type GatewayAuditEvent = {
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

/** Gateway API response envelope. */
type GatewayResponse<T = unknown> = { [key: string]: T } & Record<string, unknown>

function parseGatewayError(body: unknown, status: number): string {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const record = body as Record<string, unknown>
    const error = record.error
    if (error && typeof error === "object" && !Array.isArray(error)) {
      const msg = (error as Record<string, unknown>).message
      if (typeof msg === "string") return msg
    }
  }
  return `Request failed (${status}).`
}

async function gatewayRequest(
  fetchImpl: typeof fetch,
  base: string,
  path: string,
  init: RequestInit = {},
  cookie?: string,
  csrf?: string,
): Promise<unknown> {
  const headers = new Headers(init.headers)
  headers.set("accept", "application/json")
  if (cookie) headers.set("cookie", cookie)
  if (csrf) headers.set("x-umba-csrf", csrf)
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json")

  let response: Response
  try {
    response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers,
      credentials: "include",
      cache: "no-store",
    })
  } catch (cause) {
    throw new ApiError(`Cannot reach ${base}. Check that the gateway is running and the URL is correct.`)
  }

  if (response.status === 401) throw new ApiError("Sign in to continue.", 401)
  if (response.status === 403) throw new ApiError("You do not have permission to do that.", 403)
  if (!response.ok) {
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = await response.text().catch(() => "")
    }
    throw new ApiError(parseGatewayError(body, response.status), response.status)
  }
  const type = response.headers.get("content-type") ?? ""
  if (!type.includes("application/json")) return null
  return response.json()
}

function extractCsrfCookie(setCookie: string[] | null): string | undefined {
  if (!setCookie) return undefined
  for (const entry of setCookie) {
    const match = entry.match(/^umba_gateway_csrf=([^;]+)/)
    if (match) return decodeURIComponent(match[1])
  }
  return undefined
}

function extractSessionCookie(setCookie: string[] | null): string | undefined {
  if (!setCookie) return undefined
  for (const entry of setCookie) {
    const match = entry.match(/^umba_gateway_session=([^;]+)/)
    if (match) return decodeURIComponent(match[1])
  }
  return undefined
}

export type GatewayAuth = {
  cookie: string
  csrf: string
  user: GatewayUser
  expiresAt: number
}

/** Sign in to the UMBA gateway and return session cookie + CSRF token. */
export async function gatewayLogin(
  fetchImpl: typeof fetch,
  base: string,
  email: string,
  password: string,
): Promise<GatewayAuth> {
  let data: unknown
  try {
    data = await gatewayRequest(fetchImpl, base, "/api/gateway/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, mode: "cookie" }),
    })
  } catch (cause) {
    throw new ApiError("Cannot reach the gateway. Check that the gateway URL is correct.", 0)
  }

  // We need the Set-Cookie headers, which gatewayRequest discards. Re-fetch
  // to capture them (the login endpoint is idempotent enough for this).
  let response: Response
  try {
    response = await fetchImpl(`${base}/api/gateway/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ email, password, mode: "cookie" }),
      credentials: "include",
      cache: "no-store",
    })
  } catch {
    throw new ApiError("Cannot reach the gateway.", 0)
  }

  if (response.status !== 200) {
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = await response.text().catch(() => "")
    }
    throw new ApiError(parseGatewayError(body, response.status), response.status)
  }

  const setCookie = response.headers.getSetCookie()
  const cookie = extractSessionCookie(setCookie)
  const csrf = extractCsrfCookie(setCookie)
  if (!cookie || !csrf) throw new ApiError("The gateway did not return session cookies.", 500)

  const json = (await response.json()) as Record<string, unknown>
  return {
    cookie,
    csrf,
    user: json.user as GatewayUser,
    expiresAt: typeof json.expiresAt === "number" ? json.expiresAt : 0,
  }
}

/** Get the current user and their accessible workspaces. */
export async function gatewayMe(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
): Promise<{ user: GatewayUser; workspaces: GatewayWorkspace[]; expiresAt: number }> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/me", {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const user = data.user as GatewayUser
  const workspaces = Array.isArray(data.workspaces)
    ? data.workspaces.map((w: Record<string, unknown>) => ({
        id: w.id as string,
        name: w.name as string,
        engineUrl: (w.engineUrl as string) ?? "",
        role: w.role as string,
        createdAt: typeof w.createdAt === "number" ? w.createdAt : 0,
        updatedAt: typeof w.updatedAt === "number" ? w.updatedAt : 0,
        engineUrlVisible: w.engineUrlVisible === true,
      }))
    : []
  return {
    user,
    workspaces,
    expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : 0,
  }
}

/** List tenants the current user can access. */
export async function gatewayListTenants(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
): Promise<GatewayTenant[]> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/tenants", {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.tenants)
    ? data.tenants.map((t: Record<string, unknown>) => ({
        id: t.id as string,
        slug: t.slug as string,
        name: t.name as string,
        plan: t.plan as string,
        status: t.status as string,
        quotas: t.quotas as Record<string, number>,
        role: t.role as string,
        createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
        updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
      }))
    : []
}

/** Create a tenant. */
export async function gatewayCreateTenant(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  input: { slug: string; name: string; plan?: string },
): Promise<GatewayTenant> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/tenants", {
    method: "POST",
    body: JSON.stringify({ slug: input.slug, name: input.name, plan: input.plan ?? "sandbox" }),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const t = data.tenant as Record<string, unknown>
  return {
    id: t.id as string,
    slug: t.slug as string,
    name: t.name as string,
    plan: t.plan as string,
    status: t.status as string,
    quotas: t.quotas as Record<string, number>,
    role: t.role as string,
    createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
    updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
  }
}

/** Get a tenant. */
export async function gatewayGetTenant(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
): Promise<GatewayTenant> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/tenants/${tenantId}`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const t = data.tenant as Record<string, unknown>
  return {
    id: t.id as string,
    slug: t.slug as string,
    name: t.name as string,
    plan: t.plan as string,
    status: t.status as string,
    quotas: t.quotas as Record<string, number>,
    role: t.role as string,
    createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
    updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
  }
}

/** Update a tenant. */
export async function gatewayUpdateTenant(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
  patch: { name?: string; plan?: string; status?: string },
): Promise<GatewayTenant> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/tenants/${tenantId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const t = data.tenant as Record<string, unknown>
  return {
    id: t.id as string,
    slug: t.slug as string,
    name: t.name as string,
    plan: t.plan as string,
    status: t.status as string,
    quotas: t.quotas as Record<string, number>,
    role: t.role as string,
    createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
    updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
  }
}

/** List tenant members. */
export async function gatewayListTenantMembers(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
): Promise<GatewayTenantMember[]> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/tenants/${tenantId}/members`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.members)
    ? data.members.map((m: Record<string, unknown>) => ({
        email: m.email as string,
        name: m.name as string,
        role: m.role as string,
        createdAt: typeof m.createdAt === "number" ? m.createdAt : 0,
        disabled: m.disabled === true,
      }))
    : []
}

/** Add a tenant member. */
export async function gatewayAddTenantMember(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
  input: { email: string; role: string },
): Promise<GatewayTenantMember> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/tenants/${tenantId}/members`, {
    method: "POST",
    body: JSON.stringify({ email: input.email, role: input.role }),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const m = data.member as Record<string, unknown>
  return {
    email: m.email as string,
    name: m.name as string,
    role: m.role as string,
    createdAt: typeof m.createdAt === "number" ? m.createdAt : 0,
    disabled: m.disabled === true,
  }
}

/** List workspaces for the current user. */
export async function gatewayListWorkspaces(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
): Promise<GatewayWorkspace[]> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/workspaces", {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.workspaces)
    ? data.workspaces.map((w: Record<string, unknown>) => ({
        id: w.id as string,
        name: w.name as string,
        engineUrl: (w.engineUrl as string) ?? "",
        role: w.role as string,
        createdAt: typeof w.createdAt === "number" ? w.createdAt : 0,
        updatedAt: typeof w.updatedAt === "number" ? w.updatedAt : 0,
        engineUrlVisible: w.engineUrlVisible === true,
      }))
    : []
}

/** Create a workspace. */
export async function gatewayCreateWorkspace(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  input: { name: string; engineUrl: string; enginePassword: string },
): Promise<GatewayWorkspace> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/workspaces", {
    method: "POST",
    body: JSON.stringify({
      name: input.name,
      engineUrl: input.engineUrl,
      enginePassword: input.enginePassword,
    }),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const w = data.workspace as Record<string, unknown>
  return {
    id: w.id as string,
    name: w.name as string,
    engineUrl: (w.engineUrl as string) ?? "",
    role: w.role as string,
    createdAt: typeof w.createdAt === "number" ? w.createdAt : 0,
    updatedAt: typeof w.updatedAt === "number" ? w.updatedAt : 0,
    engineUrlVisible: w.engineUrlVisible === true,
  }
}

/** Get workspace IDE configuration. */
export async function gatewayGetIDE(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
): Promise<GatewayIDEConfig | null> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  if (!data.ide) return null
  const ide = data.ide as Record<string, unknown>
  return {
    workspaceId: ide.workspaceId as string,
    kind: ide.kind as string,
    upstreamUrl: ide.upstreamUrl as string,
    enabled: ide.enabled === true,
  }
}

/** Configure workspace IDE. */
export async function gatewayConfigureIDE(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
  input: { kind: string; upstreamUrl: string; enabled?: boolean },
): Promise<GatewayIDEConfig> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide`, {
    method: "PUT",
    body: JSON.stringify({ kind: input.kind, upstreamUrl: input.upstreamUrl, enabled: input.enabled ?? true }),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const ide = data.ide as Record<string, unknown>
  return {
    workspaceId: ide.workspaceId as string,
    kind: ide.kind as string,
    upstreamUrl: ide.upstreamUrl as string,
    enabled: ide.enabled === true,
  }
}

/** Create an IDE access ticket. */
export async function gatewayCreateIDETicket(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
  ttlMs?: number,
): Promise<GatewayIDETicket> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide/tickets`, {
    method: "POST",
    body: JSON.stringify({ ttlMs }),
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const ticket = data.ticket as Record<string, unknown>
  return {
    token: ticket.token as string,
    expiresAt: typeof ticket.expiresAt === "number" ? ticket.expiresAt : 0,
  }
}

/** List IDE tickets for a workspace. */
export async function gatewayListIDETickets(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
): Promise<Array<{ createdAt: number; expiresAt: number; usedAt: number | null }>> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide/tickets`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.tickets)
    ? data.tickets.map((t: Record<string, unknown>) => ({
        createdAt: typeof t.createdAt === "number" ? t.createdAt : 0,
        expiresAt: typeof t.expiresAt === "number" ? t.expiresAt : 0,
        usedAt: t.usedAt === null ? null : (typeof t.usedAt === "number" ? t.usedAt : 0),
      }))
    : []
}

/** Revoke an IDE ticket. */
export async function gatewayRevokeIDETicket(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
  tokenHash: string,
): Promise<void> {
  await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide/tickets/${tokenHash}`, {
    method: "DELETE",
  }, auth.cookie, auth.csrf)
}

/** List IDE sessions for a workspace. */
export async function gatewayListIDESessions(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId: string,
): Promise<GatewayIDESession[]> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/workspaces/${workspaceId}/ide/sessions`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.sessions)
    ? data.sessions.map((s: Record<string, unknown>) => ({
        tokenHash: s.tokenHash as string,
        userId: s.userId as string,
        createdAt: typeof s.createdAt === "number" ? s.createdAt : 0,
        expiresAt: typeof s.expiresAt === "number" ? s.expiresAt : 0,
        revokedAt: s.revokedAt === null ? null : (typeof s.revokedAt === "number" ? s.revokedAt : 0),
        active: s.active === true,
      }))
    : []
}

/** Get tenant usage. */
export async function gatewayGetUsage(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
  month?: string,
): Promise<GatewayUsage> {
  const path = month ? `/api/gateway/tenants/${tenantId}/usage?month=${encodeURIComponent(month)}` : `/api/gateway/tenants/${tenantId}/usage`
  const data = (await gatewayRequest(fetchImpl, base, path, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  const usage = data.usage as Record<string, unknown>
  return {
    tenantId: usage.tenantId as string,
    month: usage.month as string,
    usage: usage.usage as Record<string, number>,
    quotas: usage.quotas as Record<string, number>,
    remaining: usage.remaining as Record<string, number>,
  }
}

/** Get tenant billing state. */
export async function gatewayGetBilling(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  tenantId: string,
): Promise<GatewayBilling> {
  const data = (await gatewayRequest(fetchImpl, base, `/api/gateway/tenants/${tenantId}/billing`, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return data.billing as GatewayBilling
}

/** List audit events. */
export async function gatewayListAudit(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  workspaceId?: string,
): Promise<GatewayAuditEvent[]> {
  const path = workspaceId ? `/api/gateway/audit?workspaceId=${encodeURIComponent(workspaceId)}` : "/api/gateway/audit"
  const data = (await gatewayRequest(fetchImpl, base, path, {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.events)
    ? data.events.map((e: Record<string, unknown>) => ({
        id: e.id as string,
        at: typeof e.at === "number" ? e.at : 0,
        requestId: e.requestId === null ? null : (e.requestId as string),
        actorUserId: e.actorUserId === null ? null : (e.actorUserId as string),
        action: e.action as string,
        workspaceId: e.workspaceId === null ? null : (e.workspaceId as string),
        outcome: e.outcome as string,
        detail: e.detail as Record<string, unknown> | null,
        ip: e.ip === null ? null : (e.ip as string),
      }))
    : []
}

/** List the current user's gateway sessions. */
export async function gatewayListSessions(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
): Promise<GatewaySession[]> {
  const data = (await gatewayRequest(fetchImpl, base, "/api/gateway/sessions", {
    method: "GET",
  }, auth.cookie, auth.csrf)) as Record<string, unknown>
  return Array.isArray(data.sessions)
    ? data.sessions.map((s: Record<string, unknown>) => ({
        tokenHash: s.tokenHash as string,
        createdAt: typeof s.createdAt === "number" ? s.createdAt : 0,
        expiresAt: typeof s.expiresAt === "number" ? s.expiresAt : 0,
        revokedAt: s.revokedAt === null ? null : (typeof s.revokedAt === "number" ? s.revokedAt : 0),
        ip: s.ip === null ? null : (s.ip as string),
        userAgent: s.userAgent === null ? null : (s.userAgent as string),
        active: s.active === true,
      }))
    : []
}

/** Revoke a gateway session. */
export async function gatewayRevokeSession(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
  token: string,
): Promise<void> {
  await gatewayRequest(fetchImpl, base, `/api/gateway/sessions/${token}`, {
    method: "DELETE",
  }, auth.cookie, auth.csrf)
}

/** Log out of the gateway. */
export async function gatewayLogout(
  fetchImpl: typeof fetch,
  base: string,
  auth: GatewayAuth,
): Promise<void> {
  await gatewayRequest(fetchImpl, base, "/api/gateway/auth/logout", {
    method: "POST",
  }, auth.cookie, auth.csrf)
}
