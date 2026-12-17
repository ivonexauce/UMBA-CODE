import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

export type GatewayConfig = {
  host: string
  port: number
  dataDir: string
  database:
    | { kind: "sqlite"; path: string }
    | { kind: "postgres"; url: string }
  publicOrigin?: string
  allowedOrigins: string[]
  allowLoopbackEngines: boolean
  allowInsecureEngines: boolean
  allowPrivateRanges: boolean
  cookieSecure: boolean
  sessionTtlMs: number
  bootstrapToken?: string
  admin?: { email: string; name: string; password: string }
  defaultWorkspace?: { name: string; engineUrl: string; enginePassword: string }
  encryptionKey?: Buffer
  maxBodyBytes: number
  proxyTimeoutMs: number
  trustProxy: boolean
  /** Sandbox-only commercial foundations. Live billing is rejected by config validation. */
  billingMode?: "disabled" | "sandbox"
  /** Bearer token required to scrape /metrics. Metrics disabled when unset. */
  metricsToken?: string
  /** Optional isolated IDE gateway origin for code-server / Remix upstreams. */
  ideProxy?: {
    host: string
    port: number
    /** Base domain for workspace subdomains, e.g. `localhost` or `ide.code.example.com`. */
    domain: string
    /** Public base origin when behind TLS ingress, e.g. `https://ide.code.example.com`. */
    publicOrigin?: string
  }
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"])

function parsePositiveInt(value: string | undefined, fallback: number, name: string, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined || value === "") return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > max) throw new Error(`${name} must be a positive integer.`)
  return parsed
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === "") return fallback
  if (value === "1" || value.toLowerCase() === "true") return true
  if (value === "0" || value.toLowerCase() === "false") return false
  throw new Error(`Expected a boolean, received ${JSON.stringify(value)}.`)
}

export function parseOrigin(value: string, name = "origin"): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${name} must be an absolute URL.`)
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`${name} must be http or https.`)
  if (url.username || url.password) throw new Error(`${name} must not contain credentials.`)
  if (url.pathname !== "/" || url.search || url.hash) throw new Error(`${name} must be an origin without a path, query or fragment.`)
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`${name} must use HTTPS except for loopback addresses.`)
  }
  return url.origin
}

function parseEncryptionKey(value: string | undefined): Buffer | undefined {
  if (!value) return undefined
  let key: Buffer
  try {
    key = Buffer.from(value, "base64")
  } catch {
    throw new Error("UMBA_GATEWAY_ENCRYPTION_KEY must be base64.")
  }
  if (key.length !== 32) throw new Error("UMBA_GATEWAY_ENCRYPTION_KEY must decode to exactly 32 bytes.")
  return key
}

function parseBillingMode(value: string | undefined): "disabled" | "sandbox" {
  if (value === undefined || value === "" || value === "disabled") return "disabled"
  if (value === "sandbox") return "sandbox"
  throw new Error(
    "UMBA_GATEWAY_BILLING_MODE must be disabled or sandbox. Live billing is not implemented and is refused.",
  )
}

function parseIdeProxy(env: Record<string, string | undefined>): GatewayConfig["ideProxy"] {
  const enabled = parseBoolean(env.UMBA_GATEWAY_IDE_ENABLED, false)
  if (!enabled) return undefined
  const domain = (env.UMBA_GATEWAY_IDE_DOMAIN || "localhost").trim().toLowerCase()
  if (!/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(domain) || domain.includes("..")) {
    throw new Error("UMBA_GATEWAY_IDE_DOMAIN must be a lowercase DNS name without a scheme, path or port.")
  }
  const publicOrigin = env.UMBA_GATEWAY_IDE_PUBLIC_ORIGIN?.trim()
    ? parseOrigin(env.UMBA_GATEWAY_IDE_PUBLIC_ORIGIN, "UMBA_GATEWAY_IDE_PUBLIC_ORIGIN")
    : undefined
  return {
    host: env.UMBA_GATEWAY_IDE_HOST?.trim() || "127.0.0.1",
    port: parsePositiveInt(env.UMBA_GATEWAY_IDE_PORT, 8091, "UMBA_GATEWAY_IDE_PORT", 65_535),
    domain,
    ...(publicOrigin ? { publicOrigin } : {}),
  }
}

/** Read a value, or a Docker/Kubernetes secret file when `<NAME>_FILE` is set. */
function secretValue(env: Record<string, string | undefined>, name: string): string | undefined {
  const direct = env[name]
  const file = env[`${name}_FILE`]
  if (direct && file) throw new Error(`Set either ${name} or ${name}_FILE, not both.`)
  if (!file) return direct
  try {
    return readFileSync(file, "utf8").replace(/\r?\n$/, "")
  } catch (error) {
    throw new Error(`${name}_FILE could not be read: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): GatewayConfig {
  const dataDir = resolve(env.UMBA_GATEWAY_DATA_DIR || join(homedir(), ".umba-code", "gateway"))
  const databaseUrl = env.UMBA_GATEWAY_DATABASE_URL?.trim()
  const database =
    env.UMBA_GATEWAY_DATABASE === "postgres"
      ? (() => {
          if (!databaseUrl) throw new Error("UMBA_GATEWAY_DATABASE_URL is required when UMBA_GATEWAY_DATABASE=postgres.")
          let parsed: URL
          try {
            parsed = new URL(databaseUrl)
          } catch {
            throw new Error("UMBA_GATEWAY_DATABASE_URL is not a valid URL.")
          }
          if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
            throw new Error("UMBA_GATEWAY_DATABASE_URL must use postgres:// or postgresql://.")
          }
          return { kind: "postgres" as const, url: databaseUrl }
        })()
      : { kind: "sqlite" as const, path: env.UMBA_GATEWAY_SQLITE_PATH?.trim() || join(dataDir, "gateway.sqlite") }

  const publicOrigin = env.UMBA_GATEWAY_PUBLIC_ORIGIN?.trim() ? parseOrigin(env.UMBA_GATEWAY_PUBLIC_ORIGIN, "UMBA_GATEWAY_PUBLIC_ORIGIN") : undefined
  const allowedOrigins = (env.UMBA_GATEWAY_ALLOWED_ORIGINS || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => parseOrigin(entry, "UMBA_GATEWAY_ALLOWED_ORIGINS"))

  const adminEmail = env.UMBA_GATEWAY_ADMIN_EMAIL?.trim().toLowerCase()
  const adminPassword = secretValue(env, "UMBA_GATEWAY_ADMIN_PASSWORD")
  if ((adminEmail && !adminPassword) || (!adminEmail && adminPassword)) {
    throw new Error("Set both UMBA_GATEWAY_ADMIN_EMAIL and UMBA_GATEWAY_ADMIN_PASSWORD, or neither.")
  }
  if (adminPassword !== undefined && adminPassword.length < 12) {
    throw new Error("UMBA_GATEWAY_ADMIN_PASSWORD must be at least 12 characters.")
  }
  if (adminPassword !== undefined && adminPassword.length > 512) {
    throw new Error("UMBA_GATEWAY_ADMIN_PASSWORD must be at most 512 characters.")
  }

  const cookieSecure = parseBoolean(
    env.UMBA_GATEWAY_COOKIE_SECURE,
    publicOrigin ? publicOrigin.startsWith("https://") : false,
  )
  const bootstrapToken = secretValue(env, "UMBA_GATEWAY_BOOTSTRAP_TOKEN")?.trim() || undefined
  if (bootstrapToken && bootstrapToken.length < 24) {
    throw new Error("UMBA_GATEWAY_BOOTSTRAP_TOKEN must contain at least 24 characters.")
  }
  const encryptionKeyValue = secretValue(env, "UMBA_GATEWAY_ENCRYPTION_KEY")
  const metricsToken = secretValue(env, "UMBA_GATEWAY_METRICS_TOKEN")?.trim() || undefined
  if (metricsToken !== undefined && (metricsToken.length < 16 || metricsToken.length > 512)) {
    throw new Error("UMBA_GATEWAY_METRICS_TOKEN must contain 16 to 512 characters.")
  }
  const ideProxy = parseIdeProxy(env)

  const defaultWorkspaceUrl = env.UMBA_GATEWAY_DEFAULT_ENGINE_URL?.trim()
  const defaultEnginePassword = secretValue(env, "UMBA_GATEWAY_DEFAULT_ENGINE_PASSWORD")
  if (Boolean(defaultWorkspaceUrl) !== Boolean(defaultEnginePassword)) {
    throw new Error("Set both UMBA_GATEWAY_DEFAULT_ENGINE_URL and UMBA_GATEWAY_DEFAULT_ENGINE_PASSWORD, or neither.")
  }
  if (defaultEnginePassword !== undefined && (defaultEnginePassword.length < 8 || defaultEnginePassword.length > 512)) {
    throw new Error("UMBA_GATEWAY_DEFAULT_ENGINE_PASSWORD must contain 8 to 512 characters.")
  }

  return {
    host: env.UMBA_GATEWAY_HOST?.trim() || "127.0.0.1",
    port: parsePositiveInt(env.UMBA_GATEWAY_PORT, 8090, "UMBA_GATEWAY_PORT", 65_535),
    dataDir,
    database,
    publicOrigin,
    allowedOrigins: [...new Set(allowedOrigins)],
    allowLoopbackEngines: parseBoolean(env.UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES, true),
    allowInsecureEngines: parseBoolean(env.UMBA_GATEWAY_ALLOW_INSECURE_ENGINES, false),
    allowPrivateRanges: parseBoolean(env.UMBA_GATEWAY_ALLOW_PRIVATE_RANGES, true),
    cookieSecure,
    sessionTtlMs: parsePositiveInt(env.UMBA_GATEWAY_SESSION_TTL_SECONDS, 8 * 60 * 60, "UMBA_GATEWAY_SESSION_TTL_SECONDS") * 1000,
    bootstrapToken,
    admin: adminEmail && adminPassword ? { email: adminEmail, name: env.UMBA_GATEWAY_ADMIN_NAME?.trim() || "Owner", password: adminPassword } : undefined,
    defaultWorkspace:
      defaultWorkspaceUrl && defaultEnginePassword
        ? {
            name: env.UMBA_GATEWAY_DEFAULT_WORKSPACE_NAME?.trim() || "Default workspace",
            engineUrl: defaultWorkspaceUrl,
            enginePassword: defaultEnginePassword,
          }
        : undefined,
    encryptionKey: parseEncryptionKey(encryptionKeyValue),
    maxBodyBytes: parsePositiveInt(env.UMBA_GATEWAY_MAX_BODY_BYTES, 1024 * 1024, "UMBA_GATEWAY_MAX_BODY_BYTES", 64 * 1024 * 1024),
    proxyTimeoutMs: parsePositiveInt(env.UMBA_GATEWAY_PROXY_TIMEOUT_MS, 60_000, "UMBA_GATEWAY_PROXY_TIMEOUT_MS", 10 * 60 * 1000),
    trustProxy: parseBoolean(env.UMBA_GATEWAY_TRUST_PROXY, false),
    billingMode: parseBillingMode(env.UMBA_GATEWAY_BILLING_MODE),
    ...(metricsToken ? { metricsToken } : {}),
    ...(ideProxy ? { ideProxy } : {}),
  }
}
