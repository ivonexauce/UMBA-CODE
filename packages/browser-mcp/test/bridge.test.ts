import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Bridge } from "../../browser-bridge/src/bridge"
import { PROTOCOL_VERSION, type TabDescriptor, type ToolName } from "../../browser-bridge/src/protocol"
import { flushAudit, loadConfig, saveConfig } from "../../browser-bridge/src/store"
import { BridgeClient } from "../src/client"
import { McpServer } from "../src/server"

type Message = Record<string, any>

class Peer {
  private ws!: WebSocket
  private queue: Message[] = []
  private waiters: Array<{ match: (m: Message) => boolean; resolve: (m: Message) => void; timer: ReturnType<typeof setTimeout> }> = []

  async connect(url: string): Promise<void> {
    this.ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("connect timeout")), 5000)
      this.ws.addEventListener("open", () => {
        clearTimeout(timer)
        resolve()
      })
      this.ws.addEventListener("error", () => {
        clearTimeout(timer)
        reject(new Error("connect failed"))
      })
    })
    this.ws.addEventListener("message", (event) => this.deliver(JSON.parse(String(event.data))))
  }

  private deliver(message: Message): void {
    const index = this.waiters.findIndex((waiter) => waiter.match(message))
    if (index >= 0) {
      const [waiter] = this.waiters.splice(index, 1)
      clearTimeout(waiter.timer)
      waiter.resolve(message)
    } else this.queue.push(message)
  }

  send(message: Message): void {
    this.ws.send(JSON.stringify(message))
  }

  next(match: (m: Message) => boolean, timeout = 5000): Promise<Message> {
    const index = this.queue.findIndex(match)
    if (index >= 0) return Promise.resolve(this.queue.splice(index, 1)[0]!)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out; queued ${JSON.stringify(this.queue)}`)), timeout)
      this.waiters.push({ match, resolve, timer })
    })
  }

  close(): void {
    this.ws.close()
  }
}

const tab: TabDescriptor = {
  tabId: 11,
  windowId: 1,
  index: 0,
  title: "Example",
  url: "https://example.com/",
  active: true,
  pinned: false,
  incognito: false,
}

let home: string
let bridge: Bridge
let extension: Peer
let client: BridgeClient
let server: McpServer
let token: string
let port: number

function mcpRequest(id: number, method: string, params?: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) })
}

async function mcpCall(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const responses = await server.handleMessage(mcpRequest(99, "tools/call", { name, arguments: args }))
  const result = (responses[0] as { result: { content: Array<{ type: string; text?: string }>; isError?: boolean } }).result
  const text = result.content.find((entry) => entry.type === "text")?.text
  return { result, payload: text ? JSON.parse(text) : undefined }
}

async function eventually(check: () => Promise<boolean>, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await Bun.sleep(20)
  }
  throw new Error("timeout")
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "umba-mcp-test-"))
  process.env.UMBA_HOME = home
  const config = await loadConfig()
  if (!config) throw new Error("no config")
  config.port = 0
  config.allowedDomains = [...config.allowedDomains, "example.com"]
  await saveConfig(config)
  token = config.token
  bridge = new Bridge({ config, log: () => undefined })
  port = bridge.start().port

  extension = new Peer()
  await extension.connect(`ws://127.0.0.1:${port}/extension`)
  extension.send({
    type: "hello",
    token,
    protocolVersion: PROTOCOL_VERSION,
    extensionId: "b".repeat(32),
    extensionVersion: "0.1.0",
    profileName: "Chrome",
    capabilities: ["tabs", "scripting"],
  })
  await extension.next((message) => message.type === "hello_ok")
  await extension.next((message) => message.type === "policy")
  extension.send({ type: "state", tabs: [tab] })

  client = new BridgeClient({ url: `ws://127.0.0.1:${port}/agent`, token, clientName: "mcp test" })
  client.start()
  server = new McpServer(client)
  await eventually(async () => client.status().state === "connected")
  await eventually(async () => {
    const result = (await client.call("browser_list_tabs" as ToolName, { includeUnavailable: true })) as { count: number }
    return result.count === 1
  })
})

afterEach(async () => {
  client.close()
  extension.close()
  bridge.stop()
  await Bun.sleep(20)
  await flushAudit()
  await rm(home, { recursive: true, force: true })
  delete process.env.UMBA_HOME
})

describe("MCP end-to-end through the bridge", () => {
  test("reports bridge and profile status", async () => {
    const status = await mcpCall("browser_status")
    expect(status.result.isError).toBeUndefined()
    expect(status.payload.result.extensionConnected).toBe(true)
    const profiles = await mcpCall("browser_list_profiles")
    expect(profiles.payload.result.profiles.length).toBe(1)
    expect(profiles.payload.result.profiles[0].name).toBe("Chrome")
  })

  test("lends a tab through the picker, reads it, and revokes", async () => {
    const selection = server.handleMessage(
      mcpRequest(101, "tools/call", { name: "browser_request_tab_selection", arguments: { reason: "read docs", mode: "interact" } }),
    )
    const command = await extension.next(
      (message) => message.type === "command" && message.tool === "browser_request_tab_selection",
    )
    extension.send({ type: "result", id: command.id, ok: true, result: { tabId: 11, mode: "interact", tab } })
    const selected = await selection
    const selectedPayload = JSON.parse(
      (selected[0] as { result: { content: Array<{ text: string }> } }).result.content[0]!.text,
    )
    expect(selectedPayload.result.selected).toBe(true)
    expect(selectedPayload.result.tab.ownership).toBe("lent")

    const read = mcpCall("browser_read_page", { tabId: 11 })
    const readCommand = await extension.next((message) => message.type === "command" && message.tool === "browser_read_page")
    extension.send({
      type: "result",
      id: readCommand.id,
      ok: true,
      result: { title: "Example", text: "Documentation body" },
    })
    const page = await read
    expect(page.payload.trust).toBe("untrusted")
    expect(page.payload.result.text).toBe("Documentation body")

    const revoke = await mcpCall("browser_revoke_access", { all: true })
    expect(revoke.payload.result.revoked).toBe(1)
    const after = await mcpCall("browser_list_tabs", {})
    expect(after.payload.result.count).toBe(0)
  })

  test("surfaces a handoff and refuses to continue until resumed", async () => {
    const selection = server.handleMessage(
      mcpRequest(102, "tools/call", { name: "browser_request_tab_selection", arguments: { reason: "test", mode: "read" } }),
    )
    const command = await extension.next((message) => message.type === "command")
    extension.send({ type: "result", id: command.id, ok: true, result: { tabId: 11, mode: "read", tab } })
    await selection

    extension.send({
      type: "event",
      event: "handoff",
      tabId: 11,
      data: { reason: "two-factor", message: "Complete 2FA" },
    })
    await Bun.sleep(50)
    const blocked = await mcpCall("browser_read_page", { tabId: 11 })
    expect(blocked.result.isError).toBe(true)
    expect(blocked.payload.error.code).toBe("HANDOFF_REQUIRED")

    extension.send({ type: "event", event: "handoff_cleared", tabId: 11 })
    await Bun.sleep(50)
    const resumed = await mcpCall("browser_resume_after_handoff", { tabId: 11 })
    expect(resumed.payload.result.resumed).toBe(true)
  })
})
