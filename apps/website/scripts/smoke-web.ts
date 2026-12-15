#!/usr/bin/env bun
/**
 * Real-browser smoke test for the UMBA CODE website and console.
 *
 * Launches Chrome for Testing headless with an isolated profile and drives it
 * over the DevTools protocol. It asserts the rendered DOM (not just the source),
 * fails on page exceptions and console errors, and writes screenshots to
 * $UMBA_SMOKE_DIR (default: the system temp directory).
 *
 *   bun run scripts/smoke-web.ts
 *
 * Start the servers first:
 *   bun run apps/website/build.ts --serve
 *   bun run --cwd apps/web-console build.ts --serve
 */

import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const chromePath =
  process.env.UMBA_CHROME ??
  [
    "/Users/umbaconsultingengineers/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((candidate) => existsSync(candidate))

if (!chromePath) throw new Error("No Chrome binary found. Set UMBA_CHROME.")

const site = process.env.UMBA_SITE_URL ?? "http://127.0.0.1:4321"
const consoleUrl = process.env.UMBA_CONSOLE_URL ?? "http://127.0.0.1:4322"
const output = process.env.UMBA_SMOKE_DIR ?? join(tmpdir(), "umba-smoke")
await mkdir(output, { recursive: true })

type CdpEvent = { method?: string; params?: any; id?: number }
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }

class Cdp {
  private nextId = 1
  private pending = new Map<number, Pending>()
  errors: string[] = []

  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as CdpEvent
      if (message.id !== undefined) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        clearTimeout(pending.timer)
        if ((message as any).error) pending.reject(new Error((message as any).error.message))
        else pending.resolve((message as any).result)
        return
      }
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params?.exceptionDetails
        this.errors.push(`exception: ${details?.exception?.description ?? details?.text ?? "unknown"}`)
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params?.type === "error") {
        const text = (message.params.args ?? [])
          .map((arg: any) => arg.value ?? arg.description ?? "")
          .filter(Boolean)
          .join(" ")
        this.errors.push(`console: ${text}`)
      }
      if (message.method === "Log.entryAdded" && ["error", "warning"].includes(message.params?.entry?.level)) {
        this.errors.push(`${message.params.entry.level}: ${message.params.entry.text}`)
      }
    })
  }

  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP connect timed out")), 10_000)
      ws.addEventListener("open", () => {
        clearTimeout(timer)
        resolve()
      })
      ws.addEventListener("error", () => {
        clearTimeout(timer)
        reject(new Error("CDP connection failed"))
      })
    })
    return new Cdp(ws)
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} timed out`))
      }, 20_000)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate<T>(expression: string): Promise<T> {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "evaluate failed")
    }
    return result.result?.value as T
  }

  close() {
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

async function waitFor<T>(label: string, probe: () => Promise<T | undefined>, timeout = 15_000): Promise<T> {
  const start = Date.now()
  let last: unknown
  while (Date.now() - start < timeout) {
    try {
      const value = await probe()
      if (value !== undefined) return value
    } catch (error) {
      last = error
    }
    await Bun.sleep(150)
  }
  throw new Error(`timed out waiting for ${label}${last ? `: ${String(last)}` : ""}`)
}

async function checkPage(
  debugBase: string,
  name: string,
  url: string,
  probe: string,
  viewports: Array<{ label: string; width: number; height: number }>,
) {
  const target = (await (
    await fetch(`${debugBase}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })
  ).json()) as { id: string; webSocketDebuggerUrl: string }
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
  try {
    await cdp.send("Runtime.enable")
    await cdp.send("Log.enable")
    await cdp.send("Page.enable")
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: viewports[0]!.width,
      height: viewports[0]!.height,
      deviceScaleFactor: 1,
      mobile: false,
    })

    const ready = await waitFor(
      `${name} to boot`,
      () =>
        cdp.evaluate<boolean>(
          `location.href.startsWith(${JSON.stringify(url)}) && document.readyState === "complete" && Boolean(${probe})`,
        ).then((value) => (value ? true : undefined)),
      20_000,
    )
    assert.equal(ready, true)

    // Give the catalogue fetch and first paint a moment, then assert content.
    await Bun.sleep(600)
    const result = await cdp.evaluate<{ ok: boolean; detail: string }>(probe)
    assert.equal(result.ok, true, `${name}: ${result.detail}`)
    console.log(`✓ ${name}: ${result.detail}`)

    for (const viewport of viewports) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.width < 600,
      })
      await Bun.sleep(200)
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
      const path = join(output, `${name}-${viewport.label}.png`)
      await writeFile(path, Buffer.from(shot.data, "base64"))
      console.log(`  screenshot ${path}`)
    }

    // Ignore benign audit warnings from Chrome itself; fail on page errors.
    const pageErrors = cdp.errors.filter(
      (message) => !message.includes("favicon") && !message.includes("Autofill.enable"),
    )
    assert.deepEqual(pageErrors, [], `${name} logged browser errors:\n${pageErrors.join("\n")}`)
  } finally {
    cdp.close()
    await fetch(`${debugBase}/json/close/${target.id}`).catch(() => undefined)
  }
}

async function checkAuthenticatedConsole(debugBase: string, password: string) {
  const target = (await (
    await fetch(`${debugBase}/json/new?${encodeURIComponent(`${consoleUrl}/`)}`, { method: "PUT" })
  ).json()) as { id: string; webSocketDebuggerUrl: string }
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
  try {
    await cdp.send("Runtime.enable")
    await cdp.send("Log.enable")
    await cdp.send("Page.enable")
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
    await waitFor("console login form", () =>
      cdp.evaluate<boolean>(`Boolean(document.querySelector("#connect-form") && document.readyState === "complete")`).then((v) => (v ? true : undefined)),
    )

    await cdp.evaluate(`(() => {
      document.querySelector("#server-url").value = ${JSON.stringify(process.env.UMBA_E2E_SERVER ?? "http://127.0.0.1:4096")}
      document.querySelector("#server-password").value = ${JSON.stringify(password)}
      document.querySelector("#connect-form").requestSubmit()
      return true
    })()`)

    const connected = await waitFor(
      "the console to authenticate",
      () =>
        cdp.evaluate<boolean>(`document.querySelector("#app")?.hidden === false`).then((v) => {
          if (v) return true
          const error = document.querySelector("#login-error")
          if (error && !error.hidden && error.textContent) throw new Error(error.textContent)
          return undefined
        }),
      20_000,
    )
    assert.equal(connected, true)

    const sessionsReady = await waitFor(
      "the session list",
      () =>
        cdp.evaluate<number>(`document.querySelectorAll("#sessions button").length`).then((count) =>
          count > 0 ? count : undefined,
        ),
      10_000,
    )
    assert.ok(sessionsReady >= 1)

    const summary = await cdp.evaluate<{ ok: boolean; detail: string }>(`(() => {
      const server = document.querySelector("#server-label")?.textContent ?? ""
      const version = document.querySelector("#version-label")?.textContent ?? ""
      const titles = [...document.querySelectorAll("#sessions button")].map((node) => node.textContent ?? "")
      const loginHidden = document.querySelector("#login")?.hidden === true
      return {
        ok: loginHidden && server.includes("127.0.0.1:4096") && version.length > 0 && titles.some((title) => title.includes("UMBA console smoke")),
        detail: "server=" + server + " version=" + version + " sessions=" + titles.length,
      }
    })()`)
    assert.equal(summary.ok, true, summary.detail)
    console.log(`✓ web-console auth: ${summary.detail}`)

    await cdp.evaluate(`document.querySelector("#sessions button").click(); true`)
    const transcriptReady = await waitFor(
      "the transcript",
      () =>
        cdp.evaluate<string>(`document.querySelector("#transcript")?.textContent ?? ""`).then((text) =>
          text.includes("no text messages") ? text : undefined,
        ),
      10_000,
    )
    assert.ok(transcriptReady.includes("no text messages"))

    const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
    const path = join(output, "web-console-connected-desktop.png")
    await writeFile(path, Buffer.from(shot.data, "base64"))
    console.log(`  screenshot ${path}`)

    const errors = cdp.errors.filter((message) => !message.includes("favicon") && !message.includes("Autofill.enable"))
    assert.deepEqual(errors, [], `authenticated console logged browser errors:\n${errors.join("\n")}`)
  } finally {
    cdp.close()
    await fetch(`${debugBase}/json/close/${target.id}`).catch(() => undefined)
  }
}

const profile = await mkdtemp(join(tmpdir(), "umba-smoke-profile-"))
const chrome = Bun.spawn(
  [
    chromePath,
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdout: "ignore", stderr: "pipe" },
)

let stderrText = ""
let port: number | undefined
const stderr = chrome.stderr
assert.ok(stderr && typeof stderr !== "number")
const read = (async () => {
  const decoder = new TextDecoder()
  const reader = stderr.getReader()
  while (true) {
    const { value, done } = await reader.read()
    if (done) return
    stderrText += decoder.decode(value, { stream: true })
    const match = stderrText.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
    if (match && !port) port = Number(match[1])
  }
})().catch(() => undefined)

try {
  await waitFor("Chrome DevTools", async () => port, 20_000)
  const base = `http://127.0.0.1:${port}`

  await checkPage(
    base,
    "website-home",
    `${site}/`,
    `(() => {
      const cards = document.querySelectorAll(".card").length
      const agents = document.querySelectorAll(".agent").length
      const logo = document.querySelector(".brand img")
      const h1 = document.querySelector("h1")?.textContent?.replace(/\\s+/g, " ").trim() ?? ""
      return {
        ok: cards === 6 && agents === 4 && h1.includes("Your AI Engineering Workforce") && (logo?.naturalWidth ?? 0) > 0,
        detail: cards + " cards, " + agents + " agents, h1=" + h1.slice(0, 60),
      }
    })()`,
    [
      { label: "desktop", width: 1440, height: 1000 },
      { label: "mobile", width: 390, height: 844 },
    ],
  )

  await checkPage(
    base,
    "website-download",
    `${site}/download.html`,
    `(() => {
      const platforms = document.querySelectorAll(".platform").length
      const planned = document.querySelectorAll(".status.planned").length
      const preview = document.querySelectorAll(".status.preview").length
      const available = document.querySelectorAll(".status.available").length
      const updated = document.querySelector("#catalogue-updated")?.textContent ?? ""
      return {
        ok: platforms === 7 && planned === 6 && preview === 1 && available === 0 && updated.startsWith("Catalogue updated"),
        detail: platforms + " platforms, " + planned + " planned, " + preview + " preview, " + available + " available",
      }
    })()`,
    [{ label: "desktop", width: 1440, height: 1200 }],
  )

  for (const [name, path, heading] of [
    ["website-docs", "/docs.html", "Install, connect, build."],
    ["website-security", "/security.html", "Autonomy with a boundary."],
    ["website-enterprise", "/enterprise.html", "A workspace gateway your team can audit."],
    ["website-releases", "/releases.html", "No published release yet."],
    ["website-support", "/support.html", "Help, honestly scoped."],
    ["website-licensing", "/licensing.html", "Licensing and notices."],
  ] as const) {
    await checkPage(
      base,
      name,
      `${site}${path}`,
      `(() => {
        const h1 = document.querySelector("h1")?.textContent?.replace(/\\s+/g, " ").trim() ?? ""
        const logo = document.querySelector(".brand img")
        const links = document.querySelectorAll("#site-nav a").length
        const fits = document.documentElement.scrollWidth <= window.innerWidth + 1
        return {
          ok: h1 === ${JSON.stringify(heading)} && (logo?.naturalWidth ?? 0) > 0 && links === 6 && fits,
          detail: "h1=" + h1 + " navLinks=" + links + " fits=" + fits,
        }
      })()`,
      name === "website-docs"
        ? [
            { label: "desktop", width: 1440, height: 1000 },
            { label: "mobile", width: 390, height: 844 },
          ]
        : [{ label: "desktop", width: 1440, height: 1000 }],
    )
  }

  await checkPage(
    base,
    "web-console",
    `${consoleUrl}/`,
    `(() => {
      const login = document.querySelector("#login")
      const h1 = document.querySelector("h1")?.textContent?.trim() ?? ""
      const logo = document.querySelector(".brand img")
      return {
        ok: login && login.hidden === false && h1.includes("Connect to your engine") && (logo?.naturalWidth ?? 0) > 0,
        detail: "login visible, h1=" + h1.slice(0, 50),
      }
    })()`,
    [{ label: "desktop", width: 1280, height: 900 }],
  )

  const password = process.env.UMBA_E2E_PASSWORD
  if (password) await checkAuthenticatedConsole(base, password)
} finally {
  chrome.kill()
  await read
  await rm(profile, { recursive: true, force: true })
}
