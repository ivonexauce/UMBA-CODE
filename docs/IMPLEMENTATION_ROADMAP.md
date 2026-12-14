# UMBA CODE — Implementation Roadmap

**Document status:** Live plan. A phase is complete only when its exit criteria are met and verified.
**Last updated:** 14 December 2026

Legend: ✅ implemented and verified · 🟡 implemented, partially verified · ⬜ planned · ⛔ blocked by external dependency

---

## Phase 0 — Repository audit and architecture ✅

- Upstream cloned, licence and commit verified.
- Architecture mapped, branding surfaces inventoried, technical identifiers classified.
- Feature branch `umba-rebrand` created.
- Documents: `REBRANDING_AUDIT.md`, `ARCHITECTURE.md`, `LICENSING.md`, `IMPLEMENTATION_ROADMAP.md`, `NOTICE`.

**Exit criteria:** no code modified before audit; licence obligations recorded; blockers known. Met.

## Phase 1 — UMBA identity and design system 🟡

Delivered:

- Central brand source of truth: `branding/umba-code.json`.
- Typed package `@umba/branding`.
- Original arch mark, mono mark, lockup, favicon, OG source.
- Generated app/extension icons (PNG, ICO, ICNS) with a hash manifest and verification script.
- Design principles, palette, typography, spacing, and component guidance in `BRANDING_GUIDELINES.md`.
- Public site design system (Phase 11) consumes the same tokens.

Remaining:

- Desktop display identity and theme integration (window title, menus, settings, connect screen, About, splash).
- Installer resource replacement.
- CLI/TUI launch banner.
- Updater defaults and fail-closed behaviour.

**Exit criteria:** every customer-facing desktop surface shows UMBA CODE; upstream attribution remains; icons and installer metadata verified.

## Phase 2 — Desktop design system and application 🟡

Upstream desktop is preserved and buildable in principle. UMBA work:

- Brand tokens mapped to a default desktop theme (in progress).
- No removal of existing features.
- Verification limited by the size of the Rust toolchain and missing signing identities.

**Exit criteria:** desktop builds on macOS, Windows, Linux; branded smoke test passes; no regression in core workflows.

## Phase 3 — AI providers and coding engine validation 🟡

- Upstream provider architecture preserved.
- UMBA provider guidance documented, including DeepSeek, OpenAI, Anthropic, Gemini, OpenAI-compatible, and Ollama.
- No hardcoded credentials introduced.
- Provider connectivity tests require user keys; not fabricated.

**Exit criteria:** each provider can be configured and a session completes against a real key; rate limits and errors are surfaced.

## Phase 4 — Specialised agents 🟡

- Nine agent identities and tool policies defined in `branding/umba-code.json` and documented in `AGENT_ARCHITECTURE.md`.
- Engine-level agent materialisation and permission wiring remain to be integrated with the desktop/gateway configuration.

**Exit criteria:** agents load from configuration; browser permissions are denied by default except QA/Browser (interact) and Security/Research (read-only); policy tests pass.

## Phase 5 — Chrome extension and local browser bridge ✅

- MV3 extension with popup, side panel, service worker, content script, options, and tab lending.
- Local authenticated bridge daemon, JSON protocol, pairing token, origin pinning, session ownership, site allowlists, audit log, and CLI.
- Explicit tab selection, ownership states, agent tab groups, in-page control indicator, reclaim.
- Screenshots, console/error diagnostics, bounded network diagnostics with redaction.
- User handoff for auth/2FA/CAPTCHA/payment.
- Reconnection and fail-closed request handling.
- Automated tests for policy, protocol, redaction, and daemon integration.

**Exit criteria:** extension loads unpacked, pairs, lends a tab, reads a page, clicks/types after grant, screenshots, diagnostics, revokes, and survives reconnection. Verified in tests; manual browser walkthrough documented.

## Phase 6 — Browser MCP integration and security ✅

- `packages/browser-mcp` implements MCP over stdio with validated schemas.
- Tools cover status, profiles, tabs, reading, interaction, diagnostics, permissions, approval, revoke, and resume.
- Untrusted-content envelope and prompt-injection warnings in tool descriptions and results.
- Redaction of cookies/authorization/query secrets.
- Security documentation and tests.

**Exit criteria:** an MCP client lists tools and drives a fake extension end-to-end; malicious page text remains data; sensitive fields are blocked.

## Phase 7 — Secure remote workspace backend 🟡

- `services/gateway`: Bun HTTP service with users, sessions, RBAC, workspace registry, audit log, allowlisted engine proxy, SSE passthrough, health endpoint, rate limits.
- Web console API and static client.
- Deployment hardening and Postgres adapter planned for multi-instance.

**Exit criteria:** authenticated user sees only member workspaces; viewer cannot prompt; proxy rejects non-allowlisted paths; audit records actions; tests pass.

## Phase 8 — Web application 🟡

- Responsive web console served by the gateway: sign-in, workspace dashboard, sessions, prompt, live events, approvals, diff review, browser policy link.
- Uses the same brand tokens and accessible components.
- No direct terminal or engine credentials in the browser.

**Exit criteria:** end-to-end session against a real engine; mobile-responsive; CSRF and session tests pass.

## Phase 9 — Android application 🟡

- Expo/React Native source with secure store, biometrics, workspace dashboard, sessions, prompts, approvals, notifications, settings.
- No Android SDK in this environment; build and device verification pending.

**Exit criteria:** signed AAB/APK; device tests for auth, biometrics, rotation, network loss; Play listing.

## Phase 10 — iOS application 🟡

- Shared Expo client with Face ID/Touch ID, keychain, iPad layout.
- No full Xcode or signing identity in this environment; build and TestFlight pending.

**Exit criteria:** signed IPA; TestFlight; iPhone/iPad lifecycle tests; App Store review.

## Phase 11 — Website and download centre ✅

- Static, accessible, responsive site generated from typed content.
- Pages: home, features, agents, models, browser extension, download, enterprise, docs, changelog, security, privacy, about, contact, support.
- Download centre reads release metadata and shows no download button when an artifact is absent.
- Brand assets, favicons, OG image, sitemap, robots, and JSON-LD.
- Build and link verification tests.

**Exit criteria:** build succeeds; links/assets verify; no fabricated claims; no artifactless download buttons.

## Phase 12 — CI/CD and distribution 🟡

- UMBA workflows for brand verification, extension build, bridge/MCP tests, website build, gateway tests, and release metadata validation.
- Existing upstream desktop workflows retained; UMBA signing/release workflow requires secrets that are not present.
- Chrome Web Store, Apple, Android, and signing requirements documented.

**Exit criteria:** CI green on every push; signed release artifacts verified; store listings live.

## Phase 13 — Cross-platform testing and security audit 🟡

- Automated tests for new packages.
- Manual test plans for desktop, extension, web, mobile.
- Threat model and redaction tests.
- External penetration test and store reviews pending.

**Exit criteria:** test report signed off; no open critical/high findings; prompt-injection and permission tests pass.

## Phase 14 — Production release ⛔

Blocked by external accounts, signing certificates, hosted update infrastructure, and store approvals. Release metadata must not advertise downloads until artifacts exist.

**Exit criteria:** stable channel published with checksums, signatures, SBOM, licence bundle, rollback plan, and support runbook.

---

## Immediate next actions

1. Finish desktop identity changes and update fail-closed behaviour.
2. Run the extension + bridge + MCP end-to-end harness in a real Chrome profile.
3. Wire a real engine to the gateway and complete the web console session flow.
4. Provision signing identities and update infrastructure.
5. Build mobile binaries on machines with Xcode/Android SDK.
