/**
 * WebSocket client for the UMBA browser bridge.
 *
 * The MCP server owns one agent session. Reconnection is automatic; calls
 * never replay after an ambiguous disconnect.
 */

import {
  PROTOCOL_VERSION,
  ToolError,
  isRecord,
  newId,
  type AgentHelloOk,
  type AgentServerMessage,
  type ProfileView,
  type ToolName,
} from "../../browser-bridge/src/protocol"
import { loadConfig, type BridgeConfig } from "../../browser-bridge/src/store"

export type ConnectionStatus = {
  state: "disconnected" | "connecting" | "connected"
  bridgeVersion?: string
  instanceId?: string
  sessionId?: string
  profiles: ProfileView[]
  lastError?: string
  connectedAt?: number
}

export type BrowserClient = {
  call(tool: ToolName, args: Record<string, unknown>, timeoutMs?: number): Promise<unknown>
  status(): ConnectionStatus
  close(): void
  start(): void
}

type PendingCall = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const RECONNECT_MIN_MS = 500
const RECONNECT_MAX_MS = 10_000
const HANDSHAKE_TIMEOUT_MS = 8000

export class BridgeClient implements BrowserClient {
  private config: BridgeConfig | null = null
  private ws: WebSocket | null = null
  private pending = new Map<string, PendingCall>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDelay = RECONNECT_MIN_MS
  private stopped = false
  private options: { url?: string; token?: string; clientName: string }
  private current: ConnectionStatus = { state: "disconnected", profiles: [] }

  constructor(options: { url?: string; token?: string; clientName?: string } = {}) {
    this.options = {
      url: options.url ?? process.env.UMBA_BRIDGE_URL,
      token: options.token ?? process.env.UMBA_BRIDGE_TOKEN,
      clientName: options.clientName ?? "UMBA browser MCP",
    }
  }

  status(): ConnectionStatus {
    return { ...this.current, profiles: [...this.current.profiles] }
  }

  start(): void {
    this.stopped = false
    void this.connectLoop()
  }

  close(): void {
    this.stopped = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new ToolError("BRIDGE_UNAVAILABLE", "The MCP server is shutting down."))
    }
    this.pending.clear()
    this.ws?.close(1000, "client closed")
    this.ws = null
    this.current = { state: "disconnected", profiles: [] }
  }

  async call(tool: ToolName, args: Record<string, unknown>, timeoutMs = 30_000): Promise<unknown> {
    if (this.current.state !== "connected" || !this.ws) {
      throw new ToolError(
        "BRIDGE_UNAVAILABLE",
        this.current.lastError ??
          "The UMBA browser bridge is not connected. Start it with `umba-browser start`, then load and pair the browser extension.",
        { retryable: true },
      )
    }
    const id = newId("mcp")
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ToolError("TIMEOUT", `The browser bridge did not answer ${tool} within ${timeoutMs}ms.`, { retryable: true }))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws!.send(JSON.stringify({ type: "call", id, tool, args }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new ToolError("BRIDGE_UNAVAILABLE", error instanceof Error ? error.message : "Could not send the call."))
      }
    })
  }

  private async resolveConfig(): Promise<{ url: string; token: string } | { error: string }> {
    if (this.options.url && this.options.token) return { url: this.options.url, token: this.options.token }
    try {
      this.config = await loadConfig({ create: false })
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Bridge configuration could not be read." }
    }
    if (!this.config) {
      return {
        error: "No browser bridge configuration found. Run `umba-browser start` once to create a pairing token, then pair the extension.",
      }
    }
    return {
      url: this.options.url ?? `ws://${this.config.host}:${this.config.port}/agent`,
      token: this.options.token ?? this.config.token,
    }
  }

  private async connectLoop(): Promise<void> {
    while (!this.stopped) {
      const resolved = await this.resolveConfig()
      if ("error" in resolved) {
        this.current = { state: "disconnected", profiles: [], lastError: resolved.error }
        this.scheduleReconnect()
        return
      }
      try {
        this.current = { state: "connecting", profiles: [], lastError: this.current.lastError }
        await this.connect(resolved.url, resolved.token)
        return
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.current = {
          state: "disconnected",
          profiles: [],
          lastError: `${message} (bridge ${resolved.url})`,
        }
        if (this.stopped) return
        this.scheduleReconnect()
        return
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return
    const delay = this.reconnectDelay
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.stopped) void this.connectLoop()
    }, delay)
    this.reconnectTimer.unref?.()
  }

  private connect(url: string, token: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
        return
      }
      this.ws = ws
      const timer = setTimeout(() => {
        fail(new Error("The bridge did not complete the pairing handshake in time."))
      }, HANDSHAKE_TIMEOUT_MS)

      const fail = (error: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          ws.close()
        } catch {
          // ignore
        }
        reject(error)
      }

      ws.addEventListener("open", () => {
        ws.send(
          JSON.stringify({
            type: "agent_hello",
            token,
            protocolVersion: PROTOCOL_VERSION,
            clientName: this.options.clientName,
          }),
        )
      })

      ws.addEventListener("message", (event) => {
        let message: AgentServerMessage
        try {
          message = JSON.parse(String(event.data)) as AgentServerMessage
        } catch {
          return
        }
        if (message.type === "agent_hello_ok") {
          if (settled) return
          settled = true
          clearTimeout(timer)
            this.reconnectDelay = RECONNECT_MIN_MS
          const hello = message as AgentHelloOk
          this.current = {
            state: "connected",
            bridgeVersion: hello.bridgeVersion,
            instanceId: hello.instanceId,
            sessionId: hello.sessionId,
            profiles: hello.profiles,
            connectedAt: Date.now(),
          }
          resolve()
          return
        }
        if (message.type === "call_result") {
          const pending = this.pending.get(message.id)
          if (!pending) return
          clearTimeout(pending.timer)
          this.pending.delete(message.id)
          if (message.ok) pending.resolve(message.result)
          else {
            const error = message.error ?? { code: "INTERNAL" as const, message: "Unknown bridge error", retryable: false }
            pending.reject(new ToolError(error.code, error.message, { retryable: error.retryable, details: error.details }))
          }
          return
        }
        if (message.type === "event") {
          this.handleEvent(message.event, message.data)
          return
        }
        if (message.type === "pong") return
      })

      ws.addEventListener("error", () => {
        fail(new Error("Could not reach the UMBA browser bridge."))
      })

      ws.addEventListener("close", () => {
        clearTimeout(timer)
        const wasConnected = this.current.state === "connected"
        for (const pending of this.pending.values()) {
          clearTimeout(pending.timer)
          pending.reject(
            new ToolError(
              "BRIDGE_UNAVAILABLE",
              wasConnected
                ? "The browser bridge disconnected while a call was running. The action may or may not have completed; verify the page before retrying."
                : "The browser bridge closed the connection.",
              { retryable: true, details: { operationMayHaveRun: wasConnected } },
            ),
          )
        }
        this.pending.clear()
        this.current = {
          state: "disconnected",
          profiles: [],
          lastError: this.stopped ? undefined : "The browser bridge is not connected. Is `umba-browser start` running?",
        }
        fail(new Error("The browser bridge closed the connection during pairing."))
        this.ws = null
        if (!this.stopped) this.scheduleReconnect()
      })
    })
  }

  private handleEvent(event: string, data: unknown): void {
    if (event === "profiles" && isRecord(data) && Array.isArray(data.profiles)) {
      this.current.profiles = data.profiles as ProfileView[]
      return
    }
    if (event === "audit") {
      return
    }
    if (event === "revoked" || event === "handoff" || event === "tabs") {
      process.stderr.write(`[umba-browser-mcp] event ${event}\n`)
    }
  }
}
