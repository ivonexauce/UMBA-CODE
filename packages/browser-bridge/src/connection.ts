import type { ServerWebSocket } from "bun"
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  encodeMessage,
  newId,
  ToolError,
  type ExtensionServerMessage,
  type HandoffState,
  type SerializedError,
  type TabDescriptor,
  type ToolName,
  type ExtensionResult,
} from "./protocol"

export type ConnData = { kind: "extension" | "agent"; connectionId: string }

type PendingCommand = {
  id: string
  tool: ToolName
  sessionId: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class RateLimiter {
  private hits: number[] = []

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  allow(now = Date.now()): boolean {
    this.hits = this.hits.filter((hit) => now - hit < this.windowMs)
    if (this.hits.length >= this.limit) return false
    this.hits.push(now)
    return true
  }
}

export class ExtensionConnection {
  readonly id: string
  readonly ws: ServerWebSocket<ConnData>
  profileName = ""
  extensionId = ""
  extensionVersion = ""
  capabilities: string[] = []
  connectedAt = Date.now()
  lastSeenAt = Date.now()
  tabs = new Map<number, TabDescriptor>()
  handoffs = new Map<number, HandoffState>()
  readonly limiter = new RateLimiter(400, 10_000)
  private pending = new Map<string, PendingCommand>()
  private heartbeat: ReturnType<typeof setInterval> | undefined
  private closed = false

  constructor(ws: ServerWebSocket<ConnData>) {
    this.id = ws.data.connectionId
    this.ws = ws
  }

  get connected(): boolean {
    return !this.closed
  }

  startHeartbeat(): void {
    this.heartbeat = setInterval(() => {
      if (this.closed) return
      this.send({ type: "ping", ts: Date.now() })
    }, 20_000)
  }

  send(message: ExtensionServerMessage): void {
    if (this.closed) return
    try {
      this.ws.send(encodeMessage(message))
    } catch {
      this.close()
    }
  }

  touch(): void {
    this.lastSeenAt = Date.now()
  }

  request(
    tool: ToolName,
    args: Record<string, unknown>,
    sessionId: string,
    timeoutMs?: number,
  ): { commandId: string; promise: Promise<unknown> } {
    if (this.closed) {
      return {
        commandId: "",
        promise: Promise.reject(
          new ToolError("EXTENSION_DISCONNECTED", "The browser extension is not connected.", { retryable: true }),
        ),
      }
    }
    const id = newId("cmd")
    const timeout = Math.min(timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS, 240_000)
    const promise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new ToolError("TIMEOUT", `The browser did not answer ${tool} within ${timeout}ms.`, { retryable: true, details: { commandId: id } }))
      }, timeout)
      this.pending.set(id, { id, tool, sessionId, resolve, reject, timer })
      this.send({
        type: "command",
        id,
        tool,
        args,
        sessionId,
        timeoutMs: timeout,
      })
    })
    return { commandId: id, promise }
  }

  settle(result: ExtensionResult): void {
    const command = this.pending.get(result.id)
    if (!command) return
    clearTimeout(command.timer)
    this.pending.delete(result.id)
    if (result.ok) {
      command.resolve(result.result)
      return
    }
    command.reject(toToolError(result.error))
  }

  cancelCommand(commandId: string): void {
    const command = this.pending.get(commandId)
    if (!command) return
    clearTimeout(command.timer)
    this.pending.delete(commandId)
    this.send({ type: "cancel", id: commandId })
    command.reject(new ToolError("CANCELLED", "The browser operation was cancelled.", { retryable: false }))
  }

  cancelSession(sessionId: string): void {
    for (const command of [...this.pending.values()]) {
      if (command.sessionId === sessionId) this.cancelCommand(command.id)
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    if (this.heartbeat) clearInterval(this.heartbeat)
    for (const command of this.pending.values()) {
      clearTimeout(command.timer)
      command.reject(
        new ToolError("EXTENSION_DISCONNECTED", "The browser extension disconnected while the operation was running.", {
          retryable: true,
          details: { operationMayHaveRun: true },
        }),
      )
    }
    this.pending.clear()
  }
}

export type ActiveCall = {
  id: string
  tool: string
  startedAt: number
  commandId?: string
  cancelled: boolean
  extension?: ExtensionConnection
}

export class AgentSession {
  readonly id: string
  readonly ws: ServerWebSocket<ConnData>
  clientName: string
  connectedAt = Date.now()
  lastSeenAt = Date.now()
  selectedProfile: string | undefined
  selectedTab: { profile: string; tabId: number } | undefined
  readonly limiter = new RateLimiter(120, 60_000)
  readonly calls = new Map<string, ActiveCall>()

  constructor(ws: ServerWebSocket<ConnData>, id: string, clientName: string) {
    this.ws = ws
    this.id = id
    this.clientName = clientName
  }

  send(message: unknown): void {
    try {
      this.ws.send(encodeMessage(message))
    } catch {
      // The close handler removes the session.
    }
  }

  touch(): void {
    this.lastSeenAt = Date.now()
  }
}

function toToolError(error: SerializedError | undefined): ToolError {
  if (!error) return new ToolError("INTERNAL", "The browser returned an unspecified error.")
  return new ToolError(error.code, error.message, { retryable: error.retryable, details: error.details })
}
