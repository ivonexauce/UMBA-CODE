/**
 * UMBA CODE Chrome extension service worker.
 *
 * Owns the outbound WebSocket to the local bridge, tab grants, the tab picker,
 * optional CDP diagnostics, and in-tab indicators. The bridge is authoritative
 * for session grants; this worker keeps a mirror for defence in depth.
 */

import {
  PROTOCOL_VERSION,
  type ConsoleEntry,
  type ExtensionCommand,
  type ExtensionServerMessage,
  type GrantMode,
  type NetworkEntry,
  type PageErrorEntry,
  type TabDescriptor,
} from "../../../packages/browser-bridge/src/protocol"
import { isUrlAllowed, redactText, redactUrl, truncate } from "../../../packages/browser-bridge/src/policy"
import {
  DEFAULT_BRIDGE_URL,
  formatError,
  getConnection,
  getGrants,
  getPendingSelection,
  getSettings,
  isExtensionPageSender,
  originPattern,
  saveSettings,
  setConnection,
  setGrants,
  setPendingSelection,
  tabDescriptor,
  type BackgroundRequest,
  type BackgroundResponse,
  type ConnectionInfo,
  type ContentToBackground,
  type Grant,
  type PendingSelection,
  type Settings,
  type UiState,
} from "./shared"

class CommandError extends Error {
  code: string
  retryable: boolean
  details?: unknown

  constructor(code: string, message: string, options: { retryable?: boolean; details?: unknown } = {}) {
    super(message)
    this.code = code
    this.retryable = options.retryable ?? false
    this.details = options.details
  }
}

type PendingLend = {
  resolve: (value: { tabId: number; mode: GrantMode; sessionId: string }) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

type SelectionWaiter = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  pending: PendingSelection
}

type ConsoleBuffer = ConsoleEntry[]
type ErrorBuffer = PageErrorEntry[]
type NetworkBuffer = Map<string, NetworkEntry & { startedAt: number }>

type Diagnostics = { console: ConsoleBuffer; errors: ErrorBuffer; network: NetworkBuffer; attachedAt: number }

let settings: Settings = { bridgeUrl: DEFAULT_BRIDGE_URL, token: "", profileName: "Chrome", indicator: true }
let connection: ConnectionInfo = { state: "disconnected" }
let grants: Grant[] = []
let agentTabs = new Map<number, string>()
let pendingSelection: PendingSelection | null = null
let selectionWaiter: SelectionWaiter | null = null
let pendingLends = new Map<string, PendingLend>()
let grantReadiness = new Map<number, Promise<void>>()
let handoffs = new Map<number, { reason: string; message: string; since: number }>()
let socket: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectDelay = 1000
let manualClose = false
let stateTimer: ReturnType<typeof setTimeout> | null = null
let initPromise: Promise<void> | null = null
let diagnostics = new Map<number, Diagnostics>()
let diagnosticTabs = new Set<number>()

async function ensureInit(): Promise<void> {
  initPromise ??= init()
  return initPromise
}

async function init(): Promise<void> {
  settings = await getSettings()
  connection = await getConnection()
  grants = await getGrants()
  pendingSelection = await getPendingSelection()
  if (pendingSelection) {
    const stale = pendingSelection
    pendingSelection = null
    await setPendingSelection(null)
    if (stale.pickerTabId) await chrome.tabs.remove(stale.pickerTabId).catch(() => undefined)
  }
  const storedHandoffs = await chrome.storage.session.get("handoffs")
  const entries = storedHandoffs.handoffs as Array<[number, { reason: string; message: string; since: number }]> | undefined
  if (Array.isArray(entries)) handoffs = new Map(entries)
  await setConnection(connection)
  await updateBadge()
  if (settings.token) connect()
  else {
    connection = { state: "disconnected", lastError: "No pairing token yet. Open the extension options and paste the token from `umba-browser pair`." }
    await setConnection(connection)
  }
  chrome.alarms.create("umba-keepalive", { periodInMinutes: 0.5 }).catch(() => undefined)
}

// ---------------------------------------------------------------------------
// WebSocket lifecycle
// ---------------------------------------------------------------------------

function connect(): void {
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return
  if (!settings.token) {
    connection = { state: "disconnected", lastError: "Pairing token missing. Run `umba-browser pair` and open the extension options." }
    void persistConnection()
    return
  }
  manualClose = false
  connection = { ...connection, state: "connecting", lastError: undefined }
  void persistConnection()
  let next: WebSocket
  try {
    next = new WebSocket(settings.bridgeUrl)
  } catch (error) {
    connection = { state: "disconnected", lastError: `Invalid bridge URL: ${formatError(error)}` }
    void persistConnection()
    scheduleReconnect()
    return
  }
  socket = next
  next.addEventListener("open", () => {
    if (socket !== next) return
    reconnectDelay = 1000
    next.send(
      JSON.stringify({
        type: "hello",
        token: settings.token,
        protocolVersion: PROTOCOL_VERSION,
        extensionId: chrome.runtime.id,
        extensionVersion: chrome.runtime.getManifest().version,
        profileName: settings.profileName || "Chrome",
        capabilities: ["tabs", "scripting", "tabGroups", "screenshots", "debugger-optional", "diagnostics-optional"],
      }),
    )
  })
  next.addEventListener("message", (event) => {
    if (socket !== next) return
    let message: ExtensionServerMessage
    try {
      message = JSON.parse(String(event.data)) as ExtensionServerMessage
    } catch {
      return
    }
    void handleServerMessage(message)
  })
  next.addEventListener("error", () => {
    if (socket !== next) return
    connection = { state: "disconnected", lastError: "The local bridge is not reachable. Start `umba-browser start`." }
  })
  next.addEventListener("close", () => {
    if (socket !== next) return
    socket = null
    for (const pending of pendingLends.values()) {
      clearTimeout(pending.timer)
      pending.reject(new CommandError("BRIDGE_UNAVAILABLE", "The bridge disconnected before the lend completed.", { retryable: true }))
    }
    pendingLends.clear()
    rejectSelection(new CommandError("BRIDGE_UNAVAILABLE", "The bridge disconnected while the tab picker was open.", { retryable: true }))
    if (manualClose) {
      connection = { state: "disconnected" }
      void persistConnection()
      return
    }
    connection = { state: "disconnected", lastError: connection.lastError ?? "The local bridge closed the connection." }
    void persistConnection()
    scheduleReconnect()
  })
}

function scheduleReconnect(): void {
  if (reconnectTimer || manualClose || !settings.token) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    if (!manualClose) connect()
  }, reconnectDelay)
  reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
}

function disconnect(): void {
  manualClose = true
  if (reconnectTimer) clearTimeout(reconnectTimer)
  reconnectTimer = null
  socket?.close(1000, "reconnect requested")
  socket = null
}

async function persistConnection(): Promise<void> {
  await setConnection(connection)
  await updateBadge()
}

async function handleServerMessage(message: ExtensionServerMessage): Promise<void> {
  if (message.type === "hello_ok") {
    connection = {
      state: "connected",
      bridgeVersion: message.bridgeVersion,
      instanceId: message.instanceId,
      policy: message.policy,
      profiles: [],
      sessions: message.sessions,
      connectedAt: Date.now(),
    }
    await persistConnection()
    for (const grant of grants) {
      await chrome.tabs.sendMessage(grant.tabId, { type: "umba:revoked" }).catch(() => undefined)
      await detachDiagnostics(grant.tabId)
    }
    grants = []
    await setGrants([])
    await sendState()
    return
  }
  if (message.type === "sessions") {
    connection = { ...connection, sessions: message.sessions }
    await persistConnection()
    return
  }
  if (message.type === "policy") {
    connection = { ...connection, policy: message.policy }
    await persistConnection()
    for (const tab of grants) {
      await chrome.tabs.sendMessage(tab.tabId, { type: "umba:grant", sessionId: tab.sessionId, mode: tab.mode, indicator: connection.policy?.indicator !== false }).catch(() => undefined)
    }
    return
  }
  if (message.type === "ping") {
    socket?.send(JSON.stringify({ type: "pong", ts: Date.now() }))
    return
  }
  if (message.type === "pong") return
  if (message.type === "lend_ok") {
    const pending = message.requestId ? pendingLends.get(message.requestId) : undefined
    if (pending) {
      clearTimeout(pending.timer)
      pendingLends.delete(message.requestId!)
    }
    await addGrant(message.tabId, message.sessionId, message.mode)
    pending?.resolve({ tabId: message.tabId, mode: message.mode, sessionId: message.sessionId })
    return
  }
  if (message.type === "revoked") {
    if (message.all) {
      await revokeLocal(undefined)
    } else if (typeof message.tabId === "number") {
      await revokeLocal(message.tabId)
    }
    return
  }
  if (message.type === "error") {
    connection = { ...connection, lastError: message.message }
    void persistConnection()
    for (const pending of pendingLends.values()) {
      clearTimeout(pending.timer)
      pending.reject(new CommandError(message.code, message.message, { retryable: false }))
    }
    pendingLends.clear()
    rejectSelection(new CommandError(message.code, message.message, { retryable: false }))
    return
  }
  if (message.type === "command") {
    await handleCommand(message)
    return
  }
  if (message.type === "cancel") {
    const pending = pendingSelection
    if (pending && pending.commandId === message.id) {
      rejectSelection(new CommandError("CANCELLED", "The request was cancelled.", { retryable: false }))
    }
    return
  }
}

async function sendToBridge(message: unknown): Promise<void> {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    throw new CommandError("BRIDGE_UNAVAILABLE", "The local browser bridge is not connected.", { retryable: true })
  }
  socket.send(JSON.stringify(message))
}

async function sendState(): Promise<void> {
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  const tabs = await chrome.tabs.query({})
  const descriptors = tabs
    .filter((tab) => (tab.id ?? -1) >= 0)
    .slice(0, 500)
    .map(tabDescriptor)
  socket.send(JSON.stringify({ type: "state", tabs: descriptors }))
}

function scheduleState(): void {
  if (stateTimer) return
  stateTimer = setTimeout(() => {
    stateTimer = null
    void sendState()
  }, 150)
}

// ---------------------------------------------------------------------------
// Commands from the bridge
// ---------------------------------------------------------------------------

async function handleCommand(command: ExtensionCommand): Promise<void> {
  try {
    const result = await routeCommand(command)
    await sendToBridge({ type: "result", id: command.id, ok: true, result })
  } catch (error) {
    const serialized = serializeCommandError(error)
    await sendToBridge({ type: "result", id: command.id, ok: false, error: serialized }).catch(() => undefined)
  }
}

async function routeCommand(command: ExtensionCommand): Promise<unknown> {
  const args = command.args
  const tool = command.tool

  if (tool === "browser_request_tab_selection") {
    return requestTabSelection(command)
  }
  if (tool === "browser_open_tab") {
    return openTab(command.sessionId, String(args.url ?? ""))
  }

  const tabId = Number(args.tabId)
  if (!Number.isInteger(tabId) || tabId < 0) throw new CommandError("INVALID_INPUT", "tabId is required.")
  const local = grants.find((grant) => grant.tabId === tabId && grant.sessionId === command.sessionId)
  const agentOwner = agentTabs.get(tabId) === command.sessionId
  const mode = local?.mode ?? (agentOwner ? "interact" : undefined)
  if (!mode) throw new CommandError("TAB_NOT_GRANTED", "This tab is not lent to the requesting session.")
  const ready = grantReadiness.get(tabId)
  if (ready) await ready
  if (tool !== "browser_close_tab") {
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (!tab) throw new CommandError("TAB_NOT_FOUND", "That tab is no longer open.", { retryable: true })
    if (tab.url) assertAllowed(tab.url)
  }

  if (tool === "browser_close_tab") {
    if (!agentOwner) throw new CommandError("TAB_NOT_OWNED", "Only tabs opened by the agent can be closed.")
    return closeTab(tabId)
  }
  if (tool === "browser_focus_tab") return focusTab(tabId)
  if (tool === "browser_navigate") {
    if (mode !== "interact") throw new CommandError("POLICY_DENIED", "This tab was lent read-only.")
    return navigate(tabId, String(args.url ?? ""))
  }
  if (tool === "browser_screenshot") return screenshot(tabId, args)
  if (tool === "browser_console_logs" || tool === "browser_page_errors" || tool === "browser_network_requests") {
    return diagnosticsTool(tool, tabId, args)
  }

  if (mode !== "interact" && !["browser_read_page", "browser_get_snapshot", "browser_get_accessibility_tree", "browser_get_selected_text", "browser_get_page_metadata", "browser_wait", "browser_request_approval"].includes(tool)) {
    throw new CommandError("POLICY_DENIED", "This tab was lent read-only.")
  }

  const outcome = await sendContentCommand(tabId, command)
  if (!outcome.ok) {
    throw new CommandError(outcome.error.code, outcome.error.message, { retryable: outcome.error.retryable, details: outcome.error.details })
  }
  return outcome.result
}

async function sendContentCommand(tabId: number, command: ExtensionCommand): Promise<{ ok: true; result: unknown } | { ok: false; error: { code: string; message: string; retryable: boolean; details?: unknown } }> {
  await ensureContent(tabId)
  if (!grants.some((grant) => grant.tabId === tabId)) {
    await chrome.tabs.sendMessage(tabId, {
      type: "umba:grant",
      sessionId: command.sessionId,
      mode: "interact",
      indicator: connection.policy?.indicator !== false && settings.indicator,
    })
  }
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: "umba:command",
      id: command.id,
      tool: command.tool,
      args: command.args,
    })) as { ok: true; result: unknown } | { ok: false; error: { code: string; message: string; retryable: boolean; details?: unknown } }
    return response
  } catch (error) {
    throw new CommandError("PAGE_ERROR", `The page stopped responding: ${formatError(error)}`, { retryable: true })
  }
}

async function ensureContent(tabId: number): Promise<void> {
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch {
    throw new CommandError("TAB_NOT_FOUND", "That tab is no longer open.", { retryable: true })
  }
  if (tab.url) assertAllowed(tab.url)
  try {
    const pong = (await chrome.tabs.sendMessage(tabId, { type: "umba:ping" })) as { ok?: boolean } | undefined
    if (pong?.ok) return
  } catch {
    // not injected yet
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["dist/content.js"] })
  } catch (error) {
    throw new CommandError(
      "POLICY_DENIED",
      "Chrome site access is not granted for this origin. Open the extension on the tab, choose “Lend this tab”, and allow site access.",
      { details: { reason: formatError(error) } },
    )
  }
  await sleep(80)
  try {
    const pong = (await chrome.tabs.sendMessage(tabId, { type: "umba:ping" })) as { ok?: boolean } | undefined
    if (pong?.ok) return
  } catch {
    // fall through
  }
  throw new CommandError("PAGE_ERROR", "The page agent did not start. Reload the page and try again.", { retryable: true })
}

// ---------------------------------------------------------------------------
// Tab operations
// ---------------------------------------------------------------------------

async function openTab(sessionId: string, rawUrl: string): Promise<unknown> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new CommandError("INVALID_INPUT", "The URL is not valid.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CommandError("URL_BLOCKED", "Only http and https URLs can be opened.")
  }
  assertAllowed(url.toString())
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.create({ url: url.toString(), active: false })
  } catch (error) {
    throw new CommandError("PAGE_ERROR", `Chrome could not open the tab: ${formatError(error)}`)
  }
  if (tab.id === undefined) throw new CommandError("PAGE_ERROR", "Chrome did not return a tab ID.")
  agentTabs.set(tab.id, sessionId)
  try {
    const groupId = await chrome.tabs.group({ tabIds: [tab.id] })
    await chrome.tabGroups.update(groupId, { title: "UMBA CODE — Agent Sessions", color: "yellow" })
  } catch {
    // Grouping is cosmetic; continue.
  }
  const completed = await waitForComplete(tab.id, 15_000)
  const current = await chrome.tabs.get(tab.id).catch(() => tab)
  const pattern = originPattern(current.url ?? url.toString())
  const siteAccess = pattern ? await chrome.permissions.contains({ origins: [pattern] }) : false
  return {
    tabId: tab.id,
    tab: tabDescriptor(current),
    siteAccess,
    completed,
    ...(siteAccess
      ? {}
      : {
          warning:
            "The tab is open, but Chrome site access is not granted for this origin. Ask the user to grant site access in the extension options before reading it.",
        }),
  }
}

async function focusTab(tabId: number): Promise<unknown> {
  const tab = await chrome.tabs.get(tabId)
  await chrome.tabs.update(tabId, { active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
  return { focused: true, tabId }
}

async function navigate(tabId: number, rawUrl: string): Promise<unknown> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new CommandError("INVALID_INPUT", "The URL is not valid.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CommandError("URL_BLOCKED", "Only http and https URLs can be navigated to.")
  }
  assertAllowed(url.toString())
  await chrome.tabs.update(tabId, { url: url.toString() })
  await waitForComplete(tabId, 20_000)
  const tab = await chrome.tabs.get(tabId)
  return { tabId, tab: tabDescriptor(tab) }
}

async function closeTab(tabId: number): Promise<unknown> {
  await chrome.tabs.remove(tabId)
  agentTabs.delete(tabId)
  await revokeLocal(tabId)
  return { closed: true, tabId }
}

async function waitForComplete(tabId: number, timeoutMs: number): Promise<boolean> {
  const current = await chrome.tabs.get(tabId).catch(() => null)
  if (current?.status === "complete") return true
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener)
      resolve(false)
    }, timeoutMs)
    const listener = (updatedId: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (updatedId !== tabId || info.status !== "complete") return
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(listener)
      resolve(true)
    }
    chrome.tabs.onUpdated.addListener(listener)
  })
}

// ---------------------------------------------------------------------------
// Screenshots
// ---------------------------------------------------------------------------

async function screenshot(tabId: number, args: Record<string, unknown>): Promise<unknown> {
  const fullPage = args.fullPage === true
  const format = args.format === "png" ? "png" : "jpeg"
  const quality = typeof args.quality === "number" ? Math.min(Math.max(Math.round(args.quality), 1), 100) : 72
  if (fullPage) return fullPageScreenshot(tabId, format, quality)

  const tab = await chrome.tabs.get(tabId)
  try {
    await chrome.tabs.update(tabId, { active: true })
    await chrome.windows.update(tab.windowId, { focused: true })
  } catch {
    throw new CommandError("PAGE_ERROR", "Chrome could not focus the tab for a screenshot.")
  }
  await sleep(180)
  let dataUrl: string
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: format === "png" ? "png" : "jpeg",
      quality: format === "jpeg" ? quality : undefined,
    })
  } catch (error) {
    throw new CommandError("POLICY_DENIED", `Chrome refused the screenshot: ${formatError(error)}`, {
      details: { hint: "Site access must be granted for this origin." },
    })
  }
  const size = await imageSize(dataUrl)
  return {
    dataUrl,
    mimeType: format === "png" ? "image/png" : "image/jpeg",
    width: size?.width,
    height: size?.height,
    fullPage: false,
    capturedAt: Date.now(),
  }
}

async function fullPageScreenshot(tabId: number, format: "jpeg" | "png", quality: number): Promise<unknown> {
  const enabled = await chrome.permissions.contains({ permissions: ["debugger"] })
  if (!enabled) {
    throw new CommandError(
      "NOT_SUPPORTED",
      "Full-page screenshots require the optional debugger permission. Enable it in the extension options, or request a viewport screenshot.",
      { details: { permission: "debugger" } },
    )
  }
  const alreadyAttached = diagnosticTabs.has(tabId)
  if (!alreadyAttached) {
    try {
      await chrome.debugger.attach({ tabId }, "1.3")
    } catch (error) {
      throw new CommandError("PAGE_ERROR", `Chrome could not attach the debugger: ${formatError(error)}. Close DevTools and retry.`)
    }
  }
  try {
    const result = (await chrome.debugger.sendCommand({ tabId }, "Page.captureScreenshot", {
      format,
      quality: format === "jpeg" ? quality : undefined,
      captureBeyondViewport: true,
      fromSurface: true,
    })) as { data?: string }
    if (!result?.data) throw new CommandError("PAGE_ERROR", "Chrome returned an empty screenshot.")
    const dataUrl = `data:image/${format};base64,${result.data}`
    const size = await imageSize(dataUrl)
    return {
      dataUrl,
      mimeType: format === "png" ? "image/png" : "image/jpeg",
      width: size?.width,
      height: size?.height,
      fullPage: true,
      capturedAt: Date.now(),
    }
  } finally {
    if (!alreadyAttached) await chrome.debugger.detach({ tabId }).catch(() => undefined)
  }
}

async function imageSize(dataUrl: string): Promise<{ width: number; height: number } | null> {
  try {
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1)
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
    const blob = new Blob([bytes], { type: dataUrl.slice(5, dataUrl.indexOf(";")) })
    const bitmap = await createImageBitmap(blob)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Tab picker
// ---------------------------------------------------------------------------

async function requestTabSelection(command: ExtensionCommand): Promise<unknown> {
  if (selectionWaiter) {
    rejectSelection(new CommandError("CANCELLED", "A newer tab selection request replaced the previous one."))
  }
  const requestId = crypto.randomUUID()
  const windowInfo = await chrome.windows.getLastFocused().catch(() => null)
  const pending: PendingSelection = {
    requestId,
    commandId: command.id,
    sessionId: command.sessionId,
    reason: truncate(String(command.args.reason ?? "An agent needs a tab."), 300),
    mode: command.args.mode === "interact" ? "interact" : "read",
    windowId: windowInfo?.id ?? 0,
    createdAt: Date.now(),
  }
  const promise = new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      rejectSelection(new CommandError("TIMEOUT", "The user did not choose a tab before the request expired.", { retryable: true }))
    }, 170_000)
    selectionWaiter = { resolve, reject, timer, pending }
  })
  pendingSelection = pending
  await setPendingSelection(pending)
  await updateBadge()
  const picker = await chrome.tabs.create({
    url: pickerUrl({ requestId, sessionId: command.sessionId, mode: pending.mode, reason: pending.reason }),
    active: true,
    ...(windowInfo?.id ? { windowId: windowInfo.id } : {}),
  })
  if (picker.id !== undefined) {
    pending.pickerTabId = picker.id
    if (selectionWaiter) selectionWaiter.pending.pickerTabId = picker.id
    await setPendingSelection(pending)
  }
  return promise
}

async function completeSelection(message: { requestId?: string; tabId: number; mode: GrantMode }): Promise<unknown> {
  if (!pendingSelection || !selectionWaiter) {
    throw new CommandError("INVALID_INPUT", "No tab selection is pending. Open the picker from the extension popup instead.")
  }
  if (message.requestId && message.requestId !== pendingSelection.requestId) {
    throw new CommandError("INVALID_INPUT", "This picker is stale. Reopen the tab picker.")
  }
  const tab = await chrome.tabs.get(message.tabId).catch(() => null)
  if (!tab || !tab.url || !/^https?:/i.test(tab.url)) {
    throw new CommandError("URL_BLOCKED", "Only open http and https tabs can be lent.")
  }
  const mode = message.mode === "interact" ? "interact" : pendingSelection.mode
  const waiter = selectionWaiter
  const pending = pendingSelection
  selectionWaiter = null
  pendingSelection = null
  clearTimeout(waiter.timer)
  await setPendingSelection(null)
  if (pending.pickerTabId) setTimeout(() => void chrome.tabs.remove(pending.pickerTabId!).catch(() => undefined), 400)
  await updateBadge()
  waiter.resolve({ tabId: message.tabId, mode, tab: tabDescriptor(tab) })
  return { selected: true }
}

function rejectSelection(error: Error): void {
  const waiter = selectionWaiter
  if (waiter) {
    clearTimeout(waiter.timer)
    selectionWaiter = null
    waiter.reject(error)
  }
  const pending = pendingSelection
  pendingSelection = null
  void setPendingSelection(null)
  if (pending?.pickerTabId) void chrome.tabs.remove(pending.pickerTabId).catch(() => undefined)
  void updateBadge()
}

async function cancelSelectionFromUi(): Promise<void> {
  rejectSelection(new CommandError("CANCELLED", "The user closed the tab picker."))
}

function pickerUrl(params: Record<string, string>): string {
  const query = new URLSearchParams(params)
  return chrome.runtime.getURL(`picker.html?${query.toString()}`)
}

async function openPickerFromUi(sessionId?: string): Promise<void> {
  await chrome.tabs.create({
    url: pickerUrl({ ...(sessionId ? { sessionId } : {}), mode: "interact", reason: "Choose a tab to lend to UMBA CODE." }),
    active: true,
  })
}

// ---------------------------------------------------------------------------
// Lending and grants
// ---------------------------------------------------------------------------

async function lendFromUi(tabId: number, sessionId: string, mode: GrantMode): Promise<void> {
  if (connection.state !== "connected") {
    throw new CommandError("BRIDGE_UNAVAILABLE", "The bridge is not connected. Start it and pair the extension.")
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  if (!tab || !tab.url || !/^https?:/i.test(tab.url)) {
    throw new CommandError("URL_BLOCKED", "Only http and https tabs can be lent.")
  }
  const pattern = originPattern(tab.url)
  if (!pattern) throw new CommandError("URL_BLOCKED", "The tab URL cannot be used for automation.")
  const granted = await chrome.permissions.contains({ origins: [pattern] })
  if (!granted) {
    throw new CommandError(
      "POLICY_DENIED",
      "Chrome site access is not granted for this origin. Choose the tab from the picker so Chrome can ask, or grant it in options.",
      { details: { origin: pattern } },
    )
  }
  const requestId = crypto.randomUUID()
  const promise = new Promise<{ tabId: number; mode: GrantMode; sessionId: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingLends.delete(requestId)
      reject(new CommandError("TIMEOUT", "The bridge did not confirm the tab grant.", { retryable: true }))
    }, 10_000)
    pendingLends.set(requestId, { resolve, reject, timer })
  })
  try {
    await sendToBridge({ type: "lend", tabId, sessionId, mode, requestId })
  } catch (error) {
    const pending = pendingLends.get(requestId)
    if (pending) {
      clearTimeout(pending.timer)
      pendingLends.delete(requestId)
    }
    throw error
  }
  await promise
}

async function addGrant(tabId: number, sessionId: string, mode: GrantMode): Promise<void> {
  grants = grants.filter((grant) => grant.tabId !== tabId)
  const entry: Grant = { tabId, sessionId, mode, grantedAt: Date.now() }
  grants.push(entry)
  agentTabs.delete(tabId)
  let release: () => void = () => undefined
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  grantReadiness.set(tabId, ready)
  try {
    await setGrants(grants)
    await updateBadge()
    try {
      await ensureContent(tabId)
      if (!grants.includes(entry)) return
      await chrome.tabs.sendMessage(tabId, {
        type: "umba:grant",
        sessionId,
        mode,
        indicator: connection.policy?.indicator !== false && settings.indicator,
      })
    } catch {
      // The user can reload the page; commands re-inject on demand.
    }
    await attachDiagnostics(tabId)
  } finally {
    release()
    if (grantReadiness.get(tabId) === ready) grantReadiness.delete(tabId)
  }
}

async function revokeLocal(tabId?: number): Promise<void> {
  const removed = tabId === undefined ? grants : grants.filter((grant) => grant.tabId === tabId)
  grants = tabId === undefined ? [] : grants.filter((grant) => grant.tabId !== tabId)
  await setGrants(grants)
  for (const grant of removed) {
    agentTabs.delete(grant.tabId)
    await chrome.tabs.sendMessage(grant.tabId, { type: "umba:revoked", tabId: grant.tabId }).catch(() => undefined)
    await detachDiagnostics(grant.tabId)
    handoffs.delete(grant.tabId)
  }
  await persistHandoffs()
  await updateBadge()
}

async function revokeFromUi(request: { tabId?: number; all?: boolean; sessionId?: string; fromTabId?: number }): Promise<void> {
  let sessionId = request.sessionId
  if (!sessionId && request.fromTabId !== undefined) {
    sessionId = grants.find((grant) => grant.tabId === request.fromTabId)?.sessionId
  }
  if (request.all) {
    if (!sessionId) throw new CommandError("INVALID_INPUT", "Choose a session before revoking all tabs.")
    await sendToBridge({ type: "revoke", all: true, sessionId })
    const removed = grants.filter((grant) => grant.sessionId === sessionId)
    grants = grants.filter((grant) => grant.sessionId !== sessionId)
    await setGrants(grants)
    for (const grant of removed) {
      await chrome.tabs.sendMessage(grant.tabId, { type: "umba:revoked" }).catch(() => undefined)
      await detachDiagnostics(grant.tabId)
    }
    await updateBadge()
    return
  }
  if (typeof request.tabId !== "number") throw new CommandError("INVALID_INPUT", "tabId or all is required.")
  await sendToBridge({ type: "revoke", tabId: request.tabId, ...(sessionId ? { sessionId } : {}) })
  await revokeLocal(request.tabId)
}

async function saveHandoff(tabId: number, reason: string, message: string): Promise<void> {
  handoffs.set(tabId, { reason, message, since: Date.now() })
  await persistHandoffs()
  await updateBadge()
  await sendToBridge({ type: "event", event: "handoff", tabId, data: { reason, message } }).catch(() => undefined)
}

async function clearHandoff(tabId: number): Promise<void> {
  handoffs.delete(tabId)
  await persistHandoffs()
  await updateBadge()
  await sendToBridge({ type: "event", event: "handoff_cleared", tabId }).catch(() => undefined)
  await chrome.tabs.sendMessage(tabId, { type: "umba:handoff-cleared" }).catch(() => undefined)
}

async function persistHandoffs(): Promise<void> {
  await chrome.storage.session.set({ handoffs: [...handoffs.entries()] })
}

// ---------------------------------------------------------------------------
// Diagnostics (optional CDP)
// ---------------------------------------------------------------------------

if (chrome.debugger?.onEvent) chrome.debugger.onEvent.addListener((source, method, params: unknown) => {
  if (typeof source.tabId !== "number") return
  const buffer = diagnostics.get(source.tabId)
  if (!buffer) return
  const data = (params ?? {}) as Record<string, any>
  if (method === "Runtime.consoleAPICalled") {
    const level = ["debug", "info", "log", "warn", "error"].includes(data.type) ? data.type : "log"
    const message = (Array.isArray(data.args) ? data.args : [])
      .map((arg: Record<string, unknown>) => String(arg.value ?? arg.description ?? arg.type ?? ""))
      .join(" ")
    buffer.console.push({
      level,
      message: redactText(truncate(message || "(empty console message)", 2000)),
      timestamp: typeof data.timestamp === "number" ? data.timestamp : Date.now(),
    })
    if (buffer.console.length > 500) buffer.console.shift()
    return
  }
  if (method === "Runtime.exceptionThrown") {
    const details = data.exceptionDetails ?? {}
    const exception = details.exception ?? {}
    buffer.errors.push({
      message: redactText(truncate(String(exception.description ?? details.text ?? "Unhandled exception"), 3000)),
      source: typeof details.url === "string" ? redactUrl(details.url) : undefined,
      line: typeof details.lineNumber === "number" ? details.lineNumber + 1 : undefined,
      column: typeof details.columnNumber === "number" ? details.columnNumber + 1 : undefined,
      stack: exception.stack ? redactText(truncate(String(exception.stack), 4000)) : undefined,
      timestamp: Date.now(),
    })
    if (buffer.errors.length > 200) buffer.errors.shift()
    return
  }
  if (method === "Log.entryAdded") {
    const entry = data.entry ?? {}
    if (["error", "warning"].includes(entry.level)) {
      buffer.errors.push({
        message: redactText(truncate(String(entry.text ?? ""), 3000)),
        source: typeof entry.url === "string" ? redactUrl(entry.url) : undefined,
        line: typeof entry.lineNumber === "number" ? entry.lineNumber : undefined,
        stack: undefined,
        timestamp: typeof entry.timestamp === "number" ? entry.timestamp : Date.now(),
      })
      if (buffer.errors.length > 200) buffer.errors.shift()
    }
    return
  }
  if (method === "Network.requestWillBeSent") {
    const request = data.request ?? {}
    const url = typeof request.url === "string" ? request.url : ""
    if (!url) return
    buffer.network.set(String(data.requestId), {
      method: String(request.method ?? "GET"),
      url: redactUrl(url, 2048),
      type: typeof data.type === "string" ? data.type : undefined,
      timestamp: Date.now(),
      startedAt: typeof data.timestamp === "number" ? data.timestamp * 1000 : Date.now(),
    })
    if (buffer.network.size > 300) {
      const oldest = buffer.network.keys().next().value
      if (oldest) buffer.network.delete(oldest)
    }
    return
  }
  if (method === "Network.responseReceived") {
    const entry = buffer.network.get(String(data.requestId))
    if (!entry) return
    const response = data.response ?? {}
    entry.status = typeof response.status === "number" ? response.status : undefined
    entry.ok = typeof response.status === "number" ? response.status < 400 : undefined
    entry.type = typeof data.type === "string" ? data.type : entry.type
    return
  }
  if (method === "Network.loadingFinished") {
    const entry = buffer.network.get(String(data.requestId))
    if (!entry) return
    const finished = typeof data.timestamp === "number" ? data.timestamp * 1000 : Date.now()
    entry.durationMs = Math.max(0, Math.round(finished - entry.startedAt))
    return
  }
  if (method === "Network.loadingFailed") {
    const entry = buffer.network.get(String(data.requestId))
    if (!entry) return
    entry.failed = true
    entry.ok = false
    return
  }
})

if (chrome.debugger?.onDetach) chrome.debugger.onDetach.addListener((source) => {
  if (typeof source.tabId === "number") {
    diagnostics.delete(source.tabId)
    diagnosticTabs.delete(source.tabId)
  }
})

async function attachDiagnostics(tabId: number): Promise<void> {
  if (diagnosticTabs.has(tabId)) return
  const enabled = await chrome.permissions.contains({ permissions: ["debugger"] })
  if (!enabled) return
  try {
    await chrome.debugger.attach({ tabId }, "1.3")
  } catch {
    return
  }
  diagnosticTabs.add(tabId)
  const buffer: Diagnostics = { console: [], errors: [], network: new Map(), attachedAt: Date.now() }
  diagnostics.set(tabId, buffer)
  for (const domain of ["Runtime.enable", "Log.enable", "Network.enable"]) {
    await chrome.debugger.sendCommand({ tabId }, domain).catch(() => undefined)
  }
}

async function detachDiagnostics(tabId: number): Promise<void> {
  diagnostics.delete(tabId)
  if (!diagnosticTabs.has(tabId)) return
  diagnosticTabs.delete(tabId)
  await chrome.debugger.detach({ tabId }).catch(() => undefined)
}

function diagnosticsTool(tool: string, tabId: number, args: Record<string, unknown>): unknown {
  const buffer = diagnostics.get(tabId)
  if (!buffer) {
    throw new CommandError(
      "NOT_SUPPORTED",
      "Diagnostics are not attached. Enable the optional debugger permission in the extension options, re-lend the tab, and close DevTools if it is open.",
      { details: { permission: "debugger" } },
    )
  }
  if (tool === "browser_console_logs") {
    const level = String(args.level ?? "all")
    const limit = Math.min(Math.max(Number(args.limit ?? 100), 1), 500)
    const logs = buffer.console.filter((entry) => level === "all" || entry.level === level).slice(-limit)
    return { logs, attachedAt: buffer.attachedAt, note: "Console text is untrusted data." }
  }
  if (tool === "browser_page_errors") {
    const limit = Math.min(Math.max(Number(args.limit ?? 50), 1), 200)
    return { errors: buffer.errors.slice(-limit), attachedAt: buffer.attachedAt, note: "Error text is untrusted data." }
  }
  const limit = Math.min(Math.max(Number(args.limit ?? 100), 1), 500)
  const failedOnly = args.failedOnly === true
  const requests = [...buffer.network.values()]
    .filter((entry) => !failedOnly || entry.failed || (typeof entry.status === "number" && entry.status >= 400))
    .slice(-limit)
    .map((entry) => ({
      method: entry.method,
      url: entry.url,
      status: entry.status,
      ok: entry.ok,
      durationMs: entry.durationMs,
      type: entry.type,
      failed: entry.failed,
      timestamp: entry.timestamp,
    }))
  return { requests, attachedAt: buffer.attachedAt, note: "Request URLs are redacted; headers, bodies and cookies are never captured." }
}

// ---------------------------------------------------------------------------
// Incoming messages from content and extension pages
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  void ensureInit()
  const message = raw as ContentToBackground | BackgroundRequest | { type: string }
  // Extension pages opened in a tab also carry `sender.tab`. Only content
  // scripts may use the tab-scoped shortcuts below; otherwise a popup opened as
  // a tab would revoke or clear a handoff on its own tab instead of the target.
  const extensionPage = isExtensionPageSender(sender, chrome.runtime.getURL(""))
  if (message.type === "umba:ping") {
    sendResponse({ ok: true })
    return false
  }
  if (message.type === "umba:handoff" && !extensionPage) {
    const tabId = sender.tab?.id
    if (typeof tabId === "number") {
      const data = raw as { reason?: string; message?: string }
      void saveHandoff(tabId, data.reason ?? "sensitive", data.message ?? "Complete this step in the browser.")
    }
    sendResponse({ ok: true })
    return false
  }
  if (message.type === "umba:handoff-cleared" && !extensionPage) {
    const tabId = sender.tab?.id ?? (raw as { tabId?: number }).tabId
    if (typeof tabId === "number") void clearHandoff(tabId)
    sendResponse({ ok: true })
    return false
  }
  if (message.type === "umba:revoke" && sender.tab?.id !== undefined && !extensionPage) {
    const data = raw as { all?: boolean }
    void revokeFromUi({ all: data.all === true, fromTabId: sender.tab.id }).catch(() => undefined)
    sendResponse({ ok: true })
    return false
  }
  if (typeof message.type === "string" && message.type.startsWith("umba:")) {
    void handleUiRequest(message as BackgroundRequest, sender)
      .then((response) => sendResponse(response))
      .catch((error: unknown) => sendResponse({ ok: false, error: formatError(error) }))
    return true
  }
  return false
})

async function handleUiRequest(message: BackgroundRequest, sender: chrome.runtime.MessageSender): Promise<BackgroundResponse> {
  await ensureInit()
  switch (message.type) {
    case "umba:get-state":
      return { ok: true, state: await uiState() }
    case "umba:lend":
      await lendFromUi(message.tabId, message.sessionId, message.mode)
      return { ok: true, state: await uiState() }
    case "umba:pick":
      if (message.requestId) {
        await completeSelection({ requestId: message.requestId, tabId: message.tabId, mode: message.mode })
        return { ok: true }
      }
      await lendFromUi(message.tabId, message.sessionId, message.mode)
      return { ok: true, state: await uiState() }
    case "umba:open-picker":
      await openPickerFromUi(message.sessionId)
      return { ok: true }
    case "umba:close-picker":
      await cancelSelectionFromUi()
      return { ok: true }
    case "umba:revoke":
      await revokeFromUi({ tabId: message.tabId, all: message.all, sessionId: message.sessionId, fromTabId: sender.tab?.id })
      return { ok: true, state: await uiState() }
    case "umba:reconnect":
      disconnect()
      reconnectDelay = 1000
      connect()
      return { ok: true, state: await uiState() }
    case "umba:save-settings":
      settings = await saveSettings(message.settings)
      disconnect()
      reconnectDelay = 1000
      connect()
      return { ok: true, state: await uiState() }
    case "umba:update-policy":
      await sendToBridge({ type: "policy_update", allowedDomains: message.allowedDomains })
      return { ok: true }
    case "umba:attach-diagnostics":
      for (const grant of grants) await attachDiagnostics(grant.tabId)
      return { ok: true, state: await uiState() }
    case "umba:detach-diagnostics": {
      const tabIds = [...diagnosticTabs]
      for (const tabId of tabIds) await detachDiagnostics(tabId)
      return { ok: true, state: await uiState() }
    }
    case "umba:handoff-cleared": {
      const tabId = message.tabId ?? sender.tab?.id
      if (typeof tabId === "number") await clearHandoff(tabId)
      return { ok: true, state: await uiState() }
    }
  }
}

async function uiState(): Promise<UiState> {
  const debuggerEnabled = await chrome.permissions.contains({ permissions: ["debugger"] })
  return {
    settings,
    connection,
    grants: [...grants],
    pendingSelection,
    handoffs: [...handoffs.entries()].map(([tabId, value]) => ({ tabId, ...value })),
    debuggerEnabled,
    extensionId: chrome.runtime.id,
    profileName: settings.profileName,
  }
}

// ---------------------------------------------------------------------------
// Tab events, badge, lifecycle
// ---------------------------------------------------------------------------

chrome.tabs.onCreated.addListener(() => scheduleState())
chrome.tabs.onActivated.addListener(() => scheduleState())
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  scheduleState()
  if (info.status === "complete") {
    const grant = grants.find((entry) => entry.tabId === tabId)
    if (grant) {
      void (async () => {
        try {
          await ensureContent(tabId)
          await chrome.tabs.sendMessage(tabId, {
            type: "umba:grant",
            sessionId: grant.sessionId,
            mode: grant.mode,
            indicator: connection.policy?.indicator !== false && settings.indicator,
          })
        } catch {
          // Navigation left a non-automatable page; commands will report it.
        }
        await attachDiagnostics(tabId)
      })()
    }
    if (connection.state === "connected" && tab.status === "complete") scheduleState()
  }
})

chrome.tabs.onRemoved.addListener((tabId) => {
  agentTabs.delete(tabId)
  handoffs.delete(tabId)
  void persistHandoffs()
  void detachDiagnostics(tabId)
  if (grants.some((grant) => grant.tabId === tabId)) {
    grants = grants.filter((grant) => grant.tabId !== tabId)
    void setGrants(grants)
    void updateBadge()
  }
  if (pendingSelection?.pickerTabId === tabId) {
    rejectSelection(new CommandError("CANCELLED", "The user closed the tab picker."))
  }
  scheduleState()
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.settings) return
  void ensureInit().then(async () => {
    const next = await getSettings()
    if (next.token === settings.token && next.bridgeUrl === settings.bridgeUrl) {
      settings = next
      return
    }
    settings = next
    disconnect()
    reconnectDelay = 1000
    connect()
  })
})

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "umba-keepalive") {
    if (connection.state !== "connected") connect()
    else void sendState()
  }
})

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void chrome.runtime.openOptionsPage()
})
chrome.runtime.onStartup.addListener(() => {
  void ensureInit().then(() => connect())
})

async function updateBadge(): Promise<void> {
  if (!settings.token) {
    await chrome.action.setBadgeText({ text: "SET" }).catch(() => undefined)
    await chrome.action.setBadgeBackgroundColor({ color: "#B49A63" }).catch(() => undefined)
    return
  }
  if (pendingSelection) {
    await chrome.action.setBadgeText({ text: "LEND" }).catch(() => undefined)
    await chrome.action.setBadgeBackgroundColor({ color: "#B49A63" }).catch(() => undefined)
    return
  }
  if (handoffs.size > 0) {
    await chrome.action.setBadgeText({ text: "USER" }).catch(() => undefined)
    await chrome.action.setBadgeBackgroundColor({ color: "#B45353" }).catch(() => undefined)
    return
  }
  if (connection.state !== "connected") {
    await chrome.action.setBadgeText({ text: "!" }).catch(() => undefined)
    await chrome.action.setBadgeBackgroundColor({ color: "#B45353" }).catch(() => undefined)
    return
  }
  await chrome.action.setBadgeText({ text: "" }).catch(() => undefined)
}

function serializeCommandError(error: unknown): { code: string; message: string; retryable: boolean; details?: unknown } {
  if (error instanceof CommandError) {
    return { code: error.code, message: error.message, retryable: error.retryable, ...(error.details === undefined ? {} : { details: error.details }) }
  }
  return { code: "INTERNAL", message: error instanceof Error ? error.message : String(error), retryable: false }
}

function assertAllowed(rawUrl: string): void {
  const allowedDomains = connection.policy?.allowedDomains ?? []
  const result = isUrlAllowed(rawUrl, allowedDomains)
  if (!result.ok) {
    throw new CommandError("POLICY_DENIED", result.reason ?? "That URL is not permitted by the bridge policy.", {
      details: { host: result.host, allowedDomains },
    })
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

void ensureInit()
