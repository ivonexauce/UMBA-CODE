import type { Capabilities, Runner } from "./types.ts"

async function version(runner: Runner, bin: string, args: string[], pick?: (out: string) => string) {
  const result = await runner({ bin, args, timeoutMs: 10_000 })
  if (!result.ok) return undefined
  const text = result.stdout.trim()
  return pick ? pick(text) : text.split("\n")[0]
}

export async function detect(runner: Runner): Promise<Capabilities> {
  const [docker, compose, kubectl, helm, kind, context] = await Promise.all([
    version(runner, "docker", ["version", "--format", "{{.Server.Version}}"]),
    version(runner, "docker", ["compose", "version", "--short"]),
    version(runner, "kubectl", ["version", "--client", "-o", "json"], (text) => {
      try {
        const parsed = JSON.parse(text) as { clientVersion?: { gitVersion?: string } }
        return parsed.clientVersion?.gitVersion ?? "unknown"
      } catch {
        return "unknown"
      }
    }),
    version(runner, "helm", ["version", "--short"]),
    version(runner, "kind", ["version"], (text) => text.match(/v?\d+\.\d+\.\d+/)?.[0] ?? "unknown"),
    version(runner, "kubectl", ["config", "current-context"]),
  ])
  return {
    docker: { available: docker !== undefined, version: docker },
    compose: { available: compose !== undefined && docker !== undefined, version: compose },
    kubectl: { available: kubectl !== undefined, version: kubectl, context: context || undefined },
    helm: { available: helm !== undefined, version: helm },
    kind: { available: kind !== undefined, version: kind },
  }
}
