#!/usr/bin/env bun
// Builds the third-party licence inventory from the resolved Bun workspace
// dependency tree and writes deterministic compliance artefacts:
//
//   THIRD_PARTY_NOTICES.md     human-readable notices with licence texts
//   licenses/inventory.json    machine-readable package/licence inventory
//   licenses/sbom.cdx.json     CycloneDX 1.5 software bill of materials
//
// Usage:
//   bun script/licenses.ts           # write the artefacts
//   bun script/licenses.ts --check   # fail if the committed artefacts are stale
//
// The output contains no timestamps and is sorted by code point so it is
// reproducible on every platform. Run `bun install --frozen-lockfile` first;
// licence texts come from installed package metadata.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dir, "..")
process.chdir(root)

const check = Bun.argv.includes("--check")
const noticesPath = "THIRD_PARTY_NOTICES.md"
const inventoryPath = "licenses/inventory.json"
const sbomPath = "licenses/sbom.cdx.json"

type Package = {
  name: string
  version: string
  license: string
  repository?: string
  licenseTexts: Set<string>
  noticeTexts: Set<string>
}

const workspaceNames = await readWorkspaceNames()
const packages = await readInstalledPackages()
const sorted = [...packages.values()].sort((a, b) => compare(`${a.name}@${a.version}`, `${b.name}@${b.version}`))

const notices = renderNotices(sorted)
const inventory = renderInventory(sorted)
const sbom = renderSbom(sorted)

if (check) {
  const stale = await staleFiles([
    [noticesPath, notices],
    [inventoryPath, inventory],
    [sbomPath, sbom],
  ])
  if (stale.length > 0) {
    console.error(`Licence artefacts are out of date: ${stale.join(", ")}`)
    console.error("Run `bun run licenses:inventory` and commit the result.")
    process.exitCode = 1
  } else {
    console.log(`licenses: verified ${sorted.length} packages across ${stale.length === 0 ? "3" : "0"} artefacts`)
  }
} else {
  await mkdir("licenses", { recursive: true })
  await writeFile(noticesPath, notices)
  await writeFile(inventoryPath, inventory)
  await writeFile(sbomPath, sbom)
  const withoutText = sorted.filter((pkg) => pkg.licenseTexts.size === 0).length
  console.log(
    `licenses: wrote ${sorted.length} packages (${withoutText} without a bundled licence file) to ${noticesPath}, ${inventoryPath}, ${sbomPath}`,
  )
}

async function staleFiles(files: Array<[string, string]>): Promise<string[]> {
  const stale: string[] = []
  for (const [file, expected] of files) {
    const actual = await readFile(file, "utf8").catch(() => undefined)
    if (actual !== expected) stale.push(file)
  }
  return stale
}

async function readWorkspaceNames(): Promise<Set<string>> {
  const rootManifest = JSON.parse(await readFile("package.json", "utf8")) as {
    workspaces?: string[] | { packages?: string[] }
  }
  const patterns = Array.isArray(rootManifest.workspaces) ? rootManifest.workspaces : (rootManifest.workspaces?.packages ?? [])
  const names = new Set<string>()
  for (const pattern of patterns) {
    for await (const file of new Bun.Glob(`${pattern}/package.json`).scan(".")) {
      const manifest = JSON.parse(await readFile(file, "utf8")) as { name?: string }
      if (manifest.name) names.add(manifest.name)
    }
  }
  return names
}

async function readInstalledPackages(): Promise<Map<string, Package>> {
  const dirs = new Set<string>()
  for (const entry of await children("node_modules/.bun")) {
    for (const candidate of await packageCandidates(join(entry, "node_modules"))) dirs.add(candidate)
  }
  for (const candidate of await packageCandidates("node_modules")) dirs.add(candidate)

  const packages = new Map<string, Package>()
  const realpaths = new Set<string>()
  for (const dir of dirs) {
    const resolved = await realpath(dir).catch(() => undefined)
    if (!resolved || realpaths.has(resolved)) continue
    const manifest = await readManifest(join(resolved, "package.json"))
    if (!manifest?.name || !manifest.version) continue
    if (workspaceNames.has(manifest.name)) continue
    const key = `${manifest.name}@${manifest.version}`
    realpaths.add(resolved)
    const existing = packages.get(key)
    if (existing) {
      for (const text of await readLicenseTexts(resolved, manifest)) existing.licenseTexts.add(text)
      for (const text of await readNoticeTexts(resolved)) existing.noticeTexts.add(text)
      continue
    }
    packages.set(key, {
      name: manifest.name,
      version: manifest.version,
      license: licenseOf(manifest),
      repository: repositoryOf(manifest),
      licenseTexts: new Set(await readLicenseTexts(resolved, manifest)),
      noticeTexts: new Set(await readNoticeTexts(resolved)),
    })
  }
  if (packages.size === 0) {
    throw new Error("No installed packages found. Run `bun install --frozen-lockfile` first.")
  }
  return packages
}

async function children(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => join(dir, entry.name))
    .sort(compare)
}

async function packageCandidates(dir: string): Promise<string[]> {
  const entries = await children(dir)
  const result: string[] = []
  for (const entry of entries) {
    const base = entry.split("/").pop() ?? ""
    if (base === ".bun" || base === ".cache" || base === ".bin") continue
    if (base.startsWith("@")) result.push(...(await children(entry)))
    else result.push(entry)
  }
  return result
}

type Manifest = {
  name?: string
  version?: string
  license?: string | { type?: string }
  licenses?: Array<string | { type?: string }>
  repository?: string | { url?: string }
  homepage?: string
}

async function readManifest(file: string): Promise<Manifest | undefined> {
  const text = await readFile(file, "utf8").catch(() => undefined)
  if (!text) return undefined
  try {
    return JSON.parse(text) as Manifest
  } catch {
    return undefined
  }
}

function licenseOf(manifest: Manifest): string {
  if (typeof manifest.license === "string" && manifest.license.trim()) return manifest.license.trim()
  if (manifest.license && typeof manifest.license === "object" && manifest.license.type) return manifest.license.type.trim()
  if (Array.isArray(manifest.licenses)) {
    const values = manifest.licenses
      .map((entry) => (typeof entry === "string" ? entry : entry?.type))
      .filter((entry): entry is string => Boolean(entry?.trim()))
    if (values.length > 0) return values.join(" OR ")
  }
  return "UNKNOWN"
}

function repositoryOf(manifest: Manifest): string | undefined {
  const raw = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url
  const candidate = raw ?? manifest.homepage
  if (!candidate) return undefined
  let url = candidate.trim()
  url = url.replace(/^git\+/, "")
  url = url.replace(/^git:\/\//, "https://")
  url = url.replace(/^ssh:\/\/git@/, "https://")
  url = url.replace(/^git@([^:]+):/, "https://$1/")
  url = url.replace(/^github:/, "https://github.com/")
  url = url.replace(/^gitlab:/, "https://gitlab.com/")
  url = url.replace(/^bitbucket:/, "https://bitbucket.org/")
  url = url.replace(/#.*$/, "").replace(/\.git$/, "")
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined
    return parsed.toString().replace(/\/$/, "")
  } catch {
    return undefined
  }
}

async function readLicenseTexts(dir: string, manifest: Manifest): Promise<string[]> {
  const files = await readdir(dir).catch(() => [] as string[])
  const candidates = files.filter((file) => /^(licen[cs]e|copying)(\.|$)/i.test(file)).sort(licenseOrder)
  const texts: string[] = []
  for (const file of candidates) {
    const text = await textFile(join(dir, file))
    if (text && !texts.includes(text)) texts.push(text)
    if (texts.length > 0) break
  }
  if (texts.length > 0) return texts

  const license = typeof manifest.license === "string" ? manifest.license : undefined
  const reference = license?.match(/^SEE LICEN[CS]E IN (.+)$/i)?.[1]
  if (reference) {
    const text = await textFile(join(dir, reference))
    if (text) texts.push(text)
  }
  return texts
}

function licenseOrder(a: string, b: string): number {
  const rank = (file: string) => (/^licen[cs]e$/i.test(file) ? 0 : /^licen[cs]e\./i.test(file) ? 1 : /^copying$/i.test(file) ? 2 : 3)
  return rank(a) - rank(b) || compare(a, b)
}

async function readNoticeTexts(dir: string): Promise<string[]> {
  const files = await readdir(dir).catch(() => [] as string[])
  const texts: string[] = []
  for (const file of files.filter((entry) => /^notice(\.|$)/i.test(entry)).sort(compare)) {
    const text = await textFile(join(dir, file))
    if (text && !texts.includes(text)) texts.push(text)
  }
  return texts
}

async function textFile(file: string): Promise<string | undefined> {
  const buffer = await readFile(file).catch(() => undefined)
  if (!buffer || buffer.includes(0)) return undefined
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "")
  const normalized = normalizeText(text)
  return normalized.length > 0 ? normalized : undefined
}

function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .trim()
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex")
}

function renderNotices(packages: Package[]): string {
  const lines: string[] = []
  lines.push("# Third-Party Notices — UMBA CODE")
  lines.push("")
  lines.push("Generated by `bun run licenses:inventory` from `bun.lock` and installed package metadata.")
  lines.push("Do not edit this file by hand; regenerate it and commit the result.")
  lines.push("")
  lines.push(`This inventory covers **${packages.length} resolved npm/Bun packages**, including build and`)
  lines.push("development dependencies. First-party workspace packages are excluded.")
  lines.push("")
  lines.push("UMBA CODE itself is distributed under the MIT licence; see `LICENSE` and `NOTICE`.")
  lines.push("Upstream desktop notices are retained verbatim in `packages/desktop/THIRD_PARTY_NOTICES.md`")
  lines.push("and must be shipped with desktop installers.")
  lines.push("")

  const summary = new Map<string, number>()
  for (const pkg of packages) summary.set(pkg.license, (summary.get(pkg.license) ?? 0) + 1)
  lines.push("## Licence summary")
  lines.push("")
  lines.push("| Licence | Packages |")
  lines.push("| --- | ---: |")
  for (const [license, count] of [...summary.entries()].sort((a, b) => b[1] - a[1] || compare(a[0], b[0]))) {
    lines.push(`| ${escapeCell(license)} | ${count} |`)
  }
  lines.push("")

  lines.push("## Packages")
  lines.push("")
  lines.push("| Package | Version | Licence | Repository |")
  lines.push("| --- | --- | --- | --- |")
  for (const pkg of packages) {
    const repository = pkg.repository ? `<${pkg.repository}>` : ""
    lines.push(`| ${escapeCell(pkg.name)} | ${escapeCell(pkg.version)} | ${escapeCell(pkg.license)} | ${repository} |`)
  }
  lines.push("")

  const groups = new Map<string, { text: string; packages: Package[]; license: string }>()
  for (const pkg of packages) {
    for (const text of [...pkg.licenseTexts].sort(compare)) {
      const key = hash(text)
      const group = groups.get(key)
      if (group) group.packages.push(pkg)
      else groups.set(key, { text, packages: [pkg], license: pkg.license })
    }
  }
  const orderedGroups = [...groups.entries()].sort((a, b) => compare(a[1].packages[0].name, b[1].packages[0].name))

  lines.push("## Licence texts")
  lines.push("")
  if (orderedGroups.length === 0) {
    lines.push("No package bundled a licence file.")
    lines.push("")
  }
  for (const [digest, group] of orderedGroups) {
    const names = [...new Set(group.packages.map((pkg) => `${pkg.name}@${pkg.version}`))].sort(compare)
    lines.push(`### ${group.license} — ${names.length} package${names.length === 1 ? "" : "s"}`)
    lines.push("")
    lines.push(`Applies to: ${names.map((name) => `\`${name}\``).join(", ")}`)
    lines.push("")
    lines.push(`Text SHA-256: \`${digest}\``)
    lines.push("")
    const fence = fenceFor(group.text)
    lines.push(`${fence}text`)
    lines.push(group.text)
    lines.push(fence)
    lines.push("")
  }

  const missing = packages.filter((pkg) => pkg.licenseTexts.size === 0)
  lines.push("## Packages without a bundled licence file")
  lines.push("")
  if (missing.length === 0) {
    lines.push("Every package supplied a licence file.")
  } else {
    lines.push("These packages did not include a licence file in the published tarball. Their declared")
    lines.push("licence and repository are recorded above; the repository is the authoritative source.")
    lines.push("")
    lines.push("| Package | Version | Licence |")
    lines.push("| --- | --- | --- |")
    for (const pkg of missing) {
      lines.push(`| ${escapeCell(pkg.name)} | ${escapeCell(pkg.version)} | ${escapeCell(pkg.license)} |`)
    }
  }
  lines.push("")

  const notices = new Map<string, { text: string; packages: Package[] }>()
  for (const pkg of packages) {
    for (const text of [...pkg.noticeTexts].sort(compare)) {
      const key = hash(text)
      const group = notices.get(key)
      if (group) group.packages.push(pkg)
      else notices.set(key, { text, packages: [pkg] })
    }
  }
  if (notices.size > 0) {
    lines.push("## Package notices")
    lines.push("")
    for (const [digest, group] of [...notices.entries()].sort((a, b) => compare(a[1].packages[0].name, b[1].packages[0].name))) {
      const names = [...new Set(group.packages.map((pkg) => `${pkg.name}@${pkg.version}`))].sort(compare)
      lines.push(`### NOTICE — ${names.length} package${names.length === 1 ? "" : "s"}`)
      lines.push("")
      lines.push(`Applies to: ${names.map((name) => `\`${name}\``).join(", ")}`)
      lines.push("")
      lines.push(`Text SHA-256: \`${digest}\``)
      lines.push("")
      const fence = fenceFor(group.text)
      lines.push(`${fence}text`)
      lines.push(group.text)
      lines.push(fence)
      lines.push("")
    }
  }

  return `${lines.join("\n").trimEnd()}\n`
}

function renderInventory(packages: Package[]): string {
  const texts = new Map<string, { license: string; packages: string[] }>()
  for (const pkg of packages) {
    for (const text of pkg.licenseTexts) {
      const digest = hash(text)
      const entry = texts.get(digest) ?? { license: pkg.license, packages: [] }
      entry.packages.push(`${pkg.name}@${pkg.version}`)
      texts.set(digest, entry)
    }
  }
  const inventory = {
    schemaVersion: 1,
    generatedBy: "script/licenses.ts",
    source: "bun.lock and installed package metadata",
    packageCount: packages.length,
    packages: packages.map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      ...(pkg.repository ? { repository: pkg.repository } : {}),
      licenseTextHash: [...pkg.licenseTexts].map(hash).sort(compare)[0],
      noticeTextHashes: [...pkg.noticeTexts].map(hash).sort(compare),
    })),
    licenseTexts: Object.fromEntries(
      [...texts.entries()]
        .sort((a, b) => compare(a[0], b[0]))
        .map(([digest, entry]) => [
          digest,
          { license: entry.license, packages: [...new Set(entry.packages)].sort(compare) },
        ]),
    ),
  }
  return `${JSON.stringify(inventory, null, 2)}\n`
}

function renderSbom(packages: Package[]): string {
  const rootManifest = JSON.parse(readFileSync("package.json", "utf8")) as { name?: string; version?: string }
  const components = packages.map((pkg) => {
    const purl = `pkg:npm/${pkg.name.startsWith("@") ? `%40${pkg.name.slice(1)}` : pkg.name}@${pkg.version}`
    return {
      type: "library",
      "bom-ref": purl,
      name: pkg.name,
      version: pkg.version,
      purl,
      ...(pkg.repository ? { externalReferences: [{ type: "website", url: pkg.repository }] } : {}),
      licenses: [licenseEntry(pkg.license)],
    }
  })
  const fingerprint = hash(JSON.stringify(components))
  const uuid = `${fingerprint.slice(0, 8)}-${fingerprint.slice(8, 12)}-5${fingerprint.slice(13, 16)}-${(
    (Number.parseInt(fingerprint[16]!, 16) & 0x3) | 0x8
  ).toString(16)}${fingerprint.slice(17, 20)}-${fingerprint.slice(20, 32)}`
  const sbom = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: `urn:uuid:${uuid}`,
    version: 1,
    metadata: {
      tools: [{ vendor: "UMBA Consulting Engineers", name: "script/licenses.ts" }],
      component: {
        type: "application",
        "bom-ref": "umba-code",
        name: rootManifest.name ?? "umba-code",
        version: rootManifest.version ?? "0.0.0",
      },
    },
    components,
  }
  return `${JSON.stringify(sbom, null, 2)}\n`
}

function licenseEntry(license: string): { license: { id: string } } | { expression: string } | { license: { name: string } } {
  if (license === "UNKNOWN" || license.startsWith("SEE LICEN")) return { license: { name: license } }
  const canonical: Record<string, string> = {
    "apache-2.0": "Apache-2.0",
    "bsd-2-clause": "BSD-2-Clause",
    "bsd-3-clause": "BSD-3-Clause",
    "cc0-1.0": "CC0-1.0",
    "lgpl-3.0-or-later": "LGPL-3.0-or-later",
    "mit": "MIT",
    "mpl-2.0": "MPL-2.0",
    "isc": "ISC",
    "0bsd": "0BSD",
    "blueoak-1.0.0": "BlueOak-1.0.0",
    "unlicense": "Unlicense",
  }
  if (/^[A-Za-z0-9.+-]+$/.test(license)) {
    const id = canonical[license.toLowerCase()]
    if (id) return { license: { id } }
    if (/^[A-Z]/.test(license)) return { license: { id: license } }
  }
  if (/\b(OR|AND|WITH)\b/.test(license)) return { expression: license }
  return { license: { name: license } }
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ")
}

function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  return "`".repeat(Math.max(3, longest + 1))
}
