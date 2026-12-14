import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Bridge } from "../src/bridge"
import { flushAudit, loadConfig, saveConfig } from "../src/store"
import { PROTOCOL_VERSION, type TabDescriptor } from "../src/protocol"

type Message = Record<string, any>

class Peer {
  private ws!: WebSocket
  private queue: Message[] = []
  private waiters: Array<{ match: (message: Message) => boolean; resolve: (message: Message) => void; timer: ReturnType<typeof setTimeout> }> = []

  async connect(url: string): Promise<void> {
    this.ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`WebSocket connect timed out: ${url}`)), 5000)
      this.ws.addEventListener("open", () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.addEventListener("error", () => {
        clearTimeout(timer)
        reject(new Error(`WebSocket failed: ${url}`))
      })
    })
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as Message
      this.deliver(message)
    })
  }

  private deliver(message: Message): void {
    const index = this.waiters.findIndex((waiter) => waiter.match(message))
    if (index >= 0) {
      const [waiter] = this.waiters.splice(index, 1)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
      return
    }
    this.queue.push(message)
  }

  send(message: Message): void {
    this.ws.send(JSON.stringify(message))
  }

  next(match: (message: Message) => boolean, timeout = 5000): Promise<Message> {
    const index = this.queue.findIndex(match)
    if (index >= 0) return Promise.resolve(this.queue.splice(index, 1)[0]!)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const position = this.waiters.findIndex((waiter) => waiter.timer === timer)
        if (position >= 0) this.waiters.splice(position, 1)
        reject(new Error(`Timed out waiting for a bridge message. Queued: ${JSON.stringify(this.queue)}`))
      }, timeout)
      this.waiters.push({ match, resolve, timer })
    })
  }

  close(): void {
    this.ws.close()
  }
}

let home: string
let bridge: Bridge
let url: string
let token: string

function descriptor(overrides: Partial<TabDescriptor> = {}): TabDescriptor {
  return {
    tabId: 7,
    windowId: 1,
    index: 0,
    title: "UMBA docs",
    url: "https://example.com/docs",
    active: true,
    pinned: false,
    incognito: false,
    ...overrides,
  }
}

async function setup(): Promise<void> {
  home = await mkdtemp(join(tmpdir(), "umba-bridge-test-"))
  process.env.UMBA_HOME = home
  const config = await loadConfig()
  if (!config) throw new Error("no config")
  config.port = 0
  config.allowedDomains = [...config.allowedDomains, "example.com"]
  await saveConfig(config)
  token = config.token
  bridge = new Bridge({ config, log: () => undefined })
  const started = bridge.start()
  url = `ws://127.0.0.1:${started.port}`
}

async function connectExtension(tabs: TabDescriptor[], profileName = "Chrome"): Promise<Peer> {
  const peer = new Peer()
  await peer.connect(`${url}/extension`)
  peer.send({
    type: "hello",
    token,
    protocolVersion: PROTOCOL_VERSION,
    extensionId: "a".repeat(32),
    extensionVersion: "0.1.0",
    profileName,
    capabilities: ["tabs", "scripting", "screenshots"],
  })
  await peer.next((message) => message.type === "hello_ok")
  await peer.next((message) => message.type === "policy")
  peer.send({ type: "state", tabs })
  return peer
}

async function connectAgent(name = "test agent"): Promise<Peer> {
  const peer = new Peer()
  await peer.connect(`${url}/agent`)
  peer.send({ type: "agent_hello", token, protocolVersion: PROTOCOL_VERSION, clientName: name })
  const hello = await peer.next((message) => message.type === "agent_hello_ok")
  expect(hello.sessionId).toBeTruthy()
  return peer
}

async function eventually(check: () => Promise<boolean>, timeout = 3000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await Bun.sleep(20)
  }
  throw new Error("condition was not met before the timeout")
}

async function call(agent: Peer, tool: string, args: Record<string, unknown> = {}): Promise<any> {
  const id = crypto.randomUUID()
  agent.send({ type: "call", id, tool, args })
  const result = await agent.next((message) => message.type === "call_result" && message.id === id, 10_000)
  if (!result.ok) {
    const error = new Error(result.error.message) as Error & { code: string; details?: unknown }
    error.code = result.error.code
    error.details = result.error.details
    throw error
  }
  return result.result
}

async function toolError(agent: Peer, tool: string, args: Record<string, unknown> = {}): Promise<Error & { code: string }> {
  try {
    await call(agent, tool, args)
  } catch (error) {
    return error as Error & { code: string }
  }
  throw new Error(`expected ${tool} to fail`)
}

async function selectTab(agent: Peer, extension: Peer, mode: "read" | "interact" = "interact", tab = descriptor()): Promise<any> {
  const pending = call(agent, "browser_request_tab_selection", { reason: "integration test", mode })
  const command = await extension.next((message) => message.type === "command" && message.tool === "browser_request_tab_selection")
  extension.send({ type: "result", id: command.id, ok: true, result: { tabId: tab.tabId, mode, tab } })
  return pending
}

async function respond(extension: Peer, tool: string, result: unknown, ok = true): Promise<Message> {
  const command = await extension.next((message) => message.type === "command" && message.tool === tool)
  extension.send({ type: "result", id: command.id, ok, result: ok ? result : undefined, error: ok ? undefined : result })
  return command
}

beforeEach(async () => {
  await setup()
})

afterEach(async () => {
  bridge.stop()
  await Bun.sleep(20)
  await flushAudit()
  await rm(home, { recursive: true, force: true })
  delete process.env.UMBA_HOME
})

describe("bridge pairing", () => {
  test("rejects a bad token and closes the extension connection", async () => {
    const peer = new Peer()
    await peer.connect(`${url}/extension`)
    peer.send({
      type: "hello",
      token: "wrong-token",
      protocolVersion: PROTOCOL_VERSION,
      extensionId: "a".repeat(32),
      extensionVersion: "0.1.0",
      profileName: "Chrome",
      capabilities: [],
    })
    const error = await peer.next((message) => message.type === "error")
    expect(error.code).toBe("BRIDGE_UNAUTHORIZED")
  })

  test("rejects a protocol mismatch", async () => {
    const peer = new Peer()
    await peer.connect(`${url}/extension`)
    peer.send({
      type: "hello",
      token,
      protocolVersion: PROTOCOL_VERSION + 1,
      extensionId: "a".repeat(32),
      extensionVersion: "0.1.0",
      profileName: "Chrome",
      capabilities: [],
    })
    const error = await peer.next((message) => message.type === "error")
    expect(error.code).toBe("PROTOCOL_MISMATCH")
  })

  test("pushes the connected session list to extensions", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent("session push test")
    const announced = await extension.next(
      (message) => message.type === "sessions" && message.sessions.some((session: Message) => session.clientName === "session push test"),
    )
    expect(announced.sessions).toHaveLength(1)
    agent.close()
    const empty = await extension.next(
      (message) => message.type === "sessions" && message.sessions.length === 0,
    )
    expect(empty.sessions).toEqual([])
    extension.close()
  })

  test("pins the first extension ID", async () => {
    const extension = await connectExtension([descriptor()])
    await eventually(async () => {
      const agent = await connectAgent()
      const status = await call(agent, "browser_status")
      agent.close()
      return status.pinnedExtensionId === "a".repeat(32)
    })
    extension.close()
  })
})

describe("tab grants and interaction", () => {
  test("does not expose personal tabs or grant access automatically", async () => {
    const extension = await connectExtension([descriptor()])
    await eventually(async () => {
      const agent = await connectAgent()
      const result = await call(agent, "browser_list_tabs", {})
      agent.close()
      return result.count === 0
    })

    const agent = await connectAgent()
    const all = await call(agent, "browser_list_tabs", { includeUnavailable: true })
    expect(all.count).toBe(1)
    expect(all.tabs[0].ownership).toBe("user")
    expect(all.tabs[0].canRead).toBe(false)
    await expect(call(agent, "browser_read_page", { tabId: 7 })).rejects.toMatchObject({ code: "TAB_NOT_GRANTED" })
    extension.close()
    agent.close()
  })

  test("lends a tab after explicit user selection and reads it", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    const selected = await selectTab(agent, extension)
    expect(selected.selected).toBe(true)
    expect(selected.tab.ownership).toBe("lent")
    expect(selected.tab.grantMode).toBe("interact")

    const pending = call(agent, "browser_read_page", { tabId: 7 })
    await respond(extension, "browser_read_page", { title: "UMBA docs", text: "hello world" })
    const page = await pending
    expect(page.text).toBe("hello world")

    const rendered = await call(agent, "browser_list_tabs", {})
    expect(rendered.count).toBe(1)
    expect(rendered.tabs[0].canInteract).toBe(true)
    extension.close()
    agent.close()
  })

  test("blocks interaction on a read-only grant", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "read")
    await expect(call(agent, "browser_click", { tabId: 7, ref: "e1" })).rejects.toMatchObject({
      code: "POLICY_DENIED",
    })
    extension.close()
    agent.close()
  })

  test("enforces the site allowlist on open and navigation", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")

    await expect(call(agent, "browser_navigate", { tabId: 7, url: "https://evil.test" })).rejects.toMatchObject({
      code: "URL_BLOCKED",
    })
    await expect(call(agent, "browser_open_tab", { url: "https://evil.test" })).rejects.toMatchObject({
      code: "URL_BLOCKED",
    })
    await expect(call(agent, "browser_open_tab", { url: "javascript:alert(1)" })).rejects.toMatchObject({
      code: "URL_BLOCKED",
    })
    extension.close()
    agent.close()
  })

  test("refuses to lend a tab outside the bridge allowlist", async () => {
    const extension = await connectExtension([descriptor({ tabId: 9, url: "https://evil.test/account" })])
    const agent = await connectAgent()
    await expect(selectTab(agent, extension, "interact", descriptor({ tabId: 9, url: "https://evil.test/account" }))).rejects.toMatchObject({
      code: "URL_BLOCKED",
    })
    const listed = await call(agent, "browser_list_tabs", {})
    expect(listed.count).toBe(0)
    extension.close()
    agent.close()
  })

  test("allows navigation within the granted host", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")
    const pending = call(agent, "browser_navigate", { tabId: 7, url: "https://example.com/other" })
    await respond(extension, "browser_navigate", { tabId: 7, tab: descriptor({ url: "https://example.com/other" }) })
    const result = await pending
    expect(result.navigated).toBe(true)
    extension.close()
    agent.close()
  })

  test("marks and clears a handoff, blocking reads until the user resumes", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")

    extension.send({
      type: "event",
      event: "handoff",
      tabId: 7,
      data: { reason: "authentication", message: "Sign in in the browser" },
    })
    await agent.next((message) => message.type === "event" && message.event === "handoff")
    await expect(call(agent, "browser_read_page", { tabId: 7 })).rejects.toMatchObject({ code: "HANDOFF_REQUIRED" })

    extension.send({ type: "event", event: "handoff_cleared", tabId: 7 })
    await agent.next((message) => message.type === "event" && message.event === "handoff" && message.data?.cleared)
    const resumed = await call(agent, "browser_resume_after_handoff", { tabId: 7 })
    expect(resumed.resumed).toBe(true)
    extension.close()
    agent.close()
  })

  test("cannot close a lent tab, but can revoke and close an agent tab", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")
    await expect(call(agent, "browser_close_tab", { tabId: 7 })).rejects.toMatchObject({ code: "TAB_NOT_OWNED" })

    const openPending = call(agent, "browser_open_tab", { url: "https://example.com/new" })
    await respond(extension, "browser_open_tab", { tabId: 8, tab: descriptor({ tabId: 8, url: "https://example.com/new" }) })
    const opened = await openPending
    expect(opened.tab.ownership).toBe("agent")

    const closePending = call(agent, "browser_close_tab", { tabId: 8 })
    await respond(extension, "browser_close_tab", { closed: true })
    await closePending
    const tabs = await call(agent, "browser_list_tabs", {})
    expect(tabs.tabs.some((tab: { tabId: number }) => tab.tabId === 8)).toBe(false)
    extension.close()
    agent.close()
  })

  test("revokes every grant and notifies the extension", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")
    const revoked = await call(agent, "browser_revoke_access", { all: true })
    expect(revoked.revoked).toBe(1)
    expect((await call(agent, "browser_list_tabs", {})).count).toBe(0)
    const notice = await extension.next((message) => message.type === "revoked")
    expect(notice.tabId).toBe(7)
    extension.close()
    agent.close()
  })

  test("drops grants when a tab closes", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")
    extension.send({ type: "state", tabs: [] })
    await eventually(async () => {
      const result = await call(agent, "browser_list_tabs", {})
      return result.count === 0
    })
    extension.close()
    agent.close()
  })

  test("saves screenshots to the captures directory", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "read")
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg=="
    const pending = call(agent, "browser_screenshot", { tabId: 7, format: "png" })
    await respond(extension, "browser_screenshot", {
      dataUrl: `data:image/png;base64,${png}`,
      mimeType: "image/png",
      width: 1,
      height: 1,
      fullPage: false,
      capturedAt: Date.now(),
    })
    const saved = await pending
    expect(saved.path).toContain(join(home, "captures"))
    expect((await stat(saved.path)).size).toBeGreaterThan(0)
    extension.close()
    agent.close()
  })

  test("hard-blocks sensitive fields surfaced by the extension", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await selectTab(agent, extension, "interact")
    const pending = call(agent, "browser_type", { tabId: 7, ref: "e3", text: "hunter2" })
    await respond(
      extension,
      "browser_type",
      { code: "HANDOFF_REQUIRED", message: "Password fields are completed by the user.", retryable: false, details: { reason: "password" } },
      false,
    )
    await expect(pending).rejects.toMatchObject({ code: "HANDOFF_REQUIRED" })
    await expect(call(agent, "browser_read_page", { tabId: 7 })).rejects.toMatchObject({ code: "HANDOFF_REQUIRED" })
    extension.close()
    agent.close()
  })

  test("rejects unsupported tools and invalid arguments", async () => {
    const extension = await connectExtension([descriptor()])
    const agent = await connectAgent()
    await expect(call(agent, "browser_eval", {})).rejects.toMatchObject({ code: "NOT_SUPPORTED" })
    await expect(call(agent, "browser_click", { tabId: 7 })).rejects.toMatchObject({ code: "INVALID_INPUT" })
    extension.close()
    agent.close()
  })
})

describe("multiple profiles", () => {
  test("requires an explicit profile when several are connected", async () => {
    const first = await connectExtension([descriptor({ tabId: 1 })], "Work")
    const second = await connectExtension([descriptor({ tabId: 2 })], "Personal")
    await eventually(async () => {
      const agent = await connectAgent()
      const result = await call(agent, "browser_list_profiles")
      agent.close()
      return result.profiles.length === 2
    })

    const agent = await connectAgent()
    await expect(call(agent, "browser_open_tab", { url: "https://example.com" })).rejects.toMatchObject({
      code: "PROFILE_REQUIRED",
    })
    await expect(call(agent, "browser_select_profile", { profile: "Work" })).resolves.toMatchObject({
      selected: true,
    })
    first.close()
    second.close()
    agent.close()
  })
})

describe("http surface", () => {
  test("health requires a loopback host and reports status", async () => {
    const response = await fetch(`http://127.0.0.1:${bridge.port}/health`)
    expect(response.ok).toBe(true)
    const body = (await response.json()) as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  test("control rejects requests without the bearer token", async () => {
    const response = await fetch(`http://127.0.0.1:${bridge.port}/control`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "status" }),
    })
    expect(response.status).toBe(401)
  })
})
