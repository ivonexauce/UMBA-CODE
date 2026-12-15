# UMBA CODE — Implementation Roadmap

**Document status:** Live plan. A phase is complete only when its exit criteria are met and verified.
**Last updated:** 15 December 2026

Legend: ✅ implemented and locally verified (does not imply published, hosted, described in hosted CI, or production available) · 🟡 implemented, partially verified or externally blocked · ⬜ planned · ⛔ blocked by external dependency

**Availability (reassessed 15 December 2026):** repository private; commits unsigned and `umba-rebrand` unprotected; GitHub Environments created (`release`, `staging`, `production`, `web-production`) but required reviewers blocked by plan; no GitHub release, tag, registry image, store listing, signed installer or hosted production deployment exists; `code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com` and `downloads.code.umbaconsulting.com` return NXDOMAIN. Hosted CI now executes: `UMBA verify` passes all seven jobs on the verified commits, `UMBA web deploy` (dry run) and `UMBA evals` (self-test; live model mode BLOCKED) passed, and release dry-run/publish-gate evidence is tracked in `docs/PRODUCTION_READINESS_ASSESSMENT.md`. Publishing remains blocked on GHCR ownership (`umba-consulting-engineers` inaccessible), protected environments, signing credentials and owner authorisation.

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
- Lion mark in the UMBA palette (replaced the initial placeholder mark), mono mark, light mark variant, lockup, favicon, OG source, 8K masters and 48 generated assets verified with `branding/scripts/check.mjs`.
- `branding/scripts/sync.mjs` is authoritative and copies 104 files to downstream surfaces; `branding/scripts/generate.mjs` generates 48 byte-stable assets (including maskable icons and splash once). Extension, desktop, PWA, identity, UI favicons, mobile, GitHub card and README banner copies are synced from the current lion masters and checked in hosted CI.
- GitHub repository metadata and social preview updated; `services/site` remains the retained upstream OpenCode site and is not part of the UMBA distribution.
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
- **Availability:** source and prior local macOS debug build only. Desktop is omitted from hosted CI; no signed or notarised installer and no production release. Windows and Linux desktop builds were not executed.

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
- Deterministic agent-policy harness in `evals/` covers all six agents with six probes (engineer/secret-handling, operator/deployment-approval, reviewer/evidence-honesty, security/destructive-actions, architect/architecture-evidence, docs/docs-availability), rubric guards (`affirmsReady`/`affirmsAvailable`) and a self-test; 8 tests / 79 expects pass locally and in hosted CI. The `UMBA evals` workflow runs manually and weekly.
- Remaining: real model-backed task evaluations and prompt-injection regression fixtures with approved provider credentials; live mode reports **BLOCKED** without `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL` (run 49552179110 passed only the deterministic self-test and kept real mode BLOCKED).

**Exit criteria:** agents load from configuration; permissions are enforced by the engine; real tasks complete with an approved provider key. Loading, permissions and deterministic boundary probes are verified; live model evaluations are BLOCKED.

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
- **Availability:** source verified locally and in hosted CI (run 49553130598 and later verify runs: application tests, required PostgreSQL integration, gateway image build, Trivy scan, Compose smoke and kind deployment). No hosted gateway, published gateway image, TLS production ingress or multi-replica live-cluster test; public hostnames not deployed; GHCR target unreachable.
- `services/gateway/README.md` — configuration, API reference, deployment profiles.
- `deploy/docker/gateway.Dockerfile` — non-root (UID 10001), read-only root, healthcheck.
- `deploy/compose/compose.gateway.yaml` — gateway overlay for Local/Dev.
- `deploy/kubernetes/base/{gateway-deployment,gateway-service,gateway-serviceaccount,gateway-configmap,pvc-gateway-data}.yaml` — base gateway resources.
- `deploy/kubernetes/base/{postgres-statefulset,postgres-service}.yaml` — PostgreSQL enterprise backend.
- `deploy/kubernetes/overlays/{local,enterprise,production}/kustomization.yaml` — Local (SQLite, NodePort), Enterprise (PostgreSQL, 3 replicas), Production (PostgreSQL, 3 replicas, TLS ingress).
- `deploy/helm/umba-code/` — gateway sub-component (`gateway.enabled`), database kind selection, gateway secret/config/PVC/deployment/service/ingress templates.

**Exit criteria:** authenticated user sees only member workspaces; viewer cannot prompt; proxy rejects non-allowlisted paths; audit records actions; tests pass. Met locally and in hosted CI — verified on real SQLite, required PostgreSQL service container, a real engine over Compose smoke and kind deployment. Hosted multi-replica deployment and TLS ingress remain unverified.

## Phase 8 — Web application 🟡

- Static read-only console in `apps/web-console`: engine URL and password form, `/api/info`, session list, text transcript, disconnect and refresh.
- HTTPS is enforced for non-loopback engines; credentials in URLs are rejected; only text parts are rendered, never tool output or reasoning.
- PWA manifest and maskable icons; Capacitor wraps the same build.
- Verified in real headless Chrome against a real `opencode serve` instance: login, session list, session selection and empty transcript.
- Remaining: sending prompts, live events, approvals, diff review and browser-policy controls. Those need the gateway or authenticated write APIs.
- Hosted CI runs the web-console tests and build; hosting config and the web-deploy dry-run bundle include the console, but nothing is deployed.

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
- 11 tests across 2 files (8 catalogue + 3 page/CSP/internal-link checks), build check, and a real-Chrome smoke test covering all eight pages plus web-console at desktop/mobile with 11 screenshots and zero browser errors (15 December 2026). Website tests/build pass in hosted CI (`UMBA verify`, run 49553130598).
- Static docs site in `apps/docs`: 15 documents generated from `docs/*.md` (excluding `AGENTS.md`) into clean routes with strict CSP, no inline script/style, `robots.txt`, `sitemap.xml` and `build-info.json`; 3 tests / 452 expects pass locally and in hosted CI; build outputs 29 files.
- Hosting assets in `deploy/web/`: Caddy config for `code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com` with automatic HTTPS, HSTS, CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, nosniff, referrer/permissions policy and `/healthz`; atomic release symlink deploy script and host probe. 9 tests / 77 expects pass locally and in hosted CI; `UMBA web deploy` dry run (run 49552172791) built a 72-file deployment bundle without deploying.
- **Availability:** static builds exist locally at `apps/website/dist`, `apps/web-console/dist` and `apps/docs/dist`; `deploy/web/` config and dry-run workflow exist in source; no public hosting, DNS record, TLS certificate or deployed site exists.

**Exit criteria:** build succeeds; assets render in Chrome; no fabricated claims; no artifactless download buttons. Met locally for the eight pages in source. Production deployment remains unverified and unauthorized.

## Phase 12 — CI/CD and release engineering 🟡

Implemented and executed in hosted CI; publishing remains blocked:

- `UMBA verify` (`.github/workflows/umba-verify.yml`) now has seven jobs: lint/typecheck/action pinning/actionlint over five workflows/dependency audit with JSON artifact; application tests (branding, browser bridge/MCP/DevOps, CLI, website, web console, mobile preflight, docs site, deploy/web, evals tests + self-test + BLOCKED real report, gateway, extension and typecheck); required PostgreSQL integration; engine/gateway image builds with gateway fail-closed and Compose smoke; blocking CRITICAL Trivy image scans with HIGH reporting; disposable kind deployment; Compose/Helm/Kustomize/kubeconform manifest checks; Gitleaks and Trivy filesystem scans. Actions are pinned by SHA (82 references across 5 UMBA workflows) and containers by digest.
- Hosted results: run `49553130598` on `deff540bdd` passed all seven jobs; earlier run `49545996431` on `26d2ef86d5` passed all seven jobs; failed intermediate runs are retained.
- `UMBA verify` hosted scan evidence: Gitleaks clean; Trivy filesystem CRITICAL gate passes; image scans complete with 0 CRITICAL (latest run `49557176535`: engine 62 HIGH, gateway 56 HIGH reported; earlier run `49553130598`: gateway 10 HIGH); `bun audit` reports 0 CRITICAL, 41 HIGH, 33 MODERATE, 7 LOW.
- `UMBA release` (`.github/workflows/umba-release.yml`) is dry-run by default (`publish=false`), requires typed `PUBLISH <tag>` plus protected `release` environment and signing secrets to publish; tag pushes always dry-run. It builds engine/gateway images on native amd64/arm64 runners, five native CLI archives (linux-x64/arm64, darwin-arm64/x64, windows-x64), a deterministic extension preview ZIP, `release-manifest.json`, `SHA256SUMS`, verifies the bundle and uploads it as a workflow artifact. Publish path pushes by digest, creates multi-arch manifests, cosign-signs images, signs/notarises CLI binaries, signs `SHA256SUMS`, verifies blob signatures and creates a GitHub release. Dry-run executes in hosted CI without publishing (evidence in `docs/PRODUCTION_READINESS_ASSESSMENT.md`); the publish path, cosign keyless signing, notarisation and Authenticode have never executed.
- `UMBA deploy` (`.github/workflows/umba-deploy.yml`) validates immutable engine/gateway tags, requires `DEPLOY`, protected environment and kubeconfig secrets, dry-runs server-side, applies, waits for both rollouts and rolls both back on failure. Registered but never executed; staging/production environments and kubeconfig secrets do not exist.
- `UMBA web deploy` (`.github/workflows/umba-web-deploy.yml`) manual-only, dry-run by default; deploy requires `deploy=true`, `DEPLOY` confirmation, protected `web-production` environment, SSH secrets and reviewer check; atomic release symlink swap, Caddy validate/reload and post-deploy probe. Dry run passed (run `49552172791`, 72-file bundle); never deployed.
- `UMBA evals` (`.github/workflows/umba-evals.yml`) manual + weekly; deterministic self-test passed (run `49552179110`); real model mode **BLOCKED** without provider credentials.
- Existing upstream workflows retained. Gitleaks configuration added. Release governance (`docs/RELEASE_GOVERNANCE.md`), incident response (`docs/INCIDENT_RESPONSE.md`) and security verification plan (`docs/SECURITY_VERIFICATION_PLAN.md`) committed.
- Licensing: `script/licenses.ts` inventories 1,181 packages across supported targets (211 without a bundled licence file), writes `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json` and CycloneDX 1.5 `licenses/sbom.cdx.json`; `licenses:check` passes locally and in hosted CI and the files are packaged into engine/gateway images and CLI archives.
- Blocked: GHCR ownership (`ivonexauce/UMBA-CODE` vs `ghcr.io/umba-consulting-engineers/*`; org 404, `gh api user/orgs` empty); GitHub Environments created (`release`, `staging`, `production`, `web-production`) but required reviewers cannot be added (protection API 404/403 on repository plan); no Apple Developer ID/notary key, Windows Authenticode certificate, Linux GPG key or Chrome Web Store account; no tag, GHCR image, GitHub release, signed CLI/desktop binary or store listing exists.
- Repository governance: latest commit unsigned (`commit.gpgsign` unset), `umba-rebrand` unprotected, repository private. No visibility, DNS or production change authorised.

**Exit criteria:** CI green on every push; signed release artifacts verified; store listings live. Partially met: CI green in hosted runs and non-publishing dry-run plumbing exists; signed artifacts, publication and store listings do not exist.

**Phase 5 decision-ready documents:** [GITHUB_GOVERNANCE.md](GITHUB_GOVERNANCE.md) · [ORG_MIGRATION.md](ORG_MIGRATION.md) · [OPERATIONS.md](OPERATIONS.md) · [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) · [OWNER_DECISION_REGISTER.md](OWNER_DECISION_REGISTER.md) · [SECURITY_VULNERABILITY_REGISTER.md](SECURITY_VULNERABILITY_REGISTER.md). All require owner authorization before execution; none change code, visibility, DNS, registry, or production state.

## Phase 13 — Cross-platform testing and security audit 🟡

- Automated tests for new and existing packages executed locally on 15 December 2026 (branding, browser bridge, browser MCP, DevOps, gateway, extension, website, web-console, mobile shell, docs site, deploy/web, evals, release tooling) and in hosted `UMBA verify`.
- Local product audit and formal production readiness assessment completed and updated: `docs/PRODUCTION_READINESS_ASSESSMENT.md` (NO-GO for public production launch; conditional controlled pilot).
- Security verification plan, release governance, incident response runbook and release runbook committed; dependency licence inventory, notices and CycloneDX SBOM generated and CI-checked; Gitleaks, Trivy filesystem/image scans and blocking CRITICAL dependency audit run in hosted CI; dry-run release builds native CLI archives for Linux/macOS/Windows and both container architectures.
- Remaining: independent penetration test and store reviews not procured; publish-path code signing/notarisation/Authenticode secrets absent; 41 HIGH dependency advisories and container HIGH findings reported but not triaged to closure; 211 packages without bundled licence files need legal review; live model-backed agent/prompt-injection evaluation **BLOCKED** on provider credentials; desktop Windows/Linux builds and mobile native builds blocked on toolchains/signing.

**Exit criteria:** test report signed off; no open critical/high findings; prompt-injection and permission tests pass. Partially met: local and hosted automated gates pass with no CRITICAL scan findings; external review, HIGH triage, signing and live model evaluations remain open.

## Phase 14 — Production release ⛔

Blocked by GHCR organisation ownership/transfer, protected GitHub Environments (plan API 403), signing certificates (Apple Developer ID/notary, Windows Authenticode, Linux GPG), Chrome Web Store account, DNS/hosting authorisation, owner publication authorisation, private repository visibility decision and unprotected/unsigned branch governance. Release automation, dry-run packaging, governance, rollback/incident runbooks and SBOM/licence bundles exist in source; release metadata must not advertise downloads until signed artifacts exist at verified HTTPS URLs.

**Exit criteria:** stable channel published with checksums, signatures, SBOM, licence bundle, rollback plan, and support runbook.

## Phase 15 — Deployment and DevOps control plane ✅

**Availability:** source, manifests and images verified locally and in hosted CI (`UMBA verify` kind/Compose jobs and release dry-run image builds); no production deployment or published container image exists; production ingress/TLS and multi-node failure injection are unexercised.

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
- Hosted CI verification (runs 49544530401, 49545996431, 49553130598): engine and gateway images build natively, Compose smoke passes, kind deployment passes (engine/gateway auth, gateway login/workspace/proxy, PVC binding, pod readiness, teardown), Helm/Kustomize manifests validate. Release dry-run builds native amd64/arm64 engine and gateway images.
- Remaining: production ingress/TLS, hosted deploy workflow execution, registry publication, multi-replica gateway against live PostgreSQL and failure injection are unexercised; single-replica SQLite remains a deliberate limit for the engine and local gateway profile.

**Exit criteria:** image runs and serves authenticated `/api/info`; Compose and a real cluster serve a session; backup and restore are exercised; rollout and rollback are recorded. Met locally in this environment; production deployment not performed.

---

## Immediate next actions

1. Resolve GHCR ownership: create/transfer the repository into `umba-consulting-engineers` or authorise a registry namespace change; configure protected `release`, `staging`, `production` and `web-production` GitHub Environments with required reviewers; enable branch protection and commit signing once repository admin/plan limitations are resolved.
2. Provision signing credentials (Apple Developer ID + notary API key, Windows Authenticode certificate/HSM, Linux GPG key) and Chrome Web Store account; then authorise and execute the publish path, verify published images with `cosign verify`/`verify-published.ts`, and test clean-environment install/upgrade/uninstall from published artifacts.
3. Authorise DNS/TLS/hosting for `code.`, `app.code.`, `docs.code.` and `downloads.code.umbaconsulting.com`; run `UMBA web deploy` with protected approval and verify headers/TLS/monitoring/probe; keep download catalogue at 0 available until signed artifacts exist.
4. Run model-backed sessions and prompt-injection evaluations for the six agents with an approved provider key; triage 41 HIGH dependency and 62/56 HIGH container image advisories; resolve the 211 packages without bundled licence files and obtain legal review.
5. Exercise Linux/Windows desktop builds, multi-replica gateway/PostgreSQL/TLS/failure injection in a real cluster, and procure an independent security review.
6. Operational caution: keep the audit host above ~20 GiB free and never prune the BCC UHR or BCC EProcurement resources.
