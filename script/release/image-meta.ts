#!/usr/bin/env bun
/**
 * Write per-architecture image build metadata for release bundle assembly.
 *
 * Usage:
 *   bun script/release/image-meta.ts --name engine --arch amd64 \
 *     --repository ghcr.io/umba-consulting-engineers/umba-code --tag v2.5.1-umba.1 \
 *     --out /tmp/image-engine-amd64.json [--digest sha256:...] [--image-id sha256:...] [--publish]
 */
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

const name = option("name")
const arch = option("arch")
const repository = option("repository")
const tag = option("tag")
const out = option("out")
if (!name || (name !== "engine" && name !== "gateway")) throw new Error("--name must be engine or gateway")
if (!arch || (arch !== "amd64" && arch !== "arm64")) throw new Error("--arch must be amd64 or arm64")
if (!repository || !tag || !out) throw new Error("--repository, --tag and --out are required")
const publish = process.argv.includes("--publish")
const digest = option("digest") ?? null
const imageId = option("image-id") ?? null
if (publish && !digest) throw new Error("publishing requires --digest")
if (!publish && !imageId) throw new Error("dry-run requires --image-id")
const meta = {
  kind: "image",
  image: name,
  arch,
  repository,
  tag,
  digest: publish ? digest : null,
  imageId: publish ? null : imageId,
  published: publish,
}
await mkdir(path.dirname(path.resolve(out)), { recursive: true })
await writeFile(out, `${JSON.stringify(meta, null, 2)}\n`)
console.log(`wrote ${out} (${name} linux/${arch} published=${publish})`)
