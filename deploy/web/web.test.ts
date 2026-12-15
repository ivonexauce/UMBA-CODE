import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { resolveWebDeployPlan } from "./plan.ts"
import { HOSTS, probeHosts } from "./probe.ts"

const root = import.meta.dir
const caddyfile = readFileSync(join(root, "Caddyfile"), "utf8")

function block(host: string): string {
  const start = caddyfile.indexOf(`${host} {`)
  expect(start, `missing site block for ${host}`).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let index = caddyfile.indexOf("{", start); index < caddyfile.length; index++) {
    if (caddyfile[index] === "{") depth++
    if (caddyfile[index] === "}") {
      depth--
      if (depth === 0) return caddyfile.slice(start, index + 1)
    }
  }
  throw new Error(`unterminated site block for ${host}`)
}

describe("Caddyfile", () => {
  test("defines all four authorised hosts with automatic HTTPS only", () => {
    expect(HOSTS).toEqual([
      "code.umbaconsulting.com",
      "app.code.umbaconsulting.com",
      "docs.code.umbaconsulting.com",
      "downloads.code.umbaconsulting.com",
    ])
    for (const host of HOSTS) {
      const site = block(host)
      expect(site).toContain("import umba_security_headers")
      expect(site).not.toContain("http://")
      expect(site).not.toContain("tls internal")
      expect(site).toContain("handle /healthz")
      expect(site).toContain('respond "ok" 200')
      expect(site).toContain("file_server")
      expect(site).not.toMatch(/^\s*browse\b/m)
      if (!host.startsWith("downloads.")) expect(site).toContain("try_files")
      expect(site).toContain("Cache-Control")
      expect(site).toContain("import umba_access_log")
    }
    expect(caddyfile).not.toMatch(/^umbaconsulting\.com \{/m)
  })

  test("security headers snippet sets TLS and browser hardening headers", () => {
    for (const required of [
      'Strict-Transport-Security "max-age=31536000; includeSubDomains; preload"',
      `Content-Security-Policy "frame-ancestors 'none'"`,
      'X-Frame-Options "DENY"',
      'X-Content-Type-Options "nosniff"',
      'Referrer-Policy "strict-origin-when-cross-origin"',
      "Permissions-Policy",
      "camera=()",
      "-Server",
      "-X-Powered-By",
    ]) {
      expect(caddyfile).toContain(required)
    }
  })

  test("maps each host to its documented root and keeps downloads persistent", () => {
    expect(block("code.umbaconsulting.com")).toContain("root * /srv/umba/website")
    expect(block("app.code.umbaconsulting.com")).toContain("root * /srv/umba/console")
    expect(block("docs.code.umbaconsulting.com")).toContain("root * /srv/umba/docs")
    const downloads = block("downloads.code.umbaconsulting.com")
    expect(downloads).toContain("root * /srv/umba/downloads")
    expect(downloads).toContain('header /downloads/* Cache-Control "public, max-age=31536000, immutable"')
  })

  test("placeholder downloads page makes no availability claim", () => {
    const html = readFileSync(join(root, "downloads/index.html"), "utf8")
    expect(html).toContain("No published release artifacts are available yet.")
    expect(html).toContain("Content-Security-Policy")
    expect(html).not.toMatch(/<script/i)
  })
})

describe("web deploy plan", () => {
  test("defaults to dry-run and requires typed DEPLOY confirmation to deploy", () => {
    expect(resolveWebDeployPlan({ eventName: "workflow_dispatch", inputDeploy: "false" })).toEqual({
      deploy: false,
      dryRun: true,
      confirm: "DEPLOY",
    })
    expect(() =>
      resolveWebDeployPlan({ eventName: "workflow_dispatch", inputDeploy: "true", inputConfirm: "deploy" }),
    ).toThrow(/exactly "DEPLOY"/)
    expect(
      resolveWebDeployPlan({ eventName: "workflow_dispatch", inputDeploy: "true", inputConfirm: "DEPLOY" }),
    ).toEqual({ deploy: true, dryRun: false, confirm: "DEPLOY" })
    expect(() => resolveWebDeployPlan({ eventName: "push", inputDeploy: "false" })).toThrow(/workflow_dispatch/)
  })
})

describe("web host probe", () => {
  const goodHeaders = {
    "strict-transport-security": "max-age=31536000; includeSubDomains; preload",
    "content-security-policy": "frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=()",
  }
  const fakeFetch = (headers: Record<string, string>) =>
    (async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith("/healthz")) return new Response("ok\n", { status: 200, headers })
      return new Response("<!doctype html><title>ok</title>", { status: 200, headers })
    }) as typeof fetch

  test("passes when health and security headers satisfy the policy", async () => {
    const results = await probeHosts(fakeFetch(goodHeaders), ["code.umbaconsulting.com"])
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ host: "code.umbaconsulting.com", status: 200, rootStatus: 200 })
  })

  test("fails when a required header or health status is wrong", async () => {
    const badHeaders = { ...goodHeaders, "x-frame-options": "SAMEORIGIN" }
    await expect(probeHosts(fakeFetch(badHeaders), ["code.umbaconsulting.com"])).rejects.toThrow(/X-Frame-Options/)
    const broken = (async (input: string | URL | Request) =>
      new Response(String(input).endsWith("/healthz") ? "down" : "ok", { status: 503, headers: goodHeaders })) as typeof fetch
    await expect(probeHosts(broken, ["docs.code.umbaconsulting.com"])).rejects.toThrow(/HTTP 503/)
  })
})

describe("deploy script fail-closed behaviour", () => {
  test("refuses without typed confirmation", () => {
    const result = Bun.spawnSync(["bash", join(root, "deploy.sh"), root], {
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
      stdout: "pipe",
      stderr: "pipe",
    })
    expect(result.exitCode).not.toBe(0)
    expect(result.stderr.toString()).toContain("UMBA_WEB_DEPLOY_CONFIRM=DEPLOY")
  })

  test("syntax is valid bash", () => {
    const result = Bun.spawnSync(["bash", "-n", join(root, "deploy.sh")], { stdout: "pipe", stderr: "pipe" })
    expect(result.exitCode).toBe(0)
  })
})
