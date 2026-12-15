# UMBA CODE — Implementation Roadmap

**Document status:** Live plan. A phase is complete only when its exit criteria are met and verified.
**Last updated:** 15 December 2026

Legend: ✅ implemented and locally verified (does not imply published, hosted, described in hosted CI, or production available) · 🟡 implemented, partially verified or externally blocked · ⬜ planned · ⛔ blocked by external dependency

**Availability at audit (15 December 2026):** repository private; hosted CI has zero observed workflow runs despite Actions being enabled; latest commit unsigned and `umba-rebrand` unprotected; no GitHub release, registry image, store listing, signed installer or hosted production deployment exists; `code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com` and `downloads.code.umbaconsulting.com` return NXDOMAIN. See `docs/PRODUCTION_READINESS_ASSESSMENT.md`.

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
- Lion mark in the UMBA palette (replaced the initial placeholder mark), mono mark, light mark variant, lockup, favicon, OG source, 8K masters and 45 generated assets verified with `branding/scripts/check.mjs`.
- Generated app/extension icons (PNG, ICO, ICNS) with a hash manifest and verification script; extension icons synced from the branding masters on 15 December 2026.
- Design principles, palette, typography and spacing tokens in `branding/umba-code.json`; the website uses the same tokens.
- Public site design system (Phase 11) consumes the same tokens.

Remaining:

- Desktop new-session wordmark and pin-board Easter egg still use upstream OpenCode glyphs (`docs/DESKTOP_BRANDING.md`).
- Signed installer resources and platform-specific installer metadata are blocked on signing identities.

**Exit criteria:** every customer-facing surface shows UMBA CODE; upstream attribution remains; icons and installer metadata verified. Partially met: identity and icon assets verified locally; residual desktop glyphs and signed installer metadata remain.

## Phase 2 — Desktop design system and application 🟡

- Desktop display identity and theme integration committed in source (window title, menus, settings, connect screen, About, splash/connect lockups, themes, icons); `docs/DESKTOP_BRANDING.md`.
- `cargo check -p opencode-desktop` passed (exit 0, 25 warnings); full `cargo build -p opencode-desktop` completed successfully on macOS arm64 on 14 December 2026 (debug binary built and runs; `--help` verified).
- Brand tokens mapped to a default desktop theme.
- No removal of existing features; upstream behaviour preserved.
- Updates disabled at compile time (`UPDATES_ENABLED = false`) until UMBA signing and feed infrastructure exist.
- **Availability:** source only. No signed or notarised installer, no hosted CI verification and no production release. Windows and Linux builds were not executed.

Remaining:

- New-session wordmark and pin-board Easter egg still use upstream OpenCode glyphs (`docs/DESKTOP_BRANDING.md`).
- Windows/Linux builds, visual smoke tests of all branded surfaces, installer signing, notarisation and Authenticode are blocked on tooling/certificates.

**Exit criteria:** desktop builds on macOS; branded smoke test passes; no regression in core workflows. Partially met: debug build and `--help` verified locally on macOS arm64; full visual branded smoke test, Windows/Linux and signed releases await tooling/signing infrastructure.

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
- `services/gateway/test/{crypto,store,server-auth,proxy,postgres}.test.ts` — 26 pass, 1 skip (Postgres conditional), typecheck clean locally. PostgreSQL adapter was also exercised against a disposable `postgres:17.6` container, not a production cluster.
- **Availability:** source only. No hosted gateway, TLS production ingress or multi-replica live-cluster test; no hosted CI run observed; public hostnames not deployed.
- `services/gateway/README.md` — configuration, API reference, deployment profiles.
- `deploy/docker/gateway.Dockerfile` — non-root (UID 10001), read-only root, healthcheck.
- `deploy/compose/compose.gateway.yaml` — gateway overlay for Local/Dev.
- `deploy/kubernetes/base/{gateway-deployment,gateway-service,gateway-serviceaccount,gateway-configmap,pvc-gateway-data}.yaml` — base gateway resources.
- `deploy/kubernetes/base/{postgres-statefulset,postgres-service}.yaml` — PostgreSQL enterprise backend.
- `deploy/kubernetes/overlays/{local,enterprise,production}/kustomization.yaml` — Local (SQLite, NodePort), Enterprise (PostgreSQL, 3 replicas), Production (PostgreSQL, 3 replicas, TLS ingress).
- `deploy/helm/umba-code/` — gateway sub-component (`gateway.enabled`), database kind selection, gateway secret/config/PVC/deployment/service/ingress templates.

**Exit criteria:** authenticated user sees only member workspaces; viewer cannot prompt; proxy rejects non-allowlisted paths; audit records actions; tests pass. Met locally — verified on real SQLite, disposable PostgreSQL, a real engine over local Compose, and a locally built Docker image. Hosted multi-replica deployment, TLS ingress and hosted CI remain unverified.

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

## Phase 11 — Website and download centre 🟡

Implemented and locally verified in source; **not deployed** (`code.umbaconsulting.com` returns NXDOMAIN on 15 December 2026).

- Static, dependency-free site in `apps/website` with eight pages: home, documentation, security, enterprise, releases, support, download centre and licensing/notices. Navigation, footer, sitemap and clean-route serving cover every page.
- Content states only verified facts: CLI build-from-source path, no published release, Chrome extension preview, no hosted services, and explicit source / local verification / hosted CI / production status.
- Download catalogue validated at build time: HTTPS or safe local paths, SHA-256, size, version, dates, unique ids/URLs; `available` without an artefact fails the build.
- The shipped catalogue publishes zero artefacts. Chrome is `preview` (Manifest V3, Chrome 116+); desktop, Windows, Linux, web, Android and iOS are `planned`.
- Brand lockup, favicons, OG image, sitemap, robots, strict CSP (`script-src 'self'`, no inline styles or scripts).
- 11 tests across 2 files (8 catalogue + 3 page/CSP/internal-link checks), build check, and a real-Chrome smoke test covering all eight pages plus web-console at desktop/mobile with 11 screenshots and zero browser errors (15 December 2026).
- **Availability:** static build exists locally at `apps/website/dist`; no public hosting, HTTPS deployment, DNS record or hosted CI run exists.

**Exit criteria:** build succeeds; assets render in Chrome; no fabricated claims; no artifactless download buttons. Met locally for the eight pages in source. Production deployment remains unverified and unauthorized.

## Phase 12 — CI/CD and distribution 🟡

- `umba-verify.yml`: workspace tests, extension tests/build, Compose config for dev/staging/prod, Helm lint/template, strict kubeconform for 35 rendered resources, production image build and Trivy scan.
- `umba-release.yml`: multi-arch GHCR build, manifest, cosign signing and GitHub release. It fails closed without the required repository secrets.
- `umba-deploy.yml`: manual dispatch with a typed `DEPLOY` confirmation, dry-run, rollout status and rollback.
- Existing upstream workflows retained. Gitleaks configuration added.
- Audit finding (15 December 2026): `bun.lock` was missing the `services/gateway` workspace entry, so `bun install --frozen-lockfile` failed. Fixed by syncing `bun.lock`; frozen install now passes locally.
- Not verified: hosted CI execution, registry pushes, cosign with real keys, signed CLI/desktop binaries, and store publication. Both the web image and gateway image built locally; **GitHub API reported zero workflow runs** although Actions is enabled and the three UMBA workflow files exist on the remote branch. No GitHub release or GHCR image is published.
- Repository governance: latest commit unsigned (`commit.gpgsign` unset), `umba-rebrand` unprotected, repository private.

**Exit criteria:** CI green on every push; signed release artifacts verified; store listings live. Not met. GitHub Actions has not executed the workflows, no releases exist, and store listings do not exist.

## Phase 13 — Cross-platform testing and security audit 🟡

- Automated tests for new packages executed locally on 15 December 2026 (branding, browser bridge, browser MCP, DevOps, gateway, extension, website, web-console, mobile shell).
- Local product audit and formal production readiness assessment completed: `docs/PRODUCTION_READINESS_ASSESSMENT.md` (NO-GO for public production launch; conditional controlled pilot).
- Threat model and redaction tests; external penetration test and store reviews pending.
- Hosted CI verification **not executed**; Windows/Linux CLI and desktop builds untested; model-backed agent/prompt-injection evaluation pending provider credentials; mobile native builds blocked on SDK/signing.

**Exit criteria:** test report signed off; no open critical/high findings; prompt-injection and permission tests pass. Partially met: local automated suites pass; external review, hosted CI and model-backed evaluations remain open.

## Phase 14 — Production release ⛔

Blocked by external accounts, signing certificates, hosted CI execution, hosted update infrastructure, store approvals, private repository status and unprotected/unsigned branch governance. Release metadata must not advertise downloads until artifacts exist.

**Exit criteria:** stable channel published with checksums, signatures, SBOM, licence bundle, rollback plan, and support runbook.

## Phase 15 — Deployment and DevOps control plane ✅

**Availability:** locally verified source, manifests and local images only. No production deployment, hosted CI execution or published container image exists; production ingress/TLS and multi-node failure injection are unexercised.

- Multi-stage container image build (`deploy/docker/Dockerfile`, `deploy/docker/gateway.Dockerfile`), fail-closed entrypoint requiring a password, authenticated health check, non-root runtime and persistent state under `/data`.
- Compose base plus dev/staging/production overlays and an optional Caddy TLS profile; all three overlays pass `docker compose config`.
- Kustomize base plus local/staging/production overlays; 35 rendered resources pass strict kubeconform validation.
- Helm chart passes `helm lint`; autoscaling is gated off unless an external database is configured, because SQLite is single-writer.
- `packages/devops`: RBAC-separated request/approve/apply lifecycle, immutable expiring requests, production phrase confirmation on a TTY, one apply lock, Docker/Compose/Kubernetes adapters, audit JSONL and an MCP surface with no approve/apply tools. 24 tests pass.
- Operator guide in `docs/DEPLOYMENT.md`.
- Locally verified on 14 December 2026 (developer machine, not hosted CI):
  - image built from the repository (`umba-code:dev`, 642 MB, `--single --skip-web-ui`, frozen lockfile);
  - fail-closed start exits 1 without a password; with one it becomes healthy, returns 401 unauthenticated and 200 authenticated on `/api/info` as version `2.5.1-umba.dev`, runs as UID 10001, and stops with the upstream-intentional exit code 143 on SIGTERM;
  - Compose dev overlay runs the image read-only, mounts the config and password secret, creates and lists a session;
  - kind cluster applies the local overlay: rollout completes, pod is ready with non-root, read-only root filesystem, all capabilities dropped and `RuntimeDefault` seccomp; the NodePort serves an authenticated session;
  - the backup CronJob produces a 1.2 MB snapshot that passes `PRAGMA integrity_check`; after deleting the session, scaling down and restoring the snapshot, the session reappears;
  - `kubectl rollout restart` and `kubectl rollout undo` both complete and the SQLite data survives both pods.
- Remaining: production ingress/TLS, hosted CI/deploy runs, multi-replica gateway against live PostgreSQL and failure injection are unexercised; single-replica SQLite remains a deliberate limit for the engine and local gateway profile.

**Exit criteria:** image runs and serves authenticated `/api/info`; Compose and a real cluster serve a session; backup and restore are exercised; rollout and rollback are recorded. Met locally in this environment; production deployment not performed.

---

## Immediate next actions

1. Trigger and verify hosted CI (`umba-verify.yml`) on the release candidate, then enable branch protection and commit signing. This requires repository administration authorization.
2. Decide repository visibility, public website deployment and registry publication with the owner; current assessment is NO-GO for public launch.
3. Provision signing/notarisation/Authenticode identities, update feed and Chrome Web Store developer account; sign and test CLI/desktop artefacts before any public download.
4. Run model-backed sessions and prompt-injection evaluations for the six agents with an approved provider key.
5. Exercise Linux/Windows CLI and desktop builds on native CI runners, multi-replica gateway/PostgreSQL/TLS in a real cluster, and an independent security review.
6. Operational caution: keep the audit host above ~20 GiB free and never prune the BCC UHR or BCC EProcurement resources.
