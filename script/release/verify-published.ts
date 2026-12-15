#!/usr/bin/env bun
/**
 * Verify a published UMBA CODE release from a clean environment:
 *   1. manifest must be a non-dry-run bundle with digests for every image;
 *   2. multi-arch image manifests on GHCR must list the per-arch digests;
 *   3. cosign keyless signatures must verify for both images;
 *   4. both images are pulled and the Compose stack is started, authenticated
 *      (engine 401/200 and gateway login/workspace/proxy) and torn down.
 *
 * Requires published images and cosign/docker; it fails closed before pulling
 * anything if the manifest is a dry-run or a digest is missing.
 *
 * Usage:
 *   bun script/release/verify-published.ts --manifest <release-manifest.json>
 */
import { readFile } from "node:fs/promises"
import path from "node:path"

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

type Manifest = {
  dryRun: boolean
  repository: string
  commit: string
  engine: { tag: string; version: string; image: string }
  gateway: { tag: string; version: string; image: string }
  images: { image: "engine" | "gateway"; arch: string; repository: string; tag: string; published: boolean; digest: string | null }[]
}

async function run(command: string[], env: Record<string, string> = {}, quiet = false) {
  if (!quiet) console.log(`$ ${command.join(" ")}`)
  const child = Bun.spawn(command, {
    cwd: path.resolve(import.meta.dir, "../.."),
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0 && !quiet) console.error(stderr || stdout)
  return { stdout, stderr, code }
}

async function requiredTool(name: string): Promise<void> {
  const result = await run([name, "--version"], {}, true)
  if (result.code !== 0) throw new Error(`Required tool not available: ${name}`)
}

const manifestPath = option("manifest")
if (!manifestPath) {
  console.error("Usage: bun script/release/verify-published.ts --manifest <release-manifest.json>")
  process.exit(2)
}
const manifest = JSON.parse(await readFile(path.resolve(manifestPath), "utf8")) as Manifest
if (manifest.dryRun) throw new Error("Refusing to verify a dry-run manifest: images have not been published.")
for (const name of ["engine", "gateway"] as const) {
  const builds = manifest.images.filter((image) => image.image === name)
  if (builds.length !== 2 || builds.some((image) => !image.published || !image.digest)) {
    throw new Error(`Published manifest is missing digests for ${name} (amd64 + arm64)`)
  }
}

await requiredTool("docker")
await requiredTool("cosign")

const identity = `^https://github.com/${manifest.repository}/.github/workflows/umba-release\\.yml@`
for (const [name, ref] of [
  ["engine", `${manifest.engine.image}:${manifest.engine.tag}`],
  ["gateway", `${manifest.gateway.image}:${manifest.gateway.tag}`],
] as const) {
  const raw = await run(["docker", "buildx", "imagetools", "inspect", "--raw", ref])
  if (raw.code !== 0) throw new Error(`Could not inspect published ${name} image ${ref}: ${raw.stderr || raw.stdout}`)
  const index = JSON.parse(raw.stdout) as {
    manifests?: { digest?: string; platform?: { architecture?: string; os?: string } }[]
  }
  const expected = new Map(
    manifest.images
      .filter((image) => image.image === name)
      .map((image) => [image.arch === "amd64" ? "amd64" : "arm64", image.digest]),
  )
  for (const [arch, digest] of expected) {
    const match = index.manifests?.find((entry) => entry.platform?.os === "linux" && entry.platform?.architecture === arch)
    if (!match || match.digest !== digest) {
      throw new Error(`${ref} manifest digest for linux/${arch} does not match the release manifest`)
    }
  }

  const verified = await run([
    "cosign",
    "verify",
    "--certificate-identity-regexp",
    identity,
    "--certificate-oidc-issuer",
    "https://token.actions.githubusercontent.com",
    ref,
  ])
  if (verified.code !== 0) {
    throw new Error(`cosign signature verification failed for ${ref}: ${verified.stderr || verified.stdout}`)
  }
  console.log(`signature and digest verified: ${ref}`)
}

const engineRef = `${manifest.engine.image}:${manifest.engine.tag}`
const gatewayRef = `${manifest.gateway.image}:${manifest.gateway.tag}`
for (const ref of [engineRef, gatewayRef]) {
  const pulled = await run(["docker", "pull", ref])
  if (pulled.code !== 0) throw new Error(`Clean-environment pull failed for ${ref}: ${pulled.stderr || pulled.stdout}`)
}

const compose = await run(["bun", "run", "script/verify-compose.ts"], {
  UMBA_COMPOSE_OVERLAY: "prod",
  UMBA_COMPOSE_PROJECT: "umba-code-published-verify",
  UMBA_IMAGE: manifest.engine.image,
  UMBA_TAG: manifest.engine.tag,
  UMBA_GATEWAY_IMAGE: manifest.gateway.image,
  UMBA_GATEWAY_TAG: manifest.gateway.tag,
})
if (compose.code !== 0) throw new Error("Published-image Compose smoke failed")
console.log(
  `published release verified: engine=${manifest.engine.tag} gateway=${manifest.gateway.tag} commit=${manifest.commit}`,
)
