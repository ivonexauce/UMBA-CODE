#!/usr/bin/env bun
// Deploys the local Kustomize overlay into a disposable kind cluster and
// verifies the real engine and gateway: image startup, PVC binding, pod
// readiness, engine authentication, gateway login and engine proxying.
//
// The caller creates the cluster first:
//   kind create cluster --name umba-code --config deploy/kubernetes/kind-config.yaml
//   docker build -f deploy/docker/Dockerfile -t ghcr.io/umba-consulting-engineers/umba-code:dev .
//   docker build -f deploy/docker/gateway.Dockerfile -t ghcr.io/umba-consulting-engineers/umba-gateway:dev .
//   kind load docker-image ghcr.io/umba-consulting-engineers/umba-code:dev --name umba-code
//   kind load docker-image ghcr.io/umba-consulting-engineers/umba-gateway:dev --name umba-code
//   bun script/verify-kind.ts
import { randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { checkEngine, checkGateway, waitForReady } from "./verify-http"

const root = path.resolve(import.meta.dir, "..")
process.chdir(root)

const namespace = "umba-code-local"
const cluster = process.env.KIND_CLUSTER_NAME ?? "umba-code"
const nodeContainer = `${cluster}-control-plane`
const context = `kind-${cluster}`
const kubectl = (...args: string[]) => ["kubectl", "--context", context, ...args]
const overlay = "deploy/kubernetes/overlays/local"
const enginePassword = randomBytes(36).toString("base64")
const gatewayPassword = randomBytes(36).toString("base64")
const encryptionKey = randomBytes(32).toString("base64")
const engineBase = "http://127.0.0.1:14096"
const gatewayBase = "http://127.0.0.1:18092"
const temp = await mkdtemp(path.join(tmpdir(), "umba-kind-verify-"))

type RunOptions = { allowFailure?: boolean; quiet?: boolean }
type RunResult = { stdout: string; stderr: string; code: number }

async function run(command: string[], options: RunOptions = {}): Promise<RunResult> {
  if (!options.quiet) console.log(`\n$ ${command.join(" ")}`)
  const process = Bun.spawn(command, { cwd: root, stdout: "pipe", stderr: "pipe" })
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

async function applyGenerated(command: string[]): Promise<void> {
  const manifest = await run(command, { quiet: true })
  const file = path.join(temp, `${randomBytes(6).toString("hex")}.yaml`)
  await Bun.write(file, manifest.stdout)
  await run(kubectl("apply", "-f", file), { quiet: true })
}

function portForward(service: string, mapping: string) {
  return Bun.spawn(kubectl("-n", namespace, "port-forward", `service/${service}`, mapping, "--address", "127.0.0.1"), {
    cwd: root,
    stdout: "ignore",
    stderr: "pipe",
  })
}

async function stop(process: ReturnType<typeof portForward> | undefined): Promise<void> {
  if (!process) return
  process.kill()
  await Promise.race([process.exited, Bun.sleep(5000)])
}

let failed = false
let engineForward: ReturnType<typeof portForward> | undefined
let gatewayForward: ReturnType<typeof portForward> | undefined
try {
  await run(kubectl("cluster-info"), { quiet: true })
  // hostPath volumes are created by the kubelet as root. The local overlay is
  // kind-only, so give the node's directories to the fixed pod UID first.
  await run(
    [
      "docker",
      "exec",
      nodeContainer,
      "sh",
      "-c",
      "rm -rf /var/lib/umba-kind/data /var/lib/umba-kind/workspace /var/lib/umba-kind/backup /var/lib/umba-kind/gateway && mkdir -p /var/lib/umba-kind/data /var/lib/umba-kind/workspace /var/lib/umba-kind/backup /var/lib/umba-kind/gateway && chown -R 10001:10001 /var/lib/umba-kind",
    ],
    { quiet: true },
  )

  // A failed attempt can leave a released claim or a hostPath volume behind;
  // the PV controller cannot delete hostPath data, so reclaim them explicitly.
  await run(kubectl("delete", "namespace", namespace, "--ignore-not-found", "--wait=true", "--timeout=120s"), {
    quiet: true,
  })
  await run(
    kubectl(
      "delete",
      "pv",
      "umba-code-data-local",
      "umba-code-workspace-local",
      "umba-code-backup-local",
      "umba-gateway-data-local",
      "--ignore-not-found",
      "--wait=true",
    ),
    { quiet: true },
  )

  await applyGenerated(kubectl("create", "namespace", namespace, "--dry-run=client", "-o", "yaml"))
  await applyGenerated(
    kubectl(
      "-n",
      namespace,
      "create",
      "secret",
      "generic",
      "umba-code-server-password",
      `--from-literal=password=${enginePassword}`,
      "--dry-run=client",
      "-o",
      "yaml",
    ),
  )
  await applyGenerated(
    kubectl(
      "-n",
      namespace,
      "create",
      "secret",
      "generic",
      "umba-gateway-secrets",
      `--from-literal=gateway_admin_password=${gatewayPassword}`,
      `--from-literal=gateway_encryption_key=${encryptionKey}`,
      `--from-literal=opencode_password=${enginePassword}`,
      "--dry-run=client",
      "-o",
      "yaml",
    ),
  )

  await run(kubectl("apply", "-k", overlay))
  await run(kubectl("-n", namespace, "rollout", "status", "deployment/umba-code", "--timeout=8m"))
  await run(kubectl("-n", namespace, "rollout", "status", "deployment/umba-gateway", "--timeout=5m"))
  await run(kubectl("-n", namespace, "get", "pods", "-o", "wide"))

  const pvc = await run(kubectl("-n", namespace, "get", "pvc", "-o", "json"), { quiet: true })
  const claims = JSON.parse(pvc.stdout) as { items?: Array<{ metadata?: { name?: string }; status?: { phase?: string } }> }
  const unbound = (claims.items ?? []).filter((claim) => claim.status?.phase !== "Bound")
  if (unbound.length > 0) {
    throw new Error(`Unbound PVCs: ${unbound.map((claim) => claim.metadata?.name).join(", ")}`)
  }

  engineForward = portForward("umba-code", "14096:4096")
  gatewayForward = portForward("umba-gateway", "18092:8090")

  await waitForReady(`${engineBase}/api/info`, 60_000)
  await checkEngine(engineBase, enginePassword)
  const gateway = await checkGateway(gatewayBase, "owner@example.com", gatewayPassword)
  console.log(`\nkind deployment passed (database=${gateway.database}, workspace=${gateway.workspaceId}).`)
} catch (error) {
  failed = true
  console.error(`\nkind deployment failed: ${error instanceof Error ? error.message : String(error)}`)
  await run(kubectl("-n", namespace, "get", "pods", "-o", "wide"), { allowFailure: true, quiet: true })
  await run(kubectl("-n", namespace, "get", "events", "--sort-by=.lastTimestamp"), { allowFailure: true, quiet: true })
  for (const label of ["app.kubernetes.io/name=umba-code", "app.kubernetes.io/name=umba-gateway"]) {
    const logs = await run(
      kubectl("-n", namespace, "logs", "-l", label, "--all-containers", "--tail", "120"),
      { allowFailure: true, quiet: true },
    )
    console.error(logs.stdout)
    console.error(logs.stderr)
  }
} finally {
  await stop(engineForward)
  await stop(gatewayForward)
  await run(
    kubectl("delete", "-k", overlay, "--ignore-not-found", "--wait=true", "--timeout=180s"),
    { allowFailure: true, quiet: true },
  )
  await run(kubectl("delete", "namespace", namespace, "--ignore-not-found", "--wait=true", "--timeout=180s"), {
    allowFailure: true,
    quiet: true,
  })
  await rm(temp, { recursive: true, force: true })
  const remaining = await run(kubectl("get", "namespace", namespace), { allowFailure: true, quiet: true })
  if (remaining.code === 0) console.error(`Namespace ${namespace} still exists.`)
}

if (failed) process.exit(1)
