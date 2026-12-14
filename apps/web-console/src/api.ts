/**
 * Web console API helpers.
 *
 * Pure functions so URL, credential and response handling can be tested without
 * a browser. The console itself is served from a static build.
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
