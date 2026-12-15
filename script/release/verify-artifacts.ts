#!/usr/bin/env bun
/**
 * Verify a UMBA CODE release bundle directory against SHA256SUMS and
 * release-manifest.json.
 *
 * Usage:
 *   bun script/release/verify-artifacts.ts --dir <dir> \
 *     [--expect-tag <tag>] [--expect-commit <sha>] [--forbid-dry-run] \
 *     [--require-blob-signature] [--certificate-identity-regexp <regexp>]
 */
import { createHash } from "node:crypto"
import { readFile, readdir, stat } from "node:fs/promises"
import path from "node:path"

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

const CHECKSUM_LINE = /^([0-9a-f]{64})  ([^\r\n/]+)$/

export async function verifyBundle(dir: string, expected: {
  tag?: string
  commit?: string
  forbidDryRun?: boolean
  requireBlobSignature?: boolean
  requireSignedCli?: boolean
} = {}) {
  const entries = (await readdir(dir)).sort()
  const sumsText = await readFile(path.join(dir, "SHA256SUMS"), "utf8")
  const lines = sumsText.trimEnd().split("\n").filter(Boolean)
  if (lines.length === 0) throw new Error("SHA256SUMS is empty")
  const listed = new Set<string>()
  for (const line of lines) {
    const match = line.match(CHECKSUM_LINE)
    if (!match) throw new Error(`Malformed SHA256SUMS line: ${line}`)
    const [, expectedHash, name] = match
    if (listed.has(name!)) throw new Error(`Duplicate SHA256SUMS entry: ${name}`)
    listed.add(name!)
    const file = path.join(dir, name!)
    const info = await stat(file)
    if (!info.isFile()) throw new Error(`Not a regular file: ${name}`)
    const actual = createHash("sha256").update(await readFile(file)).digest("hex")
    if (actual !== expectedHash) throw new Error(`Checksum mismatch for ${name}: expected ${expectedHash}, received ${actual}`)
  }
  const allowedExtra = new Set(["SHA256SUMS"])
  if (expected.requireBlobSignature && !entries.includes("SHA256SUMS.bundle")) {
    throw new Error("Missing SHA256SUMS.bundle blob signature")
  }
  allowedExtra.add("SHA256SUMS.bundle")
  allowedExtra.add("SHA256SUMS.asc")
  allowedExtra.add("DRY-RUN.txt")
  for (const entry of entries) {
    if (!listed.has(entry) && !allowedExtra.has(entry)) {
      throw new Error(`Bundle contains file not listed in SHA256SUMS: ${entry}`)
    }
  }

  const manifest = JSON.parse(await readFile(path.join(dir, "release-manifest.json"), "utf8")) as {
    schemaVersion: number
    dryRun: boolean
    commit: string
    engine: { tag: string; version: string }
    gateway: { tag: string; version: string }
    artifacts: { filename: string; size: number; sha256: string; kind: string; version: string; signed: boolean }[]
    images: { image: string; arch: string; digest: string | null; published: boolean }[]
  }
  if (manifest.schemaVersion !== 1) throw new Error(`Unsupported manifest schemaVersion: ${manifest.schemaVersion}`)
  if (expected.forbidDryRun && manifest.dryRun) throw new Error("Release manifest is a dry-run bundle; publication requires a non-dry-run build")
  if (expected.tag && manifest.engine.tag !== expected.tag) {
    throw new Error(`Manifest engine tag ${manifest.engine.tag} does not match expected ${expected.tag}`)
  }
  if (expected.commit && manifest.commit !== expected.commit) {
    throw new Error(`Manifest commit ${manifest.commit} does not match expected ${expected.commit}`)
  }
  for (const artifact of manifest.artifacts) {
    if (artifact.kind !== "cli" && artifact.kind !== "chrome-extension") {
      throw new Error(`Unexpected artifact kind in manifest: ${artifact.kind}`)
    }
    const info = await stat(path.join(dir, artifact.filename))
    const hash = createHash("sha256").update(await readFile(path.join(dir, artifact.filename))).digest("hex")
    if (info.size !== artifact.size || hash !== artifact.sha256) {
      throw new Error(`Manifest does not match artifact ${artifact.filename}`)
    }
    if (!listed.has(artifact.filename)) throw new Error(`Artifact missing from SHA256SUMS: ${artifact.filename}`)
  }
  if (expected.requireSignedCli) {
    const unsignedCli = manifest.artifacts.filter((artifact) => artifact.kind === "cli" && !artifact.signed)
    if (unsignedCli.length > 0) {
      throw new Error(
        `Publishing requires signed CLI artifacts; unsigned: ${unsignedCli.map((artifact) => artifact.filename).join(", ")}`,
      )
    }
  }
  if (manifest.images.length !== 4) throw new Error(`Expected 4 image builds (2 images x 2 arches), found ${manifest.images.length}`)
  if (!manifest.dryRun) {
    for (const image of manifest.images) {
      if (!image.published || !image.digest) throw new Error(`Published manifest is missing digest for ${image.image}/${image.arch}`)
    }
  }
  return { manifest, files: entries.filter((entry) => entry !== "SHA256SUMS") }
}

if (import.meta.main) {
  const dir = option("dir")
  if (!dir) {
    console.error("Usage: bun script/release/verify-artifacts.ts --dir <dir> [--expect-tag <tag>] [--expect-commit <sha>] [--forbid-dry-run] [--require-blob-signature]")
    process.exit(2)
  }
  const result = await verifyBundle(path.resolve(dir), {
    tag: option("expect-tag"),
    commit: option("expect-commit"),
    forbidDryRun: process.argv.includes("--forbid-dry-run"),
    requireBlobSignature: process.argv.includes("--require-blob-signature"),
    requireSignedCli: process.argv.includes("--require-signed"),
  })
  console.log(
    `release bundle verified: tag=${result.manifest.engine.tag} dryRun=${result.manifest.dryRun} ` +
      `artifacts=${result.manifest.artifacts.length} images=${result.manifest.images.length} files=${result.files.length}`,
  )
}
