import type { Config, EnvironmentConfig, Role } from "./types.ts"
import { safeRelativePath } from "./util.ts"

const ROLE_RANK: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 }

export type Permission =
  | "read"
  | "build"
  | "deploy"
  | "rollback"
  | "down"
  | "request"
  | "approve"
  | "configure"

const PERMISSIONS: Record<Permission, Role> = {
  read: "viewer",
  build: "operator",
  deploy: "operator",
  rollback: "operator",
  down: "operator",
  request: "operator",
  approve: "admin",
  configure: "admin",
}

export function can(config: Config, permission: Permission): boolean {
  return ROLE_RANK[config.role] >= ROLE_RANK[PERMISSIONS[permission]]
}

export function assertPermission(config: Config, permission: Permission): void {
  if (!can(config, permission)) {
    throw new Error(`role ${config.role} cannot ${permission}; requires ${PERMISSIONS[permission]}`)
  }
}

export function environment(config: Config, name: string): EnvironmentConfig {
  const value = config.environments[name]
  if (!value) throw new Error(`unknown environment ${name}; configure it in ${config.projectRoot === "" ? "devops config" : "devops.json"}`)
  return value
}

export function assertProductionConfirmation(env: EnvironmentConfig, confirmation: string): void {
  if (!env.production) return
  const expected = "APPROVE PRODUCTION"
  if (confirmation.trim() !== expected) {
    throw new Error(`production changes require the exact confirmation phrase: ${expected}`)
  }
}

export function projectFile(config: Config, relative: string): string {
  const root = config.projectRoot.replace(/\/+$/, "")
  if (relative === "" || relative === ".") return root || "/"
  const clean = safeRelativePath(config.projectRoot, relative)
  return clean ? `${root}/${clean}` : root || "/"
}

export function assertNamespace(config: Config, environmentName: string, namespace: string | undefined): string {
  const env = environment(config, environmentName)
  if (env.namespace) {
    if (!namespace || namespace !== env.namespace) {
      throw new Error(`environment ${environmentName} is pinned to namespace ${env.namespace}`)
    }
    return env.namespace
  }
  if (!namespace) throw new Error("namespace is required")
  if (!config.allowedNamespaces?.includes(namespace)) {
    throw new Error(`namespace ${namespace} is not in allowedNamespaces`)
  }
  return namespace
}

export function assertContext(config: Config, environmentName: string): string {
  const env = environment(config, environmentName)
  if (!env.context) throw new Error(`environment ${environmentName} has no Kubernetes context`)
  if (config.allowedContexts && !config.allowedContexts.includes(env.context)) {
    throw new Error(`context ${env.context} is not in allowedContexts`)
  }
  return env.context
}

export function composeFiles(config: Config, environmentName: string): string[] {
  const env = environment(config, environmentName)
  if (env.runtime !== "compose") throw new Error(`environment ${environmentName} is not a Compose environment`)
  if (!env.files?.length) throw new Error(`environment ${environmentName} has no Compose files`)
  return env.files.map((file) => projectFile(config, file))
}

export function assertService(env: EnvironmentConfig, service: string | undefined): string | undefined {
  if (!service) return undefined
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(service)) throw new Error("invalid service name")
  if (env.services?.length && !env.services.includes(service)) {
    throw new Error(`service ${service} is not allowed in this environment`)
  }
  return service
}

export function assertTag(config: Config, tag: string): string {
  if (!/^[a-z0-9][a-z0-9._/-]*(?::[A-Za-z0-9._-]{1,128})?$/.test(tag)) throw new Error(`invalid image tag: ${tag}`)
  if (tag.includes("..") || tag.includes("//")) throw new Error(`invalid image tag: ${tag}`)
  // A bare version such as v1.0.0 is placed in the configured repository.
  // A name with a tag (umba-code:dev) or a full repository path is used as-is.
  if (!config.imageRepository) return tag
  if (tag.includes("/") || tag.includes(":")) return tag
  return `${config.imageRepository}:${tag}`
}
