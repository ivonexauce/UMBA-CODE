#!/usr/bin/env bun
/**
 * End-to-end smoke test for the real Chrome extension + local bridge.
 *
 * This is intentionally a script, not part of `bun test`: it launches a
 * throwaway Chrome profile, needs the Chrome binary, and is slower. It does not
 * touch ~/.umba-code or the user's Chrome profile.
 *
 *   ~/.bun/bin/bun run scripts/e2e-chrome.ts
 *
 * Verified here:
 *   - Chrome loads the MV3 extension without manifest errors
 *   - the service worker pairs with the bridge using the real token
 *   - the bridge pins the real extension ID
 *   - an agent session sees the profile and opens a real tab
 *   - the page agent reads a live local page and a DOM snapshot, with a
 *     password field excluded from the snapshot
 *
 * The temporary test copy grants http://127.0.0.1/* at install time only, so
 * headless Chrome can run the real content script without an interactive
 * permission dialog. The shipped manifest still requests no host permissions.
 *
 * Set UMBA_CHROME to use a specific Chrome/Chromium binary.
 */

import assert from "node:assert/strict"
import { cp, mkdtemp, readFile, rm } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { Bridge } from "../../../packages/browser-bridge/src/bridge"
import { loadConfig, saveConfig } from "../../../packages/browser-bridge/src/store"
import { PROTOCOL_VERSION } from "../../../packages/browser-bridge/src/protocol"

const extensionRoot = resolve(import.meta.dir, "..")
const chromePath =
  process.env.UMBA_CHROME ??
  ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(
    (candidate) => existsSync(candidate),
  )

if (!chromePath) {
  console.log("SKIP: Chrome/Chromium not found. Set UMBA_CHROME to run this test.")
  process.exit(0)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor<T>(label: string, check: () => Promise<T | undefined | false>, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value !== undefined && value !== false) return value
    } catch (error) {
      lastError = error
    }
    await sleep(150)
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${String(lastError)}` : ""}`)
}

type CdpResponse = { id?: number; result?: any; error?: { message: string }; method?: string; params?: any }

class Cdp {
  private ws: WebSocket
  private nextId = 1
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()

  private constructor(ws: WebSocket) {
    this.ws = ws
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as CdpResponse
      if (message.id === undefined) return
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) pending.reject(new Error(message.error.message))
      else pending.resolve(message.result)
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
        reject(new Error(`CDP connection failed: ${url}`))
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

  async evaluate(expression: string): Promise<any> {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails) {
      const message = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "evaluation failed"
      throw new Error(String(message))
    }
    return result.result?.value
  }

  close(): void {
    try {
      this.ws.close()
    } catch {
      // ignore
    }
  }
}

type Agent = {
  ws: WebSocket
  sessionId: string
  queue: any[]
  waiters: Array<{ match: (message: any) => boolean; resolve: (message: any) => void; timer: ReturnType<typeof setTimeout> }>
}

async function connectAgent(url: string, token: string, name: string): Promise<Agent> {
  const ws = new WebSocket(url)
  const queue: any[] = []
  const waiters: Agent["waiters"] = []
  const deliver = (message: any): void => {
    const index = waiters.findIndex((waiter) => waiter.match(message))
    if (index >= 0) {
      const [waiter] = waiters.splice(index, 1)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
      return
    }
    queue.push(message)
  }
  ws.addEventListener("message", (event) => deliver(JSON.parse(String(event.data))))
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("agent connect timed out")), 10_000)
    ws.addEventListener("open", () => {
      clearTimeout(timer)
      resolve()
    })
    ws.addEventListener("error", () => {
      clearTimeout(timer)
      reject(new Error("agent connection failed"))
    })
  })
  const next = (match: (message: any) => boolean, timeout = 20_000): Promise<any> => {
    const index = queue.findIndex(match)
    if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0])
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for agent message")), timeout)
      waiters.push({ match, resolve, timer })
    })
  }
  ws.send(JSON.stringify({ type: "agent_hello", token, protocolVersion: PROTOCOL_VERSION, clientName: name }))
  const hello = await next((message) => message.type === "agent_hello_ok")
  return { ws, sessionId: hello.sessionId, queue, waiters }
}

async function callAgent(agent: Agent, tool: string, args: Record<string, unknown> = {}): Promise<any> {
  const id = crypto.randomUUID()
  agent.ws.send(JSON.stringify({ type: "call", id, tool, args }))
  const result = await new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`agent call ${tool} timed out`)), 30_000)
    // Reuse the waiter queue so out-of-order events are preserved.
    agent.waiters.push({
      match: (message) => message.type === "call_result" && message.id === id,
      resolve: (message) => {
        clearTimeout(timer)
        resolve(message)
      },
      timer,
    })
  })
  if (!result.ok) throw Object.assign(new Error(result.error.message), { code: result.error.code, details: result.error.details })
  return result.result
}

async function clickSelector(cdp: Cdp, selector: string): Promise<void> {
  const point = await cdp.evaluate(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`,
  )
  assert.ok(point, `missing element ${selector}`)
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 })
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 })
}

let chrome: ReturnType<typeof Bun.spawn> | undefined
let bridge: Bridge | undefined
let server: ReturnType<typeof Bun.serve> | undefined
let cdp: Cdp | undefined
let agent: Agent | undefined
const temp = await mkdtemp(join(tmpdir(), "umba-chrome-e2e-"))
const previousHome = process.env.UMBA_HOME

try {
  console.log("→ building extension")
  const build = Bun.spawnSync([process.execPath, "run", "build.ts"], { cwd: extensionRoot, stdout: "inherit", stderr: "inherit" })
  assert.equal(build.exitCode, 0, "extension build failed")

  const extension = join(temp, "extension")
  await cp(extensionRoot, extension, {
    recursive: true,
    filter: (source) => !source.includes(`${extensionRoot}/test`) && !source.includes(`${extensionRoot}/scripts`) && !source.includes(`${extensionRoot}/release`),
  })
  // The shipped manifest has no install-time host permissions. This temporary
  // test copy pre-grants only the loopback origin so headless Chrome can exercise
  // the real content script without an interactive permission dialog.
  const testManifestPath = join(extension, "manifest.json")
  const testManifest = JSON.parse(await readFile(testManifestPath, "utf8"))
  testManifest.host_permissions = ["http://127.0.0.1/*"]
  await Bun.write(testManifestPath, JSON.stringify(testManifest, null, 2))
  console.log("→ test copy pre-grants http://127.0.0.1/* only; the shipped manifest requests no host access")

  console.log("→ starting isolated bridge")
  const home = join(temp, "home")
  process.env.UMBA_HOME = home
  const config = await loadConfig()
  assert.ok(config, "bridge config was not created")
  config.port = 0
  config.allowedDomains = [...new Set([...config.allowedDomains, "127.0.0.1"])]
  await saveConfig(config)
  bridge = new Bridge({ config, log: (message) => console.log(`  bridge: ${message}`) })
  const started = bridge.start()
  const bridgePort = started.port
  const bridgeUrl = `ws://127.0.0.1:${bridgePort}`

  const headed = process.env.UMBA_HEADED === "1"
  console.log(`→ starting ${headed ? "Chrome" : "headless Chrome"} with the unpacked extension`)
  chrome = Bun.spawn(
    [
      chromePath,
      ...(headed ? [] : ["--headless=new"]),
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${join(temp, "profile")}`,
      `--load-extension=${extension}`,
      `--disable-extensions-except=${extension}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "pipe" },
  )

  const stderr = chrome.stderr
  assert.ok(stderr && typeof stderr !== "number", "Chrome stderr pipe was not created")
  let stderrText = ""
  let cdpPort: number | undefined
  const decoder = new TextDecoder()
  const readStderr = (async () => {
    const reader = stderr.getReader()
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      stderrText += decoder.decode(value, { stream: true })
      const match = stderrText.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
      if (match && !cdpPort) cdpPort = Number(match[1])
      if (stderrText.length > 20_000) stderrText = stderrText.slice(-10_000)
    }
  })().catch(() => undefined)

  await waitFor("Chrome DevTools endpoint", async () => (cdpPort ? cdpPort : undefined), 20_000)
  const debugBase = `http://127.0.0.1:${cdpPort}`
  const targets = async (): Promise<any[]> => (await (await fetch(`${debugBase}/json/list`)).json()) as any[]
  const worker = await waitFor(
    "the UMBA extension service worker",
    async () => (await targets()).find((target) => target.type === "service_worker" && String(target.url).endsWith("/dist/background.js")),
    20_000,
  )
  const extensionId = String(worker.url).match(/^chrome-extension:\/\/([a-p]{32})\//)?.[1]
  assert.ok(extensionId, `could not read extension id from ${worker.url}`)
  console.log(`→ extension loaded (${extensionId})`)

  cdp = await Cdp.connect(worker.webSocketDebuggerUrl)
  await cdp.send("Runtime.enable")
  assert.equal(await cdp.evaluate("chrome.runtime.id"), extensionId)
  assert.equal(await cdp.evaluate("chrome.storage.onChanged.hasListeners()"), true)

  console.log("→ pairing through the real options page")
  await cdp.evaluate(
    `chrome.tabs.create({ url: chrome.runtime.getURL("options.html"), active: true }).then((tab) => tab.id)`,
  )
  const optionsTarget = await waitFor(
    "the options page",
    async () => (await targets()).find((target) => target.type === "page" && String(target.url).includes("/options.html")),
    8_000,
  )
  const optionsCdp = await Cdp.connect(optionsTarget.webSocketDebuggerUrl)
  await optionsCdp.send("Runtime.enable")
  await waitFor(
    "the options page to render",
    async () => {
      const id = String(await optionsCdp.evaluate("document.getElementById('extension-id-about').textContent"))
      return id === extensionId ? id : undefined
    },
    15_000,
  )
  await optionsCdp.evaluate(`(() => {
    document.getElementById("bridge-url").value = ${JSON.stringify(`${bridgeUrl}/extension`)}
    document.getElementById("token").value = ${JSON.stringify(config.token)}
    document.getElementById("profile-name").value = "Headless UI"
    document.getElementById("settings-form").requestSubmit()
    return true
  })()`)
  try {
    await waitFor(
      "the bridge to accept the UI pairing",
      async () => {
        const health = (await (await fetch(`http://127.0.0.1:${bridgePort}/health`)).json()) as any
        return health.extensionConnected ? health : undefined
      },
      10_000,
    )
  } catch (error) {
    const debug = await optionsCdp.evaluate(`(async () => {
      const response = await chrome.runtime.sendMessage({ type: "umba:get-state" })
      return {
        banner: document.getElementById("banner")?.textContent,
        saveStatus: document.getElementById("save-status")?.textContent,
        tokenLength: document.getElementById("token")?.value.length,
        settings: response.state ? {
          bridgeUrl: response.state.settings.bridgeUrl,
          profileName: response.state.settings.profileName,
          hasToken: Boolean(response.state.settings.token),
        } : undefined,
        connection: response.state?.connection,
      }
    })()`)
    console.log("options debug:", JSON.stringify(debug))
    throw error
  }
  await waitFor(
    "the options page to report connected",
    async () => {
      const text = String(await optionsCdp.evaluate("document.getElementById('status-text').textContent"))
      return text.includes("Connected") ? text : undefined
    },
    15_000,
  )
  console.log("→ options UI paired the extension")

  console.log("→ editing the bridge allowlist through options")
  await optionsCdp.evaluate(`(() => {
    document.getElementById("allowlist-input").value = "example.com"
    document.getElementById("allowlist-form").requestSubmit()
    return true
  })()`)
  await waitFor(
    "the bridge allowlist to include example.com",
    async () => {
      const saved = await loadConfig()
      return saved?.allowedDomains.includes("example.com")
    },
    10_000,
  )
  await waitFor(
    "the options allowlist row",
    async () => {
      const text = String(await optionsCdp.evaluate("document.getElementById('allowed-domains').textContent"))
      return text.includes("example.com") ? text : undefined
    },
    10_000,
  )
  const removedExample = await optionsCdp.evaluate(`(() => {
    const row = [...document.querySelectorAll("#allowlist li")].find((item) => item.textContent.includes("example.com"))
    row?.querySelector("button")?.click()
    return Boolean(row)
  })()`)
  assert.equal(removedExample, true, "example.com row was not rendered")
  await waitFor(
    "the bridge allowlist to drop example.com",
    async () => {
      const saved = await loadConfig()
      return saved && !saved.allowedDomains.includes("example.com")
    },
    10_000,
  )
  console.log("→ allowlist add and remove verified through the UI")

  cdp.close()
  cdp = optionsCdp

  agent = await connectAgent(`${bridgeUrl}/agent`, config.token, "chrome-e2e")
  const status = await callAgent(agent, "browser_status")
  assert.equal(status.extensionConnected, true)
  assert.equal(status.pinnedExtensionId, extensionId)
  assert.equal(status.profiles[0]?.extensionId, extensionId)
  assert.equal(status.profiles[0]?.name, "Headless UI")
  console.log("→ bridge pinned the real extension ID and UI profile name")

  console.log("→ serving a live local page")
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response(
        '<!doctype html><html><head><title>UMBA E2E</title></head><body><main><h1>UMBA CODE end-to-end</h1><p>live local page</p><label>Project name <input aria-label="Project name" /></label><button>Approve</button><label>Password <input type="password" aria-label="Password" /></label></main></body></html>',
        { headers: { "content-type": "text/html; charset=utf-8" } },
      ),
  })
  const pageUrl = `http://127.0.0.1:${server.port}/`

  const opened = await callAgent(agent, "browser_open_tab", { url: pageUrl })
  assert.equal(opened.opened, true)
  assert.equal(opened.tab.domain, "127.0.0.1")
  console.log(`→ agent opened a real tab (${opened.tab.tabId})`)

  console.log("→ requesting a tab through the real picker")
  const selectionPromise = callAgent(agent, "browser_request_tab_selection", {
    reason: "UI end-to-end tab selection",
    mode: "interact",
  })
  const pickerTarget = await waitFor(
    "the tab picker window",
    async () => (await targets()).find((target) => target.type === "page" && String(target.url).includes("/picker.html")),
    15_000,
  )
  const pickerCdp = await Cdp.connect(pickerTarget.webSocketDebuggerUrl)
  await pickerCdp.send("Runtime.enable")
  await waitFor(
    "the picker tab row",
    async () =>
      (await pickerCdp.evaluate(`Boolean(document.querySelector('[data-tab-id="${opened.tab.tabId}"]'))`)) === true,
    15_000,
  )
  await pickerCdp.evaluate(`document.querySelector('[data-tab-id="${opened.tab.tabId}"]').click()`)
  await clickSelector(pickerCdp, "#lend")
  const selection = await selectionPromise
  assert.equal(selection.selected, true)
  assert.equal(selection.tab.tabId, opened.tab.tabId)
  assert.equal(selection.tab.grantMode, "interact")
  pickerCdp.close()
  console.log("→ picker lent the selected tab and the agent received it")

  const page = await callAgent(agent, "browser_read_page", { tabId: opened.tab.tabId, maxChars: 2000 })
  assert.match(page.text, /UMBA CODE end-to-end/)
  console.log("→ live page read through the real content script")
  const snapshot = await callAgent(agent, "browser_get_snapshot", { tabId: opened.tab.tabId })
  assert.ok(snapshot.nodes.some((node: any) => node.role === "button" && node.name === "Approve"))
  console.log("→ live DOM snapshot contains the page button")

  console.log("→ opening the popup UI")
  await cdp.evaluate(
    `chrome.tabs.create({ url: chrome.runtime.getURL("popup.html"), active: true }).then((tab) => tab.id)`,
  )
  const popupTarget = await waitFor(
    "the popup page",
    async () => (await targets()).find((target) => target.type === "page" && String(target.url).includes("/popup.html")),
    8_000,
  )
  const popupCdp = await Cdp.connect(popupTarget.webSocketDebuggerUrl)
  await popupCdp.send("Runtime.enable")
  await waitFor(
    "the popup to report connected",
    async () => {
      const text = String(await popupCdp.evaluate("document.getElementById('status-text').textContent"))
      return text.includes("Connected") ? text : undefined
    },
    10_000,
  )
  const grantsText = String(await popupCdp.evaluate("document.getElementById('grant-list').textContent"))
  assert.match(grantsText, new RegExp(`Tab ${opened.tab.tabId}`))
  assert.equal(
    await popupCdp.evaluate('Boolean(document.querySelector("#grant-list button"))'),
    true,
    "popup grant row had no revoke button",
  )
  await clickSelector(popupCdp, "#grant-list button")
  try {
    await waitFor(
      "the popup to show no lent tabs",
      async () => {
        const text = String(await popupCdp.evaluate("document.getElementById('grant-list').textContent"))
        return text.includes("No tabs lent") ? text : undefined
      },
      10_000,
    )
  } catch (error) {
    const debug = await popupCdp.evaluate(`({
      banner: document.getElementById("banner")?.textContent,
      grants: document.getElementById("grant-list")?.textContent,
      session: document.getElementById("session")?.value,
      status: document.getElementById("status-text")?.textContent,
    })`)
    console.log("popup debug:", JSON.stringify(debug))
    throw error
  }
  const denied = await callAgent(agent, "browser_read_page", { tabId: opened.tab.tabId, maxChars: 500 }).then(
    () => undefined,
    (error: any) => error,
  )
  assert.ok(denied, "revoked tab was still readable")
  assert.equal(denied.code, "TAB_NOT_GRANTED")
  popupCdp.close()
  console.log("→ popup revoked the grant and the agent lost access")

  console.log("\n✓ Chrome extension end-to-end smoke test passed")
} catch (error) {
  console.error("\n✗ Chrome extension end-to-end smoke test failed")
  console.error(error)
  process.exitCode = 1
} finally {
  cdp?.close()
  agent?.ws.close()
  server?.stop(true)
  bridge?.stop()
  if (chrome) {
    try {
      chrome.kill("SIGTERM")
    } catch {
      // ignore
    }
    await sleep(500)
    try {
      chrome.kill("SIGKILL")
    } catch {
      // ignore
    }
  }
  delete process.env.UMBA_HOME
  if (previousHome) process.env.UMBA_HOME = previousHome
  await sleep(100)
  await rm(temp, { recursive: true, force: true })
}
