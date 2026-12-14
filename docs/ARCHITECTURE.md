# UMBA CODE — System Architecture

**Status:** Living document. It describes the target ecosystem and marks what is implemented in this repository.
**Owner:** UMBA Consulting Engineers

---

## 1. Design intent

UMBA CODE is one engineering system with several clients, not several unrelated applications.

- The **coding engine** remains the upstream OpenCode engine: sessions, models, tools, permissions, MCP, agents, terminal, Git, and workspace state.
- The **desktop application** is the primary full-power client (Rust/Rune).
- The **browser extension** connects the user's real Chrome to agents through a local, authenticated bridge.
- The **gateway** provides authorised remote access to workspaces for web and mobile clients; it never exposes the engine or a terminal directly to the public internet.
- The **website and download centre** are the public product surface and release record.
- **Branding, authentication, API clients, and agent definitions** are shared packages, not copies.

Guiding invariants:

1. The engine is preserved; UMBA owns the experience around it.
2. Every privileged capability is explicit, scoped, revocable, and audited.
3. Untrusted content (web pages, repository files, tool output) never becomes instructions.
4. No surface claims a capability it does not have.
5. Local-first remains fully functional without UMBA cloud services.

## 2. Component map

```mermaid
flowchart TB
  subgraph Clients
    D[Desktop<br/>Rust/Rune]
    W[Web console<br/>app.code.umbaconsulting.com]
    M[Mobile<br/>Android + iOS]
    C[Chrome extension<br/>MV3]
  end

  subgraph Local
    E[Coding engine<br/>opencode server + core]
    BR[Browser bridge<br/>127.0.0.1:4517]
    MCP[Browser MCP server<br/>stdio]
  end

  subgraph UMBA Cloud
    GW[Workspace gateway<br/>auth + RBAC + proxy]
    RM[Release metadata<br/>signed descriptors]
    SITE[Website + docs]
  end

  D --> E
  W --> GW
  M --> GW
  GW --> E
  D -. MCP .-> MCP
  MCP --> BR
  C <--> BR
  MCP --> E
  SITE --> RM
  W --> RM
```

Implemented today in this repository:

- `extensions/chrome` — MV3 extension.
- `packages/browser-bridge` — local bridge and protocol.
- `packages/browser-mcp` — stdio MCP server.
- `apps/website` — static public site and download centre.
- `services/gateway` — authenticated workspace gateway and web console API.
- `apps/mobile` — Expo client source (build toolchain required).
- Existing upstream engine, desktop, CLI, server, and site.

## 3. Repository layout

Upstream layout is retained. New UMBA surfaces are additive:

```
umba-code/
├── branding/                  # source of truth: tokens, SVG marks, icon generation
├── packages/
│   ├── branding/              # typed access to brand tokens for TS surfaces
│   ├── browser-bridge/        # protocol, daemon, CLI
│   ├── browser-mcp/           # MCP stdio server
│   └── ... upstream packages
├── extensions/chrome/         # MV3 extension (TypeScript)
├── apps/
│   ├── website/               # public site + download centre (static generator)
│   ├── web-console/           # web client assets (served by gateway or static host)
│   └── mobile/                # Expo Android/iOS client
├── services/
│   ├── gateway/               # remote workspace gateway
│   └── ... upstream services
├── docs/                      # product, architecture, security, operations
└── .github/workflows/         # upstream + UMBA pipelines
```

Upstream package names (`@opencode/*`), config files, protocol headers, and database files remain unchanged. See ADR-001.

## 4. Trust boundaries

| Boundary | Rule |
| --- | --- |
| Engine ↔ local client | Authenticated local service; engine binds loopback by default. |
| Agent ↔ browser bridge | Token-authenticated local WebSocket; extension origin pinned on first pair; all calls scoped to a session and tab. |
| Bridge ↔ extension | Loopback only; no LAN/public bind; strict message schema; bounded frames; timeouts. |
| Extension ↔ web page | Page content is untrusted; content scripts run in an isolated world; no cookie/password APIs. |
| Gateway ↔ engine | Server-to-server allowlist; gateway holds workspace credentials; clients never receive engine credentials. |
| Client ↔ gateway | Short-lived signed session cookie or bearer token; RBAC; CSRF protection; audit log. |
| Website ↔ releases | Download metadata is signed/verified; no button for a missing artifact. |

## 5. Browser architecture

Chosen model: **local-first authenticated bridge with an outbound extension connection**.

```
Agent (MCP tool call)
  → packages/browser-mcp (stdio)
  → WebSocket 127.0.0.1:4517/agent (token)
  → browser-bridge daemon (policy, ownership, audit)
  → WebSocket 127.0.0.1:4517/extension (token + pinned origin)
  → MV3 service worker
  → chrome.tabs / chrome.scripting / content script
  → authorised tab
```

Why not native messaging first:

- Native messaging manifests are platform-specific, require installation paths and registry keys, and still need a host binary.
- An authenticated loopback WebSocket works across Chrome, Edge, Brave, and Chromium with one code path, is easy to audit, and keeps the extension store package free of host-specific binaries.
- The bridge is still local-only and token-authenticated. A native-messaging transport can be added later behind the same protocol.

Why not connect the extension directly to the engine:

- The engine's plugin RPC is designed for a trusted desktop attachment, not a browser extension.
- A dedicated bridge centralises tab ownership, site policy, redaction, and audit.
- The bridge can serve multiple agent sessions while preserving per-session tab ownership.

Details: [`BROWSER_ARCHITECTURE.md`](BROWSER_ARCHITECTURE.md), [`BROWSER_SECURITY.md`](BROWSER_SECURITY.md), [`BROWSER_MCP_TOOLS.md`](BROWSER_MCP_TOOLS.md).

## 6. Remote workspace architecture

```
Web/Mobile client
  → HTTPS → gateway (auth, RBAC, rate limits, audit)
  → allowlisted engine API (HTTP + SSE), per workspace
  → workspace process (engine) → repository, agents, tools
```

The gateway:

- Owns user identity, workspace membership, and roles.
- Proxies a **curated allowlist** of engine endpoints (projects, sessions, messages, events, diffs, approvals).
- Never proxies arbitrary URLs, raw terminals, model credentials, or the browser bridge.
- Uses server-side workspace tokens; clients never see them.
- Streams events with SSE, with heartbeat and reconnect.
- Enforces request size/time limits and structured audit events.

Implemented endpoints are listed in [`WEB_APPLICATION.md`](WEB_APPLICATION.md).

## 7. Identity and access

- **Desktop/local:** engine-native auth; UMBA does not weaken it.
- **Gateway:** bootstrap admin token (local setup), then users, sessions, and workspace-scoped API tokens.
- **RBAC:** `owner`, `admin`, `member`, `viewer`; workspace membership is explicit.
- **Mobile:** OS keychain/Keystore for the session token; biometric unlock; no token in plain storage.
- **Extension:** pairing token in `chrome.storage.local`; never synced; revocable; optional per-profile naming.

## 8. AI providers and agents

Provider architecture is preserved. UMBA ships configuration and presets for DeepSeek, OpenAI, Anthropic, Gemini, OpenAI-compatible endpoints, and Ollama. Keys are stored by the engine's existing credential mechanism; UMBA surfaces never hardcode keys.

Agent definitions live in `packages/branding` (metadata) and are materialised as engine agent configuration by the desktop/gateway integration. Each agent has an explicit tool policy; only the QA and Browser agents receive browser interaction tools; security and research get read-only browser tools.

## 9. Data and state

| Data | Owner | Storage |
| --- | --- | --- |
| Sessions, messages, tool calls | Engine | Existing engine SQLite/config |
| Workspace membership, users, audit | Gateway | Gateway SQLite (or Postgres adapter later) |
| Browser grants, tab ownership, audit | Bridge | `~/.umba-code/browser/` JSONL + SQLite later |
| Release metadata | Website/CI | Signed JSON in repo and CDN |
| Brand tokens | Branding package | JSON source of truth |

No browser cookies, passwords, or session tokens are stored by the bridge. No customer repository content is stored by the gateway beyond proxied responses.

## 10. Architecture decisions

### ADR-001 — Preserve upstream technical identifiers

**Decision:** Keep `@opencode/*` package names, `opencode` binary/config paths, API headers, schema names, and database files.
**Reason:** Installed users, configs, SDK clients, and migrations depend on them. A display rebrand does not require a protocol rename.
**Consequence:** Product strings are layered at UI/build boundaries; a future rename needs codemods, aliases, and a migration release.

### ADR-002 — Fork, do not rewrite

**Decision:** Extend the upstream monorepo and preserve its engine.
**Reason:** The engine is mature and tested; a rewrite would lose capability and increase security risk.
**Consequence:** Upstream guardrails apply to upstream packages; UMBA surfaces live outside those constraints and carry their own tests.

### ADR-003 — Local browser bridge over public endpoints

**Decision:** Loopback WebSocket daemon, token pairing, pinned extension origin.
**Reason:** Works across Chromium browsers, no public attack surface, central policy.
**Consequence:** Requires a local process; the extension must show clear connection state and support reconnection.

### ADR-004 — Static, data-driven public site

**Decision:** Generate the UMBA site from typed content and release metadata; no CMS runtime.
**Reason:** Fast, accessible, auditable, deployable to any static host; no fake download links.
**Consequence:** Content changes require a build; releases update a JSON descriptor.

### ADR-005 — Curated gateway proxy

**Decision:** Proxy only allowlisted engine APIs; never expose the engine directly.
**Reason:** Prevents credential leakage, terminal exposure, and SSRF.
**Consequence:** New engine endpoints require an explicit gateway route and test.

### ADR-006 — Original identity, upstream attribution

**Decision:** Original UMBA marks and palette; explicit "built on OpenCode" attribution.
**Reason:** Trademark hygiene and honest provenance.
**Consequence:** Never use upstream logos in UMBA marketing; keep MIT notices.

## 11. Versioning

- Engine version tracks upstream (`2.5.1`).
- UMBA product version is `2.5.1-umba.N` for engine-aligned desktop builds.
- New services use semver independently.
- Release metadata records both engine and product versions, commit SHA, build time, channel, platform, architecture, size, SHA-256, and signature status.

## 12. Failure and offline behaviour

- Desktop remains local-first; losing UMBA cloud access does not stop coding.
- Gateway returns explicit 503/`workspace_offline` when an engine is unreachable.
- Browser bridge reconnects with backoff; outstanding calls fail closed and are never replayed automatically.
- Extension shows `Disconnected` and prevents automation when the bridge is absent.
- Website serves cached static pages; download checks use checksums.

## 13. Observability

- Engine: existing logs/telemetry controls; UMBA builds do not enable upstream telemetry by default.
- Gateway: structured JSON logs, request IDs, audit events, health endpoint, metrics-ready counters.
- Bridge: JSONL audit of grant/revoke/tool/session events with redaction; `umba-browser logs`.
- Extension: local debug log only; no page content sent to UMBA servers.

## 14. Deployment topology

| Surface | Target |
| --- | --- |
| Website/docs | Static host or Cloudflare Pages/Workers |
| Gateway | Container/VM behind TLS, private network to workspaces |
| Releases | Object storage + CDN with signed metadata |
| Desktop | Signed installers per platform |
| Extension | Chrome Web Store (+ verified Edge build later) |
| Mobile | Google Play / App Store / TestFlight |

Infrastructure credentials are not present in this repository. Deployment steps are documented in [`DEPLOYMENT.md`](DEPLOYMENT.md).
