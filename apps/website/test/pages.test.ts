import { describe, expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

const source = join(import.meta.dir, "../src")

const pages = [
  "index.html",
  "docs.html",
  "security.html",
  "enterprise.html",
  "releases.html",
  "support.html",
  "download.html",
  "licensing.html",
]

describe("website pages", () => {
  test("all required pages exist and ship the strict CSP without inline script or style", async () => {
    for (const page of pages) {
      const html = await readFile(join(source, page), "utf8")
      expect(html).toContain("Content-Security-Policy")
      expect(html).toContain("default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'")
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i)
      expect(html).not.toMatch(/\sstyle=/i)
      expect(html).not.toMatch(/\son[a-z]+\s*=/i)
      expect(html).toContain('src="/app.js"')
      expect(html).toContain('href="/styles.css"')
      expect(html).toContain('class="skip-link"')
    }
  })

  test("internal links resolve to shipped files", async () => {
    const assets = new Set(await readdir(source))
    for (const page of pages) {
      const html = await readFile(join(source, page), "utf8")
      for (const match of html.matchAll(/href="(\/[^"]*)"/g)) {
        const href = match[1]!
        if (href.startsWith("/downloads/") || href.startsWith("/assets/")) continue
        const path = href.slice(1).split("#")[0] ?? ""
        if (!path) continue
        expect(assets.has(path), `${page} links to missing internal file ${href}`).toBe(true)
      }
    }
  })

  test("new documentation and honesty pages cover the required sections", async () => {
    const required: Record<string, string[]> = {
      "docs.html": [
        "quick-start",
        "Install on your PATH",
        "Connect a model provider",
        "Run an engineering task",
        "Requirements",
        "Upgrade and uninstall",
      ],
      "security.html": ["Gateway authentication", "Isolation and RBAC", "Known limitations"],
      "enterprise.html": ["Deployment profiles", "Local · Enterprise · Production"],
      "releases.html": ["No published release yet", "Channel matrix", "Source milestones"],
      "support.html": ["Documentation first", "Security disclosures", "FAQ"],
      "download.html": ["downloads.json", "docs.html"],
      "licensing.html": ["lion mark", "MIT License"],
    }
    for (const [page, sections] of Object.entries(required)) {
      const html = await readFile(join(source, page), "utf8")
      for (const text of sections) expect(html, `${page} should mention ${text}`).toContain(text)
    }
  })
})
