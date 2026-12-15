#!/usr/bin/env bun
/**
 * Package the built Chrome extension into a deterministic ZIP.
 *
 * Run `bun run build.ts` in `extensions/chrome` first. The archive contains the
 * same files as the local `--zip` flow, with fixed timestamps and sorted entries
 * so the digest is reproducible.
 *
 * Usage:
 *   bun script/release/package-extension.ts --outdir <dir> [--check-reproducible]
 */
import { createHash } from "node:crypto"
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { createZip, type ArchiveEntry } from "./archive.ts"

const FILES = ["manifest.json", "popup.html", "options.html", "picker.html", "ui.css"]
const DIRECTORIES = ["dist", "icons"]

async function readDirectory(root: string, relative: string): Promise<{ file: string; path: string }[]> {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true })
  const results: { file: string; path: string }[] = []
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const child = `${relative}/${entry.name}`
    if (entry.isDirectory()) results.push(...(await readDirectory(root, child)))
    else if (entry.isFile()) results.push({ file: entry.name, path: child })
  }
  return results
}

export async function packageExtension(input: {
  extensionRoot?: string
  outdir: string
  checkReproducible?: boolean
}) {
  const root = path.resolve(input.extensionRoot ?? path.join(import.meta.dir, "../../extensions/chrome"))
  const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8")) as { version?: string }
  if (!manifest.version) throw new Error("Extension manifest has no version")
  const entries: ArchiveEntry[] = []
  for (const file of FILES) {
    entries.push({ path: file, data: await readFile(path.join(root, file)), mode: 0o644 })
  }
  for (const directory of DIRECTORIES) {
    const files = await readDirectory(root, directory)
    if (files.length === 0) throw new Error(`Extension directory is empty: ${directory}`)
    for (const file of files) {
      entries.push({ path: file.path, data: await readFile(path.join(root, file.path)), mode: 0o644 })
    }
  }
  const archive = createZip(entries)
  const filename = `umba-code-browser-${manifest.version}.zip`
  const outdir = path.resolve(input.outdir)
  await mkdir(outdir, { recursive: true })
  await writeFile(path.join(outdir, filename), archive)
  const sha256 = createHash("sha256").update(archive).digest("hex")
  if (input.checkReproducible) {
    const again = createZip(entries)
    const second = createHash("sha256").update(again).digest("hex")
    if (sha256 !== second) throw new Error(`Extension archive is not reproducible (${sha256} != ${second})`)
  }
  const meta = {
    kind: "chrome-extension",
    target: "chrome",
    version: manifest.version,
    filename,
    format: "zip",
    size: archive.length,
    sha256,
    signed: false,
    contents: entries.map((entry) => entry.path).sort(),
  }
  await writeFile(path.join(outdir, `${filename}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`)
  console.log(`${filename} ${meta.size} bytes sha256=${meta.sha256}`)
  return meta
}

if (import.meta.main) {
  const outIndex = process.argv.indexOf("--outdir")
  const outdir = outIndex === -1 ? undefined : process.argv[outIndex + 1]
  if (!outdir) {
    console.error("Usage: bun script/release/package-extension.ts --outdir <dir> [--check-reproducible]")
    process.exit(2)
  }
  await packageExtension({ outdir, checkReproducible: process.argv.includes("--check-reproducible") })
}
