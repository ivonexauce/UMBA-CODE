/**
 * Browser policy primitives shared by the bridge, MCP server, and extension.
 * Pure functions only: safe to bundle into the MV3 extension.
 */

import { isRecord } from "./protocol"

const PRIVILEGED_SCHEMES = new Set([
  "about",
  "blob",
  "chrome",
  "chrome-extension",
  "chrome-untrusted",
  "data",
  "devtools",
  "edge",
  "file",
  "filesystem",
  "javascript",
  "resource",
  "view-source",
  "ws",
  "wss",
])

const SENSITIVE_QUERY_KEYS = new Set([
  "access_token",
  "api_key",
  "apikey",
  "auth",
  "authorization",
  "code",
  "credential",
  "id_token",
  "key",
  "otp",
  "password",
  "passwd",
  "refresh_token",
  "secret",
  "session",
  "sessionid",
  "sig",
  "signature",
  "token",
])

const SAFE_RESPONSE_HEADERS = new Set([
  "cache-control",
  "content-encoding",
  "content-language",
  "content-length",
  "content-type",
  "date",
  "etag",
  "last-modified",
  "server",
  "vary",
  "x-cache",
])

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]"],
  [/\b(?:sk|rk|pk|ghp|gho|github_pat|xox[baprs]|AKIA|ASIA)[A-Za-z0-9_\-]{8,}\b/g, "[REDACTED_KEY]"],
  [/\b(password|passwd|secret|token|api[_-]?key|authorization)\s*[:=]\s*["']?[^\s"',;]{4,}/gi, "$1=[REDACTED]"],
]

export function normalizeHost(host: string): string {
  const trimmed = host.trim().toLowerCase().replace(/\.$/, "")
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) return trimmed.slice(1, -1)
  return trimmed
}

export function isValidDomainPattern(pattern: string): boolean {
  const normalized = normalizeHost(pattern)
  if (!normalized || normalized.length > 253) return false
  if (/[\s/\\@?#]/.test(normalized)) return false
  const host = normalized.startsWith("*.") ? normalized.slice(2) : normalized
  if (!host || host.startsWith(".") || host.endsWith(".")) return false
  if (host === "*") return normalized === "*"
  return /^[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?(?:\.[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?)*$/.test(
    host,
  )
}

export function domainMatches(host: string, pattern: string): boolean {
  const normalizedHost = normalizeHost(host)
  const normalizedPattern = normalizeHost(pattern)
  if (normalizedPattern === "*") return true
  if (normalizedPattern.startsWith("*.")) {
    const suffix = normalizedPattern.slice(1)
    return normalizedHost.endsWith(suffix) && normalizedHost.length > suffix.length
  }
  return normalizedHost === normalizedPattern
}

export function isHostAllowed(host: string, allowedDomains: readonly string[]): boolean {
  return allowedDomains.some((pattern) => domainMatches(host, pattern))
}

export function parseWebUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: "URL is not valid" }
  }
  if (PRIVILEGED_SCHEMES.has(url.protocol.replace(":", ""))) {
    return { ok: false, reason: `The ${url.protocol} scheme is not permitted for browser automation` }
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https URLs are permitted" }
  }
  if (url.username || url.password) return { ok: false, reason: "URLs with embedded credentials are not permitted" }
  if (!url.hostname) return { ok: false, reason: "URL has no host" }
  return { ok: true, url }
}

export function isUrlAllowed(raw: string, allowedDomains: readonly string[]): { ok: boolean; host?: string; reason?: string } {
  const parsed = parseWebUrl(raw)
  if (!parsed.ok) return { ok: false, reason: parsed.reason }
  const host = normalizeHost(parsed.url.hostname)
  if (!isHostAllowed(host, allowedDomains)) {
    return { ok: false, host, reason: `Domain ${host} is not on the bridge site allowlist. Run \`umba-browser allow ${host}\` on the bridge host before lending this site.` }
  }
  return { ok: true, host }
}

export function redactUrl(raw: string, maxLength = 2048): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return redactText(raw, maxLength)
  }
  url.username = ""
  url.password = ""
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) url.searchParams.set(key, "REDACTED")
  }
  const value = url.toString()
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    const name = key.toLowerCase()
    if (SAFE_RESPONSE_HEADERS.has(name)) safe[name] = redactText(value, 512)
  }
  return safe
}

export function redactText(value: string, maxLength = 4000): string {
  let result = value
  for (const [pattern, replacement] of REDACTION_PATTERNS) result = result.replace(pattern, replacement)
  if (result.length > maxLength) result = `${result.slice(0, maxLength)}…`
  return result
}

export function safeStringify(value: unknown, maxDepth = 2, maxLength = 2000): string {
  const seen = new WeakSet<object>()
  const walk = (input: unknown, depth: number): unknown => {
    if (depth > maxDepth) return "[depth limit]"
    if (input === null || typeof input === "number" || typeof input === "boolean") return input
    if (typeof input === "string") return redactText(input, 1000)
    if (typeof input === "bigint") return input.toString()
    if (typeof input === "function") return "[function]"
    if (typeof input === "symbol") return input.toString()
    if (input instanceof Error) return { name: input.name, message: redactText(input.message), stack: redactText(input.stack ?? "", 1000) }
    if (Array.isArray(input)) return input.slice(0, 20).map((entry) => walk(entry, depth + 1))
    if (typeof input === "object") {
      if (seen.has(input)) return "[circular]"
      seen.add(input)
      const output: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(input).slice(0, 30)) output[key] = walk(entry, depth + 1)
      return output
    }
    return String(input)
  }
  let text: string
  try {
    text = JSON.stringify(walk(value, 0))
  } catch {
    text = String(value)
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}

export type SensitiveReason = "password" | "one-time-code" | "payment" | "authentication" | "captcha"

export type ElementTraits = {
  tag?: string
  type?: string
  autocomplete?: string
  name?: string
  id?: string
  placeholder?: string
  ariaLabel?: string
  role?: string
  text?: string
  inFormWithPassword?: boolean
  formAction?: string
}

export function sensitiveElementReason(traits: ElementTraits): SensitiveReason | undefined {
  const type = (traits.type ?? "").toLowerCase()
  const autocomplete = (traits.autocomplete ?? "").toLowerCase()
  const rawSignature = [traits.name, traits.id, traits.placeholder, traits.ariaLabel, traits.text]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
  const signature = rawSignature.replace(/[_-]+/g, " ")

  if (type === "password") return "password"
  if (
    autocomplete.includes("one-time-code") ||
    /(^|[^a-z0-9])(otp|one time|2fa|two factor|verification code|security code)([^a-z0-9]|$)/i.test(signature)
  ) {
    return "one-time-code"
  }
  if (autocomplete.startsWith("cc-") || /(card number|cvc|cvv|security code|expiry|expiration date)/i.test(signature)) {
    return "payment"
  }
  if (traits.inFormWithPassword && (type === "submit" || /(sign in|log in|login|continue|next|verify)/i.test(signature))) {
    return "authentication"
  }
  if (/(pay now|purchase|place order|buy now|complete payment|confirm payment|checkout)/i.test(signature)) {
    return "payment"
  }
  return undefined
}

export function detectCaptcha(input: { frameSources?: string[]; text?: string; hasChallengeWidget?: boolean }): boolean {
  const sources = (input.frameSources ?? []).join(" ").toLowerCase()
  if (/(recaptcha|hcaptcha|turnstile|captcha|arkoselabs|funcaptcha|geetest)/.test(sources)) return true
  const text = (input.text ?? "").toLowerCase()
  if (input.hasChallengeWidget && /(verify you are (a )?human|i'?m not a robot|complete the security check|checking your browser)/.test(text)) {
    return true
  }
  return false
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max)}…`
}

export function tabKey(profile: string, tabId: number): string {
  return `${profile}:${tabId}`
}

export function isLoopbackHost(host: string): boolean {
  const normalized = normalizeHost(host)
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "0.0.0.0" ||
    normalized.endsWith(".localhost")
  )
}

export function hostFromUrl(raw: string): string | null {
  try {
    return normalizeHost(new URL(raw).hostname)
  } catch {
    return null
  }
}

export function mergeAllowedDomains(current: readonly string[], next: readonly string[]): string[] {
  const merged = new Set(current.map(normalizeHost).filter(isValidDomainPattern))
  for (const domain of next) {
    const normalized = normalizeHost(domain)
    if (isValidDomainPattern(normalized)) merged.add(normalized)
  }
  return [...merged].sort()
}

export function describeBackgroundError(value: unknown): string {
  if (value instanceof Error) return value.message
  if (typeof value === "string") return value
  if (isRecord(value) && typeof value.message === "string") return value.message
  return safeStringify(value)
}
