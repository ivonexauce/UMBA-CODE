#!/usr/bin/env bun
/**
 * UMBA CODE documentation site build.
 *
 * Renders every public Markdown document under docs/ into a static page with
 * clean routes, strict meta CSP, no inline script or style, and UMBA brand
 * assets. No framework and no third-party runtime dependencies.
 *
 *   bun run build.ts [--check] [--serve]
 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { basename, join, normalize, resolve, sep } from "node:path"

const root = import.meta.dir
const repo = resolve(root, "../..")
const docsDir = join(repo, "docs")
const dist = join(root, "dist")
const branding = join(repo, "branding")

const checkOnly = process.argv.includes("--check")
const serve = process.argv.includes("--serve")

export const EXCLUDED_FILES = new Set(["AGENTS.md"])
export const REQUIRED_DOCS = [
  "ARCHITECTURE.md",
  "BROWSER_SECURITY.md",
  "DEPLOYMENT.md",
  "INCIDENT_RESPONSE.md",
  "INSTALLATION.md",
  "LICENSING.md",
  "RELEASE_GOVERNANCE.md",
  "RELEASING.md",
  "SECURITY_VERIFICATION_PLAN.md",
]

const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'"

export type DocEntry = {
  slug: string
  file: string
  title: string
  summary: string
  order: number
}

const PREFERRED_ORDER = [
  "INSTALLATION.md",
  "DEPLOYMENT.md",
  "RELEASING.md",
  "RELEASE_GOVERNANCE.md",
  "INCIDENT_RESPONSE.md",
  "SECURITY_VERIFICATION_PLAN.md",
  "BROWSER_SECURITY.md",
  "ARCHITECTURE.md",
  "LICENSING.md",
  "BRANDING.md",
  "PRODUCTION_HARDENING_PLAN.md",
  "IMPLEMENTATION_ROADMAP.md",
  "PRODUCTION_READINESS_ASSESSMENT.md",
  "DESKTOP_BRANDING.md",
  "REBRANDING_AUDIT.md",
]

export function slugFor(file: string): string {
  return basename(file, ".md").toLowerCase().replaceAll("_", "-").replace(/[^a-z0-9-]/g, "-")
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function plainSummary(markdown: string, title: string): string {
  const lines = markdown.split("\n")
  const paragraph = lines
    .map((line) => line.trim())
    .find(
      (line) =>
        line &&
        !line.startsWith("#") &&
        !line.startsWith("```") &&
        !line.startsWith("|") &&
        !line.startsWith("---") &&
        !line.startsWith(">") &&
        !/^[-*]\s/.test(line) &&
        !/^\d+\.\s/.test(line),
    )
  if (!paragraph) return `UMBA CODE documentation: ${title}`
  const clean = paragraph
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*_]/g, "")
    .trim()
  return clean.length > 150 ? `${clean.slice(0, 147).trimEnd()}...` : clean
}

export async function loadDocs(input: { docsDir?: string; repoRoot?: string } = {}): Promise<{
  docs: DocEntry[]
  sources: Map<string, string>
}> {
  const dir = input.docsDir ?? docsDir
  const entries = (await readdir(dir)).filter((name) => name.endsWith(".md") && !EXCLUDED_FILES.has(name)).sort()
  const docs: DocEntry[] = []
  const sources = new Map<string, string>()
  for (const file of entries) {
    const markdown = await readFile(join(dir, file), "utf8")
    const titleMatch = markdown.match(/^#\s+(.+)$/m)
    const title = (titleMatch?.[1] ?? basename(file, ".md").replaceAll("-", " ")).replace(/`/g, "").trim()
    const preferred = PREFERRED_ORDER.indexOf(file)
    docs.push({
      slug: slugFor(file),
      file,
      title,
      summary: plainSummary(markdown, title),
      order: preferred === -1 ? 100 + docs.length : preferred,
    })
    sources.set(file, markdown)
  }
  docs.sort((a, b) => a.order - b.order || a.file.localeCompare(b.file))
  return { docs, sources }
}

function rewriteLinks(html: string, docs: DocEntry[]): string {
  const byFile = new Map(docs.map((doc) => [doc.file.toLowerCase(), doc.slug]))
  const byBase = new Map(docs.map((doc) => [basename(doc.file).toLowerCase(), doc.slug]))
  return html.replace(/<a href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (full, rawHref: string, rest: string, text: string) => {
    const href = rawHref.replaceAll("&amp;", "&")
    if (/^(https?:|mailto:|tel:|#)/i.test(href)) {
      if (/^https?:/i.test(href) && !/rel=/.test(rest)) {
        return `<a href="${rawHref}" rel="noopener noreferrer"${rest}>${text}</a>`
      }
      return full
    }
    if (href.startsWith("/")) return full
    const [pathPart, hash = ""] = href.split("#")
    const clean = (pathPart ?? "").replace(/^\.\//, "").replace(/^\.\.\//, "")
    const fileName = clean.split("/").pop()?.toLowerCase() ?? ""
    const slug = byFile.get(clean.toLowerCase()) ?? byBase.get(fileName)
    if (slug) return `<a href="/${slug}${hash ? `#${hash}` : ""}"${rest}>${text}</a>`
    // Relative references to repository files are not part of the static site.
    // Render the label as inert text rather than a dead link.
    return `<span class="doc-ref">${text}</span>`
  })
}

export function renderMarkdown(markdown: string, docs: DocEntry[]): string {
  const rendered = Bun.markdown.html(markdown, { noHtmlBlocks: true, noHtmlSpans: true })
  return rewriteLinks(rendered, docs)
}

function layout(input: {
  title: string
  description: string
  docs: DocEntry[]
  activeSlug?: string
  canonicalPath: string
  body: string
}): string {
  const nav = input.docs
    .map(
      (doc) =>
        `<li><a href="/${doc.slug}"${doc.slug === input.activeSlug ? ' aria-current="page"' : ""}>${escapeHtml(doc.title)}</a></li>`,
    )
    .join("\n          ")
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(input.title)} — UMBA CODE Docs</title>
    <meta name="description" content="${escapeHtml(input.description)}" />
    <meta name="theme-color" content="#14243A" />
    <meta
      http-equiv="Content-Security-Policy"
      content="${CSP}"
    />
    <link rel="icon" href="/assets/brand/favicon/favicon-32.png" sizes="32x32" />
    <link rel="apple-touch-icon" href="/assets/brand/favicon/apple-touch-icon.png" />
    <meta property="og:title" content="${escapeHtml(input.title)} — UMBA CODE Docs" />
    <meta property="og:description" content="${escapeHtml(input.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://docs.code.umbaconsulting.com${escapeHtml(input.canonicalPath)}" />
    <meta property="og:image" content="https://docs.code.umbaconsulting.com/assets/brand/og.png" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="wrap">
        <a class="brand" href="/" aria-label="UMBA CODE documentation home">
          <img src="/assets/brand/lockup.svg" alt="UMBA CODE" width="136" height="39" />
          <span>Documentation</span>
        </a>
        <nav class="top-nav" aria-label="Product">
          <a href="https://code.umbaconsulting.com/">Website</a>
          <a href="https://code.umbaconsulting.com/releases.html">Releases</a>
          <a href="https://code.umbaconsulting.com/download.html">Download status</a>
          <a href="https://app.code.umbaconsulting.com/">Console preview</a>
        </nav>
      </div>
    </header>
    ${input.body}
    <footer class="site-footer">
      <div class="wrap">
        <span>UMBA CODE — Your AI Engineering Workforce. Built on the MIT-licensed OpenCode engine.</span>
        <span><a href="https://code.umbaconsulting.com/licensing.html">Licensing</a> · <a href="/licensing">Licence inventory</a></span>
      </div>
    </footer>
  </body>
</html>
`
}

function docPage(doc: DocEntry, docs: DocEntry[], markdown: string): string {
  const nav = docs
    .map(
      (entry) =>
        `<li><a href="/${entry.slug}"${entry.slug === doc.slug ? ' aria-current="page"' : ""}>${escapeHtml(entry.title)}</a></li>`,
    )
    .join("\n          ")
  const body = `<div class="layout">
      <aside class="sidebar" aria-label="Documentation">
        <h2>Documents</h2>
        <ul>
          ${nav}
        </ul>
      </aside>
      <main id="main" class="article">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Docs</a> / ${escapeHtml(doc.title)}</nav>
        ${renderMarkdown(markdown, docs)}
      </main>
    </div>`
  return layout({
    title: doc.title,
    description: doc.summary,
    docs,
    activeSlug: doc.slug,
    canonicalPath: `/${doc.slug}`,
    body,
  })
}

function homePage(docs: DocEntry[]): string {
  const cards = docs
    .map(
      (doc) =>
        `<a class="card" href="/${doc.slug}"><h2>${escapeHtml(doc.title)}</h2><p>${escapeHtml(doc.summary)}</p></a>`,
    )
    .join("\n      ")
  const body = `<main id="main">
      <section class="hero-docs">
        <div class="wrap">
          <p class="eyebrow">UMBA CODE Documentation</p>
          <h1>Operator and engineering reference.</h1>
          <p class="lede">Installation, deployment, security, release governance and architecture notes for UMBA CODE, generated directly from the repository's Markdown documents.</p>
          <p class="status-note">Current availability: source builds are verified in hosted CI; no signed release, public download, hosted service or production deployment has been published yet. Documents describe what exists today and label plans and limitations explicitly.</p>
        </div>
      </section>
      <section class="card-grid" aria-label="Documents">
      ${cards}
      </section>
    </main>`
  return layout({
    title: "Documentation",
    description: "UMBA CODE installation, deployment, security, release governance and architecture documentation.",
    docs,
    canonicalPath: "/",
    body,
  })
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function checkDocs(): Promise<DocEntry[]> {
  const missing: string[] = []
  for (const file of REQUIRED_DOCS) if (!(await exists(join(docsDir, file)))) missing.push(`docs/${file}`)
  for (const asset of [
    "assets/lockup.svg",
    "generated/favicon/favicon-32.png",
    "generated/favicon/apple-touch-icon.png",
    "generated/og.png",
  ]) {
    if (!(await exists(join(branding, asset)))) missing.push(`branding/${asset}`)
  }
  if (missing.length > 0) throw new Error(`missing required docs or brand files:\n  ${missing.join("\n  ")}`)
  const { docs } = await loadDocs()
  if (docs.length < REQUIRED_DOCS.length) throw new Error("docs directory is unexpectedly small")
  return docs
}

export async function buildDocs(outdir = dist): Promise<DocEntry[]> {
  const docs = await checkDocs()
  const { sources } = await loadDocs()
  await rm(outdir, { recursive: true, force: true })
  await mkdir(outdir, { recursive: true })
  await writeFile(join(outdir, "index.html"), homePage(docs))
  for (const doc of docs) {
    const markdown = sources.get(doc.file)!
    const page = docPage(doc, docs, markdown)
    await mkdir(join(outdir, doc.slug), { recursive: true })
    await writeFile(join(outdir, doc.slug, "index.html"), page)
  }
  await mkdir(join(outdir, "assets/brand/favicon"), { recursive: true })
  await cp(join(branding, "assets/lockup.svg"), join(outdir, "assets/brand/lockup.svg"))
  await cp(join(branding, "assets/mark.svg"), join(outdir, "assets/brand/mark.svg"))
  await cp(join(branding, "generated/favicon"), join(outdir, "assets/brand/favicon"), { recursive: true })
  await cp(join(branding, "generated/og.png"), join(outdir, "assets/brand/og.png"))
  await cp(join(root, "src/styles.css"), join(outdir, "styles.css"))
  await writeFile(
    join(outdir, "build-info.json"),
    `${JSON.stringify(
      {
        product: "UMBA CODE",
        site: "docs",
        generatedFrom: "docs/*.md",
        pages: docs.length,
        slugs: docs.map((doc) => doc.slug),
      },
      null,
      2,
    )}\n`,
  )
  await writeFile(join(outdir, "robots.txt"), "User-agent: *\nAllow: /\nSitemap: https://docs.code.umbaconsulting.com/sitemap.xml\n")
  await writeFile(
    join(outdir, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${docs.map((doc) => `  <url><loc>https://docs.code.umbaconsulting.com/${doc.slug}</loc></url>`).join("\n")}
</urlset>
`,
  )
  const files = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: outdir }))
  console.log(`built ${files.length} files (${docs.length} documents) into ${outdir}`)
  return docs
}

function contentType(path: string): string {
  const extension = path.slice(path.lastIndexOf(".")).toLowerCase()
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".xml": "application/xml",
      ".txt": "text/plain; charset=utf-8",
    }[extension] ?? "application/octet-stream"
  )
}

async function serveDocs() {
  const base = resolve(dist)
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(process.env.UMBA_DOCS_PORT ?? 4323),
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
      const candidates = pathname === "/" ? ["/index.html"] : [pathname, `${pathname}.html`, `${pathname}/index.html`]
      let file: string | undefined
      for (const candidate of candidates) {
        const normalized = normalize(join(base, candidate))
        if (!normalized.startsWith(base + sep) && normalized !== base) return new Response("not found", { status: 404 })
        const info = await stat(normalized).catch(() => undefined)
        if (info?.isFile()) {
          file = normalized
          break
        }
      }
      if (!file) return new Response("not found", { status: 404 })
      return new Response(request.method === "HEAD" ? null : Bun.file(file), {
        headers: {
          "content-type": contentType(file),
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
          "content-security-policy": "frame-ancestors 'none'",
          "referrer-policy": "strict-origin-when-cross-origin",
        },
      })
    },
  })
  console.log(`serving docs at http://127.0.0.1:${server.port}`)
}

if (import.meta.main) {
  if (checkOnly) {
    const docs = await checkDocs()
    console.log(`docs sources and brand assets are present (${docs.length} documents)`)
  } else {
    await buildDocs()
    if (serve) await serveDocs()
  }
}
