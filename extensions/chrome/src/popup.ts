import {
  originPattern,
  type BackgroundRequest,
  type BackgroundResponse,
  type UiState,
} from "./shared"

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

let state: UiState | null = null
let activeTab: chrome.tabs.Tab | null = null
let poll: ReturnType<typeof setInterval> | null = null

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

async function refresh(): Promise<void> {
  try {
    const response = await send({ type: "umba:get-state" })
    if (!response.ok) {
      showBanner(response.error)
      return
    }
    if (response.state) {
      state = response.state
      render()
    }
  } catch (error) {
    showBanner(error instanceof Error ? error.message : "The extension background is not responding.")
  }
}

function render(): void {
  if (!state) return
  const { connection, settings, grants, pendingSelection, handoffs } = state
  $("version").textContent = `v${chrome.runtime.getManifest().version}`
  $("extension-id").textContent = state.extensionId.slice(0, 8)
  $("bridge-url").textContent = settings.bridgeUrl.replace("ws://", "")
  $("profile-name").textContent = settings.profileName
  $("session-count").textContent = String(connection.sessions?.length ?? 0)
  $("policy-count").textContent = connection.policy ? String(connection.policy.allowedDomains.length) : "—"
  $("bridge-version").textContent = connection.bridgeVersion ? `Bridge ${connection.bridgeVersion}` : ""
  $("setup").classList.toggle("hidden", Boolean(settings.token))
  $("lend").toggleAttribute("disabled", !settings.token || connection.state !== "connected")

  const dot = $("status-dot")
  dot.className = `dot ${connection.state}`
  $("status-text").textContent =
    connection.state === "connected" ? "Connected to local bridge" : connection.state === "connecting" ? "Connecting…" : "Disconnected"
  if (connection.lastError && connection.state !== "connected") showBanner(connection.lastError)
  else if (connection.state === "connected") showBanner(undefined)

  const sessions = connection.sessions ?? []
  const select = $<HTMLSelectElement>("session")
  const previous = select.value
  select.replaceChildren()
  if (sessions.length === 0) {
    const option = new Option("No agent session connected", "")
    option.disabled = true
    option.selected = true
    select.add(option)
    select.disabled = true
    $("lend").toggleAttribute("disabled", true)
  } else {
    select.disabled = false
    for (const session of sessions) {
      const option = new Option(`${session.clientName} · ${session.id.slice(0, 8)}`, session.id)
      select.add(option)
    }
    if (sessions.some((session) => session.id === previous)) select.value = previous
  }

  renderActiveTab()
  renderGrants(grants)
  renderHandoffs(handoffs)
  $("pending-card").classList.toggle("hidden", !pendingSelection)
  if (pendingSelection) {
    $("pending-reason").textContent = `${pendingSelection.reason} Requested access: ${pendingSelection.mode}.`
  }
  $("revoke-all").toggleAttribute("disabled", grants.length === 0)
}

function renderActiveTab(): void {
  const target = $("active-tab")
  if (!activeTab) {
    target.textContent = "No active tab."
    $("lend").toggleAttribute("disabled", true)
    return
  }
  const url = activeTab.url ?? ""
  if (!/^https?:/i.test(url)) {
    target.textContent = "This page cannot be lent. Open an http(s) page."
    $("lend").toggleAttribute("disabled", true)
    return
  }
  target.textContent = `${activeTab.title || "Untitled"} — ${new URL(url).hostname}`
  $("lend").toggleAttribute("disabled", !state || state.connection.state !== "connected")
}

function renderGrants(grants: UiState["grants"]): void {
  const list = $("grant-list")
  list.replaceChildren()
  if (grants.length === 0) {
    const item = document.createElement("li")
    item.className = "small muted"
    item.textContent = "No tabs lent."
    list.append(item)
    return
  }
  for (const grant of grants) {
    const item = document.createElement("li")
    const label = document.createElement("span")
    label.textContent = `Tab ${grant.tabId} · session ${grant.sessionId.slice(0, 8)}`
    const right = document.createElement("span")
    right.className = "row"
    const mode = document.createElement("span")
    mode.className = `badge ${grant.mode === "read" ? "read" : ""}`
    mode.textContent = grant.mode
    const revoke = document.createElement("button")
    revoke.className = "ghost"
    revoke.textContent = "Revoke"
    revoke.addEventListener("click", () => {
      void send({ type: "umba:revoke", tabId: grant.tabId, sessionId: grant.sessionId }).then((response) => {
        if (!response.ok) showBanner(response.error)
        else if (response.state) {
          state = response.state
          render()
        }
      })
    })
    right.append(mode, revoke)
    item.append(label, right)
    list.append(item)
  }
}

function renderHandoffs(handoffs: UiState["handoffs"]): void {
  $("handoff-card").classList.toggle("hidden", handoffs.length === 0)
  const list = $("handoff-list")
  list.replaceChildren()
  for (const handoff of handoffs) {
    const item = document.createElement("li")
    const label = document.createElement("span")
    label.textContent = `Tab ${handoff.tabId} · ${handoff.reason}`
    const done = document.createElement("button")
    done.className = "primary"
    done.textContent = "I'm done"
    done.addEventListener("click", () => {
      void send({ type: "umba:handoff-cleared", tabId: handoff.tabId }).then((response) => {
        if (response.ok && response.state) {
          state = response.state
          render()
        }
      })
    })
    item.append(label, done)
    list.append(item)
  }
}

$("lend").addEventListener("click", async () => {
  if (!state || !activeTab?.id) return
  const sessionId = $<HTMLSelectElement>("session").value
  if (!sessionId) {
    showBanner("Start an agent session first, then lend the tab.")
    return
  }
  const url = activeTab.url ?? ""
  const pattern = originPattern(url)
  if (!pattern) {
    showBanner("Only http and https tabs can be lent.")
    return
  }
  try {
    const granted = await chrome.permissions.request({ origins: [pattern] })
    if (!granted) {
      showBanner("Site access was not granted. Chrome must allow this origin before the agent can read it.")
      return
    }
    const mode = (document.querySelector('input[name="mode"]:checked') as HTMLInputElement | null)?.value === "read" ? "read" : "interact"
    const response = await send({ type: "umba:lend", tabId: activeTab.id, sessionId, mode })
    if (!response.ok) showBanner(response.error)
    else {
      showBanner("Tab lent. The in-page badge shows agent access.", "ok")
      if (response.state) {
        state = response.state
        render()
      }
    }
  } catch (error) {
    showBanner(error instanceof Error ? error.message : "Could not lend the tab.")
  }
})

$("picker").addEventListener("click", async () => {
  const sessionId = $<HTMLSelectElement>("session").value
  const response = await send({ type: "umba:open-picker", ...(sessionId ? { sessionId } : {}) })
  if (!response.ok) showBanner(response.error)
  else window.close()
})

$("cancel-picker").addEventListener("click", async () => {
  const response = await send({ type: "umba:close-picker", cancelled: true })
  if (response.ok && response.state) {
    state = response.state
    render()
  }
})

$("revoke-all").addEventListener("click", async () => {
  const sessionId = $<HTMLSelectElement>("session").value
  if (!sessionId) {
    showBanner("Choose a session before revoking all tabs.")
    return
  }
  const response = await send({ type: "umba:revoke", all: true, sessionId })
  if (!response.ok) showBanner(response.error)
  else if (response.state) {
    state = response.state
    render()
    showBanner("All tabs for that session were revoked.", "ok")
  }
})

$("reconnect").addEventListener("click", async () => {
  showBanner("Reconnecting…", "ok")
  const response = await send({ type: "umba:reconnect" })
  if (!response.ok) showBanner(response.error)
  else {
    await new Promise((resolve) => setTimeout(resolve, 400))
    await refresh()
  }
})

$("options").addEventListener("click", () => void chrome.runtime.openOptionsPage())
$("setup-open").addEventListener("click", () => void chrome.runtime.openOptionsPage())
$("footer-options").addEventListener("click", () => void chrome.runtime.openOptionsPage())

chrome.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
  activeTab = tabs[0] ?? null
  render()
})

void refresh()
poll = setInterval(() => void refresh(), 1500)
window.addEventListener("unload", () => {
  if (poll) clearInterval(poll)
})
