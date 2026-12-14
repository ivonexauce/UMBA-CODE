/**
 * Bridge persistence: configuration, pairing token, audit log, and captures.
 * Server-side only (Bun / Node). Never bundle this module into the extension.
 */

import { randomBytes, randomUUID } from "node:crypto"
import { chmod, mkdir, readFile, rename, stat, appendFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { DEFAULT_HOST, DEFAULT_POLICY, DEFAULT_PORT } from "./protocol"
import { isRecord } from "./protocol"
import { redactText, redactUrl } from "./policy"

export const CONFIG_VERSION = 1

export type BridgeConfig = {
  version: typeof CONFIG_VERSION
  instanceId: string
  token: string
  host: string
  port: number
  allowedDomains: string[]
  indicator: boolean
  pinnedExtensionId: string | null
  createdAt: string
  updatedAt: string
}

export type AuditEvent = {
  event: string
  sessionId?: string
  tool?: string
  tabId?: number
  profile?: string
  outcome?: "ok" | "denied" | "error"
  durationMs?: number
  detail?: unknown
  at: string
}

export function umbaHome(): string {
  return process.env.UMBA_HOME?.trim() || join(homedir(), ".umba-code")
}

export function configPath(): string {
  return join(umbaHome(), "browser-bridge.json")
}

export function auditPath(): string {
  return join(umbaHome(), "browser-bridge.audit.jsonl")
}

export function capturesDir(): string {
  return join(umbaHome(), "captures")
}

export function newToken(): string {
  return randomBytes(32).toString("base64url")
}

function defaultConfig(): BridgeConfig {
  const now = new Date().toISOString()
  return {
    version: CONFIG_VERSION,
    instanceId: randomUUID(),
    token: newToken(),
    host: DEFAULT_HOST,
    port: DEFAULT_PORT,
    allowedDomains: [...DEFAULT_POLICY.allowedDomains],
    indicator: DEFAULT_POLICY.indicator,
    pinnedExtensionId: null,
    createdAt: now,
    updatedAt: now,
  }
}

async function ensurePrivateDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 })
}

export async function atomicWrite(path: string, contents: string, mode = 0o600): Promise<void> {
  await atomicWriteBytes(path, Buffer.from(contents, "utf8"), mode)
}

export async function atomicWriteBytes(path: string, contents: Uint8Array, mode = 0o600): Promise<void> {
  await ensurePrivateDir(dirname(path))
  const temp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  await writeFile(temp, contents, { mode })
  await chmod(temp, mode)
  await rename(temp, path)
}

export async function loadConfig(options: { create?: boolean } = {}): Promise<BridgeConfig | null> {
  const path = configPath()
  let raw: string
  try {
    raw = await readFile(path, "utf8")
  } catch {
    if (options.create === false) return null
    const created = defaultConfig()
    await atomicWrite(path, `${JSON.stringify(created, null, 2)}\n`)
    await ensurePrivateDir(join(umbaHome(), "captures"))
    return created
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`Bridge configuration at ${path} is not valid JSON. Fix it or move it aside to re-pair.`)
  }
  if (!isRecord(parsed) || parsed.version !== CONFIG_VERSION) {
    throw new Error(`Bridge configuration at ${path} has an unsupported version.`)
  }
  const config: BridgeConfig = {
    version: CONFIG_VERSION,
    instanceId: typeof parsed.instanceId === "string" ? parsed.instanceId : randomUUID(),
    token: typeof parsed.token === "string" && parsed.token.length >= 32 ? parsed.token : newToken(),
    host: typeof parsed.host === "string" ? parsed.host : DEFAULT_HOST,
    port: typeof parsed.port === "number" ? parsed.port : DEFAULT_PORT,
    allowedDomains: Array.isArray(parsed.allowedDomains)
      ? parsed.allowedDomains.filter((entry): entry is string => typeof entry === "string")
      : [...DEFAULT_POLICY.allowedDomains],
    indicator: typeof parsed.indicator === "boolean" ? parsed.indicator : true,
    pinnedExtensionId:
      typeof parsed.pinnedExtensionId === "string" && parsed.pinnedExtensionId.length > 0
        ? parsed.pinnedExtensionId
        : null,
    createdAt: typeof parsed.createdAt === "string" ? parsed.createdAt : new Date().toISOString(),
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
  }
  return config
}

export async function saveConfig(config: BridgeConfig): Promise<BridgeConfig> {
  const next: BridgeConfig = { ...config, updatedAt: new Date().toISOString() }
  await atomicWrite(configPath(), `${JSON.stringify(next, null, 2)}\n`)
  return next
}

export async function updateConfig(mutate: (config: BridgeConfig) => BridgeConfig | void): Promise<BridgeConfig> {
  const config = (await loadConfig()) ?? defaultConfig()
  const result = mutate(config)
  return saveConfig(result ?? config)
}

export async function rotateToken(): Promise<BridgeConfig> {
  return updateConfig((config) => {
    config.token = newToken()
    config.pinnedExtensionId = null
    return config
  })
}

export async function pinExtensionId(extensionId: string): Promise<BridgeConfig> {
  return updateConfig((config) => {
    config.pinnedExtensionId = extensionId
    return config
  })
}

export async function addAllowedDomain(domain: string): Promise<BridgeConfig> {
  return updateConfig((config) => {
    config.allowedDomains = [...new Set([...config.allowedDomains, domain])].sort()
    return config
  })
}

export async function removeAllowedDomain(domain: string): Promise<BridgeConfig> {
  return updateConfig((config) => {
    config.allowedDomains = config.allowedDomains.filter((entry) => entry !== domain)
    return config
  })
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

let auditQueue: Promise<void> = Promise.resolve()

function sanitizeDetail(value: unknown, depth = 0): unknown {
  if (depth > 2) return "[depth limit]"
  if (value === null || typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "string") return redactText(value, 400)
  if (Array.isArray(value)) return value.slice(0, 10).map((entry) => sanitizeDetail(entry, depth + 1))
  if (isRecord(value)) {
    const output: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value).slice(0, 20)) {
      if (/token|secret|password|authorization|cookie/i.test(key)) continue
      if (typeof entry === "string" && /^https?:/i.test(entry)) {
        output[key] = redactUrl(entry, 400)
        continue
      }
      output[key] = sanitizeDetail(entry, depth + 1)
    }
    return output
  }
  return undefined
}

async function rotateAuditIfNeeded(path: string): Promise<void> {
  const info = await stat(path).catch(() => null)
  if (!info || info.size < 5 * 1024 * 1024) return
  await rename(path, `${path}.1`).catch(() => undefined)
}

export function appendAudit(event: Omit<AuditEvent, "at"> & { at?: string }): Promise<void> {
  const entry: AuditEvent = { ...event, at: event.at ?? new Date().toISOString(), detail: sanitizeDetail(event.detail) }
  auditQueue = auditQueue
    .then(async () => {
      const path = auditPath()
      await ensurePrivateDir(umbaHome())
      await rotateAuditIfNeeded(path)
      await appendFile(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 })
      await chmod(path, 0o600).catch(() => undefined)
    })
    .catch((error) => {
      console.error("[umba-bridge] audit write failed:", error instanceof Error ? error.message : error)
    })
  return auditQueue
}

export async function flushAudit(): Promise<void> {
  await auditQueue
}

// ---------------------------------------------------------------------------
// Captures
// ---------------------------------------------------------------------------

export type SavedCapture = {
  path: string
  mimeType: "image/jpeg" | "image/png"
  bytes: number
}

const MAX_CAPTURE_BYTES = 8 * 1024 * 1024

export async function saveDataUrl(dataUrl: string, mimeHint: "image/jpeg" | "image/png"): Promise<SavedCapture> {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!match) throw new Error("Screenshot payload is not a valid base64 image data URL")
  const mimeType = match[1] as "image/jpeg" | "image/png"
  if (mimeType !== mimeHint) throw new Error("Screenshot MIME type does not match the requested format")
  const bytes = Buffer.from(match[2], "base64")
  if (bytes.length > MAX_CAPTURE_BYTES) throw new Error("Screenshot exceeds the 8 MiB capture limit")
  await ensurePrivateDir(capturesDir())
  const extension = mimeType === "image/png" ? "png" : "jpg"
  const path = join(capturesDir(), `${Date.now()}-${randomUUID().slice(0, 8)}.${extension}`)
  await atomicWriteBytes(path, bytes, 0o600)
  return { path, mimeType, bytes: bytes.length }
}

export async function readConfigForDisplay(): Promise<{
  configPath: string
  home: string
  auditPath: string
  token: string | null
  config: BridgeConfig | null
}> {
  const config = await loadConfig({ create: false }).catch(() => null)
  return {
    configPath: configPath(),
    home: umbaHome(),
    auditPath: auditPath(),
    token: config?.token ?? null,
    config,
  }
}
