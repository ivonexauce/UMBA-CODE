import type { Capabilities, ChangeRequest, Config, Runner } from "./types.ts"
import { detect } from "./detect.ts"
import { compose, docker } from "./docker.ts"
import { kubernetes } from "./kubernetes.ts"
import { assertContext, assertNamespace, environment, composeFiles, assertPermission } from "./policy.ts"
import { requireConfig } from "./store.ts"
import {
  applyRequest,
  approveRequest,
  createBuildRequest,
  createEnvironmentRequest,
  rejectRequest,
  requestById,
} from "./requests.ts"
import { readAudit } from "./store.ts"
import { systemRunner } from "./runner.ts"

export class Devops {
  constructor(
    readonly config: Config,
    readonly runner: Runner = systemRunner(),
  ) {}

  static async open(runner?: Runner): Promise<Devops> {
    return new Devops(await requireConfig(), runner ?? systemRunner())
  }

  status(): Promise<Capabilities> {
    return detect(this.runner)
  }

  docker = {
    ps: (limit?: number) => docker(this.runner).ps(limit),
    images: (limit?: number) => docker(this.runner).images(limit),
    inspect: (name: string) => docker(this.runner).inspect(name),
    logs: (name: string, options?: { tail?: number; since?: string }) => docker(this.runner).logs(name, options),
  }

  compose(environmentName: string) {
    assertPermission(this.config, "read")
    const files = composeFiles(this.config, environmentName)
    const env = environment(this.config, environmentName)
    return compose(this.runner, files, env.composeProject)
  }

  composeEnvironment(environmentName: string) {
    return environment(this.config, environmentName)
  }

  kube(environmentName: string) {
    assertPermission(this.config, "read")
    const env = environment(this.config, environmentName)
    if (env.runtime !== "kubernetes") throw new Error(`environment ${environmentName} is not Kubernetes`)
    return kubernetes(this.runner, assertContext(this.config, environmentName))
  }

  namespace(environmentName: string) {
    const env = environment(this.config, environmentName)
    return assertNamespace(this.config, environmentName, env.namespace)
  }

  async contexts(): Promise<string[]> {
    const result = await this.runner({ bin: "kubectl", args: ["config", "get-contexts", "-o", "name"] })
    if (!result.ok) throw new Error(result.stderr || "kubectl contexts failed")
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
  }

  async createBuildRequest(input: { tag: string; dockerfile?: string; context?: string }): Promise<ChangeRequest> {
    return createBuildRequest(this.config, input)
  }

  createDeployRequest(environmentName: string, service?: string): Promise<ChangeRequest> {
    return createEnvironmentRequest(this.config, "deploy", environmentName, { service })
  }

  createRollbackRequest(environmentName: string, deployment?: string): Promise<ChangeRequest> {
    return createEnvironmentRequest(this.config, "rollback", environmentName, { deployment })
  }

  createDownRequest(environmentName: string): Promise<ChangeRequest> {
    return createEnvironmentRequest(this.config, "down", environmentName)
  }

  approve(id: string, options?: { confirmation?: string; approver?: string }): Promise<ChangeRequest> {
    return approveRequest(this.config, id, options)
  }

  reject(id: string, reason?: string): Promise<ChangeRequest> {
    return rejectRequest(this.config, id, reason)
  }

  apply(id: string): Promise<ChangeRequest> {
    return applyRequest(this.config, id, this.runner)
  }

  request(id: string): Promise<ChangeRequest | undefined> {
    return requestById(id)
  }

  audit(limit?: number) {
    return readAudit(limit)
  }
}

export { detect, systemRunner }
export type * from "./types.ts"
