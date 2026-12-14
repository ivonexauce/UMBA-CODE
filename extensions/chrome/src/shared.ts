/** Shared types and storage helpers for the UMBA CODE Chrome extension. */

import type {
  GrantMode,
  Policy,
  ProfileView,
  SessionView,
  TabDescriptor,
  ToolName,
} from "../../../packages/browser-bridge/src/protocol"

export const DEFAULT_BRIDGE_URL = "ws://127.0.0.1:4517/extension"

export type Settings = {
  bridgeUrl: string
  token: string
  profileName: string
  indicator: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  bridgeUrl: DEFAULT_BRIDGE_URL,
  token: "",
  profileName: "Chrome",
  indicator: true,
}

export type Grant = {
  tabId: number
  sessionId: string
  mode: GrantMode
  grantedAt: number
}

export type PendingSelection = {
  requestId: string
  commandId: string
  sessionId: string
  reason: string
  mode: GrantMode
  windowId: number
  createdAt: number
  pickerTabId?: number
}

export type ConnectionInfo = {
  state: "disconnected" | "connecting" | "connected"
  bridgeVersion?: string
  instanceId?: string
  policy?: Policy
  profiles?: ProfileView[]
  sessions?: SessionView[]
  lastError?: string
  connectedAt?: number
}

export type UiState = {
  settings: Settings
  connection: ConnectionInfo
  grants: Grant[]
  pendingSelection: PendingSelection | null
  handoffs: Array<{ tabId: number; reason: string; message: string; since: number }>
  debuggerEnabled: boolean
  extensionId: string
  profileName: string
}

export type BackgroundRequest =
  | { type: "umba:get-state" }
  | { type: "umba:lend"; tabId: number; sessionId: string; mode: GrantMode }
  | { type: "umba:revoke"; tabId?: number; all?: boolean; sessionId?: string }
  | { type: "umba:reconnect" }
  | { type: "umba:open-picker"; sessionId?: string }
  | { type: "umba:pick"; requestId?: string; tabId: number; sessionId: string; mode: GrantMode }
  | { type: "umba:close-picker"; cancelled?: boolean }
  | { type: "umba:save-settings"; settings: Partial<Settings> }
  | { type: "umba:update-policy"; allowedDomains: string[] }
  | { type: "umba:attach-diagnostics" }
  | { type: "umba:detach-diagnostics" }
  | { type: "umba:handoff-cleared"; tabId?: number }

export type BackgroundResponse = { ok: true; state?: UiState; result?: unknown } | { ok: false; error: string }

export type ContentCommand = {
  type: "umba:command"
  id: string
  tool: ToolName
  args: Record<string, unknown>
}

export type ContentGrant = {
  type: "umba:grant"
  sessionId: string
  mode: GrantMode
  indicator: boolean
}

export type ContentRevoked = { type: "umba:revoked"; tabId?: number; all?: boolean }
export type ContentHandoffCleared = { type: "umba:handoff-cleared" }

export type ContentPing = { type: "umba:ping" }

export type BackgroundToContent = ContentCommand | ContentGrant | ContentRevoked | ContentHandoffCleared | ContentPing

export type ContentToBackground =
  | { type: "umba:ping" }
  | { type: "umba:handoff"; reason: string; message: string }
  | { type: "umba:handoff-cleared" }
  | { type: "umba:revoke"; all?: boolean; tabId?: number }

export type CommandOutcome = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string; retryable: boolean; details?: unknown } }

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get("settings")
  const value = stored.settings as Partial<Settings> | undefined
  return { ...DEFAULT_SETTINGS, ...(value ?? {}) }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch }
  await chrome.storage.local.set({ settings: next })
  return next
}

export async function getConnection(): Promise<ConnectionInfo> {
  const stored = await chrome.storage.session.get("connection")
  return (stored.connection as ConnectionInfo | undefined) ?? { state: "disconnected" }
}

export async function setConnection(connection: ConnectionInfo): Promise<void> {
  await chrome.storage.session.set({ connection })
}

export async function getGrants(): Promise<Grant[]> {
  const stored = await chrome.storage.session.get("grants")
  return (stored.grants as Grant[] | undefined) ?? []
}

export async function setGrants(grants: Grant[]): Promise<void> {
  await chrome.storage.session.set({ grants })
}

export async function getPendingSelection(): Promise<PendingSelection | null> {
  const stored = await chrome.storage.session.get("pendingSelection")
  return (stored.pendingSelection as PendingSelection | undefined) ?? null
}

export async function setPendingSelection(value: PendingSelection | null): Promise<void> {
  if (value) await chrome.storage.session.set({ pendingSelection: value })
  else await chrome.storage.session.remove("pendingSelection")
}

export function tabDescriptor(tab: chrome.tabs.Tab): TabDescriptor {
  return {
    tabId: tab.id ?? -1,
    windowId: tab.windowId,
    index: tab.index,
    title: tab.title ?? "",
    url: tab.url ?? tab.pendingUrl ?? "",
    active: tab.active,
    pinned: tab.pinned,
    incognito: tab.incognito,
    status: tab.status,
    groupId: tab.groupId,
  }
}

export function originPattern(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    return `${parsed.protocol}//${parsed.hostname}/*`
  } catch {
    return null
  }
}

export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  return JSON.stringify(error)
}

export function isExtensionPageSender(sender: { url?: string }, extensionBase: string): boolean {
  return sender.url?.startsWith(extensionBase) === true
}
