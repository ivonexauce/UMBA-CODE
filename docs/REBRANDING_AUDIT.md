# UMBA CODE — Rebranding and Repository Audit

**Audit date:** 14 December 2026
**Branch:** `umba-rebrand`
**Upstream:** `anomalyco/opencode`, branch `dev`, commit `e454d479`, engine version `2.5.1`
**Auditor:** UMBA CODE engineering

This audit precedes modification. It records what the upstream actually is, where its identity is embedded, which identifiers are safe to change, and which must be preserved for compatibility, security, and licensing.

---

## 1. Executive summary

UMBA CODE is built on a large, mature monorepo, not a small chat application:

- 34 workspace packages plus `services/` and `sdks/`.
- Roughly 4,600 TypeScript/TSX source files and 2,400 Rust source files in the inspected tree.
- A Rust/Rune native desktop application with its own GPU renderer, plugin runtime, browser engine, terminal, updater, installer, and 47 themes.
- A TypeScript coding engine (`core`, `server`, `protocol`, `cli`, `sdk`) with Effect, SQLite, MCP, provider integrations, sessions, permissions, and subagents.
- A SolidJS/Cloudflare documentation and marketing site under `services/site`.
- 29 GitHub Actions workflows covering builds, releases, desktop signing, site deployment, and bots.

There is **no existing Chrome extension**. `packages/plugin-browser` drives an in-app CEF browser inside the desktop application through an authenticated plugin RPC channel. It is excellent prior art for tool design and tab semantics, but it cannot control the user's everyday Chrome. A new MV3 extension, local bridge, and MCP server are required.

"OpenCode" appears roughly **39,900 times across 3,900 files**. A blind global replacement would break package names, APIs, config paths, provider identifiers, generated code, tests, and upstream attribution. Rebranding must therefore be layered:

1. **Product layer** — names, marks, colours, onboarding, menus, About, installer metadata.
2. **Compatibility layer** — preserve technical identifiers that users, configs, databases, protocols, and updates depend on.
3. **New surface layer** — the website, download centre, extension, bridge, gateway, and mobile clients, which are original UMBA products.

---

## 2. Verified upstream facts

| Item | Finding |
| --- | --- |
| Licence | MIT, `Copyright (c) 2025 opencode` |
| Package manager | Bun `1.4.4` (catalog-based workspace) |
| Runtime build | Turbo + Bun; TypeScript 6/7 beta toolchain |
| Desktop | Rust workspace at `packages/desktop`, Rune UI, custom CEF browser engine |
| Desktop platforms | Windows x64/ARM64, macOS arm64/x64, Linux x64/arm64 (per release docs) |
| Web desktop | `apps/web`, wasm32/WebGPU, shares the desktop library |
| Site | `services/site`, SolidStart on Cloudflare Workers |
| Server | `packages/server`, Effect HTTP API, SSE/WebSocket, local auth and pairing |
| SDKs | TypeScript (`packages/sdk`), Rust clients (`packages/cli-rs`), protocol codegen |
| Providers | OpenAI, Anthropic, Google, Mistral, local and OpenAI-compatible providers |
| MCP | First-class client/server support and plugin integration |
| Tests | Bun tests across engine packages; desktop workspace intentionally has no automated tests |
| CI | 29 workflows, including signed desktop releases and site deployment |
| Trademark risk | Upstream README/site branding and the names "OpenCode"/"opencode.ai" are widely referenced |
| Update infrastructure | Desktop and CLI default to `https://opencode.ai/update` and upstream signing identities |
| Existing browser automation | In-app CEF only (`packages/plugin-browser` + `packages/desktop` browser surface) |

## 3. Architecture map

```
CLI / TUI ─┐
SDK ───────┼──> @opencode/server (Effect HTTP + SSE)
Desktop ───┘         │
  │                  ├── @opencode/core (sessions, tools, agents, permissions)
  │                  ├── @opencode/protocol (schemas, OpenAPI)
  │                  ├── @opencode/ai (provider adapters)
  │                  └── plugin host (MCP, browser RPC)
  │
  └── Rune native shell
        ├── features/* (Rust feature crates)
        ├── crates/opencode-ui (design system)
        ├── crates/browser-pane + CEF sidecar
        └── plugins/* (Psychoscript JS plugins)
```

Trust boundaries that UMBA must preserve or strengthen:

- The coding engine binds locally by default and authenticates clients.
- Browser automation is mediated by an authenticated desktop attachment.
- Page content is untrusted data; the upstream browser skill states this explicitly.
- Remote access exists in the server (`remote-access.ts`, pairing, auth); it must not be exposed casually by the new gateway.
- The updater trusts platform signatures and pinned publishers; a rebrand must not inherit upstream signing identities.

## 4. Branding surface inventory

| Surface | Location | Risk | Phase 1 action |
| --- | --- | --- | --- |
| Window title, app menu, About | `packages/desktop/apps/desktop/src/workspace/lifecycle/launch/boot.rs`, `shell/menus/*` | High visibility | Use compile-time product identity and UMBA strings. |
| Splash wordmark | `shell/view/splash.rs` | High visibility | Keep upstream animation until an original UMBA animation is verified; overlay UMBA lockup, then replace. |
| Settings title | `shell/view/settings_window.rs` | High visibility | Replace hard-coded "OpenCode". |
| Connect screen logo | `workspace/servers/connect_screen/view.rs` | High visibility | Use UMBA mark and label. |
| Desktop theme | `apps/desktop/assets/theme.json`, `themes.json` | High visibility | Add a default "UMBA CODE" theme using the brand palette; keep all 47 upstream themes. |
| App icons | `apps/desktop/assets/icon*`, installer resources | Distribution identity | Replace with generated UMBA icons. |
| Installer metadata | `crates/win-install/src/product.rs`, `apps/installer/*` | Legal/distribution | Change display name and publisher; preserve install IDs and schemes for migration. |
| Update identity | `features/updater/src/config.rs`, CLI updater | Security | Point at UMBA infrastructure and disable until UMBA signing exists. Never accept upstream updates. |
| Upstream provider names | OpenCode Zen/Go model catalog entries | Third-party service | Treat as optional upstream integrations, not UMBA services. |
| CLI/TUI presentation | `packages/cli`, `packages/tui` | Medium | UMBA launch banner and help text; preserve command name `opencode` for compatibility until an alias is shipped. |
| Website/docs | `services/site`, `README*.md`, docs | High visibility | Replace with the UMBA site; keep upstream attribution. |
| Package names/imports | `@opencode/*` | Build-breaking if changed | Preserve. Rename only at a future major release with codemods and dual packages. |
| Config paths | `~/.config/opencode`, `opencode.json` | User data/migration | Preserve as technical identifiers; document. |
| URL scheme | `opencode://` | Deep links | Preserve; add `umba-code://` as an additional scheme. |
| API headers | `X-OpenCode-*` | Protocol compatibility | Preserve; add UMBA headers only for new endpoints. |
| Database files | `opencode.sqlite` | Data migration | Preserve. |
| Release artifact names | `OpenCode-*` | Updates | New UMBA names; old names only for migration cleanup. |
| Browser tools | `browser.*` MCP namespace | Agent compatibility | Reuse the semantics in the new bridge; do not pretend the CEF plugin is Chrome. |

## 5. Technical identifiers to preserve

Changing these would break installed users, configuration, protocol clients, or migrations:

- npm package names `@opencode/*` and binary names `opencode`, `opencode-cli`.
- Server API paths, event names, and `X-OpenCode-*` capability headers.
- `opencode.json` / `opencode.jsonc` configuration files and `~/.config/opencode`.
- SQLite schema and file names.
- Existing URL scheme and Windows install IDs until a deliberate migration ships.
- Upstream copyright headers and notices.

UMBA display branding is layered over these identifiers. The architecture decision is recorded in `docs/ARCHITECTURE.md` (ADR-001).

## 6. Upstream service dependencies (blocking findings)

The desktop and CLI currently default to upstream infrastructure:

- Desktop update feed: `https://opencode.ai/update` with upstream macOS Team ID and Windows publisher policy.
- CLI update checks and installer URL.
- Browser and office engine sidecar downloads from the upstream update service.
- Model/account integrations that may require upstream accounts.

**Decision:** UMBA builds must not accept upstream updates or hotlink upstream engine binaries. Until UMBA operates a signed update feed and hosts verified sidecars, self-update is disabled and the UI states that updates are managed by the organisation. This prevents a third party from shipping code into UMBA installations and avoids implying upstream support for UMBA builds.

## 7. Existing browser capability assessment

`@opencode/plugin-browser` is a strong foundation for semantics:

- Explicit `tabID` on every operation.
- Authoritative tab inventory published by the desktop.
- Permission checks per operation; page data is untrusted.
- Bounded file transfers; no replay after ambiguous failure.
- Separate ownership of server tools and desktop tab control.

It is **not** a Chrome extension:

- It controls an in-app CEF instance, not the user's Chrome profile.
- It cannot lend an existing user tab.
- It has no Chrome tab groups, extension UI, or Chrome Web Store distribution.
- Its transport is the server plugin RPC, not a local browser bridge.

The new UMBA extension will mirror the good semantics (explicit tab IDs, snapshots/refs, ownership, untrusted content, no replay) while implementing its own authenticated local bridge and MCP contract.

## 8. Security observations from the audit

| Observation | Impact | Mitigation |
| --- | --- | --- |
| Upstream update feed and signer identities in defaults | UMBA installs could accept updates not built by UMBA | Replace feed, disable until UMBA signing exists, test fail-closed |
| In-app browser plugin deliberately leaves per-URL permission to a later layer | Not sufficient for real-browser control | Bridge enforces site allowlists, tab grants, and sensitive-field blocks |
| Remote access and pairing exist in server | Misconfiguration could expose a workspace | Gateway is allowlisted, authenticated, and never exposes raw terminal/browser endpoints |
| Page content can contain prompt injection | Agent can be manipulated | Wrap outputs as untrusted, add security preamble, never auto-execute page instructions |
| Network diagnostics can capture secrets | Credential leakage | Redact sensitive headers/query keys at capture; never expose cookies |
| Extension permissions can be broad | Store review and user trust risk | Least privilege: `tabs`, `scripting`, `activeTab`, `storage`, `alarms`, `tabGroups`, `sidePanel`; optional `debugger` only if explicitly enabled |

## 9. Modification strategy

1. **No wholesale rename.** Product strings are changed at customer-facing boundaries; identifiers stay.
2. **Compile-time identity first.** Build env carries product name, bundle ID, URLs, and channel. This keeps the engine diff small and auditable.
3. **Data-driven theme.** Add a UMBA default theme without deleting upstream themes.
4. **Original assets.** New SVG mark, wordmark, app icons, extension icons, favicons, and social cards generated from source.
5. **New surfaces in new folders.** Extension, bridge, MCP, website, gateway, and mobile live outside `packages/desktop` guardrails and are independently tested.
6. **Track provenance.** Every upstream file changed for branding lists the change in this document and the commit history.

## 10. Phase 1 change set

Planned and tracked:

- [x] Central brand configuration (`branding/umba-code.json`) and `@umba/branding`.
- [x] Original mark, mono mark, lockup, favicon, OG source, and generated raster icons.
- [ ] Desktop display identity: name, publisher, window title, menus, settings, connect screen, About.
- [ ] UMBA default desktop theme and app icon integration.
- [ ] Updater defaults changed to UMBA and fail-closed.
- [ ] CLI/TUI launch identity.
- [ ] Installer and packaging metadata.
- [ ] Documentation and legal bundle.

## 11. Known limitations and blockers

- No UMBA Apple Developer account, notarisation certificate, or Windows code-signing certificate is available in this environment. Installers cannot be published as stable.
- No Android SDK, full Xcode, or mobile signing identities are installed. Mobile builds cannot be produced here; source and build instructions are provided.
- No Chrome Web Store publisher account or extension ID exists yet. The extension is built for unpacked/developer installation and store submission once reviewed.
- No UMBA update feed, object storage, or CDN credentials exist. Release metadata ships with no artifacts rather than fake download links.
- The upstream desktop build is large; verification in this environment is limited to code-level checks unless a full Rust build succeeds.
- Upstream deliberately forbids tests inside `packages/desktop`. New UMBA packages keep their own tests; desktop changes are verified by build plus targeted checks.

## 12. Verification of this audit

Commands used (reproducible on a fresh clone):

```sh
git ls-remote https://github.com/anomalyco/opencode
git log -1 --format='%H %ad %s' --date=iso
ls packages services .github/workflows
rg -o "OpenCode" --glob '!node_modules' | wc -l
rg -l "opencode\.ai" --glob '!node_modules' | wc -l
find packages/desktop -name '*.rs' | wc -l
```

All findings above were read from the checked-out source, not assumed from documentation.
