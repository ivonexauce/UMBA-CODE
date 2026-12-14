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

## Phase 2 — Desktop design system and application ✅

- Desktop display identity and theme integration committed (window title, menus, settings, connect screen, About, splash/connect lockups, themes, icons); `docs/DESKTOP_BRANDING.md`.
- `cargo check -p opencode-desktop` passed (exit 0, 25 warnings); full `cargo build -p opencode-desktop` completed successfully (debug binary built and runs; `--help` verified).
- Brand tokens mapped to a default desktop theme.
- No removal of existing features; upstream behaviour preserved.
- Verification: macOS arm64 debug build completes; binary executes and shows usage.
- Signing/notarisation/Authenticode remain blocked (no certificates or store infrastructure).

**Exit criteria:** desktop builds on macOS; branded smoke test passes; no regression in core workflows. Met for macOS debug build. Windows/Linux and signed releases await signing infrastructure.

## Phase 3 — AI providers and coding engine validation 🟡

- Upstream provider architecture preserved.
- UMBA provider guidance documented, including DeepSeek, OpenAI, Anthropic, Gemini, OpenAI-compatible, and Ollama.
- No hardcoded credentials introduced.
- Provider connectivity tests require user keys; not fabricated.

**Exit criteria:** each provider can be configured and a session completes against a real key; rate limits and errors are surfaced.

## Phase 4 — Specialised agents 🟡

- Six project agents defined in `.opencode/agent/`: architect, engineer, reviewer, security, operator and docs, plus the upstream translator.
- All six use `mode: all`, so they can be selected as primary agents or delegated as subagents.
- Explicit permission blocks: architect/reviewer/security/docs cannot edit code; operator cannot run `docker`, `kubectl` or `helm` directly and has no approve/apply tool; engineer can edit and run tests but cannot push.
- Loaded by a real server and verified through `/api/agent`: ids, modes and permission sets are present. See `docs/AGENTS.md`.
- Remaining: model-backed task evaluations, prompt-injection regression fixtures, and browser-specific roles.

**Exit criteria:** agents load from configuration; permissions are enforced by the engine; real tasks complete with an approved provider key. Loading and permission wiring are verified; task evaluations are not.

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

## Phase 7 — Secure remote workspace backend ✅

- `services/gateway` implements the multi-user workspace gateway: users, scrypt password hashes, HttpOnly session cookies with CSRF protection, bearer tokens for native clients, workspace registry with AES-256-GCM encrypted engine passwords, RBAC (`owner`/`admin`/`member`/`viewer`), workspace isolation, curated engine proxy with SSE passthrough, append-only audit log, SQLite (single-writer local) and PostgreSQL (enterprise) persistence.
- `services/gateway/src/server.ts` — HTTP routes and auth/RBAC enforcement.
- `services/gateway/src/proxy.ts` — curated engine proxy with credential isolation, size/time limits, SSE.
- `services/gateway/src/store.ts` — users, sessions, workspaces, memberships, audit persistence.
- `services/gateway/src/db/{types,sqlite,postgres,index}.ts` — `bun:sqlite` WAL and `Bun.SQL` PostgreSQL adapters.
- `services/gateway/src/config.ts` — env + secret-file config with validation.
- `services/gateway/src/cli.ts` — fail-closed entrypoint with graceful shutdown.
- `services/gateway/src/index.ts` — public exports.
- `services/gateway/test/{crypto,store,server-auth,proxy,postgres}.test.ts` — 26 pass, 1 skip (Postgres conditional), typecheck clean.
- `services/gateway/README.md` — configuration, API reference, deployment profiles.
- `deploy/docker/gateway.Dockerfile` — non-root (UID 10001), read-only root, healthcheck.
- `deploy/compose/compose.gateway.yaml` — gateway overlay for Local/Dev.
- `deploy/kubernetes/base/{gateway-deployment,gateway-service,gateway-serviceaccount,gateway-configmap,pvc-gateway-data}.yaml` — base gateway resources.
- `deploy/kubernetes/base/{postgres-statefulset,postgres-service}.yaml` — PostgreSQL enterprise backend.
- `deploy/kubernetes/overlays/{local,enterprise,production}/kustomization.yaml` — Local (SQLite, NodePort), Enterprise (PostgreSQL, 3 replicas), Production (PostgreSQL, 3 replicas, TLS ingress).
- `deploy/helm/umba-code/` — gateway sub-component (`gateway.enabled`), database kind selection, gateway secret/config/PVC/deployment/service/ingress templates.

**Exit criteria:** authenticated user sees only member workspaces; viewer cannot prompt; proxy rejects non-allowlisted paths; audit records actions; tests pass. Met — verified on real SQLite, live PostgreSQL, real engine over Compose, and Docker image built and smoke-tested.

## Phase 8 — Web application 🟡

- Static read-only console in `apps/web-console`: engine URL and password form, `/api/info`, session list, text transcript, disconnect and refresh.
- HTTPS is enforced for non-loopback engines; credentials in URLs are rejected; only text parts are rendered, never tool output or reasoning.
- PWA manifest and maskable icons; Capacitor wraps the same build.
- Verified in real headless Chrome against a real `opencode serve` instance: login, session list, session selection and empty transcript.
- Remaining: sending prompts, live events, approvals, diff review and browser-policy controls. Those need the gateway or authenticated write APIs.

**Exit criteria:** end-to-end read flow against a real engine works (met); prompt/approval flows and CSRF tests are not implemented.

## Phase 9 — Android application 🟡

- Capacitor shell configuration, launcher icon and splash, and a preflight validator around the web console build.
- `capacitor.config.json` pins the package id, HTTPS-only navigation, no mixed content and an explicit host allowlist.
- No generated `android/` project, no Android SDK and no emulator in this environment. Nothing is signed or store-ready.
- Remaining: generate the native project, add secure storage/biometrics, device tests and a Play listing.

**Exit criteria:** signed AAB/APK; device tests for auth, biometrics, rotation, network loss; Play listing. Blocked by tooling and credentials.

## Phase 10 — iOS application 🟡

- The same Capacitor shell configuration, with app-bound domains enabled and launcher assets generated from the UMBA mark.
- No full Xcode, generated `ios/` project or signing identity in this environment. Nothing is signed or TestFlight-ready.
- Remaining: generate the native project, keychain/biometric unlock, device tests and App Store review.

**Exit criteria:** signed IPA; TestFlight; iPhone/iPad lifecycle tests; App Store review. Blocked by tooling and credentials.

## Phase 11 — Website and download centre ✅

- Static, dependency-free site in `apps/website` with three pages: home, download centre and licensing/notices.
- Download catalogue validated at build time: HTTPS or safe local paths, SHA-256, size, version, dates, unique ids/URLs; `available` without an artefact fails the build.
- The shipped catalogue publishes zero artefacts. Desktop, mobile, web and store builds are honestly marked planned/preview.
- Brand lockup, favicons, OG image, sitemap, robots, strict CSP, and no inline styles or scripts.
- 8 catalogue tests, build check, and a real-Chrome smoke test with desktop/mobile screenshots and zero browser errors.

**Exit criteria:** build succeeds; assets render in Chrome; no fabricated claims; no artifactless download buttons. Met for the three shipped pages. Additional marketing pages remain optional work.

## Phase 12 — CI/CD and distribution 🟡

- `umba-verify.yml`: workspace tests, extension tests/build, Compose config for dev/staging/prod, Helm lint/template, strict kubeconform for 35 rendered resources, production image build and Trivy scan.
- `umba-release.yml`: multi-arch GHCR build, manifest, cosign signing and GitHub release. It fails closed without the required repository secrets.
- `umba-deploy.yml`: manual dispatch with a typed `DEPLOY` confirmation, dry-run, rollout status and rollback.
- Existing upstream workflows retained. Gitleaks configuration added.
- Not verified: hosted CI execution, registry pushes, cosign with real keys, and store publication. The local image build is still in progress.

**Exit criteria:** CI green on every push; signed release artifacts verified; store listings live. Not met.

## Phase 13 — Cross-platform testing and security audit 🟡

- Automated tests for new packages.
- Manual test plans for desktop, extension, web, mobile.
- Threat model and redaction tests.
- External penetration test and store reviews pending.

**Exit criteria:** test report signed off; no open critical/high findings; prompt-injection and permission tests pass.

## Phase 14 — Production release ⛔

Blocked by external accounts, signing certificates, hosted update infrastructure, and store approvals. Release metadata must not advertise downloads until artifacts exist.

**Exit criteria:** stable channel published with checksums, signatures, SBOM, licence bundle, rollback plan, and support runbook.

## Phase 15 — Deployment and DevOps control plane ✅

- Production multi-stage container image, fail-closed entrypoint requiring a password, authenticated health check, non-root runtime and persistent state under `/data`.
- Compose base plus dev/staging/production overlays and an optional Caddy TLS profile; all three overlays pass `docker compose config`.
- Kustomize base plus local/staging/production overlays; 35 rendered resources pass strict kubeconform validation.
- Helm chart passes `helm lint`; autoscaling is gated off unless an external database is configured, because SQLite is single-writer.
- `packages/devops`: RBAC-separated request/approve/apply lifecycle, immutable expiring requests, production phrase confirmation on a TTY, one apply lock, Docker/Compose/Kubernetes adapters, audit JSONL and an MCP surface with no approve/apply tools. 24 tests pass.
- Operator guide in `docs/DEPLOYMENT.md`.
- Verified on 14 December 2026:
  - image built from the repository (`umba-code:dev`, 642 MB, `--single --skip-web-ui`, frozen lockfile);
  - fail-closed start exits 1 without a password; with one it becomes healthy, returns 401 unauthenticated and 200 authenticated on `/api/info` as version `2.5.1-umba.dev`, runs as UID 10001, and stops with the upstream-intentional exit code 143 on SIGTERM;
  - Compose dev overlay runs the image read-only, mounts the config and password secret, creates and lists a session;
  - kind cluster applies the local overlay: rollout completes, pod is ready with non-root, read-only root filesystem, all capabilities dropped and `RuntimeDefault` seccomp; the NodePort serves an authenticated session;
  - the backup CronJob produces a 1.2 MB snapshot that passes `PRAGMA integrity_check`; after deleting the session, scaling down and restoring the snapshot, the session reappears;
  - `kubectl rollout restart` and `kubectl rollout undo` both complete and the SQLite data survives both pods.
- Remaining: production ingress/TLS and hosted CI runs are unexercised; single-replica SQLite remains a deliberate limit.

**Exit criteria:** image runs and serves authenticated `/api/info`; Compose and a real cluster serve a session; backup and restore are exercised; rollout and rollback are recorded. Met in this environment.

---

## Immediate next actions

1. Run the extension interactive UI flows and `cargo check -p opencode-desktop` when disk and time allow; do not run workspace-wide `cargo fmt`.
2. Keep the host above ~20 GiB free; Docker build cache caused the earlier disk exhaustion. Never prune the BCC UHR or BCC EPROCUREMENT resources.
3. Decide whether the hosted multi-user gateway is in scope; if yes, build Phase 7 before advertising `app.code.umbaconsulting.com`.
4. Run model-backed sessions for the six agents with an approved provider key and record the results.
5. Provision signing identities and update infrastructure, then build mobile binaries on machines with Xcode/Android SDK.
