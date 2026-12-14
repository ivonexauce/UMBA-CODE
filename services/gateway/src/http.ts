import { badRequest, GatewayError } from "./errors"

export function json(status: number, body: unknown, headers: HeadersInit = {}): Response {
  const output = new Headers(headers)
  output.set("content-type", "application/json; charset=utf-8")
  output.set("cache-control", "no-store")
  return new Response(JSON.stringify(body), { status, headers: output })
}

export function parseCookies(header: string | null): Record<string, string> {
  if (!header) return {}
  const output: Record<string, string> = {}
  for (const part of header.split(";")) {
    const index = part.indexOf("=")
    if (index < 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name || output[name] !== undefined) continue
    try {
      output[name] = decodeURIComponent(value)
    } catch {
      // Ignore malformed cookies.
    }
  }
  return output
}

export function serializeCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean; httpOnly: boolean },
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "SameSite=Strict", `Max-Age=${options.maxAgeSeconds}`]
  if (options.httpOnly) parts.push("HttpOnly")
  if (options.secure) parts.push("Secure")
  return parts.join("; ")
}

export function clearCookie(name: string, secure: boolean): string {
  return serializeCookie(name, "", { maxAgeSeconds: 0, secure, httpOnly: true })
}

export function requestIp(req: Request, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers.get("x-forwarded-for")
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim()
      if (first && first.length <= 64) return first
    }
  }
  const address = (req as Request & { ip?: string }).ip
  return address ?? "unknown"
}

export function nextRequestId(req: Request): string {
  const supplied = req.headers.get("x-request-id")
  if (supplied && /^[A-Za-z0-9._:-]{8,128}$/.test(supplied)) return supplied
  return crypto.randomUUID()
}

export async function readJson(req: Request, maximum: number): Promise<Record<string, unknown>> {
  const declared = req.headers.get("content-length")
  if (declared) {
    const size = Number(declared)
    if (!Number.isFinite(size) || size < 0) throw badRequest("Invalid content length.")
    if (size > maximum) throw new GatewayError(413, "payload_too_large", "The request body is too large.")
  }
  const contentType = req.headers.get("content-type") ?? ""
  if (req.body === null) return {}
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new GatewayError(415, "unsupported_media_type", "Send the request body as application/json.")
  }
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > maximum) throw new GatewayError(413, "payload_too_large", "The request body is too large.")
      chunks.push(next.value)
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Already consumed.
    }
    reader.releaseLock()
  }
  if (total === 0) return {}
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw badRequest("The request body is not valid JSON.")
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw badRequest("The request body must be a JSON object.")
  return parsed as Record<string, unknown>
}

export async function readBody(req: Request, maximum: number): Promise<Uint8Array | undefined> {
  const declared = req.headers.get("content-length")
  if (declared) {
    const size = Number(declared)
    if (!Number.isFinite(size) || size < 0) throw badRequest("Invalid content length.")
    if (size > maximum) throw new GatewayError(413, "payload_too_large", "The request body is too large.")
  }
  if (req.body === null) return undefined
  const contentType = req.headers.get("content-type") ?? ""
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new GatewayError(415, "unsupported_media_type", "Send the request body as application/json.")
  }
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > maximum) throw new GatewayError(413, "payload_too_large", "The request body is too large.")
      chunks.push(next.value)
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Already consumed.
    }
    reader.releaseLock()
  }
  if (total === 0) return undefined
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export function parseEmail(value: unknown): string {
  if (typeof value !== "string") throw badRequest("Enter an email address.")
  const email = value.trim().toLowerCase()
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw badRequest("Enter a valid email address.")
  }
  return email
}

export function parseName(value: unknown, label = "Name"): string {
  if (typeof value !== "string") throw badRequest(`${label} is required.`)
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, "")
  if (name.length < 1 || name.length > 80) throw badRequest(`${label} must contain 1 to 80 characters.`)
  return name
}

export function parsePassword(value: unknown, label = "Password"): string {
  if (typeof value !== "string") throw badRequest(`${label} is required.`)
  if (value.length < 12) throw badRequest(`${label} must contain at least 12 characters.`)
  if (value.length > 512) throw badRequest(`${label} must contain at most 512 characters.`)
  return value
}

export function parseEnginePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < 8) throw badRequest("The engine password must contain at least 8 characters.")
  if (value.length > 512) throw badRequest("The engine password must contain at most 512 characters.")
  return value
}

export function stringField(value: unknown, label: string, maximum: number): string {
  if (typeof value !== "string") throw badRequest(`${label} is required.`)
  const text = value.trim()
  if (text.length < 1 || text.length > maximum) throw badRequest(`${label} must contain 1 to ${maximum} characters.`)
  return text
}

export class FixedWindowLimiter {
  private readonly entries = new Map<string, number[]>()

  check(key: string, limit: number, windowMs: number, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const cutoff = now - windowMs
    const previous = (this.entries.get(key) ?? []).filter((timestamp) => timestamp > cutoff)
    if (previous.length >= limit) {
      this.entries.set(key, previous)
      const retry = Math.max(1, Math.ceil((previous[0] + windowMs - now) / 1000))
      return { allowed: false, retryAfterSeconds: retry }
    }
    previous.push(now)
    this.entries.set(key, previous)
    if (this.entries.size > 10_000) {
      for (const [candidate, timestamps] of this.entries) {
        if (timestamps.every((timestamp) => timestamp <= cutoff)) this.entries.delete(candidate)
      }
    }
    return { allowed: true, retryAfterSeconds: 0 }
  }

  reset(key: string): void {
    this.entries.delete(key)
  }
}
