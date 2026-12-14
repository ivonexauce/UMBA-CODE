import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { originPattern, isExtensionPageSender } from "../src/shared"

const root = join(import.meta.dir, "..")
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")) as Record<string, any>

function source(name: string): string {
  return readFileSync(join(root, "src", name), "utf8")
}

describe("manifest", () => {
  test("is MV3 and branded", () => {
    expect(manifest.manifest_version).toBe(3)
    expect(manifest.name).toStartWith("UMBA CODE")
    expect(manifest.version).toMatch(/^\d+(\.\d+){1,3}$/)
    expect(manifest.background.type).toBe("module")
    expect(manifest.background.service_worker).toBe("dist/background.js")
  })

  test("has no install-time host access and only narrow permissions", () => {
    expect(manifest.host_permissions).toEqual([])
    expect(manifest.optional_host_permissions.sort()).toEqual(["http://*/*", "https://*/*"])
    expect(manifest.permissions.sort()).toEqual(["activeTab", "alarms", "scripting", "storage", "tabGroups", "tabs"])
    expect(manifest.optional_permissions).toEqual(["debugger"])
  })

  test("cannot run remote code", () => {
    expect(manifest.content_security_policy.extension_pages).toBe("script-src 'self'; object-src 'self'")
    for (const file of ["popup.html", "options.html", "picker.html"]) {
      const html = readFileSync(join(root, file), "utf8")
      expect(html).not.toMatch(/\son[a-z]+\s*=/i)
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i)
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i)
      expect(html).not.toMatch(/<iframe/i)
      const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((match) => match[1])
      expect(scripts.length).toBeGreaterThan(0)
      for (const script of scripts) {
        expect(script.startsWith("dist/") || script.startsWith(".")).toBe(true)
      }
    }
  })

  test("references icons that exist", () => {
    for (const path of Object.values(manifest.icons) as string[]) {
      expect(existsSync(join(root, path))).toBe(true)
    }
    expect(existsSync(join(root, manifest.action.default_popup))).toBe(true)
    expect(existsSync(join(root, manifest.options_page))).toBe(true)
  })
})

describe("extension privacy boundaries", () => {
  test("never touches cookies or page storage", () => {
    for (const file of ["background.ts", "content.ts", "popup.ts", "options.ts", "picker.ts"]) {
      const text = source(file)
      expect(text).not.toMatch(/chrome\.cookies/)
      expect(text).not.toMatch(/document\.cookie/)
      expect(text).not.toMatch(/localStorage/)
      expect(text).not.toMatch(/sessionStorage/)
    }
  })

  test("does not load remote code or use eval", () => {
    for (const file of ["background.ts", "content.ts", "popup.ts", "options.ts", "picker.ts", "shared.ts"]) {
      const text = source(file)
      expect(text).not.toMatch(/\beval\s*\(/)
      expect(text).not.toMatch(/\bnew\s+Function\s*\(/)
      expect(text).not.toMatch(/\bimport\s*\(/) // no dynamic imports of remote code
    }
  })

  test("only the loopback bridge is a network destination", () => {
    for (const file of ["background.ts", "popup.ts", "options.ts", "picker.ts"]) {
      const text = source(file)
      expect(text).not.toMatch(/fetch\s*\(/)
      expect(text).not.toMatch(/XMLHttpRequest/)
      expect(text).not.toMatch(/new\s+WebSocket\((?!settings\.bridgeUrl)/)
    }
    const options = source("options.ts")
    expect(options).toContain('url.protocol !== "ws:"')
    expect(options).toContain("loopbackHost")
  })

  test("sensitive values are never collected by snapshots", () => {
    const content = source("content.ts")
    expect(content).toContain("sensitiveElementReason")
    expect(content).toContain("HANDOFF_REQUIRED")
    expect(content).toContain("detectCaptcha")
  })
})

describe("originPattern", () => {
  test("reduces a URL to its origin without credentials", () => {
    expect(originPattern("https://example.com/path?q=1")).toBe("https://example.com/*")
    expect(originPattern("http://localhost:3000/app")).toBe("http://localhost/*")
    expect(originPattern("https://user:pass@example.com/")).toBe("https://example.com/*")
    expect(originPattern("https://[::1]:4173/")).toBe("https://[::1]/*")
  })

  test("rejects non-http schemes and malformed URLs", () => {
    expect(originPattern("chrome://settings")).toBeNull()
    expect(originPattern("file:///etc/passwd")).toBeNull()
    expect(originPattern("javascript:alert(1)")).toBeNull()
    expect(originPattern("not a url")).toBeNull()
  })
})

describe("message sender scoping", () => {
  test("separates extension pages from content scripts", () => {
    const base = "chrome-extension://abcdefghijklmnopabcdefghijklmnop/"
    expect(isExtensionPageSender({ url: `${base}popup.html` }, base)).toBe(true)
    expect(isExtensionPageSender({ url: "https://example.com/" }, base)).toBe(false)
    expect(isExtensionPageSender({}, base)).toBe(false)
  })
})
