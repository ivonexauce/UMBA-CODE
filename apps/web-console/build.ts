#!/usr/bin/env bun
/**
 * UMBA CODE web console build.
 *
 * Static shell plus one bundled ES module for the API helpers. No framework and
 * no third-party browser dependency.
 */

import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { join, normalize, resolve, sep } from "node:path"

const root = import.meta.dir
const source = join(root, "src")
const dist = join(root, "dist")
const branding = join(root, "../../branding")
const checkOnly = process.argv.includes("--check")
const serve = process.argv.includes("--serve")

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

const REQUIRED = [
  "index.html",
  "styles.css",
  "app.ts",
  "api.ts",
  "manifest.webmanifest",
  "assets/lockup.svg",
  "generated/favicon/favicon-32.png",
  "generated/favicon/apple-touch-icon.png",
]

async function check() {
  const missing: string[] = []
  for (const file of REQUIRED) {
    const path = file.startsWith("assets/") || file.startsWith("generated/") ? join(branding, file) : join(source, file)
    if (!(await exists(path))) missing.push(file)
  }
  if (missing.length) throw new Error(`missing required files:\n  ${missing.join("\n  ")}`)
}

async function build() {
  await check()
  await rm(dist, { recursive: true, force: true })
  await mkdir(dist, { recursive: true })
  await cp(source, dist, { recursive: true })
  await rm(join(dist, "api.ts"))
  await mkdir(join(dist, "assets/brand"), { recursive: true })
  await cp(join(branding, "assets/lockup.svg"), join(dist, "assets/brand/lockup.svg"))
  await cp(join(branding, "generated/favicon"), join(dist, "assets/brand/favicon"), { recursive: true })
  await cp(join(branding, "generated/favicon/android-chrome-192.png"), join(dist, "assets/brand/pwa-192.png"))
  await cp(join(branding, "generated/icons/icon-512.png"), join(dist, "assets/brand/pwa-512.png"))

  const result = await Bun.build({
    entrypoints: [join(source, "api.ts")],
    outdir: dist,
    target: "browser",
    format: "esm",
    minify: false,
    naming: "api.js",
  })
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    throw new Error("failed to bundle api.ts")
  }

  const appResult = await Bun.build({
    entrypoints: [join(source, "app.ts")],
    outdir: dist,
    target: "browser",
    format: "esm",
    minify: false,
    naming: "app.js",
  })
  if (!appResult.success) {
    for (const log of appResult.logs) console.error(log)
    throw new Error("failed to bundle app.ts")
  }

  await rm(join(dist, "app.ts"), { recursive: false, force: true })

  await writeFile(
    join(dist, "console.json"),
    `${JSON.stringify({ product: "UMBA CODE", surface: "web-console", preview: true }, null, 2)}\n`,
  )
  const files = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: dist }))
  console.log(`built ${files.length} files into apps/web-console/dist`)
}

function contentType(path: string): string {
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase()
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
    }[extension] ?? "application/octet-stream"
  )
}

async function run() {
  if (checkOnly) {
    await check()
    console.log("web console sources and brand assets are present")
    return
  }
  await build()
  if (!serve) return

  const port = Number(process.env.UMBA_CONSOLE_PORT ?? 4322)
  const base = resolve(dist)
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url)
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 })
      let pathname: string
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        return new Response("bad request", { status: 400 })
      }
      if (pathname.includes("\0")) return new Response("bad request", { status: 400 })
      if (pathname === "/") pathname = "/index.html"
      const file = normalize(join(base, pathname))
      if (!file.startsWith(base + sep) && file !== base) return new Response("not found", { status: 404 })
      const info = await stat(file).catch(() => undefined)
      if (!info?.isFile()) return new Response("not found", { status: 404 })
      return new Response(request.method === "HEAD" ? null : Bun.file(file), {
        headers: {
          "content-type": contentType(file),
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
          // frame-ancestors is ignored in <meta>, so the local server sends it as a header.
          "content-security-policy": "frame-ancestors 'none'",
          "referrer-policy": "no-referrer",
        },
      })
    },
  })
  console.log(`serving http://127.0.0.1:${server.port}`)
}

run().catch((cause) => {
  console.error((cause as Error).message)
  process.exit(1)
})
