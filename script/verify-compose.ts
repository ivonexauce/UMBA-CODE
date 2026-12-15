#!/usr/bin/env bun
// Runs the real Compose stack with the source-built engine and gateway images,
// asserts engine auth, gateway login, workspace registration and engine
// proxying, then removes the project, volumes and generated secrets.
//
// Build the images first:
//   docker build -f deploy/docker/Dockerfile -t umba-code:dev .
//   docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:dev .
import { randomBytes } from "node:crypto"
import { chmod, mkdir, rm } from "node:fs/promises"
import path from "node:path"
import { checkEngine, checkGateway } from "./verify-http"

const root = path.resolve(import.meta.dir, "..")
process.chdir(root)

const project = process.env.UMBA_COMPOSE_PROJECT ?? "umba-code-verify"
const enginePassword = randomBytes(36).toString("base64")
const gatewayPassword = randomBytes(36).toString("base64")
const secretsDir = "deploy/compose/secrets"
const overlay = process.env.UMBA_COMPOSE_OVERLAY === "prod" ? "deploy/compose/compose.prod.yaml" : "deploy/compose/compose.dev.yaml"
const image = process.env.UMBA_IMAGE ?? "umba-code"
const gatewayImage = process.env.UMBA_GATEWAY_IMAGE ?? "umba-gateway"
const tag = process.env.UMBA_TAG ?? "dev"
const gatewayTag = process.env.UMBA_GATEWAY_TAG ?? tag
const engineRef = `${image}:${tag}`
const gatewayRef = `${gatewayImage}:${gatewayTag}`
const compose = [
  "docker",
  "compose",
  "-f",
  "deploy/compose/compose.yaml",
  "-f",
  overlay,
  "-f",
  "deploy/compose/compose.gateway.yaml",
  "-p",
  project,
]
const env: Record<string, string> = {
  ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
  UMBA_IMAGE: image,
  UMBA_GATEWAY_IMAGE: gatewayImage,
  UMBA_TAG: tag,
  UMBA_GATEWAY_TAG: gatewayTag,
  UMBA_ENGINE_PASSWORD: enginePassword,
  UMBA_GATEWAY_ADMIN_PASSWORD: gatewayPassword,
  UMBA_GATEWAY_DEFAULT_ENGINE_PASSWORD: enginePassword,
  UMBA_GATEWAY_LOOPBACK_PORT: "18090",
  UMBA_GATEWAY_PUBLIC_ORIGIN: "http://localhost:18090",
  UMBA_GATEWAY_ALLOWED_ORIGINS: "http://localhost:18090",
}

type RunOptions = { allowFailure?: boolean; quiet?: boolean }
type RunResult = { stdout: string; stderr: string; code: number }

async function run(command: string[], options: RunOptions = {}): Promise<RunResult> {
  if (!options.quiet) console.log(`\n$ ${command.join(" ")}`)
  const process = Bun.spawn(command, {
    cwd: root,
    env,
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ])
  if (code !== 0 && !options.allowFailure) {
    throw new Error(`${command.join(" ")} failed with exit ${code}\n${stderr || stdout}`)
  }
  return { stdout, stderr, code }
}

async function writeSecret(name: string, value: string): Promise<void> {
  const file = path.join(secretsDir, name)
  await Bun.write(file, value)
  await chmod(file, 0o600)
}

async function cleanup(): Promise<void> {
  await run([...compose, "down", "-v", "--remove-orphans"], { allowFailure: true, quiet: true })
  await rm("gw.cookies", { force: true })
  const volumes = await run(
    ["docker", "volume", "ls", "--filter", `label=com.docker.compose.project=${project}`, "-q"],
    { allowFailure: true, quiet: true },
  )
  if (volumes.stdout.trim()) {
    console.error(`Compose volumes were left behind:\n${volumes.stdout}`)
  }
}

let failed = false
try {
  await run(["docker", "image", "inspect", engineRef, gatewayRef], { quiet: true })

  const up = await run([...compose, "up", "-d", "--no-build", "--wait", "--wait-timeout", "240"])
  if (up.stderr.trim()) console.error(up.stderr.trim())

  await checkEngine("http://127.0.0.1:4096", enginePassword)
  const gateway = await checkGateway("http://127.0.0.1:18090", "owner@example.com", gatewayPassword)
  console.log(`\nCompose smoke passed (database=${gateway.database}, workspace=${gateway.workspaceId}).`)
} catch (error) {
  failed = true
  console.error(`\nCompose smoke failed: ${error instanceof Error ? error.message : String(error)}`)
  const logs = await run([...compose, "logs", "--no-color", "--tail", "120"], { allowFailure: true, quiet: true })
  console.error(logs.stdout)
  console.error(logs.stderr)
} finally {
  await cleanup()
}

if (failed) process.exit(1)
