import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { buildDocs, loadDocs, renderMarkdown, REQUIRED_DOCS } from "../build.ts"

const STRICT_CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'"

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

describe("docs site generator", () => {
  test("loads all public docs with unique clean slugs and excludes AGENTS.md", async () => {
    const { docs, sources } = await loadDocs()
    expect(sources.has("AGENTS.md")).toBe(false)
    const slugs = docs.map((doc) => doc.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const file of REQUIRED_DOCS) {
      expect(sources.has(file), `missing docs/${file}`).toBe(true)
    }
    for (const doc of docs) {
      expect(doc.slug).toMatch(/^[a-z0-9-]+$/)
      expect(doc.title.length).toBeGreaterThan(2)
      expect(doc.summary.length).toBeGreaterThan(5)
    }
  })

  test("renders markdown without raw HTML and rewrites document links", async () => {
    const { docs } = await loadDocs()
    const html = renderMarkdown("# Title\n\nSee [deployment](DEPLOYMENT.md) and [external](https://example.com) and [script](../script/release/plan.ts).\n\n<script>alert(1)</script>\n", docs)
    expect(html).toContain('href="/deployment"')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("script/release/plan.ts\">")
    expect(html).toContain("doc-ref")
  })

  test("builds clean-route pages with strict CSP and no inline script or style", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-docs-build-"))
    try {
      const docs = await buildDocs(work)
      const home = await readFile(path.join(work, "index.html"), "utf8")
      expect(home).toContain(STRICT_CSP)
      expect(home).toContain("no signed release, public download, hosted service or production deployment has been published yet")
      expect(home).not.toMatch(/<script/i)
      expect(home).not.toMatch(/\sstyle=/i)
      expect(home).not.toMatch(/\son[a-z]+\s*=/i)
      for (const doc of docs) {
        const pagePath = path.join(work, doc.slug, "index.html")
        expect(await exists(pagePath), `missing page for ${doc.slug}`).toBe(true)
        const html = await readFile(pagePath, "utf8")
        expect(html).toContain(STRICT_CSP)
        expect(html).not.toMatch(/<script/i)
        expect(html).not.toMatch(/\sstyle=/i)
        expect(html).not.toMatch(/\son[a-z]+\s*=/i)
        expect(html).toContain('class="sidebar"')
        for (const match of html.matchAll(/href="(\/[^"]*)"/g)) {
          const href = match[1]!
          if (href.startsWith("/assets/") || href === "/styles.css") continue
          const route = href.slice(1).split("#")[0]!
          if (!route) continue
          const target = path.join(work, route, "index.html")
          expect(await exists(target), `${doc.slug} links to missing route ${href}`).toBe(true)
        }
      }
      const info = JSON.parse(await readFile(path.join(work, "build-info.json"), "utf8"))
      expect(info.product).toBe("UMBA CODE")
      expect(info.site).toBe("docs")
      expect(info.pages).toBe(docs.length)
      expect(info.slugs).toContain("installation")
      expect(info.slugs).toContain("release-governance")
      expect(info.slugs).toContain("security-verification-plan")
      const files = await readdir(work)
      expect(files).toContain("assets")
      expect(files).toContain("styles.css")
      expect(files).toContain("robots.txt")
      expect(files).toContain("sitemap.xml")
      const robots = await readFile(path.join(work, "robots.txt"), "utf8")
      expect(robots).toContain("Sitemap: https://docs.code.umbaconsulting.com/sitemap.xml")
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })
})
