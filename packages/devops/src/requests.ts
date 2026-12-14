import { stat } from "node:fs/promises"
import { open, readFile, unlink } from "node:fs/promises"
import type { ChangeRequest, Config, EnvironmentConfig, RequestAction, Runner } from "./types.ts"
import { appendAudit, loadRequests, saveConfig, saveRequests, updateRequest } from "./store.ts"
import {
  assertContext,
  assertNamespace,
  assertPermission,
  assertProductionConfirmation,
  assertService,
  assertTag,
  composeFiles,
  environment,
  projectFile,
} from "./policy.ts"
import { lockPath, randomId, nowIso, redact, safeRelativePath } from "./util.ts"

const REQUEST_TTL_MS = 60 * 60 * 1000
const BUILD_TIMEOUT_MS = 30 * 60 * 1000
const DEPLOY_TIMEOUT_MS = 15 * 60 * 1000

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function deploymentName(env: EnvironmentConfig): string {
  return env.services?.[0] ?? "umba-code"
}

export type BuildPlan = { tag: string; dockerfile: string; context: string }

export async function planBuild(
  config: Config,
  input: { tag: string; dockerfile?: string; context?: string },
): Promise<{ argv: Array<{ bin: string; args: string[] }>; plan: string; tag: string }> {
  assertPermission(config, "build")
  const tag = assertTag(config, input.tag)
  const dockerfile = projectFile(config, safeRelativePath(config.projectRoot, input.dockerfile ?? "deploy/docker/Dockerfile"))
  const context = projectFile(config, safeRelativePath(config.projectRoot, input.context ?? "."))
  if (!(await fileExists(dockerfile))) throw new Error(`Dockerfile not found: ${dockerfile}`)
  const args = ["build", "-f", dockerfile, "-t", tag, context]
  return {
    tag,
    plan: `docker ${args.join(" ")}`,
    argv: [{ bin: "docker", args }],
  }
}

async function planEnvironment(
  config: Config,
  action: Exclude<RequestAction, "build">,
  environmentName: string,
  options: { service?: string; deployment?: string; message?: string } = {},
): Promise<{ env: EnvironmentConfig; argv: Array<{ bin: string; args: string[] }>; plan: string }> {
  assertPermission(config, action === "rollback" ? "rollback" : action === "down" ? "down" : "deploy")
  const env = environment(config, environmentName)

  if (action === "rollback") {
    if (env.runtime !== "kubernetes") throw new Error("rollback is only implemented for Kubernetes environments")
    const context = assertContext(config, environmentName)
    const namespace = assertNamespace(config, environmentName, env.namespace)
    const deployment = options.deployment ?? deploymentName(env)
    const args = [
      "--context",
      context,
      "-n",
      namespace,
      "rollout",
      "undo",
      `deployment/${deployment}`,
    ]
    return { env, plan: `kubectl ${args.join(" ")}`, argv: [{ bin: "kubectl", args }] }
  }

  if (env.runtime === "kubernetes") {
    const context = assertContext(config, environmentName)
    const namespace = assertNamespace(config, environmentName, env.namespace)
    if (!env.manifest) throw new Error(`environment ${environmentName} has no manifest directory`)
    const manifest = projectFile(config, safeRelativePath(config.projectRoot, env.manifest))
    if (!(await fileExists(manifest))) throw new Error(`manifest directory not found: ${manifest}`)
    const apply = ["--context", context, "-n", namespace, "apply", "-k", manifest]
    if (action === "down") throw new Error("down is not supported for Kubernetes; use rollback or an approved manifest change")
    return { env, plan: `kubectl ${apply.join(" ")}`, argv: [{ bin: "kubectl", args: apply }] }
  }

  if (env.runtime === "compose") {
    const files = composeFiles(config, environmentName)
    const base = ["compose", ...files.flatMap((file) => ["-f", file]), ...(env.composeProject ? ["-p", env.composeProject] : [])]
    const service = assertService(env, options.service)
    if (action === "deploy") {
      const args = [...base, "up", "-d", "--remove-orphans", ...(service ? [service] : [])]
      return { env, plan: `docker ${args.join(" ")}`, argv: [{ bin: "docker", args }] }
    }
    if (action === "down") {
      const args = [...base, "down", "--remove-orphans"]
      return { env, plan: `docker ${args.join(" ")}`, argv: [{ bin: "docker", args }] }
    }
    throw new Error("rollback is not supported for Compose environments")
  }

  throw new Error(`environment ${environmentName} does not support ${action}`)
}

export async function createBuildRequest(config: Config, input: { tag: string; dockerfile?: string; context?: string }): Promise<ChangeRequest> {
  const planned = await planBuild(config, input)
  return persistRequest(config, "build", { runtime: "docker", production: false }, planned.plan, planned.argv, "local")
}

export async function createEnvironmentRequest(
  config: Config,
  action: Exclude<RequestAction, "build">,
  environmentName: string,
  options: { service?: string; deployment?: string } = {},
): Promise<ChangeRequest> {
  const planned = await planEnvironment(config, action, environmentName, options)
  assertPermission(config, "request")
  return persistRequest(
    config,
    action,
    planned.env,
    planned.plan,
    planned.argv,
    environmentName,
  )
}

async function persistRequest(
  config: Config,
  action: RequestAction,
  env: Pick<EnvironmentConfig, "runtime" | "production">,
  plan: string,
  argv: Array<{ bin: string; args: string[] }>,
  environmentName: string,
): Promise<ChangeRequest> {
  const requests = await loadRequests()
  const request: ChangeRequest = {
    id: randomId(),
    action,
    environment: environmentName,
    runtime: env.runtime,
    production: env.production === true,
    plan,
    argv,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + REQUEST_TTL_MS).toISOString(),
    status: "pending",
  }
  requests.push(request)
  await saveRequests(requests)
  await appendAudit({
    action: `request.${action}`,
    environment: request.environment,
    requestId: request.id,
    ok: true,
    detail: plan,
  })
  return request
}

export async function approveRequest(
  config: Config,
  id: string,
  options: { confirmation?: string; approver?: string } = {},
): Promise<ChangeRequest> {
  assertPermission(config, "approve")
  const requests = await loadRequests()
  const request = requests.find((item) => item.id === id)
  if (!request) throw new Error(`unknown request ${id}`)
  if (request.status !== "pending") throw new Error(`request ${id} is ${request.status}`)
  if (Date.parse(request.expiresAt) < Date.now()) {
    await updateRequest(id, (current) => ({ ...current, status: "expired" }))
    throw new Error(`request ${id} expired`)
  }
  if (request.action !== "build") {
    const env = environment(config, request.environment)
    assertProductionConfirmation({ ...env, production: request.production }, options.confirmation ?? "")
  }
  const approved = await updateRequest(id, (current) => ({
    ...current,
    status: "approved",
    approvedBy: options.approver ?? config.actor ?? process.env.USER ?? "operator",
    approvedAt: nowIso(),
  }))
  await appendAudit({
    action: "request.approve",
    environment: request.environment,
    requestId: id,
    ok: true,
    detail: request.plan,
  })
  return approved
}

export async function rejectRequest(config: Config, id: string, reason?: string): Promise<ChangeRequest> {
  assertPermission(config, "approve")
  const rejected = await updateRequest(id, (current) => {
    if (current.status !== "pending") throw new Error(`request ${id} is ${current.status}`)
    return { ...current, status: "rejected", error: reason ?? "rejected by operator" }
  })
  await appendAudit({
    action: "request.reject",
    environment: rejected.environment,
    requestId: id,
    ok: true,
    detail: reason,
  })
  return rejected
}

async function acquireLock(): Promise<() => Promise<void>> {
  const path = lockPath()
  const handle = await open(path, "wx", 0o600).catch((cause) => {
    if ((cause as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error(`another apply is running (lock ${path}); remove it only if no apply is active`)
    }
    throw cause
  })
  await handle.writeFile(`${process.pid} ${nowIso()}\n`)
  await handle.close()
  return async () => {
    await unlink(path).catch(() => {})
  }
}

export async function applyRequest(
  config: Config,
  id: string,
  runner: Runner,
): Promise<ChangeRequest> {
  assertPermission(config, "deploy")
  const requests = await loadRequests()
  const request = requests.find((item) => item.id === id)
  if (!request) throw new Error(`unknown request ${id}`)
  if (request.status !== "approved") throw new Error(`request ${id} is ${request.status}, not approved`)
  if (Date.parse(request.expiresAt) < Date.now()) {
    await updateRequest(id, (current) => ({ ...current, status: "expired" }))
    throw new Error(`request ${id} expired`)
  }
  if (request.production) assertPermission(config, "approve")

  const release = await acquireLock()
  try {
    await updateRequest(id, (current) => ({ ...current, status: "executing", executedAt: nowIso() }))
    const outputs: string[] = []
    let code: number | null = 0
    let ok = true
    for (const command of request.argv) {
      const result = await runner({
        bin: command.bin,
        args: command.args,
        cwd: config.projectRoot,
        timeoutMs: request.action === "build" ? BUILD_TIMEOUT_MS : DEPLOY_TIMEOUT_MS,
      })
      outputs.push(`$ ${command.bin} ${command.args.join(" ")}\n${result.stdout}${result.stderr}`)
      code = result.code
      if (!result.ok) {
        ok = false
        break
      }
    }
    const finished = await updateRequest(id, (current) => ({
      ...current,
      status: ok ? "succeeded" : "failed",
      finishedAt: nowIso(),
      exitCode: code,
      output: redact(outputs.join("\n\n")).slice(0, 100_000),
      error: ok ? undefined : `command exited with ${code ?? "timeout"}`,
    }))
    await appendAudit({
      action: `request.apply.${request.action}`,
      environment: request.environment,
      requestId: id,
      ok,
      code,
      detail: request.plan,
    })
    return finished
  } catch (cause) {
    await updateRequest(id, (current) => ({
      ...current,
      status: "failed",
      finishedAt: nowIso(),
      error: (cause as Error).message,
    })).catch(() => {})
    await appendAudit({
      action: `request.apply.${request.action}`,
      environment: request.environment,
      requestId: id,
      ok: false,
      detail: (cause as Error).message,
    })
    throw cause
  } finally {
    await release()
  }
}

export async function initConfig(input: {
  projectRoot: string
  role?: Config["role"]
  environments?: Config["environments"]
  imageRepository?: string
  actor?: string
}): Promise<Config> {
  const config: Config = {
    version: 1,
    role: input.role ?? "viewer",
    projectRoot: input.projectRoot,
    environments: input.environments ?? {},
    imageRepository: input.imageRepository,
    actor: input.actor ?? process.env.USER,
  }
  await saveConfig(config)
  return config
}

export async function requestById(id: string): Promise<ChangeRequest | undefined> {
  return (await loadRequests()).find((request) => request.id === id)
}

export async function readLock(): Promise<string | undefined> {
  try {
    return await readFile(lockPath(), "utf8")
  } catch {
    return undefined
  }
}

