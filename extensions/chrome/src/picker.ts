import type { GrantMode } from "../../../packages/browser-bridge/src/protocol"
import { formatError, originPattern, type BackgroundRequest, type BackgroundResponse } from "./shared"

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const params = new URLSearchParams(location.search)
const requestId = params.get("requestId") ?? undefined
const sessionId = params.get("sessionId") ?? ""
const requestedMode: GrantMode = params.get("mode") === "read" ? "read" : "interact"
const reason = params.get("reason") ?? "An agent needs a tab to work in."

let tabs: chrome.tabs.Tab[] = []
let windows: chrome.windows.Window[] = []
let selectedTabId: number | null = null
let currentTabId: number | null = null
let busy = false
let filter = ""
let refreshTimer: ReturnType<typeof setInterval> | null = null

async function send(request: BackgroundRequest): Promise<BackgroundResponse> {
  return (await chrome.runtime.sendMessage(request)) as BackgroundResponse
}

function showBanner(message: string | undefined, kind: "error" | "ok" = "error"): void {
  const banner = $("banner")
  if (!message) {
    banner.classList.add("hidden")
    banner.textContent = ""
    return
  }
  banner.textContent = message
  banner.className = `notice ${kind}`
}

function selectedMode(): GrantMode {
  return (document.querySelector('input[name="mode"]:checked') as HTMLInputElement | null)?.value === "read" ? "read" : "interact"
}

function renderMode(): void {
  ;($("mode-badge") as HTMLElement).textContent = selectedMode()
  ;($("mode-badge") as HTMLElement).className = `badge ${selectedMode() === "read" ? "read" : ""}`
}

function setSelected(tabId: number): void {
  selectedTabId = tabId
  for (const row of document.querySelectorAll<HTMLElement>("[data-tab-id]")) {
    const active = Number(row.dataset.tabId) === tabId
    row.classList.toggle("selected", active)
    row.setAttribute("aria-selected", active ? "true" : "false")
  }
  const tab = tabs.find((entry) => entry.id === selectedTabId)
  $("selected-label").textContent = tab ? (tab.title || "Untitled") : "No tab selected"
  const button = $("lend") as HTMLButtonElement
  button.disabled = busy || !tab
}

async function loadTabs(): Promise<void> {
  try {
    const [nextTabs, nextWindows, current] = await Promise.all([
      chrome.tabs.query({}),
      chrome.windows.getAll({}),
      chrome.tabs.getCurrent(),
    ])
    tabs = nextTabs.filter((tab) => tab.id !== undefined && /^https?:/i.test(tab.url ?? tab.pendingUrl ?? ""))
    windows = nextWindows
    currentTabId = current?.id ?? null
    if (selectedTabId !== null && !tabs.some((tab) => tab.id === selectedTabId)) selectedTabId = null
    if (selectedTabId === null) {
      const active = tabs.find((tab) => tab.active && tab.id !== currentTabId)
      if (active?.id !== undefined) selectedTabId = active.id
    }
    renderTabs()
  } catch (error) {
    showBanner(formatError(error))
  }
}

function renderTabs(): void {
  const list = $("tablist")
  list.replaceChildren()
  const needle = filter.trim().toLowerCase()
  const visible = tabs.filter((tab) => {
    if (!needle) return true
    return `${tab.title ?? ""} ${tab.url ?? ""}`.toLowerCase().includes(needle)
  })
  if (visible.length === 0) {
    const empty = document.createElement("p")
    empty.className = "small muted"
    empty.textContent = tabs.length === 0 ? "No http or https tabs are open. Open a site in another tab first." : "No tab matches that filter."
    list.append(empty)
    setSelected(selectedTabId ?? -1)
    return
  }
  const byWindow = new Map<number, chrome.tabs.Tab[]>()
  for (const tab of visible) {
    const group = byWindow.get(tab.windowId) ?? []
    group.push(tab)
    byWindow.set(tab.windowId, group)
  }
  for (const [windowId, group] of byWindow) {
    const info = windows.find((entry) => entry.id === windowId)
    const label = document.createElement("div")
    label.className = "window-label"
    const parts = [`Window ${windowId}`]
    if (info?.focused) parts.push("current")
    if (info?.incognito) parts.push("incognito")
    label.textContent = parts.join(" · ")
    list.append(label)
    for (const tab of group) {
      if (tab.id === undefined) continue
      const row = document.createElement("div")
      row.className = "tab"
      row.dataset.tabId = String(tab.id)
      row.setAttribute("role", "option")
      row.setAttribute("tabindex", "0")
      row.setAttribute("aria-selected", tab.id === selectedTabId ? "true" : "false")
      if (tab.id === selectedTabId) row.classList.add("selected")

      const title = document.createElement("div")
      title.className = "title"
      const first = document.createElement("div")
      first.textContent = tab.title || "Untitled"
      const second = document.createElement("div")
      second.textContent = displayUrl(tab.url ?? tab.pendingUrl ?? "")
      title.append(first, second)
      row.append(title)

      if (tab.active) {
        const badge = document.createElement("span")
        badge.className = "badge"
        badge.textContent = "visible"
        row.append(badge)
      }
      if (tab.pinned) {
        const badge = document.createElement("span")
        badge.className = "badge read"
        badge.textContent = "pinned"
        row.append(badge)
      }
      row.addEventListener("click", () => setSelected(tab.id!))
      row.addEventListener("dblclick", () => {
        setSelected(tab.id!)
        void lend()
      })
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          setSelected(tab.id!)
          if (event.key === "Enter") void lend()
        }
      })
      list.append(row)
    }
  }
  setSelected(selectedTabId ?? -1)
}

function displayUrl(raw: string): string {
  try {
    const url = new URL(raw)
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}${url.search ? "?…" : ""}`
  } catch {
    return raw.slice(0, 160)
  }
}

async function lend(): Promise<void> {
  if (busy) return
  if (selectedTabId === null) {
    showBanner("Choose a tab first.")
    return
  }
  if (!sessionId) {
    showBanner("No agent session is selected. Open the extension popup, choose a session, then reopen the tab picker.")
    return
  }
  const tab = tabs.find((entry) => entry.id === selectedTabId)
  if (!tab) {
    showBanner("That tab is no longer open.")
    return
  }
  const url = tab.url ?? tab.pendingUrl ?? ""
  const pattern = originPattern(url)
  if (!pattern) {
    showBanner("Only http and https tabs can be lent.")
    return
  }
  busy = true
  ;($("lend") as HTMLButtonElement).disabled = true
  ;($("lend") as HTMLButtonElement).textContent = "Lending…"
  try {
    const allowed = await chrome.permissions.request({ origins: [pattern] })
    if (!allowed) {
      showBanner(`Chrome did not grant access to ${new URL(url).hostname}. You can grant it later in the extension options.`)
      return
    }
    const mode = selectedMode()
    const response = await send(
      requestId
        ? { type: "umba:pick", requestId, tabId: selectedTabId, sessionId, mode }
        : { type: "umba:lend", tabId: selectedTabId, sessionId, mode },
    )
    if (!response.ok) {
      showBanner(response.error)
      return
    }
    showBanner(`Tab lent. The in-page badge shows agent ${mode === "read" ? "read-only access" : "interaction access"}.`, "ok")
    setTimeout(() => void closeWindow(), 900)
  } catch (error) {
    showBanner(formatError(error))
  } finally {
    busy = false
    ;($("lend") as HTMLButtonElement).textContent = "Lend tab"
    ;($("lend") as HTMLButtonElement).disabled = selectedTabId === null
  }
}

async function closeWindow(): Promise<void> {
  if (currentTabId !== null) await chrome.tabs.remove(currentTabId).catch(() => undefined)
  window.close()
}

$("request-reason").textContent = reason
$("request-session").textContent = sessionId ? `Agent session ${sessionId.slice(0, 12)} · the request expires shortly.` : "No session selected."
$("subtitle").textContent = requestId ? "An agent asked for a tab" : "Lend a tab to an agent"
;(document.querySelector(`input[name="mode"][value="${requestedMode}"]`) as HTMLInputElement | null)?.click()
renderMode()
document.querySelectorAll('input[name="mode"]').forEach((input) => input.addEventListener("change", renderMode))

$("search").addEventListener("input", (event) => {
  filter = (event.target as HTMLInputElement).value
  renderTabs()
})

$("lend").addEventListener("click", () => void lend())
$("cancel").addEventListener("click", async () => {
  await send({ type: "umba:close-picker", cancelled: true })
  await closeWindow()
})

chrome.tabs.onCreated.addListener(() => void loadTabs())
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === currentTabId) return
  void loadTabs()
})
chrome.tabs.onUpdated.addListener((_tabId, info) => {
  if (info.title || info.url) void loadTabs()
})
chrome.windows.onFocusChanged.addListener(() => void loadTabs())

void loadTabs()
refreshTimer = setInterval(() => void loadTabs(), 5000)
window.addEventListener("unload", () => {
  if (refreshTimer) clearInterval(refreshTimer)
})
