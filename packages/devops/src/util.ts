import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { homedir } from "node:os"
import { join } from "node:path"

export function home(): string {
  return process.env.UMBA_HOME ?? join(homedir(), ".umba-code")
}

export function configPath(): string {
  return join(home(), "devops.json")
}

export function requestsPath(): string {
  return join(home(), "devops-requests.json")
}

export function auditPath(): string {
  return join(home(), "devops.audit.jsonl")
}

export function lockPath(): string {
  return join(home(), "devops.lock")
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function randomId(): string {
  return `req_${randomBytes(9).toString("base64url")}`
}

export function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16)
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  // Authorization schemes first, so "Bearer <token>" is removed whole.
  [/(?<scheme>\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$<scheme>[redacted]"],
  [/(?<scheme>\bBasic\s+)[A-Za-z0-9+/=]{8,}/gi, "$<scheme>[redacted]"],
  // KEY=value, including prefixed names such as OPENAI_API_KEY.
  [/(?<name>\b[A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|password|passwd|authorization|bearer)\b\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$<name>[redacted]"],
  [/\b(?:sk|pk)-[A-Za-z0-9_-]{8,}\b/g, "[redacted]"],
  [/\b(?:ghp|gho|github_pat|xox[baprs])_[A-Za-z0-9_-]{10,}\b/g, "[redacted]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[redacted]"],
]

/** Redact credential-looking values in command output before it leaves the tool. */
export function redact(value: string): string {
  let text = value
  for (const [pattern, replacement] of SECRET_PATTERNS) text = text.replace(pattern, replacement)
  // PEM private keys are multi-line; collapse the body.
  text = text.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    "[redacted private key]",
  )
  return text
}

export function truncate(value: string, limit = 200_000): { text: string; truncated: boolean } {
  if (value.length <= limit) return { text: value, truncated: false }
  return { text: `${value.slice(0, limit)}\n… [output truncated at ${limit} bytes]`, truncated: true }
}

/** Reject path traversal and absolute paths for project-relative inputs. */
export function safeRelativePath(root: string, input: string): string {
  if (!input || input.includes("\0")) throw new Error("invalid path")
  if (input.startsWith("/") || input.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(input)) {
    throw new Error("path must be relative to the project root")
  }
  const normalized = input.replaceAll("\\", "/").split("/").filter((part) => part && part !== ".")
  if (normalized.some((part) => part === "..")) throw new Error("path must not escape the project root")
  return normalized.join("/")
}

export function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(number) || number <= 0) return fallback
  return Math.min(Math.floor(number), max)
}
