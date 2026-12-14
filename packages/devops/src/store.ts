import { chmod, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { auditPath, configPath, home, nowIso, requestsPath } from "./util.ts"
import type { AuditEntry, ChangeRequest, Config, Role } from "./types.ts"

const CONFIG_MODE = 0o600

async function secureDir(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 })
  try {
    const info = await stat(path)
    if ((info.mode & 0o077) !== 0) await chmod(path, 0o700)
  } catch {
    // mkdir already failed loudly if it could not create the directory.
  }
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw new Error(`cannot read ${path}: ${(cause as Error).message}`)
  }
}

async function writeSecret(path: string, body: string) {
  await secureDir(dirname(path))
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, body, { mode: CONFIG_MODE })
  await chmod(temporary, CONFIG_MODE)
  await rename(temporary, path)
}

export async function loadConfig(): Promise<Config | undefined> {
  const config = await readJson<Config>(configPath())
  if (!config) return undefined
  if (config.version !== 1) throw new Error("unsupported devops config version")
  if (!["viewer", "operator", "admin"].includes(config.role)) throw new Error("invalid role in devops config")
  if (!config.projectRoot) throw new Error("devops config is missing projectRoot")
  return config
}

export async function saveConfig(config: Config): Promise<void> {
  await writeSecret(configPath(), `${JSON.stringify(config, null, 2)}\n`)
}

export async function requireConfig(): Promise<Config> {
  const config = await loadConfig()
  if (!config) throw new Error(`no DevOps config at ${configPath()}; run \`umba-devops init\``)
  return config
}

export async function loadRequests(): Promise<ChangeRequest[]> {
  return (await readJson<ChangeRequest[]>(requestsPath())) ?? []
}

export async function saveRequests(requests: ChangeRequest[]): Promise<void> {
  await writeSecret(requestsPath(), `${JSON.stringify(requests, null, 2)}\n`)
}

export async function updateRequest(
  id: string,
  update: (request: ChangeRequest) => ChangeRequest,
): Promise<ChangeRequest> {
  const requests = await loadRequests()
  const index = requests.findIndex((request) => request.id === id)
  if (index === -1) throw new Error(`unknown request ${id}`)
  const next = update(requests[index]!)
  requests[index] = next
  await saveRequests(requests)
  return next
}

export async function appendAudit(entry: Omit<AuditEntry, "at" | "actor" | "role"> & { actor?: string; role?: Role }): Promise<void> {
  const config = await loadConfig().catch(() => undefined)
  const record: AuditEntry = {
    at: nowIso(),
    actor: entry.actor ?? config?.actor ?? process.env.USER ?? "unknown",
    role: entry.role ?? config?.role ?? "viewer",
    action: entry.action,
    target: entry.target,
    environment: entry.environment,
    requestId: entry.requestId,
    ok: entry.ok,
    code: entry.code,
    durationMs: entry.durationMs,
    detail: entry.detail,
  }
  await secureDir(home())
  const line = `${JSON.stringify(record)}\n`
  await writeFile(auditPath(), line, { mode: CONFIG_MODE, flag: "a" })
}

export async function readAudit(limit = 100): Promise<AuditEntry[]> {
  try {
    const text = await readFile(auditPath(), "utf8")
    return text
      .split("\n")
      .filter(Boolean)
      .slice(-limit)
      .map((line) => JSON.parse(line) as AuditEntry)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return []
    throw cause
  }
}
