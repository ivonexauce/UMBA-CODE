export type Role = "viewer" | "operator" | "admin"

export type Runtime = "docker" | "compose" | "kubernetes"

export type EnvironmentConfig = {
  runtime: Runtime
  production?: boolean
  /** Kubernetes context name. Never inferred from the caller. */
  context?: string
  namespace?: string
  /** Kustomize directory, relative to the project root. */
  manifest?: string
  /** Compose files, relative to the project root. */
  files?: string[]
  composeProject?: string
  /** Service names that deploy actions may touch. Empty means every service. */
  services?: string[]
}

export type Config = {
  version: 1
  role: Role
  /** Project root all paths and commands are confined to. */
  projectRoot: string
  environments: Record<string, EnvironmentConfig>
  /** Kubernetes contexts the configured environments may use. */
  allowedContexts?: string[]
  /** Namespaces read tools may inspect outside configured environments. */
  allowedNamespaces?: string[]
  /** Tag prefix for images built by this tool, for example ghcr.io/org/umba-code. */
  imageRepository?: string
  actor?: string
}

export type CommandResult = {
  ok: boolean
  code: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
}

export type CommandSpec = {
  bin: string
  args: string[]
  cwd?: string
  timeoutMs?: number
  /** Extra environment values; everything else is inherited from an allowlist. */
  env?: Record<string, string>
}

export type Runner = (spec: CommandSpec) => Promise<CommandResult>

export type RequestAction = "build" | "deploy" | "rollback" | "down"

export type RequestStatus = "pending" | "approved" | "rejected" | "executing" | "succeeded" | "failed" | "expired"

export type ChangeRequest = {
  id: string
  action: RequestAction
  environment: string
  runtime: Runtime
  production: boolean
  plan: string
  argv: Array<{ bin: string; args: string[] }>
  createdAt: string
  expiresAt: string
  status: RequestStatus
  approvedBy?: string
  approvedAt?: string
  executedAt?: string
  finishedAt?: string
  exitCode?: number | null
  output?: string
  error?: string
}

export type Capabilities = {
  docker: { available: boolean; version?: string }
  compose: { available: boolean; version?: string }
  kubectl: { available: boolean; version?: string; context?: string }
  helm: { available: boolean; version?: string }
  kind: { available: boolean; version?: string }
}

export type AuditEntry = {
  at: string
  actor: string
  role: Role
  action: string
  target?: string
  environment?: string
  requestId?: string
  ok: boolean
  code?: number | null
  durationMs?: number
  detail?: string
}
