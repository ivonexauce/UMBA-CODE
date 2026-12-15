import { createHash, timingSafeEqual } from "node:crypto"
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_POLICY,
  ERROR_CODES,
  MAX_FRAME_BYTES,
  PROTOCOL_VERSION,
  SELECTION_TIMEOUT_MS,
  ToolError,
  encodeMessage,
  isRecord,
  isToolName,
  parseJsonMessage,
  serializeError,
  validateToolCall,
  type AgentCallResult,
  type ExtensionHelloOk,
  type ExtensionMessage,
  type ExtensionResult,
  type Policy,
  type ProfileView,
  type SessionView,
  type TabDescriptor,
  type TabView,
  type ToolName,
} from "./protocol"
import { AgentSession, ExtensionConnection, type ConnData } from "./connection"
import { GrantStore, HandoffStore, resolveProfile, resolveTab, toTabView } from "./authorization"
import { hostFromUrl, isUrlAllowed, isValidDomainPattern, mergeAllowedDomains, normalizeHost, truncate } from "./policy"
import { appendAudit, rotateToken, saveDataUrl, updateConfig, type BridgeConfig } from "./store"

type ClientState = {
  kind: "extension" | "agent"
  connectionId: string
  extension?: ExtensionConnection
  session?: AgentSession
  authed: boolean
  strikes: number
  helloDeadline: ReturnType<typeof setTimeout>
}

type BridgeServer = {
  port: number
  hostname: string
  stop(closeActiveConnections?: boolean): void
}

export const BRIDGE_VERSION = "0.1.0"

const MAX_TABS = 500
const MAX_SESSIONS = 100
const SESSION_IDLE_MS = 12 * 60 * 60 * 1000
const HANDOFF_MAX_AGE_MS = 30 * 60 * 1000

export type BridgeOptions = {
  config: BridgeConfig
  log?: (message: string) => void
}

export class Bridge {
  config: BridgeConfig
  readonly extensions = new Map<string, ExtensionConnection>()
  readonly sessions = new Map<string, AgentSession>()
  readonly grants: GrantStore
  readonly handoffs = new HandoffStore()
  readonly startedAt = Date.now()
  readonly instanceId: string
  private server: BridgeServer | undefined
  private connections = new Map<string, ClientState>()
  private housekeeping: ReturnType<typeof setInterval> | undefined
  private log: (message: string) => void
  private stopRequested = false

  constructor(options: BridgeOptions) {
    this.config = options.config
    this.instanceId = options.config.instanceId
    this.log = options.log ?? ((message) => console.error(`[umba-bridge] ${message}`))
    this.grants = new GrantStore(() => this.policy)
  }

  get policy(): Policy {
    return {
      allowedDomains: [...this.config.allowedDomains],
      indicator: this.config.indicator,
      maxSessionTabs: DEFAULT_POLICY.maxSessionTabs,
    }
  }

  get url(): string {
    return `ws://${this.config.host}:${this.server?.port ?? this.config.port}`
  }

  get port(): number {
    return this.server?.port ?? this.config.port
  }

  start(): { host: string; port: number } {
    if (this.server) return { host: this.config.host, port: this.server.port }
    this.server = Bun.serve<ConnData>({
      hostname: this.config.host,
      port: this.config.port,
      development: false,
      maxRequestBodySize: 64 * 1024,
      fetch: (request, server) => this.fetch(request, server),
      websocket: {
        maxPayloadLength: MAX_FRAME_BYTES,
        idleTimeout: 130,
        backpressureLimit: MAX_FRAME_BYTES,
        perMessageDeflate: false,
        open: (ws) => this.onOpen(ws),
        message: (ws, message) => this.onMessage(ws, message),
        close: (ws) => this.onClose(ws),
        drain: () => undefined,
      },
    }) as unknown as BridgeServer
    this.housekeeping = setInterval(() => this.sweep(), 30_000)
    this.log(`listening on ${this.url}`)
    return { host: this.config.host, port: this.port }
  }

  stop(): void {
    this.stopRequested = true
    if (this.housekeeping) clearInterval(this.housekeeping)
    for (const connection of this.connections.values()) clearTimeout(connection.helloDeadline)
    for (const extension of this.extensions.values()) {
      extension.send({ type: "error", code: "BRIDGE_UNAVAILABLE", message: "The UMBA browser bridge is stopping." })
      extension.close()
    }
    for (const session of this.sessions.values()) {
      try {
        session.send({ type: "event", event: "revoked", data: { reason: "bridge_stopped" } })
        session.ws.close(1001, "bridge stopped")
      } catch {
        // already closed
      }
    }
    this.extensions.clear()
    this.sessions.clear()
    this.connections.clear()
    this.server?.stop(true)
    this.server = undefined
    this.log("stopped")
  }

  get stopping(): boolean {
    return this.stopRequested
  }

  status() {
    return {
      bridge: {
        version: BRIDGE_VERSION,
        instanceId: this.instanceId,
        host: this.config.host,
        port: this.port,
        uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
        protocolVersion: PROTOCOL_VERSION,
      },
      tokenConfigured: this.config.token.length >= 32,
      extensionConnected: this.extensions.size > 0,
      pinnedExtensionId: this.config.pinnedExtensionId,
      profiles: [...this.extensions.values()].map((extension) => this.profileView(extension)),
      sessions: [...this.sessions.values()].map((session) => this.sessionView(session)),
      policy: this.policy,
      handoffs: [...this.extensions.values()].flatMap((extension) =>
        [...extension.handoffs.values()].filter((handoff) => !handoff.clearedAt),
      ),
      capturesDirectory: "~/.umba-code/captures",
    }
  }

  // -------------------------------------------------------------------------
  // HTTP and websocket lifecycle
  // -------------------------------------------------------------------------

  private async fetch(request: Request, server: { upgrade(request: Request, options: { data: ConnData }): boolean }): Promise<Response | undefined> {
    const url = new URL(request.url)
    if (!this.isLoopbackHost(request.headers.get("host"))) {
      return new Response("Forbidden host", { status: 403 })
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({
        ok: true,
        version: BRIDGE_VERSION,
        instanceId: this.instanceId,
        extensionConnected: this.extensions.size > 0,
        sessions: this.sessions.size,
      })
    }

    if (url.pathname === "/control") {
      return this.control(request)
    }

    if (url.pathname === "/extension" || url.pathname === "/agent") {
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 })
      const origin = request.headers.get("origin")
      if (url.pathname === "/extension" && origin && !origin.startsWith("chrome-extension://")) {
        return new Response("Invalid extension origin", { status: 403 })
      }
      const data: ConnData = {
        kind: url.pathname === "/extension" ? "extension" : "agent",
        connectionId: crypto.randomUUID(),
      }
      if (server.upgrade(request, { data })) return undefined
      return new Response("WebSocket upgrade failed", { status: 400 })
    }

    return new Response("Not found", { status: 404 })
  }

  private isLoopbackHost(host: string | null): boolean {
    if (!host) return false
    const name = host.replace(/:\d+$/, "").toLowerCase()
    return name === "127.0.0.1" || name === "localhost" || name === "[::1]" || name === "::1"
  }

  private tokenMatches(candidate: unknown): boolean {
    if (typeof candidate !== "string" || candidate.length === 0) return false
    const provided = createHash("sha256").update(candidate).digest()
    const expected = createHash("sha256").update(this.config.token).digest()
    return provided.length === expected.length && timingSafeEqual(provided, expected)
  }

  private async control(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 })
    const authorization = request.headers.get("authorization") ?? ""
    const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
    if (!this.tokenMatches(bearer)) return new Response("Unauthorized", { status: 401 })
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 })
    }
    if (!isRecord(body) || typeof body.action !== "string") return Response.json({ error: "action is required" }, { status: 400 })

    switch (body.action) {
      case "status":
        return Response.json(this.status())
      case "stop":
        this.log("stop requested by control request")
        setTimeout(() => this.stop(), 20)
        return Response.json({ stopping: true })
      case "rotate": {
        this.config = await rotateToken()
        for (const extension of this.extensions.values()) {
          extension.send({ type: "error", code: "BRIDGE_UNAUTHORIZED", message: "The pairing token was rotated. Re-pair the extension." })
          extension.close()
        }
        this.extensions.clear()
        this.connections.forEach((connection) => {
          if (connection.kind === "extension") clearTimeout(connection.helloDeadline)
        })
        await appendAudit({ event: "token_rotated" })
        return Response.json({ rotated: true, token: this.config.token })
      }
      case "allow":
      case "deny":
      case "policy": {
        const domains = Array.isArray(body.allowedDomains)
          ? body.allowedDomains.filter((entry): entry is string => typeof entry === "string" && isValidDomainPattern(entry)).map(normalizeHost)
          : undefined
        if (body.action !== "policy" && typeof body.domain !== "string") {
          return Response.json({ error: "domain is required" }, { status: 400 })
        }
        this.config = await updateConfig((config) => {
          if (body.action === "allow" && typeof body.domain === "string") {
            config.allowedDomains = mergeAllowedDomains(config.allowedDomains, [body.domain])
          }
          if (body.action === "deny" && typeof body.domain === "string") {
            const normalized = normalizeHost(body.domain)
            config.allowedDomains = config.allowedDomains.filter((entry) => entry !== normalized)
          }
          if (domains) config.allowedDomains = mergeAllowedDomains([], domains)
          if (typeof body.indicator === "boolean") config.indicator = body.indicator
          return config
        })
        this.broadcastPolicy()
        await appendAudit({ event: "policy_updated", detail: { allowedDomains: this.config.allowedDomains } })
        return Response.json({ policy: this.policy })
      }
      default:
        return Response.json({ error: `Unknown action: ${body.action}` }, { status: 400 })
    }
  }

  private onOpen(ws: import("bun").ServerWebSocket<ConnData>): void {
    const connectionId = ws.data.connectionId
    const helloDeadline = setTimeout(() => {
      const state = this.connections.get(connectionId)
      if (state && !state.authed) {
        this.sendError(ws, "BRIDGE_UNAUTHORIZED", "Pairing handshake did not arrive in time.")
        ws.close(4008, "no hello")
      }
    }, 10_000)
    this.connections.set(connectionId, {
      kind: ws.data.kind,
      connectionId,
      authed: false,
      strikes: 0,
      helloDeadline,
    })
  }

  private onClose(ws: import("bun").ServerWebSocket<ConnData>): void {
    const state = this.connections.get(ws.data.connectionId)
    if (state) clearTimeout(state.helloDeadline)
    this.connections.delete(ws.data.connectionId)

    const extension = state?.extension
    if (extension) {
      extension.close()
      if (this.extensions.get(extension.profileName)?.id === extension.id) this.extensions.delete(extension.profileName)
      this.handoffs.removeForProfile(extension.profileName)
      void appendAudit({ event: "extension_disconnected", profile: extension.profileName })
      this.broadcastProfiles()
    }

    const session = state?.session
    if (session) {
      for (const extension of this.extensions.values()) extension.cancelSession(session.id)
      this.sessions.delete(session.id)
      void appendAudit({ event: "agent_disconnected", sessionId: session.id, detail: { clientName: session.clientName } })
      this.broadcastProfiles()
      this.broadcastSessions()
    }
  }

  private onMessage(ws: import("bun").ServerWebSocket<ConnData>, message: string | Buffer): void {
    const raw = typeof message === "string" ? message : message.toString("utf8")
    const parsed = parseJsonMessage(raw)
    const state = this.connections.get(ws.data.connectionId)
    if (!state) return
    if (!parsed.ok) {
      state.strikes += 1
      this.sendError(ws, "INVALID_INPUT", parsed.error)
      if (state.strikes >= 3) ws.close(4002, "invalid messages")
      return
    }
    const value = parsed.value
    const type = typeof value.type === "string" ? value.type : ""

    if (state.kind === "extension") {
      void this.handleExtensionMessage(ws, state, value, type).catch((error) => {
        this.sendError(ws, error instanceof ToolError ? error.code : "INTERNAL", error instanceof Error ? error.message : "Bridge error")
      })
      return
    }
    void this.handleAgentMessage(ws, state, value, type).catch((error) => {
      this.sendError(ws, error instanceof ToolError ? error.code : "INTERNAL", error instanceof Error ? error.message : "Bridge error")
    })
  }

  private sendError(ws: import("bun").ServerWebSocket<ConnData>, code: (typeof ERROR_CODES)[number], message: string): void {
    try {
      if (ws.data.kind === "extension") {
        ws.send(encodeMessage({ type: "error", code, message }))
        return
      }
      ws.send(encodeMessage({ type: "call_result", id: "bridge", ok: false, error: { code, message, retryable: false } }))
    } catch {
      // connection is gone
    }
  }

  // -------------------------------------------------------------------------
  // Extension messages
  // -------------------------------------------------------------------------

  private async handleExtensionMessage(
    ws: import("bun").ServerWebSocket<ConnData>,
    state: ClientState,
    message: Record<string, unknown>,
    type: string,
  ): Promise<void> {
    if (type === "hello") {
      if (!this.tokenMatches(message.token)) {
        await appendAudit({ event: "extension_pair_failed", detail: { reason: "invalid_token" } })
        this.sendError(ws, "BRIDGE_UNAUTHORIZED", "Pairing token is invalid. Copy the token with `umba-browser pair`.")
        ws.close(4003, "unauthorized")
        return
      }
      if (message.protocolVersion !== PROTOCOL_VERSION) {
        this.sendError(ws, "PROTOCOL_MISMATCH", `Extension protocol ${String(message.protocolVersion)} does not match bridge protocol ${PROTOCOL_VERSION}.`)
        ws.close(4004, "protocol mismatch")
        return
      }
      const extensionId = typeof message.extensionId === "string" ? message.extensionId : ""
      const profileName = truncate(String(message.profileName ?? "Chrome").trim() || "Chrome", 64)
      if (!extensionId.startsWith("chrome-extension://") && !/^[a-p]{32}$/.test(extensionId)) {
        this.sendError(ws, "INVALID_INPUT", "The extension did not identify itself correctly.")
        ws.close(4005, "invalid extension identity")
        return
      }
      const normalizedId = extensionId.replace(/^chrome-extension:\/\//, "")
      if (this.config.pinnedExtensionId && this.config.pinnedExtensionId !== normalizedId) {
        this.sendError(ws, "BRIDGE_UNAUTHORIZED", "A different extension ID is already paired. Rotate the token to pair a new build.")
        ws.close(4006, "extension id mismatch")
        return
      }
      if (!this.config.pinnedExtensionId) {
        this.config = await updateConfig((config) => {
          config.pinnedExtensionId = normalizedId
          return config
        })
      }

      const existing = this.extensions.get(profileName)
      if (existing && existing.id !== state.connectionId) {
        existing.send({ type: "error", code: "EXTENSION_DISCONNECTED", message: "Replaced by a newer connection for this profile." })
        existing.close()
      }

      const extension = new ExtensionConnection(ws)
      extension.profileName = profileName
      extension.extensionId = normalizedId
      extension.extensionVersion = typeof message.extensionVersion === "string" ? message.extensionVersion : "unknown"
      extension.capabilities = Array.isArray(message.capabilities)
        ? message.capabilities.filter((entry): entry is string => typeof entry === "string").slice(0, 50)
        : []
      extension.startHeartbeat()
      state.authed = true
      state.extension = extension
      clearTimeout(state.helloDeadline)
      this.extensions.set(profileName, extension)

      const hello: ExtensionHelloOk = {
        type: "hello_ok",
        protocolVersion: PROTOCOL_VERSION,
        bridgeVersion: BRIDGE_VERSION,
        instanceId: this.instanceId,
        policy: this.policy,
        sessions: [...this.sessions.values()].map((session) => this.sessionView(session)),
      }
      extension.send(hello)
      extension.send({ type: "policy", policy: this.policy })
      await appendAudit({ event: "extension_connected", profile: profileName, detail: { extensionId: normalizedId, version: extension.extensionVersion } })
      this.broadcastProfiles()
      return
    }

    const extension = state.extension
    if (!extension) {
      this.sendError(ws, "BRIDGE_UNAUTHORIZED", "Send hello before using the bridge.")
      ws.close(4003, "unauthorized")
      return
    }
    extension.touch()

    if (type === "ping") {
      extension.send({ type: "pong", ts: Date.now() })
      return
    }
    if (type === "pong") return

    if (type === "state") {
      const tabs = Array.isArray(message.tabs) ? message.tabs : []
      extension.tabs.clear()
      for (const entry of tabs.slice(0, MAX_TABS)) {
        if (!isRecord(entry)) continue
        if (typeof entry.tabId !== "number" || typeof entry.url !== "string") continue
        extension.tabs.set(entry.tabId, {
          tabId: entry.tabId,
          windowId: typeof entry.windowId === "number" ? entry.windowId : 0,
          index: typeof entry.index === "number" ? entry.index : 0,
          title: truncate(typeof entry.title === "string" ? entry.title : "", 300),
          url: entry.url,
          active: entry.active === true,
          pinned: entry.pinned === true,
          incognito: entry.incognito === true,
          status: typeof entry.status === "string" ? entry.status : undefined,
          groupId: typeof entry.groupId === "number" ? entry.groupId : undefined,
          favIconUrl: typeof entry.favIconUrl === "string" ? entry.favIconUrl : undefined,
        })
      }
      for (const removed of this.grants.reconcile(this.extensions)) {
        void appendAudit({ event: "grant_expired", tabId: removed.tabId, profile: removed.profile, sessionId: removed.sessionId })
        this.sessionFor(removed.sessionId)?.send({ type: "event", event: "revoked", data: { tabId: removed.tabId, profile: removed.profile, reason: "tab_closed" } })
        extension.send({ type: "revoked", tabId: removed.tabId })
      }
      this.broadcastTabs(extension)
      return
    }

    if (type === "result") {
      extension.settle(message as ExtensionResult)
      return
    }

    if (type === "lend") {
      await this.handleLend(extension, message)
      return
    }

    if (type === "revoke") {
      await this.handleExtensionRevoke(extension, message)
      return
    }

    if (type === "policy_update") {
      const requested = Array.isArray(message.allowedDomains)
        ? message.allowedDomains.filter((entry): entry is string => typeof entry === "string" && isValidDomainPattern(entry)).map(normalizeHost)
        : []
      this.config = await updateConfig((config) => {
        config.allowedDomains = requested
        if (typeof message.indicator === "boolean") config.indicator = message.indicator
        return config
      })
      this.broadcastPolicy()
      await appendAudit({ event: "policy_updated", profile: extension.profileName, detail: { allowedDomains: this.config.allowedDomains } })
      return
    }

    if (type === "event") {
      await this.handleExtensionEvent(extension, message)
      return
    }

    this.sendError(ws, "INVALID_INPUT", `Unsupported extension message: ${type}`)
  }

  private async handleLend(extension: ExtensionConnection, message: Record<string, unknown>): Promise<void> {
    const tabId = message.tabId
    const sessionId = message.sessionId
    const mode = message.mode === "interact" ? "interact" : "read"
    if (typeof tabId !== "number" || typeof sessionId !== "string") {
      throw new ToolError("INVALID_INPUT", "lend requires tabId and sessionId")
    }
    const session = this.sessionFor(sessionId)
    if (!session) throw new ToolError("TAB_NOT_GRANTED", "The selected agent session is no longer connected. Refresh the popup.")
    const tab = extension.tabs.get(tabId)
    if (!tab) throw new ToolError("TAB_NOT_FOUND", "That tab is no longer open. Refresh the tab list.")
    if (!/^https?:/i.test(tab.url)) throw new ToolError("URL_BLOCKED", "Only http and https tabs can be lent to an agent.")
    const onAllowlist = isUrlAllowed(tab.url, this.policy.allowedDomains)
    if (!onAllowlist.ok) {
      throw new ToolError("URL_BLOCKED", onAllowlist.reason ?? "This site is not on the bridge allowlist.", {
        details: { host: onAllowlist.host, allowedDomains: this.policy.allowedDomains },
      })
    }
    const grant = this.grants.add({
      sessionId,
      profile: extension.profileName,
      tabId,
      mode,
      source: "lend",
      createdAt: Date.now(),
    })
    session.selectedProfile = extension.profileName
    session.selectedTab = { profile: extension.profileName, tabId }
    extension.send({ type: "lend_ok", tabId, mode: grant.mode, sessionId, requestId: typeof message.requestId === "string" ? message.requestId : undefined })
    await appendAudit({ event: "tab_lent", sessionId, tabId, profile: extension.profileName, detail: { mode, host: hostFromUrl(tab.url) } })
    session.send({ type: "event", event: "tabs", data: { lent: { tabId, profile: extension.profileName, mode } } })
    this.broadcastTabs(extension)
  }

  private async handleExtensionRevoke(extension: ExtensionConnection, message: Record<string, unknown>): Promise<void> {
    const sessionId = typeof message.sessionId === "string" ? message.sessionId : undefined
    if (message.all === true && sessionId) {
      const removed = this.grants.revokeSession(sessionId)
      for (const grant of removed) extension.send({ type: "revoked", tabId: grant.tabId })
      await appendAudit({ event: "access_revoked", sessionId, profile: extension.profileName, detail: { all: true, count: removed.length } })
      this.sessions.get(sessionId)?.send({ type: "event", event: "revoked", data: { all: true, count: removed.length } })
      return
    }
    if (typeof message.tabId !== "number") throw new ToolError("INVALID_INPUT", "revoke requires tabId or all with sessionId")
    const grant = this.grants.get(extension.profileName, message.tabId)
    if (grant) this.grants.remove(extension.profileName, message.tabId)
    extension.send({ type: "revoked", tabId: message.tabId })
    await appendAudit({ event: "access_revoked", sessionId: grant?.sessionId, tabId: message.tabId, profile: extension.profileName })
    if (grant) this.sessions.get(grant.sessionId)?.send({ type: "event", event: "revoked", data: { tabId: message.tabId, profile: extension.profileName } })
  }

  private async handleExtensionEvent(extension: ExtensionConnection, message: Record<string, unknown>): Promise<void> {
    const event = typeof message.event === "string" ? message.event : ""
    const tabId = typeof message.tabId === "number" ? message.tabId : undefined
    if (tabId === undefined) return
    const data = isRecord(message.data) ? message.data : {}
    if (event === "handoff") {
      const reason = typeof data.reason === "string" ? data.reason : "sensitive"
      const messageText = typeof data.message === "string" ? data.message : "The user must complete this step in the browser."
      const handoff = this.handoffs.mark(extension.profileName, tabId, reason as never, truncate(messageText, 500))
      await appendAudit({ event: "handoff_started", tabId, profile: extension.profileName, detail: { reason } })
      this.sessionForGrant(extension.profileName, tabId)?.send({
        type: "event",
        event: "handoff",
        data: { tabId, profile: extension.profileName, reason, message: handoff.message },
      })
      return
    }
    if (event === "handoff_cleared") {
      this.handoffs.clear(extension.profileName, tabId)
      await appendAudit({ event: "handoff_cleared", tabId, profile: extension.profileName })
      this.sessionForGrant(extension.profileName, tabId)?.send({
        type: "event",
        event: "handoff",
        data: { tabId, profile: extension.profileName, cleared: true },
      })
      return
    }
    if (event === "log") {
      this.log(truncate(String(data.message ?? ""), 500))
    }
  }

  // -------------------------------------------------------------------------
  // Agent messages
  // -------------------------------------------------------------------------

  private async handleAgentMessage(
    ws: import("bun").ServerWebSocket<ConnData>,
    state: ClientState,
    message: Record<string, unknown>,
    type: string,
  ): Promise<void> {
    if (type === "agent_hello") {
      if (!this.tokenMatches(message.token)) {
        this.sendError(ws, "BRIDGE_UNAUTHORIZED", "Bridge token is invalid.")
        ws.close(4003, "unauthorized")
        return
      }
      if (message.protocolVersion !== PROTOCOL_VERSION) {
        this.sendError(ws, "PROTOCOL_MISMATCH", `Agent protocol ${String(message.protocolVersion)} does not match bridge protocol ${PROTOCOL_VERSION}.`)
        ws.close(4004, "protocol mismatch")
        return
      }
      if (this.sessions.size >= MAX_SESSIONS) {
        this.sendError(ws, "BRIDGE_UNAVAILABLE", "The bridge has reached its session limit. Restart the bridge.")
        ws.close(4007, "session limit")
        return
      }
      const requested = typeof message.requestedSessionId === "string" ? message.requestedSessionId : ""
      const id = requested && !this.sessions.has(requested) ? requested : crypto.randomUUID()
      const clientName = truncate(String(message.clientName ?? "UMBA agent").trim() || "UMBA agent", 80)
      const session = new AgentSession(ws, id, clientName)
      state.authed = true
      state.session = session
      clearTimeout(state.helloDeadline)
      this.sessions.set(id, session)
      session.send({
        type: "agent_hello_ok",
        protocolVersion: PROTOCOL_VERSION,
        bridgeVersion: BRIDGE_VERSION,
        instanceId: this.instanceId,
        sessionId: id,
        policy: this.policy,
        profiles: [...this.extensions.values()].map((extension) => this.profileView(extension)),
        tools: [...Object.keys((await import("./protocol")).TOOL_DEFS)],
      })
      await appendAudit({ event: "agent_connected", sessionId: id, detail: { clientName } })
      this.broadcastProfiles()
      this.broadcastSessions()
      return
    }

    const session = state.session
    if (!session) {
      this.sendError(ws, "BRIDGE_UNAUTHORIZED", "Send agent_hello before calling tools.")
      ws.close(4003, "unauthorized")
      return
    }
    session.touch()

    if (type === "ping") {
      session.send({ type: "pong", ts: Date.now() })
      return
    }

    if (type === "cancel") {
      const id = typeof message.id === "string" ? message.id : ""
      const call = session.calls.get(id)
      if (call) {
        call.cancelled = true
        if (call.extension && call.commandId) call.extension.cancelCommand(call.commandId)
      }
      return
    }

    if (type !== "call") {
      this.sendError(ws, "INVALID_INPUT", `Unsupported agent message: ${type}`)
      return
    }

    const id = typeof message.id === "string" ? message.id : ""
    if (!id || id.length > 128) {
      this.sendError(ws, "INVALID_INPUT", "call id is required")
      return
    }
    if (!session.limiter.allow()) {
      this.replyError(session, id, new ToolError("POLICY_DENIED", "Too many browser calls. Wait a moment before retrying.", { retryable: true }))
      return
    }
    if (session.calls.size >= 4) {
      this.replyError(session, id, new ToolError("POLICY_DENIED", "Four browser calls are already running for this session.", { retryable: true }))
      return
    }
    const tool = message.tool
    if (!isToolName(tool)) {
      this.replyError(session, id, new ToolError("NOT_SUPPORTED", `Unknown browser tool: ${String(tool)}`))
      return
    }
    const startedAt = Date.now()
    const call = { id, tool, startedAt, cancelled: false } as {
      id: string
      tool: string
      startedAt: number
      cancelled: boolean
      commandId?: string
      extension?: ExtensionConnection
    }
    session.calls.set(id, call)
    // The in-flight slot covers tool execution only. The caller may issue the
    // next call as soon as it receives the result, so releasing the slot after
    // the audit write would let slow disk I/O overlap sequential calls and
    // trip the concurrency limit under load.
    try {
      const result = await this.executeTool(session, tool, message.args, call)
      session.calls.delete(id)
      if (!call.cancelled) {
        session.send({ type: "call_result", id, ok: true, result } satisfies AgentCallResult)
      }
      await appendAudit({
        event: "tool_call",
        sessionId: session.id,
        tool,
        tabId: tabIdOf(message.args),
        outcome: "ok",
        durationMs: Date.now() - startedAt,
        detail: { profile: session.selectedProfile },
      })
    } catch (error) {
      session.calls.delete(id)
      const toolError = error instanceof ToolError ? error : new ToolError("INTERNAL", error instanceof Error ? error.message : String(error))
      if (!call.cancelled) this.replyError(session, id, toolError)
      await appendAudit({
        event: "tool_call",
        sessionId: session.id,
        tool,
        tabId: tabIdOf(message.args),
        outcome: toolError.code === "POLICY_DENIED" || toolError.code === "TAB_NOT_GRANTED" ? "denied" : "error",
        durationMs: Date.now() - startedAt,
        detail: { code: toolError.code },
      })
    } finally {
      session.calls.delete(id)
    }
  }

  private replyError(session: AgentSession, id: string, error: ToolError): void {
    session.send({ type: "call_result", id, ok: false, error: error.toJSON() })
  }

  // -------------------------------------------------------------------------
  // Tool execution
  // -------------------------------------------------------------------------

  private async executeTool(
    session: AgentSession,
    tool: ToolName,
    rawArgs: unknown,
    call: { commandId?: string; extension?: ExtensionConnection; cancelled: boolean },
  ): Promise<unknown> {
    const validated = validateToolCall(tool, rawArgs)
    if (!validated.ok) throw new ToolError("INVALID_INPUT", validated.errors.join("; "), { details: { errors: validated.errors } })
    const args = validated.args

    switch (tool) {
      case "browser_status":
        return this.status()
      case "browser_list_profiles":
        return { profiles: [...this.extensions.values()].map((extension) => this.profileView(extension)) }
      case "browser_select_profile": {
        const extension = resolveProfile(session, args.profile, this.extensions)
        session.selectedProfile = extension.profileName
        return { selected: true, profile: this.profileView(extension) }
      }
      case "browser_request_tab_selection": {
        const extension = resolveProfile(session, args.profile, this.extensions)
        call.extension = extension
        const payload = {
          reason: String(args.reason ?? ""),
          mode: args.mode === "interact" ? "interact" : "read",
        }
        call.extension = extension
        const pendingSelection = extension.request(tool, payload, session.id, SELECTION_TIMEOUT_MS)
        call.commandId = pendingSelection.commandId
        const result = await pendingSelection.promise
        const selection = this.parseSelection(result)
        const tab = selection.tab ?? extension.tabs.get(selection.tabId)
        if (!tab) throw new ToolError("TAB_NOT_FOUND", "The selected tab closed before it could be lent.")
        const onAllowlist = isUrlAllowed(tab.url, this.policy.allowedDomains)
        if (!onAllowlist.ok) {
          throw new ToolError("URL_BLOCKED", onAllowlist.reason ?? "This site is not on the bridge allowlist.", {
            details: { host: onAllowlist.host, allowedDomains: this.policy.allowedDomains },
          })
        }
        extension.tabs.set(tab.tabId, tab)
        const grant = this.grants.add({
          sessionId: session.id,
          profile: extension.profileName,
          tabId: tab.tabId,
          mode: selection.mode,
          source: "lend",
          createdAt: Date.now(),
        })
        session.selectedProfile = extension.profileName
        session.selectedTab = { profile: extension.profileName, tabId: tab.tabId }
        extension.send({ type: "lend_ok", tabId: tab.tabId, mode: grant.mode, sessionId: session.id })
        this.broadcastTabs(extension)
        return { selected: true, tab: toTabView(session.id, extension, tab, grant, undefined) }
      }
      case "browser_list_tabs": {
        const includeUnavailable = args.includeUnavailable === true
        const profileName = typeof args.profile === "string" ? args.profile : session.selectedProfile
        if (includeUnavailable && !profileName && this.extensions.size > 1) {
          throw new ToolError("PROFILE_REQUIRED", "Choose a profile before listing all tabs.")
        }
        const targets = profileName
          ? [resolveProfile(session, profileName, this.extensions)]
          : [...this.extensions.values()]
        if (includeUnavailable && targets.length === 0) {
          throw new ToolError("EXTENSION_DISCONNECTED", "No UMBA browser extension is connected to the bridge.", { retryable: true })
        }
        const tabs: TabView[] = []
        for (const extension of targets) {
          for (const descriptor of extension.tabs.values()) {
            const grant = this.grants.get(extension.profileName, descriptor.tabId)
            if (!includeUnavailable && grant?.sessionId !== session.id) continue
            tabs.push(toTabView(session.id, extension, descriptor, grant, this.handoffs.pending(extension.profileName, descriptor.tabId)))
          }
        }
        return { tabs, count: tabs.length, authorisedOnly: !includeUnavailable }
      }
      case "browser_get_tab": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        return { tab: resolved.view }
      }
      case "browser_select_tab": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        session.selectedProfile = resolved.extension.profileName
        session.selectedTab = { profile: resolved.extension.profileName, tabId: resolved.descriptor.tabId }
        return { selected: true, tab: resolved.view }
      }
      case "browser_focus_tab": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        call.extension = resolved.extension
        const result = await this.command(session, call, resolved.extension, tool, { tabId: resolved.descriptor.tabId }, 10_000)
        return { focused: true, result, tab: resolved.view }
      }
      case "browser_open_tab": {
        const extension = resolveProfile(session, args.profile, this.extensions)
        const url = String(args.url ?? "")
        const allowed = isUrlAllowed(url, this.policy.allowedDomains)
        if (!allowed.ok) throw new ToolError("URL_BLOCKED", allowed.reason ?? "URL is not allowed.")
        call.extension = extension
        const result = await this.command(session, call, extension, tool, { url }, 20_000)
        const parsed = parseTabResult(result)
        const tab = parsed.tab ?? extension.tabs.get(parsed.tabId)
        if (!tab) throw new ToolError("PAGE_ERROR", "The browser opened a tab but did not return its state.", { retryable: true })
        extension.tabs.set(tab.tabId, tab)
        const grant = this.grants.add({
          sessionId: session.id,
          profile: extension.profileName,
          tabId: tab.tabId,
          mode: "interact",
          source: "agent",
          createdAt: Date.now(),
        })
        session.selectedProfile = extension.profileName
        session.selectedTab = { profile: extension.profileName, tabId: tab.tabId }
        this.broadcastTabs(extension)
        return { opened: true, tab: toTabView(session.id, extension, tab, grant, undefined) }
      }
      case "browser_navigate": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "interact", this.policy)
        const url = String(args.url ?? "")
        const allowed = isUrlAllowed(url, this.policy.allowedDomains)
        const targetHost = hostFromUrl(url)
        const grantedHost = hostFromUrl(resolved.descriptor.url)
        if (!allowed.ok && targetHost !== grantedHost) {
          throw new ToolError("URL_BLOCKED", allowed.reason ?? "Navigation target is not allowed.", { details: { host: targetHost } })
        }
        call.extension = resolved.extension
        const result = await this.command(session, call, resolved.extension, tool, { tabId: resolved.descriptor.tabId, url }, 30_000)
        const updated = parseTabResult(result).tab
        if (updated) resolved.extension.tabs.set(updated.tabId, updated)
        else {
          const current = resolved.extension.tabs.get(resolved.descriptor.tabId)
          if (current) resolved.extension.tabs.set(current.tabId, { ...current, url })
        }
        return { navigated: true, from: resolved.descriptor.url, to: url, result }
      }
      case "browser_close_tab": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "owner", this.policy)
        call.extension = resolved.extension
        await this.command(session, call, resolved.extension, tool, { tabId: resolved.descriptor.tabId }, 10_000)
        this.grants.remove(resolved.extension.profileName, resolved.descriptor.tabId)
        resolved.extension.tabs.delete(resolved.descriptor.tabId)
        return { closed: true, tabId: resolved.descriptor.tabId }
      }
      case "browser_read_page":
      case "browser_get_snapshot":
      case "browser_get_accessibility_tree":
      case "browser_get_selected_text":
      case "browser_get_page_metadata":
      case "browser_console_logs":
      case "browser_page_errors":
      case "browser_network_requests": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        this.ensureNoHandoff(resolved)
        call.extension = resolved.extension
        return this.command(session, call, resolved.extension, tool, { ...args, tabId: resolved.descriptor.tabId }, timeoutFor(tool))
      }
      case "browser_click":
      case "browser_hover":
      case "browser_type":
      case "browser_fill":
      case "browser_select_option":
      case "browser_press":
      case "browser_scroll": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "interact", this.policy)
        this.ensureNoHandoff(resolved)
        call.extension = resolved.extension
        try {
          const result = await this.command(session, call, resolved.extension, tool, { ...args, tabId: resolved.descriptor.tabId }, timeoutFor(tool))
          return result
        } catch (error) {
          if (error instanceof ToolError && error.code === "HANDOFF_REQUIRED") {
            const reason = (error.details?.reason as string) || "sensitive"
            this.handoffs.mark(resolved.extension.profileName, resolved.descriptor.tabId, reason as never, error.message)
            this.sessionForGrant(resolved.extension.profileName, resolved.descriptor.tabId)?.send({
              type: "event",
              event: "handoff",
              data: { tabId: resolved.descriptor.tabId, profile: resolved.extension.profileName, reason, message: error.message },
            })
          }
          throw error
        }
      }
      case "browser_wait": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        this.ensureNoHandoff(resolved)
        call.extension = resolved.extension
        return this.command(session, call, resolved.extension, tool, { ...args, tabId: resolved.descriptor.tabId }, timeoutFor(tool))
      }
      case "browser_screenshot": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        this.ensureNoHandoff(resolved)
        call.extension = resolved.extension
        const payload = await this.command(session, call, resolved.extension, tool, { ...args, tabId: resolved.descriptor.tabId }, timeoutFor(tool))
        if (!isRecord(payload) || typeof payload.dataUrl !== "string") {
          throw new ToolError("PAGE_ERROR", "The browser returned an invalid screenshot.")
        }
        const mimeType = payload.mimeType === "image/png" ? "image/png" : "image/jpeg"
        const saved = await saveDataUrl(payload.dataUrl, mimeType)
        return {
          path: saved.path,
          mimeType: saved.mimeType,
          bytes: saved.bytes,
          width: typeof payload.width === "number" ? payload.width : undefined,
          height: typeof payload.height === "number" ? payload.height : undefined,
          fullPage: payload.fullPage === true,
          capturedAt: typeof payload.capturedAt === "number" ? payload.capturedAt : Date.now(),
        }
      }
      case "browser_get_permissions": {
        const profileName = typeof args.profile === "string" ? args.profile : session.selectedProfile
        const tabFilter = typeof args.tabId === "number" ? args.tabId : undefined
        const grants = this.grants
          .listForSession(session.id)
          .filter((grant) => (profileName ? grant.profile === profileName : true))
          .filter((grant) => (tabFilter !== undefined ? grant.tabId === tabFilter : true))
        return {
          policy: this.policy,
          profile: profileName ?? null,
          grants: grants.map((grant) => ({
            ...grant,
            handoff: this.handoffs.pending(grant.profile, grant.tabId) ?? null,
            agentOwned: grant.source === "agent",
          })),
          note: "The user can revoke access from the browser extension at any time.",
        }
      }
      case "browser_request_approval": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        this.ensureNoHandoff(resolved)
        call.extension = resolved.extension
        const result = await this.command(
          session,
          call,
          resolved.extension,
          tool,
          { tabId: resolved.descriptor.tabId, action: args.action, reason: args.reason },
          120_000,
        )
        if (!isRecord(result) || result.approved !== true) {
          throw new ToolError("APPROVAL_DENIED", "The user did not approve this browser action.", {
            details: isRecord(result) && typeof result.reason === "string" ? { reason: result.reason } : undefined,
          })
        }
        return { approved: true, at: Date.now() }
      }
      case "browser_revoke_access": {
        const tabId = typeof args.tabId === "number" ? args.tabId : undefined
        if (args.all === true) {
          const removed = this.grants.revokeSession(session.id)
          for (const extension of this.extensions.values()) {
            for (const grant of removed) if (grant.profile === extension.profileName) extension.send({ type: "revoked", tabId: grant.tabId })
          }
          return { revoked: removed.length, all: true }
        }
        if (tabId === undefined) throw new ToolError("INVALID_INPUT", "Provide tabId or all: true")
        const candidates = this.grants.findForSession(session.id, tabId)
        if (!candidates.length) throw new ToolError("TAB_NOT_GRANTED", "No grant exists for that tab.")
        for (const grant of candidates) {
          this.grants.remove(grant.profile, grant.tabId)
          this.extensions.get(grant.profile)?.send({ type: "revoked", tabId })
        }
        return { revoked: candidates.length, tabId }
      }
      case "browser_resume_after_handoff": {
        const resolved = resolveTab(session, args, this.extensions, this.grants, this.handoffs, "read", this.policy)
        const cleared = this.handoffs.consumeCleared(resolved.extension.profileName, resolved.descriptor.tabId)
        if (!cleared) {
          const pending = this.handoffs.pending(resolved.extension.profileName, resolved.descriptor.tabId)
          throw new ToolError("HANDOFF_REQUIRED", "The user has not confirmed that the handoff is complete.", {
            details: { pending: Boolean(pending), reason: pending?.reason },
          })
        }
        return { resumed: true, at: cleared.clearedAt, tabId: resolved.descriptor.tabId }
      }
      default: {
        const exhaustive: never = tool
        throw new ToolError("NOT_SUPPORTED", `Unsupported browser tool: ${String(exhaustive)}`)
      }
    }
  }

  private async command(
    session: AgentSession,
    call: { commandId?: string; cancelled: boolean },
    extension: ExtensionConnection,
    tool: ToolName,
    args: Record<string, unknown>,
    timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
  ): Promise<unknown> {
    if (call.cancelled) throw new ToolError("CANCELLED", "The call was cancelled.")
    const pending = extension.request(tool, args, session.id, timeoutMs)
    call.commandId = pending.commandId
    return pending.promise
  }

  private ensureNoHandoff(resolved: { extension: ExtensionConnection; descriptor: TabDescriptor }): void {
    const pending = this.handoffs.pending(resolved.extension.profileName, resolved.descriptor.tabId)
    if (!pending) return
    throw new ToolError("HANDOFF_REQUIRED", `The user must complete ${pending.reason} in the browser before the agent continues.`, {
      details: { reason: pending.reason, tabId: resolved.descriptor.tabId, since: pending.since },
    })
  }

  private parseSelection(result: unknown): { tabId: number; mode: "read" | "interact"; tab?: TabDescriptor } {
    if (!isRecord(result) || typeof result.tabId !== "number") {
      throw new ToolError("PAGE_ERROR", "The tab picker did not return a valid selection.")
    }
    return {
      tabId: result.tabId,
      mode: result.mode === "interact" ? "interact" : "read",
      tab: isRecord(result.tab) ? (result.tab as unknown as TabDescriptor) : undefined,
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private sessionFor(id: string): AgentSession | undefined {
    return this.sessions.get(id)
  }

  private sessionForGrant(profile: string, tabId: number): AgentSession | undefined {
    const grant = this.grants.get(profile, tabId)
    return grant ? this.sessions.get(grant.sessionId) : undefined
  }

  private profileView(extension: ExtensionConnection): ProfileView {
    return {
      name: extension.profileName,
      extensionId: extension.extensionId,
      extensionVersion: extension.extensionVersion,
      connectedAt: extension.connectedAt,
      lastSeenAt: extension.lastSeenAt,
      capabilities: extension.capabilities,
      tabs: extension.tabs.size,
    }
  }

  private sessionView(session: AgentSession): SessionView {
    return {
      id: session.id,
      clientName: session.clientName,
      connectedAt: session.connectedAt,
      lastSeenAt: session.lastSeenAt,
      selectedProfile: session.selectedProfile,
      activeTabId: session.selectedTab?.tabId,
      tabs: this.grants.listForSession(session.id).length,
    }
  }

  private broadcastPolicy(): void {
    for (const extension of this.extensions.values()) extension.send({ type: "policy", policy: this.policy })
    for (const session of this.sessions.values()) {
      session.send({ type: "event", event: "audit", data: { policy: this.policy } })
    }
  }

  private broadcastProfiles(): void {
    const profiles = [...this.extensions.values()].map((extension) => this.profileView(extension))
    for (const session of this.sessions.values()) session.send({ type: "event", event: "profiles", data: { profiles } })
  }

  private broadcastSessions(): void {
    const sessions = [...this.sessions.values()].map((session) => this.sessionView(session))
    for (const extension of this.extensions.values()) extension.send({ type: "sessions", sessions })
  }

  private broadcastTabs(extension: ExtensionConnection): void {
    for (const session of this.sessions.values()) {
      const granted = this.grants
        .listForSession(session.id)
        .filter((grant) => grant.profile === extension.profileName)
        .map((grant) => ({
          tabId: grant.tabId,
          mode: grant.mode,
          source: grant.source,
          tab: extension.tabs.get(grant.tabId) ?? null,
        }))
      session.send({ type: "event", event: "tabs", data: { profile: extension.profileName, tabs: granted } })
    }
  }

  private sweep(): void {
    const now = Date.now()
    for (const [id, session] of this.sessions) {
      if (now - session.lastSeenAt > SESSION_IDLE_MS) {
        try {
          session.ws.close(1000, "idle")
        } catch {
          // ignore
        }
        this.sessions.delete(id)
        for (const extension of this.extensions.values()) extension.cancelSession(id)
        for (const grant of this.grants.revokeSession(id)) {
          this.extensions.get(grant.profile)?.send({ type: "revoked", tabId: grant.tabId })
        }
      }
    }
    this.broadcastSessions()
    for (const extension of this.extensions.values()) {
      for (const [tabId, handoff] of extension.handoffs) {
        if (now - handoff.since > HANDOFF_MAX_AGE_MS && !handoff.clearedAt) extension.handoffs.delete(tabId)
      }
    }
  }
}

function timeoutFor(tool: ToolName): number {
  switch (tool) {
    case "browser_screenshot":
      return 90_000
    case "browser_wait":
      return 65_000
    case "browser_fill":
      return 30_000
    default:
      return 20_000
  }
}

function parseTabResult(result: unknown): { tabId: number; tab?: TabDescriptor } {
  if (!isRecord(result) || typeof result.tabId !== "number") {
    throw new ToolError("PAGE_ERROR", "The browser did not return a tab identifier.", { retryable: true })
  }
  return {
    tabId: result.tabId,
    tab: isRecord(result.tab) ? (result.tab as unknown as TabDescriptor) : undefined,
  }
}

function tabIdOf(args: unknown): number | undefined {
  if (!isRecord(args)) return undefined
  return typeof args.tabId === "number" ? args.tabId : undefined
}
