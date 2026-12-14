#!/usr/bin/env bun
import { join, resolve } from "node:path"
import { createInterface } from "node:readline/promises"
import { Devops } from "./index.ts"
import { loadConfig, loadRequests, requireConfig } from "./store.ts"
import { initConfig } from "./requests.ts"
import { configPath } from "./util.ts"
import { detect } from "./detect.ts"
import { systemRunner } from "./runner.ts"
import type { Role } from "./types.ts"

function flag(name: string): string | undefined {
  const index = Bun.argv.indexOf(`--${name}`)
  return index === -1 ? undefined : Bun.argv[index + 1]
}

function has(name: string): boolean {
  return Bun.argv.includes(`--${name}`)
}

function usage(): never {
  console.log(`umba-devops — local Docker, Compose and Kubernetes control plane

Usage:
  umba-devops init [--project DIR] [--role viewer|operator|admin] [--image-repository REPO]
  umba-devops show
  umba-devops status [--json]
  umba-devops requests [--json]
  umba-devops approve <id> [--confirmation PHRASE]
  umba-devops reject <id> [--reason TEXT]
  umba-devops apply <id>
  umba-devops build --tag TAG [--dockerfile PATH] [--context DIR]
  umba-devops deploy <environment> [--service NAME]
  umba-devops rollback <environment> [--deployment NAME]
  umba-devops down <environment>
  umba-devops audit [--limit N]
  umba-devops mcp

Read commands (JSON output):
  umba-devops docker ps|images|inspect|logs ...
  umba-devops compose <environment> ps|services|logs ...
  umba-devops k8s <environment> get <kind> [--name NAME] [--limit N]
  umba-devops k8s <environment> logs <pod> [--tail N]
  umba-devops k8s <environment> events
  umba-devops k8s <environment> describe <kind> <name>

Production changes: approve and apply require an interactive terminal and the
exact phrase APPROVE PRODUCTION. Approval requires the admin role; applying a
production change requires admin as well.
`)
  process.exit(2)
}

function json(value: unknown) {
  console.log(JSON.stringify(value, null, 2))
}

async function prompt(text: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error("this command requires an interactive terminal")
  const readline = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return await readline.question(text)
  } finally {
    readline.close()
  }
}

async function open(): Promise<Devops> {
  return Devops.open()
}

async function cmdInit() {
  const project = resolve(flag("project") ?? process.cwd())
  const role = (flag("role") ?? "viewer") as Role
  if (!["viewer", "operator", "admin"].includes(role)) throw new Error(`invalid role ${role}`)
  const existing = await loadConfig()
  if (existing && !has("force")) throw new Error(`${configPath()} already exists; pass --force to replace it`)
  const config = await initConfig({
    projectRoot: project,
    role,
    imageRepository: flag("image-repository"),
    environments: {},
  })
  json({ written: configPath(), config })
  console.log(`
Edit environments before requesting changes. Example:

  "environments": {
    "dev": {
      "runtime": "compose",
      "files": ["deploy/compose/compose.yaml", "deploy/compose/compose.dev.yaml"],
      "composeProject": "umba-code"
    },
    "staging": {
      "runtime": "kubernetes",
      "context": "kind-umba-code",
      "namespace": "umba-code-staging",
      "manifest": "deploy/kubernetes/overlays/staging"
    },
    "production": {
      "runtime": "kubernetes",
      "production": true,
      "context": "production-context",
      "namespace": "umba-code",
      "manifest": "deploy/kubernetes/overlays/production"
    }
  }
`)
}

function printRequest(request: Awaited<ReturnType<Devops["createBuildRequest"]>>) {
  json(request)
  console.log(`
Request ${request.id} is pending.${request.production ? " This is a PRODUCTION change." : ""}
Plan: ${request.plan}
An admin must approve it: umba-devops approve ${request.id}
`)
}

async function cmdApprove(id: string) {
  const devops = await open()
  const request = await devops.request(id)
  if (!request) throw new Error(`unknown request ${id}`)
  console.log(`\nRequest ${request.id} (${request.action}, ${request.environment}${request.production ? ", PRODUCTION" : ""})`)
  console.log(`Plan: ${request.plan}\n`)
  if (request.production) {
    const answer = await prompt('Type APPROVE PRODUCTION to approve: ')
    const approved = await devops.approve(id, { confirmation: answer })
    json(approved)
    return
  }
  const answer = await prompt("Approve this change? [y/N] ")
  if (!/^y(es)?$/i.test(answer.trim())) {
    console.log("not approved")
    return
  }
  json(await devops.approve(id))
}

async function cmdApply(id: string) {
  const devops = await open()
  const request = await devops.request(id)
  if (!request) throw new Error(`unknown request ${id}`)
  if (request.production) {
    await prompt('Type APPROVE PRODUCTION to execute this approved production change: ')
  }
  console.log(`applying ${id}: ${request.plan}`)
  json(await devops.apply(id))
}

async function cmdRead(devops: Devops) {
  const [, area, ...rest] = Bun.argv.slice(2)
  if (area === "docker") {
    const [action, name] = rest
    if (action === "ps") return json(await devops.docker.ps(Number(flag("limit") ?? 50)))
    if (action === "images") return json(await devops.docker.images(Number(flag("limit") ?? 50)))
    if (action === "inspect" && name) return json(await devops.docker.inspect(name))
    if (action === "logs" && name) {
      return json(await devops.docker.logs(name, { tail: Number(flag("tail") ?? 200), since: flag("since") }))
    }
    usage()
  }
  if (area === "compose") {
    const [environmentName, action, service] = rest
    if (!environmentName) usage()
    const compose = devops.compose(environmentName)
    if (action === "ps") return json(await compose.ps())
    if (action === "services") return json(await compose.services())
    if (action === "logs") return json(await compose.logs(service, { tail: Number(flag("tail") ?? 200) }))
    usage()
  }
  if (area === "k8s") {
    const [environmentName, action, ...args] = rest
    if (!environmentName) usage()
    const kube = devops.kube(environmentName)
    const namespace = devops.namespace(environmentName)
    if (action === "get") {
      const [kind] = args
      if (!kind) usage()
      return json(await kube.get(kind, namespace, { name: flag("name"), limit: Number(flag("limit") ?? 100) }))
    }
    if (action === "logs") {
      const [pod] = args
      if (!pod) usage()
      return json(await kube.logs(pod, namespace, { tail: Number(flag("tail") ?? 200), container: flag("container") }))
    }
    if (action === "events") return json({ events: await kube.events(namespace, Number(flag("limit") ?? 60)) })
    if (action === "describe") {
      const [kind, name] = args
      if (!kind || !name) usage()
      return json(await kube.describe(kind, name, namespace))
    }
    if (action === "status") {
      const [deployment] = args
      return json(await kube.rolloutStatus(deployment ?? "umba-code", namespace))
    }
    if (action === "history") {
      const [deployment] = args
      return json(await kube.rolloutHistory(deployment ?? "umba-code", namespace))
    }
    usage()
  }
  if (area === "contexts") {
    return json(await devops.contexts())
  }
  usage()
}

async function main() {
  const [command, ...args] = Bun.argv.slice(2)
  if (!command) usage()

  if (command === "init") return cmdInit()
  if (command === "show") return json(await requireConfig())
  if (command === "mcp") {
    const { runMcp } = await import("./mcp.ts")
    return runMcp()
  }
  if (command === "status") {
    const capabilities = await detect(systemRunner())
    const config = await loadConfig()
    if (!config) {
      json({ configured: false, configPath: configPath(), capabilities })
      return
    }
    const all = await loadRequests()
    const summary = {
      pending: all.filter((request) => request.status === "pending").length,
      approved: all.filter((request) => request.status === "approved").length,
      failed: all.filter((request) => request.status === "failed").length,
    }
    return json({ configured: true, configPath: configPath(), role: config.role, capabilities, requests: summary })
  }
  if (command === "requests") return json(await (await import("./store.ts")).loadRequests())
  if (command === "approve") {
    if (!args[0]) usage()
    return cmdApprove(args[0])
  }
  if (command === "reject") {
    if (!args[0]) usage()
    const devops = await open()
    return json(await devops.reject(args[0], flag("reason")))
  }
  if (command === "apply") {
    if (!args[0]) usage()
    return cmdApply(args[0])
  }
  if (command === "build") {
    const devops = await open()
    const tag = flag("tag")
    if (!tag) throw new Error("--tag is required")
    return printRequest(await devops.createBuildRequest({ tag, dockerfile: flag("dockerfile"), context: flag("context") }))
  }
  if (command === "deploy") {
    const devops = await open()
    if (!args[0]) usage()
    return printRequest(await devops.createDeployRequest(args[0], flag("service")))
  }
  if (command === "rollback") {
    const devops = await open()
    if (!args[0]) usage()
    return printRequest(await devops.createRollbackRequest(args[0], flag("deployment")))
  }
  if (command === "down") {
    const devops = await open()
    if (!args[0]) usage()
    return printRequest(await devops.createDownRequest(args[0]))
  }
  if (command === "audit") {
    const limit = Number(flag("limit") ?? 100)
    const devops = await open()
    return json(await devops.audit(limit))
  }
  if (["docker", "compose", "k8s", "contexts"].includes(command)) {
    const devops = await open()
    return cmdRead(devops)
  }
  usage()
}

main().catch((cause) => {
  console.error(`umba-devops: ${(cause as Error).message}`)
  process.exit(1)
})
