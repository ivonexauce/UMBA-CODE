#!/usr/bin/env bun
/**
 * Build the UMBA CODE Chrome MV3 extension.
 *
 *   bun run build.ts            bundle scripts, copy icons, validate
 *   bun run build.ts --check    validate without writing dist
 *   bun run build.ts --zip      also produce release/umba-code-browser-<version>.zip
 *
 * Validation is deliberately strict: the extension must not request broad host
 * permissions, must not use inline scripts, and must not reference remote code.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const root = import.meta.dir
const repo = resolve(root, "../..")
const dist = join(root, "dist")
const iconsDir = join(root, "icons")
const releaseDir = join(root, "release")
const checkOnly = Bun.argv.includes("--check")
const makeZip = Bun.argv.includes("--zip")

const ICONS = [16, 32, 48, 64, 128, 256]
const MANIFEST = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")) as Record<string, any>

function fail(message: string): never {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

async function build(entrypoint: string, format: "esm" | "iife"): Promise<{ name: string; code: string }> {
  const outdir = mkdtempSync(join(tmpdir(), "umba-chrome-build-"))
  try {
    const result = await Bun.build({
      entrypoints: [join(root, entrypoint)],
      outdir,
      target: "browser",
      format,
      minify: false,
      sourcemap: "none",
      naming: "[name].js",
    })
    if (!result.success) {
      for (const log of result.logs) console.error(log)
      fail(`Bundling ${entrypoint} failed.`)
    }
    const output = result.outputs.find((entry) => entry.kind === "entry-point")
    if (!output) fail(`No entry-point output for ${entrypoint}.`)
    return { name: output.path.split("/").pop()!, code: await Bun.file(output.path).text() }
  } finally {
    rmSync(outdir, { recursive: true, force: true })
  }
}

function validateManifest(): void {
  if (MANIFEST.manifest_version !== 3) fail("manifest_version must be 3.")
  if (!/^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/.test(MANIFEST.version ?? "")) fail("manifest version is invalid.")
  for (const part of String(MANIFEST.version ?? "").split(".")) {
    if (Number(part) > 65535) fail("manifest version component exceeds 65535.")
  }
  if (!MANIFEST.name?.startsWith("UMBA CODE")) fail("manifest name must be the UMBA CODE product.")
  if (JSON.stringify(MANIFEST.host_permissions ?? []) !== "[]") fail("host_permissions must stay empty; site access is requested per origin at runtime.")
  const optionalHosts: string[] = MANIFEST.optional_host_permissions ?? []
  const allowedOptionalHosts = new Set(["http://*/*", "https://*/*"])
  for (const pattern of optionalHosts) {
    if (!allowedOptionalHosts.has(pattern)) fail(`unexpected optional host permission: ${pattern}`)
  }
  for (const pattern of allowedOptionalHosts) {
    if (!optionalHosts.includes(pattern)) fail(`optional host permission missing: ${pattern}`)
  }
  const allowedPermissions = new Set(["tabs", "scripting", "storage", "alarms", "tabGroups", "activeTab"])
  for (const permission of MANIFEST.permissions ?? []) {
    if (!allowedPermissions.has(permission)) fail(`unexpected permission: ${permission}`)
  }
  const optional: string[] = MANIFEST.optional_permissions ?? []
  for (const permission of optional) {
    if (permission !== "debugger") fail(`unexpected optional permission: ${permission}`)
  }
  if (MANIFEST.background?.service_worker !== "dist/background.js") fail("background service worker must be dist/background.js.")
  if (MANIFEST.content_security_policy?.extension_pages !== "script-src 'self'; object-src 'self'") {
    fail("unexpected extension CSP.")
  }
  if (MANIFEST.description && MANIFEST.description.length > 132) fail("manifest description exceeds 132 characters.")
  if (MANIFEST.action?.default_popup !== "popup.html") fail("popup action must point at popup.html.")
  if (MANIFEST.options_page !== "options.html") fail("options_page must point at options.html.")
  for (const [size, path] of Object.entries(MANIFEST.icons ?? {})) {
    if (!existsSync(join(repo, "branding/generated/icons", `icon-${size}.png`))) fail(`missing source icon for ${size} (${path}).`)
  }
}

function validateHtml(): void {
  for (const file of ["popup.html", "options.html", "picker.html"]) {
    const html = readFileSync(join(root, file), "utf8")
    if (/\son[a-z]+\s*=/i.test(html)) fail(`${file} contains an inline event handler; the extension CSP forbids it.`)
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) fail(`${file} contains an inline script; the extension CSP forbids it.`)
    if (/<script[^>]+src=["']https?:/i.test(html)) fail(`${file} loads remote code.`)
    if (/\beval\s*\(/.test(html)) fail(`${file} contains eval.`)
    if (/<iframe/i.test(html)) fail(`${file} must not embed frames.`)
  }
}

function validateBundle(name: string, code: string): void {
  if (/\beval\s*\(/.test(code)) fail(`${name} contains eval().`)
  if (/\bnew\s+Function\s*\(/.test(code)) fail(`${name} constructs functions from strings.`)
  if (code.length > 3_000_000) fail(`${name} is unexpectedly large (${code.length} bytes).`)
}

async function copyIcons(): Promise<void> {
  mkdirSync(iconsDir, { recursive: true })
  for (const size of ICONS) {
    const source = join(repo, "branding/generated/icons", `icon-${size}.png`)
    if (!existsSync(source)) fail(`Missing brand icon ${source}. Run the branding generator first.`)
    await Bun.write(join(iconsDir, `icon-${size}.png`), Bun.file(source))
  }
}

function verifyBuilt(): void {
  for (const file of ["manifest.json", "popup.html", "options.html", "picker.html", "ui.css"]) {
    if (!existsSync(join(root, file))) fail(`Missing extension file ${file}.`)
  }
  for (const script of ["background.js", "content.js", "popup.js", "options.js", "picker.js"]) {
    if (!existsSync(join(dist, script))) fail(`Missing built script dist/${script}.`)
  }
  for (const size of ICONS) {
    if (!existsSync(join(iconsDir, `icon-${size}.png`))) fail(`Missing icon icons/icon-${size}.png.`)
  }
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"))
  const version = manifest.version
  if (!version) fail("manifest version missing.")
}

async function zip(): Promise<void> {
  mkdirSync(releaseDir, { recursive: true })
  const target = join(releaseDir, `umba-code-browser-${MANIFEST.version}.zip`)
  rmSync(target, { force: true })
  const entries = ["manifest.json", "popup.html", "options.html", "picker.html", "ui.css", "icons", "dist"]
  for (const entry of entries) {
    if (!existsSync(join(root, entry))) fail(`Cannot package missing ${entry}.`)
  }
  const zipBin = Bun.which("zip")
  if (!zipBin) fail("The zip executable is not installed. Install it or omit --zip.")
  const process = Bun.spawnSync([zipBin, "-r", "-q", target, ...entries], { cwd: root, stdout: "inherit", stderr: "inherit" })
  if (process.exitCode !== 0) fail("zip failed.")
  const size = statSync(target).size
  console.log(`✓ packaged ${target} (${size} bytes)`)
  const listing = Bun.spawnSync([zipBin, "-sf", target], { cwd: root })
  if (listing.exitCode !== 0) fail("Packaged zip failed integrity check.")
  console.log(`✓ zip integrity verified`)
}

async function main(): Promise<void> {
  validateManifest()
  validateHtml()

  const background = await build("src/background.ts", "esm")
  const content = await build("src/content.ts", "iife")
  const pages = await Promise.all([
    build("src/popup.ts", "iife"),
    build("src/options.ts", "iife"),
    build("src/picker.ts", "iife"),
  ])

  for (const output of [background, content, ...pages]) validateBundle(output.name, output.code)

  if (checkOnly) {
    console.log(`✓ manifest, HTML and ${1 + 1 + pages.length} bundles validated (not written)`)
    return
  }

  rmSync(dist, { recursive: true, force: true })
  mkdirSync(dist, { recursive: true })
  for (const output of [background, content, ...pages]) {
    await Bun.write(join(dist, output.name), output.code)
  }
  await copyIcons()
  verifyBuilt()
  const files = readdirSync(dist).sort().join(", ")
  console.log(`✓ bundled ${files}`)
  console.log(`✓ extension ready at ${root}`)
  console.log("  load it with chrome://extensions → Developer mode → Load unpacked")

  if (makeZip) await zip()
}

await main()
