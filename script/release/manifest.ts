#!/usr/bin/env bun
/**
 * Assemble the final UMBA CODE release bundle directory from downloaded job
 * artifacts and write SHA256SUMS plus release-manifest.json.
 *
 * Usage:
 *   bun script/release/manifest.ts --input <dir> --outdir <dir> \
 *     --engine-tag v2.5.1-umba.1 --engine-version 2.5.1-umba.1 \
 *     --gateway-tag v0.1.0 --gateway-version 0.1.0 \
 *     --commit <sha> --repository <owner/repo> [--publish]
 */
import { createHash } from "node:crypto"
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"

export type ArtifactMeta = {
  kind: "cli" | "chrome-extension"
  target: string
  os?: string
  arch?: string
  version: string
  filename: string
  format: string
  size: number
  sha256: string
  signed: boolean
  notarized?: boolean
  contents: string[]
}

export type ImageMeta = {
  kind: "image"
  image: "engine" | "gateway"
  arch: string
  repository: string
  tag: string
  digest: string | null
  imageId?: string | null
  published: boolean
}

export const TARGETS = ["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64", "windows-x64"] as const

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

export async function sha256File(file: string): Promise<string> {
  return createHash("sha256").update(await readFile(file)).digest("hex")
}

export async function assemble(input: {
  input: string
  outdir: string
  engineTag: string
  engineVersion: string
  gatewayTag: string
  gatewayVersion: string
  commit: string
  repository: string
  publish: boolean
}) {
  const files = await readdir(input.input)
  const payloads = files.filter((file) => file.endsWith(".meta.json"))
  const imageFiles = files.filter((file) => file.startsWith("image-") && file.endsWith(".json"))
  const artifacts: ArtifactMeta[] = []
  const images: ImageMeta[] = []
  await rm(input.outdir, { recursive: true, force: true })
  await mkdir(input.outdir, { recursive: true })

  for (const metaFile of payloads) {
    const meta = JSON.parse(await readFile(path.join(input.input, metaFile), "utf8")) as ArtifactMeta
    if (meta.kind !== "cli" && meta.kind !== "chrome-extension") {
      throw new Error(`Unsupported artifact kind in ${metaFile}: ${String(meta.kind)}`)
    }
    if (/desktop|mobile|android|\.apk$|\.ipa$|\.dmg$|\.msi$/i.test(meta.filename)) {
      throw new Error(`Unsigned desktop/mobile artifacts must not be included: ${meta.filename}`)
    }
    const source = path.join(input.input, meta.filename)
    const info = await stat(source)
    const hash = await sha256File(source)
    if (info.size !== meta.size || hash !== meta.sha256) {
      throw new Error(`Artifact ${meta.filename} does not match its build metadata`)
    }
    await copyFile(source, path.join(input.outdir, meta.filename))
    artifacts.push(meta)
  }

  for (const imageFile of imageFiles) {
    const meta = JSON.parse(await readFile(path.join(input.input, imageFile), "utf8")) as ImageMeta
    if (meta.kind !== "image" || (meta.image !== "engine" && meta.image !== "gateway")) {
      throw new Error(`Invalid image metadata in ${imageFile}`)
    }
    images.push(meta)
  }

  artifacts.sort((a, b) => (a.filename < b.filename ? -1 : 1))
  images.sort((a, b) => (a.image === b.image ? (a.arch < b.arch ? -1 : 1) : a.image === "engine" ? -1 : 1))

  const cliTargets = artifacts.filter((artifact) => artifact.kind === "cli").map((artifact) => artifact.target)
  const missing = TARGETS.filter((target) => !cliTargets.includes(target))
  if (missing.length > 0) throw new Error(`Missing CLI artifacts for: ${missing.join(", ")}`)
  if (!artifacts.some((artifact) => artifact.kind === "chrome-extension")) {
    throw new Error("Missing Chrome extension archive")
  }
  for (const expectedImage of ["engine", "gateway"] as const) {
    const builds = images.filter((image) => image.image === expectedImage)
    const arches = builds.map((image) => image.arch).sort()
    if (arches.join(",") !== "amd64,arm64") {
      throw new Error(`Expected amd64 and arm64 builds for ${expectedImage}, received: ${arches.join(",") || "none"}`)
    }
    for (const build of builds) {
      if (input.publish && !build.digest) throw new Error(`Publishing requires a digest for ${expectedImage}/${build.arch}`)
    }
  }

  const manifest = {
    schemaVersion: 1,
    product: "UMBA CODE",
    repository: input.repository,
    commit: input.commit,
    dryRun: !input.publish,
    publicationAuthorized: input.publish,
    engine: {
      version: input.engineVersion,
      tag: input.engineTag,
      image: "ghcr.io/umba-consulting-engineers/umba-code",
    },
    gateway: {
      version: input.gatewayVersion,
      tag: input.gatewayTag,
      image: "ghcr.io/umba-consulting-engineers/umba-gateway",
    },
    createdAt: new Date(Number(process.env.SOURCE_DATE_EPOCH ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    artifacts,
    images: images.map((image) => ({
      image: image.image,
      arch: image.arch,
      repository: image.repository,
      tag: image.tag,
      published: input.publish,
      digest: input.publish ? image.digest : null,
      localImageId: input.publish ? null : (image.imageId ?? null),
    })),
    unsignedArtifacts: artifacts.filter((artifact) => !artifact.signed).map((artifact) => artifact.filename),
    artifactChannels: artifacts.map((artifact) =>
      artifact.kind === "chrome-extension"
        ? { filename: artifact.filename, channel: "preview", signed: artifact.signed }
        : { filename: artifact.filename, channel: input.publish ? "stable" : "dry-run", signed: artifact.signed },
    ),
    omitted: ["desktop (unsigned, no pipeline)", "mobile (no native projects or signing)"],
  }

  const manifestPath = path.join(input.outdir, "release-manifest.json")
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const names = [...(await readdir(input.outdir))].filter((name) => name !== "SHA256SUMS").sort()
  const lines: string[] = []
  for (const name of names) {
    if (name.includes("/") || name === ".." || name === ".") throw new Error(`Unsafe bundle filename: ${name}`)
    lines.push(`${await sha256File(path.join(input.outdir, name))}  ${name}`)
  }
  await writeFile(path.join(input.outdir, "SHA256SUMS"), `${lines.join("\n")}\n`)
  return manifest
}

if (import.meta.main) {
  const required = ["input", "outdir", "engine-tag", "engine-version", "gateway-tag", "gateway-version", "commit", "repository"]
  const values = Object.fromEntries(required.map((name) => [name, option(name)]))
  for (const [name, value] of Object.entries(values)) {
    if (!value) {
      console.error(`Missing required option --${name}`)
      process.exit(2)
    }
  }
  const manifest = await assemble({
    input: path.resolve(values["input"]!),
    outdir: path.resolve(values["outdir"]!),
    engineTag: values["engine-tag"]!,
    engineVersion: values["engine-version"]!,
    gatewayTag: values["gateway-tag"]!,
    gatewayVersion: values["gateway-version"]!,
    commit: values.commit!,
    repository: values.repository!,
    publish: process.argv.includes("--publish"),
  })
  console.log(`assembled ${manifest.artifacts.length} artifacts, ${manifest.images.length} image builds (dryRun=${manifest.dryRun})`)
}
