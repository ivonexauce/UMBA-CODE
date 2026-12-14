import type { Runner } from "./types.ts"
import { parsePositiveInt } from "./util.ts"

const KINDS = {
  pods: "pods",
  deployments: "deployments",
  replicasets: "replicasets",
  statefulsets: "statefulsets",
  daemonsets: "daemonsets",
  services: "services",
  ingresses: "ingresses",
  events: "events",
  jobs: "jobs",
  cronjobs: "cronjobs",
} as const

export type Kind = keyof typeof KINDS
const NAMES = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/
const CONTEXT = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,252}$/
const NAMESPACE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/

export function assertKind(kind: string): Kind {
  if (!(kind in KINDS)) throw new Error(`unsupported resource kind: ${kind}`)
  return kind as Kind
}

export function assertContext(context: string): string {
  if (!CONTEXT.test(context)) throw new Error(`invalid Kubernetes context: ${context}`)
  return context
}

export function assertNamespace(namespace: string): string {
  if (!NAMESPACE.test(namespace)) throw new Error(`invalid namespace: ${namespace}`)
  return namespace
}

function assertName(name: string): string {
  if (!NAMES.test(name)) throw new Error(`invalid resource name: ${name}`)
  return name
}

/** Strip noisy or sensitive fields from kubectl JSON. Secret data is never fetched. */
function sanitize(value: unknown, key?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitize(item))
  if (!value || typeof value !== "object") {
    if (key && /token|password|secret|api[_-]?key|authorization/i.test(key)) return "[redacted]"
    return value
  }
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [childKey, child] of Object.entries(record)) {
    if (childKey === "managedFields") continue
    if (childKey === "metadata" && child && typeof child === "object") {
      const metadata = { ...(child as Record<string, unknown>) }
      delete metadata.managedFields
      const annotations = metadata.annotations
      if (annotations && typeof annotations === "object") {
        const copy = { ...(annotations as Record<string, unknown>) }
        if ("kubectl.kubernetes.io/last-applied-configuration" in copy) {
          copy["kubectl.kubernetes.io/last-applied-configuration"] = "[omitted]"
        }
        metadata.annotations = copy
      }
      out.metadata = sanitize(metadata)
      continue
    }
    if (childKey === "data" || childKey === "stringData") {
      out[childKey] = "[redacted: secrets are not readable through this tool]"
      continue
    }
    if (childKey === "Env" || childKey === "env") {
      out[childKey] = child
      continue
    }
    out[childKey] = sanitize(child, childKey)
  }
  return out
}

export function kubernetes(runner: Runner, context: string) {
  const ctx = assertContext(context)
  const prefix = ["--context", ctx]

  return {
    context: ctx,

    async get(kind: string, namespace: string, options: { name?: string; limit?: number } = {}) {
      const resource = assertKind(kind)
      const ns = assertNamespace(namespace)
      const limit = parsePositiveInt(options.limit, 100, 500)
      const args = [...prefix, "-n", ns, "get", KINDS[resource]]
      if (options.name) args.push(assertName(options.name))
      args.push("-o", "json")
      const result = await runner({ bin: "kubectl", args, timeoutMs: 30_000 })
      if (!result.ok) throw new Error(result.stderr || `kubectl get ${resource} failed`)
      const parsed = JSON.parse(result.stdout) as { items?: unknown[] }
      const items = Array.isArray(parsed.items) ? parsed.items.slice(0, limit) : [parsed]
      return { kind: resource, namespace: ns, count: items.length, items: sanitize(items) }
    },

    async logs(
      pod: string,
      namespace: string,
      options: { tail?: number; container?: string; previous?: boolean; since?: string } = {},
    ) {
      const ns = assertNamespace(namespace)
      const name = assertName(pod)
      const tail = parsePositiveInt(options.tail, 200, 5000)
      const args = [...prefix, "-n", ns, "logs", name, "--all-containers=true", "--prefix", "--tail", String(tail)]
      if (options.container) args.push("-c", assertName(options.container))
      if (options.previous) args.push("--previous")
      if (options.since) {
        if (!/^[0-9]{1,10}[smh]?$/.test(options.since)) throw new Error("invalid since duration")
        args.push("--since", options.since)
      }
      const result = await runner({ bin: "kubectl", args, timeoutMs: 30_000 })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },

    async events(namespace: string, limit = 60) {
      const ns = assertNamespace(namespace)
      const count = parsePositiveInt(limit, 60, 300)
      const result = await runner({
        bin: "kubectl",
        args: [...prefix, "-n", ns, "get", "events", "--sort-by=.lastTimestamp"],
        timeoutMs: 30_000,
      })
      if (!result.ok) throw new Error(result.stderr || "kubectl events failed")
      const lines = result.stdout.split("\n")
      return lines.slice(0, 1).concat(lines.slice(1).slice(-count)).join("\n")
    },

    async describe(kind: string, name: string, namespace: string) {
      const resource = assertKind(kind)
      if (resource === "events") throw new Error("describe is not available for events")
      const ns = assertNamespace(namespace)
      const result = await runner({
        bin: "kubectl",
        args: [...prefix, "-n", ns, "describe", KINDS[resource], assertName(name)],
        timeoutMs: 30_000,
      })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },

    async rolloutStatus(deployment: string, namespace: string) {
      const ns = assertNamespace(namespace)
      const result = await runner({
        bin: "kubectl",
        args: [...prefix, "-n", ns, "rollout", "status", `deployment/${assertName(deployment)}`, "--timeout=30s"],
        timeoutMs: 40_000,
      })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },

    async rolloutHistory(deployment: string, namespace: string) {
      const ns = assertNamespace(namespace)
      const result = await runner({
        bin: "kubectl",
        args: [...prefix, "-n", ns, "rollout", "history", `deployment/${assertName(deployment)}`],
      })
      return { ok: result.ok, output: [result.stdout, result.stderr].filter(Boolean).join("\n") }
    },

    async contexts() {
      const result = await runner({ bin: "kubectl", args: ["config", "get-contexts", "-o", "name"] })
      if (!result.ok) throw new Error(result.stderr || "kubectl contexts failed")
      return result.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    },
  }
}
