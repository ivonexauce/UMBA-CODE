import { DEFAULT_BRIDGE_URL, formatError, type BackgroundRequest, type BackgroundResponse, type UiState } from "./shared"
import { PROTOCOL_VERSION } from "../../../packages/browser-bridge/src/protocol"
import { isValidDomainPattern, normalizeHost } from "../../../packages/browser-bridge/src/policy"

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

let state: UiState | null = null
let hydrated = false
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

function setText(id: string, value: string): void {
  $(id).textContent = value
}

async function refresh(): Promise<void> {
  try {
    const response = await send({ type: "umba:get-state" })
    if (!response.ok) {
      showBanner(response.error)
      return
    }
    if (!response.state) return
    state = response.state
    render()
  } catch (error) {
    showBanner(formatError(error))
  }
  await renderPermissions()
}

function render(): void {
  if (!state) return
  const { connection, settings, grants } = state

  $("status-dot").className = `dot ${connection.state}`
  setText(
    "status-text",
    connection.state === "connected" ? "Connected to the local bridge" : connection.state === "connecting" ? "Connecting…" : "Disconnected",
  )
  setText("connection-url", settings.bridgeUrl)
  setText("bridge-version", connection.bridgeVersion ?? "—")
  setText("session-count", String(connection.sessions?.length ?? 0))
  setText("grant-count", String(grants.length))
  const errorBox = $("connection-error")
  if (connection.lastError && connection.state !== "connected") {
    errorBox.textContent = connection.lastError
    errorBox.classList.remove("hidden")
  } else errorBox.classList.add("hidden")

  setText("extension-id", state.extensionId.slice(0, 8))
  setText("extension-id-about", state.extensionId)
  setText("extension-version", chrome.runtime.getManifest().version)
  setText("protocol-version", String(PROTOCOL_VERSION))

  const policy = connection.policy
  setText("allowed-domains", policy ? policy.allowedDomains.join(", ") : "—")
  setText("policy-indicator", policy ? (policy.indicator ? "On" : "Off") : "—")
  setText("policy-tabs", policy ? String(policy.maxSessionTabs) : "—")
  renderAllowlist(policy?.allowedDomains ?? [])

  setText("debugger-state", state.debuggerEnabled ? "Diagnostics permission enabled. Attached only to lent tabs." : "Diagnostics permission disabled. Console, network and full-page capture are unavailable.")
  ;($("enable-debugger") as HTMLButtonElement).disabled = state.debuggerEnabled
  ;($("disable-debugger") as HTMLButtonElement).disabled = !state.debuggerEnabled

  if (!hydrated) {
    hydrated = true
    ;($("bridge-url") as HTMLInputElement).value = settings.bridgeUrl
    ;($("token") as HTMLInputElement).value = settings.token
    ;($("profile-name") as HTMLInputElement).value = settings.profileName
    ;($("indicator") as HTMLInputElement).checked = settings.indicator
  }
}

function renderAllowlist(domains: string[]): void {
  const list = $("allowlist")
  list.replaceChildren()
  if (domains.length === 0) {
    const item = document.createElement("li")
    item.className = "small muted"
    item.textContent = "No domains allowed. Agents cannot automate any site until one is added."
    list.append(item)
    return
  }
  for (const domain of domains) {
    const item = document.createElement("li")
    const label = document.createElement("span")
    label.className = "mono"
    label.textContent = domain
    const remove = document.createElement("button")
    remove.className = "ghost"
    remove.textContent = "Remove"
    remove.addEventListener("click", () => void updateAllowlist(domains.filter((entry) => entry !== domain)))
    item.append(label, remove)
    list.append(item)
  }
}

async function updateAllowlist(domains: string[]): Promise<void> {
  try {
    const response = await send({ type: "umba:update-policy", allowedDomains: domains })
    if (!response.ok) {
      showBanner(response.error)
      return
    }
    showBanner("Bridge allowlist updated. The bridge is re-checking open tabs now.", "ok")
    setTimeout(() => void refresh(), 500)
  } catch (error) {
    showBanner(formatError(error))
  }
}

async function renderPermissions(): Promise<void> {
  const list = $("origin-list")
  let origins: string[] = []
  try {
    const all = await chrome.permissions.getAll()
    origins = (all.origins ?? []).filter((origin) => !origin.startsWith("chrome-extension://"))
  } catch (error) {
    list.replaceChildren()
    const item = document.createElement("li")
    item.className = "small muted"
    item.textContent = formatError(error)
    list.append(item)
    return
  }
  list.replaceChildren()
  if (origins.length === 0) {
    const item = document.createElement("li")
    item.className = "small muted"
    item.textContent = "No site access granted. Lending a tab asks for that site only."
    list.append(item)
    return
  }
  for (const origin of origins) {
    const item = document.createElement("li")
    const label = document.createElement("span")
    label.className = "mono"
    label.textContent = origin
    const remove = document.createElement("button")
    remove.className = "ghost"
    remove.textContent = "Remove"
    remove.addEventListener("click", () => void removeOrigin(origin))
    item.append(label, remove)
    list.append(item)
  }
}

function loopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "")
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
}

function validateBridgeUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error("The bridge URL is not valid.")
  }
  if (url.protocol !== "ws:") throw new Error("The bridge URL must start with ws://. Remote and TLS relays are not supported.")
  if (!loopbackHost(url.hostname)) throw new Error("The bridge must be on localhost, 127.0.0.1 or ::1. The extension refuses remote bridges.")
  return url
}

$("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault()
  const saveStatus = $("save-status")
  saveStatus.textContent = "Saving…"
  try {
    const url = validateBridgeUrl(($("bridge-url") as HTMLInputElement).value || DEFAULT_BRIDGE_URL)
    const token = ($("token") as HTMLInputElement).value.trim()
    if (token && token.length < 16) throw new Error("That token is too short. Paste the full token printed by umba-browser pair.")
    const response = await send({
      type: "umba:save-settings",
      settings: {
        bridgeUrl: url.toString(),
        token,
        profileName: ($("profile-name") as HTMLInputElement).value.trim() || "Chrome",
        indicator: ($("indicator") as HTMLInputElement).checked,
      },
    })
    if (!response.ok) throw new Error(response.error)
    if (response.state) {
      state = response.state
      render()
    }
    saveStatus.textContent = token ? "Saved. Connecting…" : "Saved. Pairing token removed."
    showBanner(token ? "Settings saved. The extension is connecting to the local bridge." : "Pairing token removed. The extension is disconnected.", "ok")
    setTimeout(() => void refresh(), 900)
  } catch (error) {
    saveStatus.textContent = ""
    showBanner(formatError(error))
  }
})

$("toggle-token").addEventListener("click", () => {
  const input = $("token") as HTMLInputElement
  const visible = input.type === "text"
  input.type = visible ? "password" : "text"
  $("toggle-token").textContent = visible ? "Show token" : "Hide token"
})

$("clear-token").addEventListener("click", () => {
  ;($("token") as HTMLInputElement).value = ""
  ;($("token") as HTMLInputElement).focus()
})

$("reconnect").addEventListener("click", async () => {
  showBanner("Reconnecting to the local bridge…", "ok")
  const response = await send({ type: "umba:reconnect" })
  if (!response.ok) showBanner(response.error)
  else {
    if (response.state) {
      state = response.state
      render()
    }
    setTimeout(() => void refresh(), 800)
  }
})

$("origin-form").addEventListener("submit", async (event) => {
  event.preventDefault()
  const raw = ($("origin-input") as HTMLInputElement).value.trim()
  if (!raw) return
  let pattern: string
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https sites can be granted.")
    if (url.hostname.includes("*")) throw new Error("Wildcard hosts are not supported. Grant a specific host.")
    pattern = `${url.protocol}//${url.hostname}/*`
  } catch (error) {
    showBanner(formatError(error))
    return
  }
  try {
    const granted = await chrome.permissions.request({ origins: [pattern] })
    if (!granted) {
      showBanner(`Chrome did not grant access to ${pattern}.`)
      return
    }
    ;($("origin-input") as HTMLInputElement).value = ""
    showBanner(`Site access granted for ${pattern}.`, "ok")
  } catch (error) {
    showBanner(formatError(error))
  }
  await renderPermissions()
})

async function removeOrigin(origin: string): Promise<void> {
  try {
    const removed = await chrome.permissions.remove({ origins: [origin] })
    if (!removed) {
      showBanner(`Chrome kept ${origin}. Remove it in chrome://extensions → this extension → Site access.`)
      return
    }
    showBanner(`Site access removed for ${origin}. Revoke any lent tab on that site from the popup.`, "ok")
  } catch (error) {
    showBanner(formatError(error))
  }
  await renderPermissions()
}

$("enable-debugger").addEventListener("click", async () => {
  try {
    const granted = await chrome.permissions.request({ permissions: ["debugger"] })
    if (!granted) {
      showBanner("The diagnostics permission was not granted.")
      return
    }
    const response = await send({ type: "umba:attach-diagnostics" })
    if (!response.ok) showBanner(response.error)
    else showBanner("Diagnostics enabled. Re-lend a tab if it was already open when the permission was granted.", "ok")
    await refresh()
  } catch (error) {
    showBanner(formatError(error))
  }
})

$("disable-debugger").addEventListener("click", async () => {
  try {
    await send({ type: "umba:detach-diagnostics" })
    await chrome.permissions.remove({ permissions: ["debugger"] })
    showBanner("Diagnostics disabled and detached.", "ok")
    await refresh()
  } catch (error) {
    showBanner(formatError(error))
  }
})

$("allowlist-form").addEventListener("submit", async (event) => {
  event.preventDefault()
  const input = $("allowlist-input") as HTMLInputElement
  const raw = input.value.trim().toLowerCase()
  if (!raw) return
  if (raw === "*") {
    showBanner("Allowing every domain defeats the allowlist. Add specific hosts or a *.example.com pattern.")
    return
  }
  if (!isValidDomainPattern(raw)) {
    showBanner("Enter a host such as example.com or a subdomain pattern such as *.example.com.")
    return
  }
  const domain = normalizeHost(raw)
  const domains = state?.connection.policy?.allowedDomains ?? []
  if (domains.includes(domain)) {
    showBanner(`${domain} is already on the bridge allowlist.`)
    return
  }
  if (domains.length >= 200) {
    showBanner("The bridge allowlist is full. Remove a domain first.")
    return
  }
  input.value = ""
  await updateAllowlist([...domains, domain])
})

chrome.permissions.onAdded.addListener(() => void renderPermissions())
chrome.permissions.onRemoved.addListener(() => void renderPermissions())

$("popup-hint").addEventListener("click", () => void chrome.action.openPopup().catch(() => showBanner("Pin the extension, then open it from the toolbar.")))
$("extension-id").addEventListener("click", () => void navigator.clipboard.writeText(state?.extensionId ?? "").then(() => showBanner("Extension ID copied.", "ok")))

void refresh()
refreshTimer = setInterval(() => void refresh(), 2500)
window.addEventListener("unload", () => {
  if (refreshTimer) clearInterval(refreshTimer)
})
