import type { ExtensionConnection } from "./connection"
import type { AgentSession } from "./connection"
import {
  ToolError,
  type GrantMode,
  type HandoffState,
  type Policy,
  type TabDescriptor,
  type TabOwnership,
  type TabView,
} from "./protocol"
import { hostFromUrl, isUrlAllowed, tabKey } from "./policy"

export type Grant = {
  sessionId: string
  profile: string
  tabId: number
  mode: GrantMode
  source: "lend" | "agent"
  createdAt: number
}

export class GrantStore {
  private grants = new Map<string, Grant>()

  constructor(private readonly policy: () => Policy) {}

  add(grant: Grant): Grant {
    const sessionCount = this.listForSession(grant.sessionId).length
    if (sessionCount >= this.policy().maxSessionTabs) {
      throw new ToolError(
        "POLICY_DENIED",
        `This session already has ${sessionCount} browser tabs, the configured maximum. Revoke a tab before adding another.`,
      )
    }
    const key = tabKey(grant.profile, grant.tabId)
    const existing = this.grants.get(key)
    if (existing && existing.sessionId !== grant.sessionId) {
      throw new ToolError("POLICY_DENIED", "That tab is already assigned to another agent session.")
    }
    this.grants.set(key, grant)
    return grant
  }

  get(profile: string, tabId: number): Grant | undefined {
    return this.grants.get(tabKey(profile, tabId))
  }

  findForSession(sessionId: string, tabId: number): Grant[] {
    return [...this.grants.values()].filter((grant) => grant.sessionId === sessionId && grant.tabId === tabId)
  }

  listForSession(sessionId: string): Grant[] {
    return [...this.grants.values()].filter((grant) => grant.sessionId === sessionId)
  }

  listForProfile(profile: string): Grant[] {
    return [...this.grants.values()].filter((grant) => grant.profile === profile)
  }

  remove(profile: string, tabId: number): Grant | undefined {
    const key = tabKey(profile, tabId)
    const grant = this.grants.get(key)
    this.grants.delete(key)
    return grant
  }

  revokeSession(sessionId: string): Grant[] {
    const removed = this.listForSession(sessionId)
    for (const grant of removed) this.grants.delete(tabKey(grant.profile, grant.tabId))
    return removed
  }

  reconcile(extensions: Map<string, ExtensionConnection>): Grant[] {
    const removed: Grant[] = []
    for (const [key, grant] of this.grants) {
      const extension = extensions.get(grant.profile)
      if (!extension || !extension.tabs.has(grant.tabId)) {
        this.grants.delete(key)
        removed.push(grant)
      }
    }
    return removed
  }
}

export class HandoffStore {
  private handoffs = new Map<string, HandoffState>()

  mark(profile: string, tabId: number, reason: HandoffState["reason"], message: string): HandoffState {
    const state: HandoffState = { profile, tabId, reason, message, since: Date.now() }
    this.handoffs.set(tabKey(profile, tabId), state)
    return state
  }

  clear(profile: string, tabId: number): HandoffState | undefined {
    const key = tabKey(profile, tabId)
    const state = this.handoffs.get(key)
    if (!state) return undefined
    const next = { ...state, clearedAt: Date.now() }
    this.handoffs.set(key, next)
    return next
  }

  get(profile: string, tabId: number): HandoffState | undefined {
    return this.handoffs.get(tabKey(profile, tabId))
  }

  pending(profile: string, tabId: number): HandoffState | undefined {
    const state = this.get(profile, tabId)
    return state && !state.clearedAt ? state : undefined
  }

  consumeCleared(profile: string, tabId: number): HandoffState | undefined {
    const key = tabKey(profile, tabId)
    const state = this.handoffs.get(key)
    if (!state?.clearedAt) return undefined
    this.handoffs.delete(key)
    return state
  }

  removeForProfile(profile: string): void {
    for (const [key, state] of this.handoffs) {
      if (state.profile === profile) this.handoffs.delete(key)
    }
  }
}

export function resolveProfile(
  session: AgentSession,
  requested: unknown,
  extensions: Map<string, ExtensionConnection>,
): ExtensionConnection {
  if (typeof requested === "string" && requested.length > 0) {
    const extension = extensions.get(requested)
    if (!extension) {
      throw new ToolError("PROFILE_NOT_FOUND", `No browser profile named ${requested} is connected.`, {
        details: { connected: [...extensions.keys()] },
      })
    }
    return extension
  }
  const profiles = [...extensions.values()]
  if (profiles.length === 0) {
    throw new ToolError("EXTENSION_DISCONNECTED", "No UMBA browser extension is connected to the bridge.", {
      retryable: true,
    })
  }
  if (session.selectedProfile) {
    const selected = extensions.get(session.selectedProfile)
    if (selected) return selected
  }
  if (profiles.length === 1) return profiles[0]
  throw new ToolError("PROFILE_REQUIRED", "Several browser profiles are connected. Choose one with browser_select_profile.", {
    details: { connected: profiles.map((profile) => profile.profileName) },
  })
}

export type ResolvedTab = {
  extension: ExtensionConnection
  descriptor: TabDescriptor
  grant: Grant | undefined
  view: TabView
}

export function resolveTab(
  session: AgentSession,
  args: Record<string, unknown>,
  extensions: Map<string, ExtensionConnection>,
  grants: GrantStore,
  handoffs: HandoffStore,
  requirement: "read" | "interact" | "owner",
  policy: Policy,
): ResolvedTab {
  const tabId = args.tabId
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) {
    throw new ToolError("INVALID_INPUT", "tabId must be a non-negative integer.")
  }
  const requestedProfile = typeof args.profile === "string" ? args.profile : undefined
  const candidates = grants.findForSession(session.id, tabId)
  let extension: ExtensionConnection

  if (requestedProfile) {
    extension = resolveProfile(session, requestedProfile, extensions)
  } else if (candidates.length === 1) {
    const connected = extensions.get(candidates[0].profile)
    if (!connected) {
      throw new ToolError("EXTENSION_DISCONNECTED", `The browser profile ${candidates[0].profile} is not connected.`, {
        retryable: true,
      })
    }
    extension = connected
  } else if (candidates.length > 1) {
    throw new ToolError("PROFILE_REQUIRED", "This tab ID exists in more than one connected profile. Provide profile.", {
      details: { profiles: candidates.map((grant) => grant.profile) },
    })
  } else {
    extension = resolveProfile(session, undefined, extensions)
  }

  const descriptor = extension.tabs.get(tabId)
  if (!descriptor) {
    throw new ToolError("TAB_NOT_FOUND", "That tab is not open in the selected browser profile. List tabs again.", {
      retryable: true,
    })
  }

  const grant = grants.get(extension.profileName, tabId)
  if (!grant || grant.sessionId !== session.id) {
    const state = extension.handoffs.get(tabId)
    throw new ToolError(
      "TAB_NOT_GRANTED",
      "This tab has not been lent to the current agent session. Ask the user to lend it with browser_request_tab_selection.",
      { details: { tabId, profile: extension.profileName, handoff: state?.reason } },
    )
  }

  if (requirement === "interact" && grant.mode !== "interact") {
    throw new ToolError("POLICY_DENIED", "This tab was lent read-only. The user must grant interaction access before the agent can act.", {
      details: { tabId, mode: grant.mode },
    })
  }

  if (requirement === "owner" && grant.source !== "agent") {
    throw new ToolError("TAB_NOT_OWNED", "That tab was lent by the user and cannot be closed by the agent. Revoke access instead.")
  }

  const allowed = isUrlAllowed(descriptor.url, policy.allowedDomains)
  if (!allowed.ok) {
    throw new ToolError("URL_BLOCKED", allowed.reason ?? "This tab is no longer on a bridge-allowed domain.", {
      details: { host: allowed.host, url: descriptor.url },
    })
  }

  const ownership: TabOwnership = grant.source === "agent" ? "agent" : "lent"
  return {
    extension,
    descriptor,
    grant,
    view: {
      ...descriptor,
      profile: extension.profileName,
      domain: hostFromUrl(descriptor.url),
      ownership,
      sessionId: grant.sessionId,
      grantMode: grant.mode,
      canRead: true,
      canInteract: grant.mode === "interact",
      handoff: handoffs.pending(extension.profileName, tabId),
    },
  }
}

export function toTabView(
  sessionId: string,
  extension: ExtensionConnection,
  descriptor: TabDescriptor,
  grant: Grant | undefined,
  handoff: HandoffState | undefined,
): TabView {
  const owned = grant?.sessionId === sessionId
  const ownership: TabOwnership = !grant ? "user" : grant.source === "agent" ? "agent" : "lent"
  return {
    ...descriptor,
    profile: extension.profileName,
    domain: hostFromUrl(descriptor.url),
    ownership,
    sessionId: grant?.sessionId,
    grantMode: grant?.mode,
    canRead: Boolean(owned),
    canInteract: Boolean(owned && grant?.mode === "interact"),
    handoff,
  }
}
