import type { Runner } from "./types.ts"
import { parsePositiveInt } from "./util.ts"

const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/
const PROJECT = /^[a-z0-9][a-z0-9_-]{0,62}$/

function assertName(value: string, label: string): string {
  if (!NAME.test(value)) throw new Error(`invalid ${label}: ${value}`)
  return value
}

function assertProject(value: string | undefined): string | undefined {
  if (!value) return undefined
  if (!PROJECT.test(value)) throw new Error(`invalid Compose project name: ${value}`)
  return value
}

function parseJsonLines(text: string): unknown[] {
  return text
    .split("\n")
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return { raw: line }
      }
    })
}

/** Docker inspect includes credentials in Config.Env and labels; strip them. */
function sanitizeInspect(value: unknown): unknown {
  const visit = (node: unknown, key?: string): unknown => {
    if (Array.isArray(node)) return node.map((item) => visit(item))
    if (!node || typeof node !== "object") {
      if (key && /token|secret|password|passwd|api[_-]?key|authorization|credential/i.test(key)) return "[redacted]"
      return node
    }
    const record = node as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [childKey, child] of Object.entries(record)) {
      if (childKey === "Env" || childKey === "Cmd" || childKey === "Entrypoint") continue
      if (/token|secret|password|passwd|api[_-]?key|authorization|credential/i.test(childKey)) {
        out[childKey] = "[redacted]"
        continue
      }
      out[childKey] = visit(child, childKey)
    }
    return out
  }
  return visit(value)
}

export function docker(runner: Runner) {
  return {
    async ps(limit = 50): Promise<unknown[]> {
      const count = parsePositiveInt(limit, 50, 200)
      const result = await runner({ bin: "docker", args: ["ps", "--no-trunc", "--format", "{{json .}}"] })
      if (!result.ok) throw new Error(result.stderr || "docker ps failed")
      return parseJsonLines(result.stdout).slice(0, count)
    },

    async images(limit = 50): Promise<unknown[]> {
      const count = parsePositiveInt(limit, 50, 200)
      const result = await runner({ bin: "docker", args: ["images", "--format", "{{json .}}"] })
      if (!result.ok) throw new Error(result.stderr || "docker images failed")
      return parseJsonLines(result.stdout).slice(0, count)
    },

    async inspect(name: string): Promise<unknown> {
      assertName(name, "container name")
      const result = await runner({ bin: "docker", args: ["inspect", name] })
      if (!result.ok) throw new Error(result.stderr || `docker inspect ${name} failed`)
      return sanitizeInspect(JSON.parse(result.stdout))
    },

    async logs(name: string, options: { tail?: number; since?: string } = {}) {
      assertName(name, "container name")
      const tail = parsePositiveInt(options.tail, 200, 5000)
      const args = ["logs", "--tail", String(tail)]
      if (options.since) {
        if (!/^[0-9]{1,17}[smhd]?$/.test(options.since) && !/^\d{4}-\d{2}-\d{2}/.test(options.since)) {
          throw new Error("invalid since value")
        }
        args.push("--since", options.since)
      }
      args.push(name)
      const result = await runner({ bin: "docker", args })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },
  }
}

export function compose(runner: Runner, files: string[], project?: string) {
  const name = assertProject(project)
  const base = ["compose", ...files.flatMap((file) => ["-f", file]), ...(name ? ["-p", name] : [])]
  return {
    base,

    async ps(): Promise<unknown[]> {
      const result = await runner({ bin: "docker", args: [...base, "ps", "--format", "json"] })
      if (!result.ok) throw new Error(result.stderr || "docker compose ps failed")
      if (result.stdout.trim().startsWith("[")) return JSON.parse(result.stdout) as unknown[]
      return parseJsonLines(result.stdout)
    },

    async services(): Promise<string[]> {
      const result = await runner({ bin: "docker", args: [...base, "config", "--services"] })
      if (!result.ok) throw new Error(result.stderr || "docker compose config --services failed")
      return result.stdout.split("\n").map((line) => line.trim()).filter(Boolean)
    },

    async logs(service?: string, options: { tail?: number } = {}) {
      const tail = parsePositiveInt(options.tail, 200, 5000)
      const args = [...base, "logs", "--no-color", "--tail", String(tail)]
      if (service) args.push(assertName(service, "service name"))
      const result = await runner({ bin: "docker", args })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },
  }
}
