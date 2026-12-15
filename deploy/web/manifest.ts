#!/usr/bin/env bun
/**
 * Write a manifest for a built web deployment bundle.
 *
 * Usage:
 *   bun deploy/web/manifest.ts --bundle <dir> --sha <commit> --repository <owner/repo> --out <file>
 */
import { createHash } from "node:crypto"
import { readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

const bundle = option("bundle")
const sha = option("sha")
const repository = option("repository")
const out = option("out")
if (!bundle || !sha || !repository || !out) {
  console.error("Usage: bun deploy/web/manifest.ts --bundle <dir> --sha <commit> --repository <owner/repo> --out <file>")
  process.exit(2)
}
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("--sha must be a 40-character lowercase commit SHA")

async function walk(root: string, relative = ""): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await walk(root, child)))
    else if (entry.isFile()) files.push(child)
  }
  return files
}

const files: { path: string; size: number; sha256: string }[] = []
for (const relative of await walk(bundle)) {
  if (relative.endsWith("deploy-manifest.json")) continue
  const data = await readFile(path.join(bundle, relative))
  files.push({ path: relative, size: data.length, sha256: createHash("sha256").update(data).digest("hex") })
}
const manifest = {
  schemaVersion: 1,
  product: "UMBA CODE",
  repository,
  commit: sha,
  hosts: [
    "code.umbaconsulting.com",
    "app.code.umbaconsulting.com",
    "docs.code.umbaconsulting.com",
    "downloads.code.umbaconsulting.com",
  ],
  note: "Static website, console and docs bundle only. Downloads are served from the persistent /srv/umba/downloads directory and are never replaced by web deployments.",
  files,
}
await writeFile(out, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`wrote ${out}: ${files.length} files`)
