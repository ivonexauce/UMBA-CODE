#!/usr/bin/env bun
/**
 * Package a prebuilt UMBA CODE CLI binary into a deterministic, self-contained
 * archive with licence notices, SBOM and inventory.
 *
 * Usage:
 *   bun script/release/package-cli.ts \
 *     --target linux-x64 --version 2.5.1-umba.1 \
 *     --binary /tmp/out/cli-linux-x64/bin/opencode \
 *     --outdir /tmp/release-out [--signed]
 */
import { createHash } from "node:crypto"
import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { createTarGz, createZip, type ArchiveEntry } from "./archive.ts"

export type CliTarget = "linux-x64" | "linux-arm64" | "darwin-arm64" | "darwin-x64" | "windows-x64"

const TARGETS: Record<CliTarget, { os: "linux" | "darwin" | "windows"; arch: "x64" | "arm64"; binary: string }> = {
  "linux-x64": { os: "linux", arch: "x64", binary: "opencode" },
  "linux-arm64": { os: "linux", arch: "arm64", binary: "opencode" },
  "darwin-arm64": { os: "darwin", arch: "arm64", binary: "opencode" },
  "darwin-x64": { os: "darwin", arch: "x64", binary: "opencode" },
  "windows-x64": { os: "windows", arch: "x64", binary: "opencode.exe" },
}

const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

export async function packageCli(input: {
  target: CliTarget
  version: string
  binary: string
  outdir: string
  signed?: boolean
  notarized?: boolean
  repo?: string
}) {
  const spec = TARGETS[input.target]
  if (!spec) throw new Error(`Unsupported target: ${input.target}`)
  if (!VERSION.test(input.version)) throw new Error(`Invalid CLI version: ${input.version}`)
  const repo = input.repo ?? path.resolve(import.meta.dir, "../..")
  const binaryPath = path.resolve(input.binary)
  const binaryInfo = await stat(binaryPath)
  if (!binaryInfo.isFile() || binaryInfo.size === 0) throw new Error(`Binary not found or empty: ${binaryPath}`)
  if (path.basename(binaryPath) !== spec.binary) {
    throw new Error(`Expected binary ${spec.binary} for ${input.target}, received ${path.basename(binaryPath)}`)
  }

  const root = `umba-code-cli-${input.version}-${input.target}`
  const entries: ArchiveEntry[] = [
    { path: `${root}/`, directory: true, mode: 0o755 },
    { path: `${root}/bin/`, directory: true, mode: 0o755 },
    { path: `${root}/bin/${spec.binary}`, data: await readFile(binaryPath), mode: 0o755 },
    { path: `${root}/LICENSE`, data: await readFile(path.join(repo, "LICENSE")), mode: 0o644 },
    { path: `${root}/NOTICE`, data: await readFile(path.join(repo, "NOTICE")), mode: 0o644 },
    {
      path: `${root}/THIRD_PARTY_NOTICES.md`,
      data: await readFile(path.join(repo, "THIRD_PARTY_NOTICES.md")),
      mode: 0o644,
    },
    {
      path: `${root}/licenses/inventory.json`,
      data: await readFile(path.join(repo, "licenses/inventory.json")),
      mode: 0o644,
    },
    {
      path: `${root}/licenses/sbom.cdx.json`,
      data: await readFile(path.join(repo, "licenses/sbom.cdx.json")),
      mode: 0o644,
    },
  ]

  const format = spec.os === "windows" ? "zip" : "tar.gz"
  const filename = `${root}.${format}`
  const archive = format === "zip" ? createZip(entries) : createTarGz(entries)
  const outdir = path.resolve(input.outdir)
  await mkdir(outdir, { recursive: true })
  await writeFile(path.join(outdir, filename), archive)

  const meta = {
    kind: "cli",
    target: input.target,
    os: spec.os,
    arch: spec.arch,
    version: input.version,
    filename,
    format,
    size: archive.length,
    sha256: createHash("sha256").update(archive).digest("hex"),
    signed: Boolean(input.signed),
    notarized: Boolean(input.notarized),
    contents: entries.filter((entry) => !entry.directory).map((entry) => entry.path.replace(`${root}/`, "")).sort(),
  }
  await writeFile(path.join(outdir, `${filename}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`)
  console.log(`${filename} ${meta.size} bytes sha256=${meta.sha256} signed=${meta.signed}`)
  return meta
}

if (import.meta.main) {
  const target = option("target") as CliTarget | undefined
  const version = option("version")
  const binary = option("binary")
  const outdir = option("outdir")
  if (!target || !version || !binary || !outdir) {
    console.error("Usage: bun script/release/package-cli.ts --target <target> --version <version> --binary <path> --outdir <dir> [--signed]")
    process.exit(2)
  }
  await packageCli({
    target,
    version,
    binary,
    outdir,
    signed: process.argv.includes("--signed"),
    notarized: process.argv.includes("--notarized"),
  })
}
