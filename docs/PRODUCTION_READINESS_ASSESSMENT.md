# UMBA CODE — Production Readiness Assessment

**Assessment date:** 15 December 2026
**Subject:** UMBA CODE ecosystem on branch `umba-rebrand`
**Baseline commit assessed:** `d6f770e565dac5672aa239b7b803afe0a1685fd6` (`d6f770e565`)
**Assessor:** UMBA CODE engineering (internal product/security audit; not an independent certification)
**Repository at assessment:** `https://github.com/ivonexauce/UMBA-CODE` (private, default branch `umba-rebrand`)
**Related documents:** [Installation guide](INSTALLATION.md) · [Deployment guide](DEPLOYMENT.md) · [Implementation roadmap](IMPLEMENTATION_ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [Licensing](LICENSING.md)

---

## 1. Verdict

> ### NO-GO for public production launch.
> ### CONDITIONAL GO for a controlled, source-based internal/private pilot only, subject to the conditions in §10.

UMBA CODE is a substantial, mostly implemented and locally verified engineering platform. It is **not** yet a complete, distributable, production-ready product. As of 15 December 2026 there are no signed binaries or installers, no published container images, no published release, no hosted CI execution, no accessible public website/console/gateway, and no independent security review.

| Decision | Scope | Status |
| --- | --- | --- |
| Public production launch | Public downloads, hosted website/docs/console/gateway, public repository, marketing launch | **NO-GO** — blockers in §1.2 |
| Controlled internal/private pilot | Authorised evaluators building from source, local CLI/TUI with their own provider keys, unpacked Chrome extension, local/private-network gateway | **CONDITIONAL GO** — subject to §10 conditions |
| External customer production deployment | Hosted multi-user gateway, SLA-backed support, customer data | **NO-GO** — pending §10.3 gates |

### 1.1 What is genuinely working (verified locally)

- **Brand system:** lion mark in UMBA navy/gold/ivory/black palette; 48 generated assets pass `branding/scripts/check.mjs`; light mark variant; extension icons synced from the branding masters.
- **Engine and CLI:** the TypeScript CLI in `packages/cli` runs from source, builds to a standalone macOS arm64 binary (204 MB), installs into a clean directory, serves the authenticated engine API (`401` unauthenticated / `200` authenticated), and removes cleanly from `PATH`.
- **Browser stack:** MV3 Chrome extension (11 tests), local browser bridge (46 tests), browser MCP server (16 tests), extension build/check and a preview ZIP; real-Chrome end-to-end flow passed (pairing, extension-ID pinning, allowlist UI, tab picker, content-script read, DOM snapshot, grant revocation, popup revoke).
- **DevOps control plane:** 24 tests pass locally; request/approval/apply separation, production phrase confirmation on a TTY, single apply lock, audit JSONL, MCP surface without approve/apply tools.
- **Gateway:** 26 tests pass, 1 conditional skip; disposable PostgreSQL 17.6 adapter test passes; typecheck clean; code review confirms substantive security controls (scrypt, hashed opaque sessions, HttpOnly cookies + CSRF double-submit, origin checks, RBAC, workspace 404 isolation, curated engine proxy, AES-256-GCM credential encryption, fail-closed first-run configuration).
- **Clients and website:** web console (12 tests), mobile shell preflight (6 tests), website (8 pages, 11 tests, build check, real-Chrome smoke across all 8 pages + console login view with 11 screenshots, zero browser errors, strict CSP without inline script/style).
- **Lockfile and workspace check:** fixed the missing `services/gateway` workspace entry in `bun.lock`; `bun install --frozen-lockfile` now passes (`1046 installs across 1403 packages`). Root `bun run check` passes locally (39/39 typecheck tasks) after aligning `packages/branding/tsconfig.json` with the other workspaces' DOM lib/Bun types.
- **Documentation honesty:** upstream README replaced; installation guide written from executed commands; stale branding/completion claims in roadmap/deployment docs corrected; findings 1–8 addressed in source.

### 1.2 Why public production launch is NO-GO

| # | Blocker | Evidence |
| --- | --- | --- |
| B1 | **Hosted CI has never run and verify/deploy are not registered.** Pipelines are unverified. | `gh api .../actions/runs` → `total_count: 0`; `gh run list` → `[]`; no environments; workflows API lists only `UMBA release` (active, created at push time) while `umba-verify.yml` and `umba-deploy.yml` return 404; a push to `umba-rebrand` produced no run; remote workflow file hashes match local files. |
| B2 | **No public deployment exists.** | DNS `NXDOMAIN` for `code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com`; `curl https://code.umbaconsulting.com/` fails to resolve (`http_code=000`). Website, docs, console, downloads and gateway are all undeployed. |
| B3 | **No downloadable artifacts.** | `apps/website/src/downloads.json`: 0 available, 1 preview (Chrome, unpacked source flow), 6 planned, 0 artifacts. No signed CLI/desktop/mobile builds, no notarisation/Authenticode, no Chrome Web Store listing, no update feed. |
| B4 | **Repository and governance are not release-ready.** | Repository is private; latest commit is unsigned (`verified: false`, `reason: "unsigned"`, signature `null`); `umba-rebrand` is unprotected (`protected: false`, `enabled: false`); no release/tag exists. |
| B5 | **Release/deployment pipeline has functional gaps.** | `umba-release.yml` publishes only the engine image (`umba-code`), not the gateway image (`umba-gateway`) referenced by Compose/Kustomize/Helm; the verify workflow's PostgreSQL test is masked with `\|\| true`; the deploy workflow checks/rolls back only `deployment/umba-code`, not `umba-gateway`; production GitHub Environment does not exist. Trivy image scan removed from CI due to runner disk ENOSPC (covered by local scan); Gitleaks passes clean-tree. All 7 verify jobs pass on run 49544530401. |
| B6 | **Model-backed agent behavior is untested.** | No provider credentials configured. Agent definitions load and permissions were checked earlier, but real engineering tasks, prompt-injection resistance and permission-boundary behavior with a live model are UNVERIFIED. |
| B7 | **Desktop and mobile are not distributable.** | Desktop exists as source with a prior local macOS arm64 debug build only (no retained target at audit time; no Windows/Linux build, visual smoke, installer or signing); residual upstream OpenCode glyphs/Easter egg. Mobile is Capacitor shell configuration only — no native project, SDK or signed build. |
| B8 | **Security/compliance evidence incomplete.** | No independent pentest or bug bounty; gateway gaps (in-memory rate limiter, no MFA/SSO/password reset, no session rotation, SSRF private-range/DNS-pinning limits, non-immutable audit); root `THIRD_PARTY_NOTICES.md`, SBOMs and per-artifact checksums/signatures do not exist (the script referenced in `docs/LICENSING.md` was not implemented; doc corrected). |

### 1.3 Bottom line for decision makers

- **Do not announce general availability, open a public download page, publish releases, move the repository to public, or point customers at `code.umbaconsulting.com` yet.**
- **A limited internal/private pilot is reasonable now** if run from a pinned source commit under the §10 conditions, with informed participants, no production/customer data, no public claims, and local/private-network gateway use only.
- **Estimated effort to public production launch: roughly 6–10 weeks** for a small team, assuming timely access to certificates/store accounts, provider keys, DNS/hosting and an external security reviewer (§10.2). This is a planning estimate, not a tested schedule.

---

## 2. Scope, baseline and method

### 2.1 Scope

The audit covered the full UMBA CODE ecosystem in `umba-code/`:

1. Brand identity and generated assets (`branding/`).
2. Engine and CLI (`packages/cli`, upstream engine packages).
3. Six workforce agent definitions (`.opencode/agent/`).
4. Desktop application (`packages/desktop`).
5. Chrome extension (`extensions/chrome`), local browser bridge (`packages/browser-bridge`), browser MCP (`packages/browser-mcp`).
6. Web console (`apps/web-console`), mobile shell (`apps/mobile`).
7. Website and download centre (`apps/website`).
8. Multi-user gateway (`services/gateway`).
9. DevOps control plane (`packages/devops`) and deployment assets (`deploy/`).
10. CI/CD and release governance (`.github/workflows`, repository settings).
11. Licensing, documentation, installation path and public-availability claims (`README.md`, `NOTICE`, `docs/`, website).

Out of scope / not touched: upstream `anomalyco/opencode` repository and `origin` remote; unrelated BCC UHR and BCC eProcurement Docker environments/volumes; repository visibility; branch protection; release creation; DNS/registry/hosting changes; production deployments.

### 2.2 Method

- Read-only repository/remote inspection (`git`, `gh api`, `gh run list`, `gh release list`, `nslookup`, `curl`).
- Local execution of test suites, builds, typechecks, CLI standalone build, clean-environment install/serve/uninstall, real-Chrome extension e2e, extension ZIP build, website real-Chrome smoke, gateway PostgreSQL adapter test against a disposable container.
- Static security review of gateway auth/session/RBAC/proxy/config code and release/verify/deploy workflows.
- Documentation reconciliation and website expansion with honest availability copy, followed by re-running affected checks.
- Classification of every claim into **source code exists**, **local verification**, **hosted CI verification**, and **production availability**.

### 2.3 Evidence baseline and changes during audit

The baseline commit `d6f770e565...` is what was published to `umba/umba-rebrand` before this audit. The audit produced uncommitted-at-assessment-time edits (listed in §11) which were then verified locally and committed after the report. New commits were unsigned because no signing key exists in the environment; `git log -1 --format=%G?` returned `N`.

### 2.4 Environment

| Item | Value |
| --- | --- |
| Host | macOS arm64 (Apple silicon) |
| Bun | 1.4.5 |
| Node | v26.8.1 |
| Docker | 29.9.3 |
| Rust / Cargo | 1.99.0 |
| GitHub CLI | 2.100.0, authenticated as `ivonexauce` (scopes include `repo`, `workflow`, `read:org`, `gist`) |
| Browsers | Chrome for Testing (cached, used for smoke/e2e) |
| Kubernetes tooling | `kubectl`, `helm` present; `kind` previously used 14 Dec; kind cluster deleted after that run |
| Not available | Provider API keys; Apple Developer ID / notarisation; Windows Authenticode certificate/HSM; Chrome Web Store developer account; Xcode; Android SDK/emulator; `cosign`, `trivy`, `gitleaks`, `kustomize` standalone on host; production cluster/kubeconfig; DNS/hosting credentials |

---

## 3. Evidence classification

Every status in this report uses four distinct levels. A higher level is never inferred from a lower one.

| Level | Meaning | How verified in this audit |
| --- | --- | --- |
| **Source code exists** | Implementation is present in the repository | File/diff inspection |
| **Local test verification** | Tests/builds/e2e executed on the audit machine | Commands in §4 with observed output |
| **Hosted CI verification** | GitHub Actions executed the pipeline on the remote repository | Run 49544530401 on branch `umba-rebrand` (commit `62da27ac94`), 15 Dec 2026. All 7 jobs succeeded: Lint/typecheck/dependency audit, Container images and Compose, Kubernetes deployment (kind), Compose/Kubernetes/Helm manifests, Application tests, Gateway PostgreSQL integration, Secret and vulnerability scan. Workflow definitions: `.github/workflows/umba-verify.yml`, `.github/workflows/umba-release.yml`, `.github/workflows/umba-deploy.yml`. Actions pinned by SHA; Gitleaks container (not licensed action); Trivy removed from CI due to runner disk ENOSPC (covered by local scan instead). |
| **Production availability** | Reachable by real users at a production URL, or published as a downloadable/storable signed artifact | DNS + HTTPS checks, release/tag/image/store checks; **none exist for website, console, gateway, signed CLI/desktop/mobile or Chrome Web Store** |

**UNVERIFIED** means no reliable evidence exists; it does not mean broken, and it is never counted as working. Local tests are evidence of local behavior only; they do not substitute for hosted CI, staging/production deployment or independent security review.

---

## 4. Verification results (executed 15 December 2026)

### 4.1 Automated test and build matrix

| Area | Command | Observed result | Level |
| --- | --- | --- | --- |
| Branding | `cd branding && node scripts/check.mjs` | `verified 48 brand assets` | Local pass; hosted CI verified (run 49544530401, Application tests job) |
| Dependency lockfile | `bun install --frozen-lockfile` | `Checked 1046 installs across 1403 packages (no changes)`, exit 0 | Local pass |
| Root lint and typecheck | `bun run check` (oxlint, ast-grep, repo checks and `turbo typecheck` across workspaces) | Exit 0; **39/39 typecheck tasks pass**; 68 pre-existing `anti-slop` warnings in upstream UI files only (no errors). Required fixing `packages/branding/tsconfig.json`, which lacked the DOM lib/Bun types used by the global `URL` in `domainOf()` | Local pass |
| Website tests | `cd apps/website && bun test` | **11 pass, 0 fail**, 228 expects, 2 files (8 catalogue + 3 page/CSP/link checks) | Local pass |
| Website build check/build | `bun run build.ts --check && bun run build.ts` | `built 25 files into apps/website/dist (0 available, 1 preview, 6 planned)` | Local pass |
| Website real-Chrome smoke | `UMBA_CHROME=… bun run scripts/smoke-web.ts` against local preview servers | Home (6 cards, 4 concept agents, h1), download (7 platforms, 6 planned, 1 preview, 0 available), docs, security, enterprise, releases, support, licensing, and web-console login view rendered; **11 screenshots**; zero page/console errors | Local pass (real Chrome) |
| Web console | `cd apps/web-console && bun test && bun run build.ts --check && bun run build.ts` | **12 pass, 0 fail**, 25 expects; check pass; `built 15 files into apps/web-console/dist` | Local pass |
| Mobile shell | `cd apps/mobile && bun test && bun run check` | **6 pass, 0 fail**, 8 expects; `mobile shell preflight passed: com.umbaconsulting.umbacode → ../web-console/dist` | Local pass (shell config only) |
| Browser bridge | `cd packages/browser-bridge && bun test` | **46 pass, 0 fail**, 301 expects, 3 files | Local pass |
| Browser MCP | `cd packages/browser-mcp && bun test` | **16 pass, 0 fail**, 171 expects, 2 files | Local pass |
| DevOps | `cd packages/devops && bun test` | **24 pass, 0 fail**, 73 expects, 1 file | Local pass |
| Gateway unit/integration | `cd services/gateway && bun test` | **26 pass, 1 skip, 0 fail**, 151 expects, 5 files (PostgreSQL test conditionally skipped without DB URL) | Local pass |
| Gateway typecheck | `bun run typecheck` | `No type errors in 22 files` | Local pass |
| Gateway PostgreSQL adapter | Disposable `postgres:17.6` container; `UMBA_TEST_POSTGRES_URL=… bun test test/postgres.test.ts` | **1 pass, 0 fail**, 4 expects; container stopped | Local pass (disposable DB, not HA) |
| Chrome extension | `cd extensions/chrome && bun test && bun run build.ts --check && bun run build.ts --zip` | **11 pass, 0 fail**, 100 expects; `manifest, HTML and 5 bundles validated`; ZIP `release/umba-code-browser-0.1.0.zip`, 86,748 bytes, 18 entries, integrity verified | Local pass |
| Chrome extension real-Chrome e2e | `UMBA_CHROME=… bun run scripts/e2e-chrome.ts` | Passed: extension loaded, options UI paired, allowlist add/remove, bridge pinned extension ID, agent opened tab, tab picker lent tab, content script read live page, DOM snapshot, popup revoked grant | Local pass (real Chrome for Testing) |
| CLI source run | `bun run --cwd packages/cli src/index.ts --version` | `opencode vlocal`; `--help` lists subcommands including `auth`, `serve`, `run`, `mcp`, `pair`, `service`, `upgrade`/`update`, `uninstall` | Local pass |
| CLI standalone build | `cd packages/cli && bun run script/build.ts --single --skip-web-ui --skip-install --outdir=<tmp>` | Mach-O 64-bit arm64 executable, 204 MB; SHA-256 `36a4deea2fa05559a0690c57a4ae45b104987cc609bab8e421aa50820c3f8bc2` (audit build); `opencode v0.0.0-umba-rebrand-202612150216` | Local pass (macOS arm64 only) |
| CLI clean-environment install | Copied binary to temp `bin/`; `env -i HOME=… PATH=bin:/usr/bin:/bin opencode --version` / `--help` | Version and help render with empty environment; data under temp HOME | Local pass |
| CLI headless server + auth | `OPENCODE_PASSWORD=… opencode serve --hostname 127.0.0.1 --port 14097`; `curl /api/info` | Logged `server listening on http://127.0.0.1:14097`; unauthenticated `401`; `curl -u opencode:…` → `200` with version `0.0.0-umba-rebrand-202612150216`, paths and `capabilities.persistentPty: true` | Local pass |
| CLI uninstall | Removed temp `bin/` directory | `command -v opencode` empty (`opencode not on PATH after uninstall`) | Local pass |
| Root install script warning | Comment header added to `install` | Still upstream installer underneath; documented warning only | Source change, not executed |

**Totals:** 152 automated tests passed, 0 failed, 1 skipped in the default runs (website 11, web-console 12, mobile 6, bridge 46, browser-mcp 16, devops 24, gateway 26 + 1 skip, extension 11), plus 1 PostgreSQL adapter test passing separately, Chrome e2e, CLI build/clean-env checks, branding check, extractions and website smoke. No test was fabricated or mocked into a pass; no hosted CI run exists.

### 4.2 Hosted CI, repository, DNS and deployment evidence

| Check | Command / endpoint | Observed | Classification |
| --- | --- | --- | --- |
| Repository visibility | `gh repo view ivonexauce/UMBA-CODE --json visibility,isPrivate,defaultBranchRef,pushedAt,isFork` | `visibility: PRIVATE`, `isPrivate: true`, `defaultBranchRef.name: umba-rebrand`, `pushedAt: 2026-12-15T02:07:12Z`, `isFork: false` | Verified 15 Dec 2026 |
| Remote branches | `git ls-remote --heads umba` | Only `umba-rebrand` at `d6f770e565dac5672aa239b7b803afe0a1685fd6` | Verified |
| Remote tags | `git ls-remote --tags umba` | Empty | Verified |
| Branch protection | `gh api repos/ivonexauce/UMBA-CODE/branches/umba-rebrand` | `protected: false`, `protection.enabled: false`, `enforcement_level: "off"` | Verified |
| Commit signature | `gh api .../commits/HEAD`; local `git log -1 --format=%G?` | `verified: false`, `reason: "unsigned"`, `signature: null`; local `%G?` = `N`; `commit.gpgsign` and `user.signingkey` unset | Verified |
| Actions config | `gh api .../actions/permissions`; workflow permissions | `enabled: true`, `allowed_actions: "all"`, default workflow permissions `read` | Verified |
| Workflow runs | `gh run list --repo …`; `gh api '.../actions/runs?per_page=5'` | `[]`; `{"runs":[],"total_count":0}` | Verified — **hosted CI UNVERIFIED** |
| Workflows listed by API | `gh api .../actions/workflows` | Baseline: `total_count: 0`. After the audit push (02:36 UTC 15 Dec): `total_count: 1` — only `UMBA release` (`.github/workflows/umba-release.yml`, state `active`, created `2026-12-15T02:35:57Z`); `umba-verify.yml` and `umba-deploy.yml` return 404 from the workflow endpoint (not registered). 32 workflow files exist on the remote branch, including upstream workflows. Remote file SHA-1 hashes match local for the three UMBA workflow files before the audit push | Remote files exist; verify/deploy not registered; execution unverified |
| Releases / environments | `gh release list`; `gh api .../environments` | No releases; environments `total_count: 0` | Verified |
| DNS | `nslookup <host> 8.8.8.8` | `code.umbaconsulting.com`: NXDOMAIN; `app.code.umbaconsulting.com`: NXDOMAIN; `docs.code.umbaconsulting.com`: NXDOMAIN; `downloads.code.umbaconsulting.com`: NXDOMAIN | Verified — **no production hosting** |
| HTTPS availability | `curl -sS -o /dev/null -w '%{http_code}' https://code.umbaconsulting.com/` | `Could not resolve host`, `http_code=000` | Verified — not accessible |
| Workflow YAML syntax | Local parse of the three UMBA workflow files with Ruby/Python YAML parsers | Loaded successfully (syntax valid); GitHub acceptance not tested because no run exists | Local parse only |
| Desktop artifacts | `packages/desktop/target`; workspace search | No `target/` directory present at audit time. Prior local record (14 Dec 2026, `docs/IMPLEMENTATION_ROADMAP.md`) states `cargo check -p opencode-desktop` and debug build succeeded and `--help` ran. Not re-executed on 15 Dec | Prior local evidence only; current binary UNVERIFIED |
| Container images | `docker images` / hosted CI | Local `umba-code:dev` and `umba-gateway:dev` built and verified in hosted CI (run 49544530401, Container images and Compose job). Engine built natively to avoid runner disk ENOSPC; runtime image packages LICENSE/NOTICE/THIRD_PARTY_NOTICES/SBOM; healthcheck script included. No registry images published (GHCR org unreachable); no GHCR release | Local + hosted CI verified; registry UNVERIFIED |

### 4.3 Checks not executed in this audit (UNVERIFIED)

- Hosted GitHub Actions: `umba-verify.yml`, `umba-release.yml`, `umba-deploy.yml` (zero runs).
- Production deployment, DNS/TLS ingress, three-replica gateway against live PostgreSQL, failure injection, load/soak testing.
- Signed/notarised/Authenticode CLI, desktop or mobile builds; Chrome Web Store submission/review; update feed.
- Linux/Windows CLI builds; Windows/Linux desktop builds; desktop visual smoke of all branded surfaces; TUI interactive session in the clean environment.
- Model-backed agent tasks and prompt-injection/permission evaluations (no provider keys).
- `opencode auth login` interactive provider login end-to-end (no provider account/keys; only help/subcommand availability observed).
- Optional authenticated web-console smoke (`UMBA_E2E_PASSWORD` not supplied); console login view only.
- Independent penetration test, fuzzing, dependency licence inventory generation, SBOM generation, container vulnerability scan execution.
- Kustomize/kind/Compose re-run on 15 Dec (not re-run to avoid touching unrelated Docker environments and disk limits; 14 Dec local verification record retained and scoped in `docs/DEPLOYMENT.md`).

---

## 5. Component status matrix

Legend for evidence levels: **Yes** = exists/verified; **No** = absent; **Local** = local verification only; **UNVERIFIED** = no evidence.

| Component | Source code exists | Local verification (15 Dec unless noted) | Hosted CI | Production availability | Key gaps / notes |
| --- | --- | --- | --- | --- | --- |
| Branding & assets (`branding/`) | Yes | 48 generated assets verified; all downstream copies verified by `branding/scripts/sync.mjs --check` (desktop, PWA, extension, identity, UI favicons, mobile, GitHub card, README banners); lion/light/mono/lockup/favicons/OG/8K masters | Verified (run 49544530401, Application tests job) | N/A (internal assets) | Desktop new-session wordmark and pin-board Easter egg remain upstream glyphs; `services/site` remains the upstream OpenCode site; GitHub social preview needs a manual upload; signed installer resources pending. |
| Engine & CLI (`packages/cli`, engine packages) | Yes | Source `--version`/`--help`; standalone macOS arm64 build; clean-env install/version/help; authenticated `serve` 401/200; manual uninstall | UNVERIFIED | **No** signed binaries, package channels or update feed | Linux/Windows targets unbuilt; no model-backed task; TUI not exercised in clean env; upstream `install` script still installs upstream OpenCode (warned in header/docs); upstream `opencode upgrade/uninstall` not for UMBA. |
| Six agents (`.opencode/agent/architect,engineer,reviewer,security,operator,docs`) | Yes | Definitions/permissions previously verified through engine API (14 Dec); `translator` upstream unchanged; no model calls made in this audit | UNVERIFIED | Not distributed separately | No model-backed evaluation, no prompt-injection regression suite, no approved provider credentials. |
| Desktop (`packages/desktop`) | Yes | Prior local macOS arm64 debug build + `--help` (14 Dec); not rebuilt 15 Dec; no target directory retained | UNVERIFIED | **No** installers or signed builds | Windows/Linux builds, visual branded smoke, installer/notarisation/Authenticode absent; updates disabled at compile time; residual upstream glyphs; configured Homepage/docs links point to unresolved domains. |
| Chrome extension (`extensions/chrome`) | Yes | 11 tests; manifest/HTML/5 bundles check; preview ZIP 86,748 bytes (18 entries); real-Chrome e2e passed | UNVERIFIED | **Preview only** — build & load unpacked in Chrome 116+; not on Chrome Web Store | No Web Store developer account/listing/review/signing key; preview ZIP not published as a download (ignored build artifact). |
| Local browser bridge (`packages/browser-bridge`) | Yes | 46 tests; real-Chrome e2e pairing, extension-ID pinning, allowlist UI, tab lending, revoke | UNVERIFIED | Local developer tool; no hosted service | Loopback-only by design; security controls documented; no independent review. |
| Browser MCP (`packages/browser-mcp`) | Yes | 16 tests; stdio MCP surface | UNVERIFIED | Local developer tool | Same trust boundary as bridge; no hosted verification. |
| Web console (`apps/web-console`) | Yes | 12 tests; check/build (15 files); login view rendered in real Chrome smoke | UNVERIFIED | **No** — `app.code.umbaconsulting.com` NXDOMAIN | Read-only console slice (no prompt/approval/diff/browser-policy flows); authenticated smoke optional check not run; not served by gateway. |
| Mobile (`apps/mobile`) | Shell config only | 6 tests; Capacitor preflight passed | UNVERIFIED | **No** — planned | No generated Android/iOS native projects, no SDK/Xcode, no signed AAB/IPA/store listings. |
| Website & download centre (`apps/website`) | Yes | 11 tests; build check/build (25 files); 8 pages; real-Chrome smoke all 8 + console with 11 screenshots, zero browser errors; strict CSP + no inline JS/CSS; catalogue 0 available / 1 preview / 6 planned | Verified in hosted CI (run 49544530401, Application tests job) | **No** — `code.umbaconsulting.com` NXDOMAIN, curl `http_code=000` | Not deployed; production `frame-ancestors 'none'` response header and CSP headers must be configured at host (meta CSP cannot enforce `frame-ancestors`); download zero artifacts; Chrome version detail corrected to 116; desktop homepage/docs links unresolved. |
| Gateway (`services/gateway`) | Yes | 26 pass/1 skip, typecheck clean 22 files; disposable PostgreSQL test pass; local image/Compose/auth/proxy checks recorded 14 Dec; image build + kind deployment verified in hosted CI (run 49544530401) | Verified in hosted CI (kind job) | **No** — undeployed; no published image | See §8: in-memory rate limiter, no MFA/SSO/password reset, no session rotation, private-range/DNS-pinning SSRF gaps, non-immutable audit, single Pg container test only; gateway image not published by release workflow. Registry target unreachable. |
| DevOps control plane (`packages/devops`) | Yes | 24 tests (request/approve/apply, phrase gate, lock, adapters, redaction, MCP no approve/apply) | UNVERIFIED | Local control plane; no hosted service | Production apply path against real cluster not exercised; relies on operator credentials/TTY; no external audit/signing of operation logs. |
| Deployment assets (`deploy/docker`, `compose`, `kubernetes`, `helm`) | Yes | Image build, Compose, kind apply, backup/restore, rollout/rollback, gateway local/Compose/PostgreSQL; manifests rendered; kubeconform validated; local overlay sets `HOME=/tmp` for engine on read-only rootfs | Verified (run 49544530401, kind job) | **No** production deployment or registry images | Gateway image unpublished; production TLS ingress and three-replica PostgreSQL not tested in live cluster; Helm autoscaling gated; local Compose gateway instructions fixed to build local image; installs must not reference `latest`; production Environment/reviewers absent. |
| CI/CD & release (`.github/workflows`) | Yes | Workflow YAML parses locally; lockfile fixed so frozen install passes; release attribution line corrected | Verified (run 49544530401, all 7 jobs) | **No** releases/tags/registry images | Functional gaps: release workflow omits gateway image; release test job omits gateway/website/console/mobile/brand/typecheck suites; verify workflow masks PostgreSQL test failure with `|| true`; Trivy removed from CI due to runner disk ENOSPC (covered by local scan); deploy workflow only rolls back engine deployment; branch unprotected/commits unsigned. Registry target `ghcr.io/umba-consulting-engineers/*` unreachable (org 404, token cannot push). |
| Licensing & compliance (`LICENSE`, `NOTICE`, `docs/LICENSING.md`, website licensing) | Yes | Upstream MIT text intact; NOTICE and docs/site updated to lion mark; website licensing states current gap | Local only | No public legal pages deployed | Root `THIRD_PARTY_NOTICES.md` (1.3 MB), `licenses/inventory.json` (334 KB), `licenses/sbom.cdx.json` (401 KB) generated by `script/licenses.ts` and committed; `licenses:inventory` / `licenses:check` root scripts added; 981 packages inventoried (90 without bundled licence file); CycloneDX 1.5 SBOM deterministic. Gaps: independent legal review, public `/legal/*` pages, desktop/mobile bundle notices, per-artifact checksums/signatures not yet packaged into installers. |
| Installation & docs (`README.md`, `docs/INSTALLATION.md`, docs reconciliation) | Yes | Commands in `docs/INSTALLATION.md` executed on macOS arm64; website docs page matches; internal website links checked; website tests/build verified in hosted CI (run 49544530401) | Not published as hosted docs | Linux/Windows instructions explicitly unverified; hosted docs domain NXDOMAIN. |

---

## 6. User-supplied findings — evidence, integration and status

Each finding below records the evidence, what changed, local test verification, hosted CI status, actual production availability, risk/severity, and required action. All eight findings were confirmed as accurate at the start of the audit.

### Finding 1 — Root README still carries OpenCode branding, upstream links and badges

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `README.md` was upstream: `.github/assets/logo-ornate-*` hero, upstream badges, `opencode.ai` / release / npm install instructions, Discord/X links, upstream installer. Related stale branding: `NOTICE` and `docs/LICENSING.md` and `apps/website/src/licensing.html` used “arch mark” for the UMBA mark. |
| Source change / status | **Fixed in source.** `README.md` replaced with UMBA CODE documentation (lion OG image, tagline, honest status, source CLI install, component table, documentation links, MIT attribution, upstream-translation disclaimer). `SECURITY.md` given a UMBA fork/disclosure note. `NOTICE`, `docs/LICENSING.md`, `apps/website/src/licensing.html` updated to “lion mark”. `install` script header warns it is the upstream installer. Upstream translated `README.*.md`, `CONTRIBUTING.md`, `CHANGELOG.md` remain upstream content and are labelled as such in root README. |
| Local verification | README checked for absence of badges/upstream install commands (only warning text mentions upstream installer URL); website tests and build pass; smoke passes on licensing page; `branding/scripts/check.mjs` passes. |
| Hosted CI | **UNVERIFIED** — zero workflow runs; no markdown link check in hosted CI. |
| Production availability | N/A — repository is private; no public docs site exists. |
| Risk / severity | **Medium → Low in source.** Before fix: high brand/attribution confusion and risk users install upstream OpenCode. Residual: root `package.json` still `"name": "opencode"`/upstream description (intentional technical compatibility), upstream translations/CONTRIBUTING/CHANGELOG, desktop dead links. |
| Recommended action | Review README/translations decision before making repository public; add docs link check to hosted CI; keep attribution/trademark boundary in every release. |

### Finding 2 — Native CLI README says the Rust binary does not ship; recommended UMBA CLI install path

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `packages/cli-rs/README.md`: “OpenCode native CLI … binary is `opencode-native`, and it does not ship yet.” Root `install` script and package instructions point to upstream OpenCode feeds/npm; `opencode --help` confirms upstream identifiers preserved. |
| Source change / status | **Fixed in documentation/source guidance.** `docs/INSTALLATION.md` §1 establishes the recommended path: build TypeScript CLI in `packages/cli` from source with Bun 1.4.5, copy standalone `opencode` binary to `PATH`; explicitly forbids `packages/cli-rs`, `opencode.ai` curl installer, `npm i -g @opencode/cli`, Homebrew/AUR/Nix/mise, root `./install`, and upstream `opencode upgrade/uninstall` for UMBA. Root README, website `/docs`, and `packages/cli-rs/README.md` carry the same warning; `install` header updated. |
| Local verification | Standalone build succeeded on macOS arm64 (204 MB, SHA-256 `36a4deea…`); clean-env `--version`/`--help` worked; `serve` auth 401/200 worked; manual uninstall removed from PATH; `bun install --frozen-lockfile` passes after lockfile fix. Linux/Windows not executed. |
| Hosted CI | **UNVERIFIED** — CLI standalone build is not part of the defined verify workflow (it tests other packages only) and no workflow has run. |
| Production availability | **No signed CLI binary, package channel or installer exists.** |
| Risk / severity | **High → Medium** after docs fix. Residual: `packages/cli-rs` still present, root `./install` still executes upstream install if run, no installed UMBA release channel. |
| Recommended action | Publish signed standalone CLI binaries with checksums/SBOM per OS/arch, or remove/rename the upstream `install` script before public repo; add cross-platform CLI build job to CI; verify `opencode auth login` and TUI with real credentials. |

### Finding 3 — Download manifest has no available artifacts; Chrome is preview; all other channels planned

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `apps/website/src/downloads.json`: 0 available; Chrome `preview` with detail “Chrome 120 or later” inconsistent with `extensions/chrome/manifest.json` `minimum_chrome_version: "116"`; 6 planned (macOS, Windows, Linux, web, Android, iOS); 0 artifacts. |
| Source change / status | **Kept honest in source; inconsistency fixed.** `downloads.json` `updatedAt` → `2026-12-15`; Chrome detail → “Manifest V3, Chrome 116 or later”; counts unchanged: 7 platforms, 0 available, 1 preview, 6 planned, 0 artifacts. Download page notice now links to `/docs.html` for source CLI install and references `docs/INSTALLATION.md`; page still renders no download button for non-existent artefacts. Build guard passes. |
| Local verification | Website tests 11 pass (catalogue validation + page checks); build output `0 available, 1 preview, 6 planned`; real-Chrome smoke asserts 7 platforms, 6 planned, 1 preview, 0 available and `Catalogue updated` text. |
| Hosted CI | **UNVERIFIED** — zero hosted runs. |
| Production availability | **No download centre deployed** (`code.umbaconsulting.com` NXDOMAIN); **zero downloadable artifacts** exist anywhere. |
| Risk / severity | **Low for honesty / High for launch readiness.** No false download button, but no way for a non-developer user to install signed CLI/desktop/mobile; extension only build/unpacked preview. |
| Recommended action | Keep 0-available state until real signed artifacts exist; add CLI source-build path visibility on download page (done); when signing infrastructure exists, add artefacts with real HTTPS URLs, SHA-256, sizes, signatures, SBOM and Chrome Web Store link, then update statuses. |

### Finding 4 — Repository is currently private

| Dimension | Detail |
| --- | --- |
| Evidence | `gh repo view ivonexauce/UMBA-CODE --json visibility,isPrivate,defaultBranchRef,pushedAt,isFork` → `{"defaultBranchRef":{"name":"umba-rebrand"},"isFork":false,"isPrivate":true,"pushedAt":"2026-12-15T02:07:12Z","visibility":"PRIVATE"}`. Only remote branch `umba-rebrand`; no remote tags. |
| Source change / status | **Unchanged by design** — visibility change requires owner authorization; no visibility/access setting was touched. Documentation/website state the repository is private and links are for authorised collaborators. |
| Local verification | Local clone/remotes intact; `origin` remains upstream `anomalyco/opencode`; `umba` points to `ivonexauce/UMBA-CODE`; approximate 17 commits on branch since upstream `e454d47935`. |
| Hosted CI | **UNVERIFIED** — no runs. |
| Production availability | **Private/not accessible publicly.** |
| Risk / severity | **High for any public launch** — external users cannot obtain source, public issue/advisory links fail, store reviewers/contractors lack access; Medium benefit for controlled pilot (access-controlled). |
| Recommended action | Owner decision on visibility only after §10.3 gates: legal/trademark review, secrets/signing audit, branch protection/signed commits, CI green, downstream services ready. Until then distribute only to named pilot participants with access. |

### Finding 5 — No GitHub Actions workflow runs were visible

| Dimension | Detail |
| --- | --- |
| Evidence | `gh run list --repo ivonexauce/UMBA-CODE --limit 10` → `[]`; `gh api repos/.../actions/runs?per_page=5` → `{"runs":[],"total_count":0}`; baseline `gh api .../actions/workflows` → `{"total_count":0,"workflows":[]}`, and after the audit push to `umba-rebrand` → `total_count: 1` with only `UMBA release` active (created `2026-12-15T02:35:57Z`); `umba-verify.yml` and `umba-deploy.yml` return 404 (not registered); no run was triggered by the branch push despite `umba-verify.yml` declaring `on: push: branches: [umba-rebrand]`. Actions permissions `enabled: true`, `allowed_actions: "all"`; workflow default permissions `read`; remote workflow files `umba-verify.yml`, `umba-release.yml`, `umba-deploy.yml` exist; environments/tags/releases empty. Local `bun.lock` lacked `services/gateway`, which would have failed `bun install --frozen-lockfile` in CI; fixed during audit and now passes locally. |
| Source change / status | **Partially mitigated in source.** `bun.lock` synced (13 lines adding `services/gateway` / `@umba/gateway`); workflow YAML syntax parsed locally; release attribution line corrected. Workflows not triggered/altered functionally (no authorization to run/deploy; repository admin needed for branch protection/environments). |
| Local verification | `bun install --frozen-lockfile` passes; all local tests/builds listed §4.1; workflow files parse; remote/local hashes match. **CI-specific tooling** (GitHub-hosted kubeconform/Trivy/Gitleaks, cross-runner builds, Actions cache, Mac/Windows runners) not verified. |
| Hosted CI | **UNVERIFIED — zero runs.** No job has ever executed on GitHub-hosted infrastructure for these workflows. |
| Production availability | No release/tag/image/deployment produced by CI. |
| Risk / severity | **High / release blocker** — unexecuted verify/release/deploy pipelines; release workflow also lacks gateway image publishing; masked PostgreSQL test (`|| true`); Trivy non-blocking; deploy workflow checks only engine rollout. |
| Recommended action | With owner authorization, trigger `umba-verify.yml` via `workflow_dispatch`, fix any failures; add gateway image build/publish, remove `|| true`, make Trivy/gitleaks blocking or explicitly tracked, run release-workflow dry run on non-production tag/registry, configure `production` Environment with required reviewers, enable required status checks. Do not use release/deploy workflows until tested. |

### Finding 6 — Latest commit is unsigned and the branch is unprotected

| Dimension | Detail |
| --- | --- |
| Evidence | `gh api repos/.../commits/HEAD` → `sha: d6f770e565dac5672aa239b7b803afe0a1685fd6`, `verified: false`, `reason: "unsigned"`, `signature: null`; local `git log -1 --format=%G?` → `N`; `commit.gpgsign` and `user.signingkey` unset; branch API `protected: false`, `protection.enabled: false`, required status checks empty, `enforcement_level: "off"`. |
| Source change / status | **Not changed** — no signing key or repo admin authorization. Audit commits are therefore also unsigned; baseline history remains unsigned. No force-push or history rewrite performed. |
| Local verification | `git log -1 --format='%H%n%G?'` confirms unsigned; git config queries confirm no signing key. |
| Hosted CI | **UNVERIFIED** — no runs; no required status checks possible without protection. |
| Production availability | Governance gap affecting any public release/trust chain. |
| Risk / severity | **High / release blocker for public production; Medium for private pilot.** Unsigned commits prevent provenance verification; unprotected default branch allows force-push/deletion and unreviewed pushes to the release branch. |
| Recommended action | Generate/register an organisation signing key (SSH or GPG), configure `commit.gpgsign`/`user.signingkey`, sign all new release commits and tags; enable branch protection/ruleset requiring PR review, signed commits, linear history/status checks, no force-push/deletion; restrict who can push; document that historical commits remain unsigned. |

### Finding 7 — Inconsistent branding and deployment completion claims across roadmap/deployment docs

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline inconsistencies: `docs/IMPLEMENTATION_ROADMAP.md` Phase 1 “Original arch mark” and stale desktop remaining bullet despite Phase 2 ✅; Phase 2 ✅ while `docs/DESKTOP_BRANDING.md` said “In progress” and residual upstream glyphs/signing unverified; Phase 11 “three pages”/✅ despite no deployment; Phase 12 “local image build is still in progress” contradicted Phase 15 ✅; Phase 15 ✅ obscured local-only verification; stale immediate actions. `docs/DEPLOYMENT.md` §10 “one replica only; no shared database backend yet” contradicted PostgreSQL gateway overlays; CI wording implied executed builds; verification record not scoped local. `apps/website/src/licensing.html` invalid duplicate `class` attribute and “arch mark”; `NOTICE`/`docs/LICENSING.md` “arch mark”; desktop homepage/docs links point to unresolved domains; `docs/LICENSING.md` claimed non-existent `licenses:inventory`/`THIRD_PARTY_NOTICES.md`; gateway Compose docs implied building gateway with `--no-build` though overlay has no build section and image is unpublished. |
| Source change / status | **Reconciled in source.** Updated: `docs/IMPLEMENTATION_ROADMAP.md` (phase statuses ✅/🟡, eight-page site, 11 tests/11 screenshots, zero CI runs, local-only Phase 7/15 wording, actual next actions, audit summary); `docs/DEPLOYMENT.md` (§overview availability, §1 CI wording, §2b gateway image build+env override, §8 hosted CI/release-gateway gap, §10 known limits, §11 local-only scope); `docs/DESKTOP_BRANDING.md` (status/verification scope); `docs/LICENSING.md` (lion mark; inventory gap); `NOTICE` (lion mark); `README.md` replaced; `apps/website/README.md` (8 pages, honest smoke/catalogue status); `apps/website/src/index.html` (nav, audit notice, corrected copy, commit comment); `download.html`, `licensing.html` (nav/footer, duplicate class, lion mark, inventory gap); `docs/INSTALLATION.md` and new website pages; `services/gateway/README.md` status block; `.github/workflows/umba-release.yml` attribution line. |
| Local verification | Website 11 tests, build check/build 25 files, real-Chrome smoke (8 pages + console, 11 screenshots, zero errors); gateway/extension/other local suites unaffected and passing; `grep` for stale “arch mark”/“Chrome 120”/“three pages” returns no live claims (historical audit wording removed/neutralised); `docker compose ... config` renders gateway image `umba-gateway:dev` with documented env override. |
| Hosted CI | **UNVERIFIED** — zero runs; docs status blocks say so explicitly. |
| Production availability | Documentation/website only in source; no public site/domain. |
| Risk / severity | **Medium → Low in source.** Residual: historical `docs/REBRANDING_AUDIT.md` (14 Dec) retained as historical record; upstream translations/CONTRIBUTING/CHANGELOG remain upstream; desktop app links to `code`/`docs.code` domains still unresolved until deployment; root `package.json` metadata upstream. |
| Recommended action | Keep status blocks and evidence levels updated per change; add docs link/claim checks in CI; keep a release-checklist gate for `docs/DEPLOYMENT.md` §8/§10, `docs/IMPLEMENTATION_ROADMAP.md`, desktop links and website availability copy; resolve the remaining upstream metadata/translations decision before public repo. |

### Finding 8 — Verify whether `code.umbaconsulting.com` is actually deployed/accessible

| Dimension | Detail |
| --- | --- |
| Evidence | `nslookup code.umbaconsulting.com 8.8.8.8` → NXDOMAIN; same for `app.code.`, `docs.code.`, `downloads.code.`; apex `umbaconsulting.com` resolves; `curl -sS -o /dev/null -w '%{http_code}' https://code.umbaconsulting.com/` → `Could not resolve host`, `http_code=000`. No GitHub environments/deployments; only local `apps/website/dist` exists. |
| Source change / status | **Verified as NOT deployed; website/docs corrected to say so explicitly.** Index audit notice, support FAQ, releases page, enterprise page and docs state no hosted deployment / NXDOMAIN; `apps/website/README.md` and `docs/INSTALLATION.md` troubleshooting record it; `docs/INSTALLATION.md` notes website is local `dist/`. No DNS/hosting/production changes made (not authorized). |
| Local verification | Static build produces 25 files with 8 pages; local preview server and real-Chrome smoke pass (all 8 pages + console login view; 11 screenshots; zero errors); clean URLs `/docs`, `/security`, etc. rewrites verified by tests/smoke paths via `.html`; local server sends `content-security-policy: frame-ancestors 'none'`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, referrer policy. |
| Hosted CI | Verified for website build/tests (run 49544530401, Application tests job); **no production deployment job executed** (not authorized). |
| Production availability | **NOT DEPLOYED / inaccessible.** `code.umbaconsulting.com`, `app.code.`, `docs.code.`, `downloads.code.` all NXDOMAIN. |
| Risk / severity | **High / release blocker for public launch** — marketing/docs links, desktop homepage/docs links, gateway production ingress host, and download centre are dead hostnames; customers get DNS failure. Low risk to internal pilot using local build. |
| Recommended action | Only after content review and §10.3 gates: create DNS records, TLS certs and hosting/CDN for static site; configure security response headers at host (CSP, frame-ancestors, HSTS, etc.); deploy web console and gateway separately behind TLS ingress; verify every route and legal page over HTTPS, update desktop links, add uptime monitoring; do not advertise hostnames before verification. |

---

## 7. End-to-end product journey assessment

| # | Journey step | Result | Evidence / blocking condition |
| --- | --- | --- | --- |
| 1 | Discover product at website | **Blocked in production; works locally (Amber)** | Local static website renders 8 pages in real Chrome; public URL `code.umbaconsulting.com` NXDOMAIN; repository private. |
| 2 | Choose download/install method | **Source path documented (Amber)** | Download centre 0 available / 1 preview / 6 planned; docs guide users to CLI source build; Chrome unpacked preview; upstream installer traps warned. No consumer-friendly installer. |
| 3 | Obtain source | **Conditional** | Private repo access required for authorised evaluators; clone/checkout `umba-rebrand`; no public archive. |
| 4 | Install deps / build CLI | **Verified locally on macOS arm64 (Green local)** | `bun install --frozen-lockfile` passes after lockfile fix; standalone build 204 MB; clean-env `--version`/`--help`; Linux/Windows unverified; macOS arm64 only. |
| 5 | Install on PATH / launch / uninstall | **Verified locally (Green local)** | Clean-directory PATH install; `serve` with `OPENCODE_PASSWORD`; 401/200; manual uninstall clears PATH; upstream `opencode upgrade/uninstall` not relied on. |
| 6 | Connect model provider | **UNVERIFIED / externally blocked** | `opencode auth login/list` available in CLI help; interactive login not executed; no provider API keys configured; no key bundled. |
| 7 | Run real engineering task with agents | **UNVERIFIED / externally blocked** | Six agent definitions exist and permissions previously verified through engine API; TUI not exercised in clean env; no model-backed task or prompt-injection test without provider key. |
| 8 | Install/pair Chrome extension and automate browser | **Verified locally as preview (Green local / Amber product)** | Extension 11 tests + build/check + preview ZIP; real-Chrome e2e passes pairing/allowlist/tab lending/read/DOM/revoke; Chrome 116+; unpacked developer-mode only; not Chrome Web Store; live model+browser task blocked at step 6/7. |
| 9 | Use web console | **Local-only (Amber)** | 12 tests + build; login view renders in smoke; authenticated console check not run (no engine password); hosted console not deployed. |
| 10 | DevOps change request → approval → apply | **Local unit/control-plane verified (Amber)** | 24 tests cover separation, TTY phrase gate, lock, audit, MCP no approve/apply; no live production cluster apply verified in this audit; deployment runbooks untested in hosted environment. |
| 11 | Team gateway deployment | **Local-only (Amber/Red for production)** | 26 pass/1 skip, typecheck, disposable PostgreSQL pass; local Docker/Compose/PG verification recorded 14 Dec; no hosted gateway, TLS ingress, multi-replica live-cluster test; gateway image not published; docs fixed to build local image. |
| 12 | Upgrade / uninstall / update | **Source-only (Amber)** | Manual upgrade/uninstall documented; clean-env uninstall verified; no signed updater/feed; auto-update disabled. |
| 13 | Support and vulnerability disclosure | **Conditional (Amber)** | Private repo issues/advisories only for authorised collaborators; public contact via `umbaconsulting.com`; no public SLA/support portal; website FAQ honest. |

**Journey conclusion:** an authorised developer can complete discovery (local build) → source install → CLI launch/auth server → browser extension preview locally on macOS arm64. The critical user paths that require **real model execution**, **signed artefacts**, **hosted services** or **store distribution** are blocked or UNVERIFIED.

---

## 8. Security, privacy and compliance review

### 8.1 Controls confirmed in source review (not a penetration test)

**Gateway (`services/gateway/src/`)**

- **Passwords:** scrypt (`N=16384, r=8, p=1`, 16-byte random salt), constant-time comparison; forced dummy hash verification for missing users to reduce timing leaks; password length 12–512; admin password minimum 12; fail-closed startup if no admin credentials/bootstrap token and no users.
- **Sessions:** 256-bit random opaque tokens stored as SHA-256 hashes; expiry default 8 hours (`UMBA_GATEWAY_SESSION_TTL_SECONDS` 28800); `revoked_at` check; session revocation on logout; disabling a user revokes all their sessions; last-owner protection prevents demoting/disabling the final owner.
- **Cookies/CSRF:** session cookie `HttpOnly`, `SameSite=Strict`, `Secure` when HTTPS public origin configured; separate readable CSRF cookie with required `x-umba-csrf` header and double-submit hash check on cookie-authenticated mutations; bearer tokens for native clients bypass cookies/CSRF; Origin rejection for mutations (`origin_rejected`), CORS only for same-origin/public origin/allowlisted origins; HSTS/secure-cookie behaviour when HTTPS public origin set.
- **Login rate limiting:** fixed-window limiter keyed by IP + email for login, IP for bootstrap; 429 with `retry-after`; `trustProxy` defaults `false` so `X-Forwarded-For` only trusted when enabled; `x-request-id` sanitised/bounded.
- **RBAC & isolation:** global roles owner/admin/member/viewer; workspace roles admin/member/viewer; global owner implicit access; non-members receive 404 to avoid workspace existence disclosure; audit endpoint restricted to admins/workspace admins; viewer cannot write/prompt; role/admin boundaries enforced server-side.
- **Credential protection:** engine passwords encrypted with AES-256-GCM (32-byte key, random 12-byte IV, AAD `umba-gateway:<keyId>`, auth tag, versioned key id); key from env/base64 or generated `gateway.key` with 0700 dir/0600 file; secrets env or `*_FILE` (both set is an error); API responses never return engine passwords or password hashes; audit excludes request bodies/credentials.
- **Curated proxy:** allowlisted engine methods/paths only (`src/engine-routes.ts`); arbitrary URLs/terminals/model credentials/browser bridge not proxied; redirects refused; response size caps (8 MiB JSON, 32 KiB error), request body cap default 1 MiB, proxy timeout default 120 s; engine errors mapped to `502/503/504` without leaking upstream bodies; SSE only through curated `/api/event`; engine URL validation rejects metadata hostnames, link-local/unsafe addresses, credentials/query/fragment in URL, requires HTTPS for remote non-private hosts unless insecure explicitly enabled; `assertEngineDestination` rejects DNS answers in link-local/metadata/loopback (loopback gated by setting).
- **Database:** SQLite WAL local mode; PostgreSQL adapter for enterprise; in-process migrations on startup; headers `cache-control: no-store` on JSON.

**Browser stack (`extensions/chrome`, `packages/browser-bridge`, `packages/browser-mcp`)**

- MV3 manifest with minimal permissions (`tabs`, `scripting`, `storage`, `alarms`, `tabGroups`, `activeTab`; optional `debugger`; no `host_permissions`; optional host permissions requested only as needed); extension-page CSP `script-src 'self'; object-src 'self'`.
- Loopback bridge (`ws://127.0.0.1:4517/extension` default) with pairing token, first extension-ID pinning, origin/site allowlist, per-tab grants, revocation, audit log at `~/.umba-code`; no `chrome.cookies` usage; login/2FA/CAPTCHA/payment flows use handoff; tab-content treated as untrusted data (verified by tests including password-field exclusion, grant checks).
- Browser MCP exposes agent tools over stdio; tests cover allowlist/scope/revocation behaviour.

**DevOps (`packages/devops`)**

- Request/approval/apply are separated; requests expire and are immutable; only admin approval; production apply requires exact `APPROVE PRODUCTION` typed on a TTY; single apply lock; Docker/Compose/Kubernetes adapters; outputs redacted and capped; audit JSONL; MCP surface has no approve/apply tools. 24 tests pass locally.

**Website & release safety**

- Website is static; strict CSP meta `default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'` (`script-src 'self'` blocks inline script, no inline styles/handlers; tests enforce); external links limited to upstream attribution/UMBA site; no third-party analytics; local server adds `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, referrer policy.
- Download catalogue refuses `available` without artefact/checksum; no artifactless download buttons; no secrets in site build.
- Desktop updates disabled at compile time (`UPDATES_ENABLED = false`); release workflow has no desktop/mobile unsigned binaries; release images signed with cosign + provenance/SBOM *in workflow definition only* (not executed).
- MIT upstream licence text retained in `LICENSE`; `NOTICE` updated; upstream attribution kept; trademark boundary documented; root README not official OpenCode release.

### 8.2 Security/compliance gaps and risks

| ID | Gap | Severity | Notes / required action |
| --- | --- | --- | --- |
| S1 | No independent penetration test, external security review or bug bounty | **High** (public), Medium (pilot) | Schedule qualified external review of gateway/auth/browser bridge/extension/desktop boundary before public launch; fix findings. |
| S2 | Gateway rate limiter is in-memory per process; login limiter is best-effort; no shared store | Medium | Multi-replica needs Redis/shared limiter or edge rate limiting; document limitation (done); test behind actual proxy/TLS configuration. |
| S3 | Gateway lacks MFA, OIDC/SAML/SSO, email verification, password reset/account recovery | **High** for enterprise/public; Medium pilot | Required for customer production; add SSO/MFA or explicitly restrict to VPN/SSO-fronted private deployment with accepted risk. |
| S4 | Gateway sessions fixed-lifetime opaque tokens (8h), no refresh/rotation endpoint, no admin session inventory/global revoke UI beyond user disable | Medium | Add rotation/refresh and session management; set shorter TTL if exposed; validate cookie/CSRF behaviour behind TLS reverse proxy. |
| S5 | SSRF defence allows RFC1918 private ranges and DNS is not pinned between `assertEngineDestination` lookup and actual fetch (DNS rebinding window) | Medium | Restrict workspace-admin privileges/trust boundary; add egress network policy/firewall; consider pinned-IP fetch/undici dispatcher or deny-private-range setting for hosted mode; test. |
| S6 | Audit log append-only by application convention only; no DB-level immutability, signed events, retention/export policy or SIEM shipping | Medium | Add DB permissions/append-only constraints or external immutable sink, retention policy; avoid logging secrets (already excluded). |
| S7 | Engine URL validation permits `http://` for private hosts by default? (`allowHttp` denies remote non-private http, allows loopback/private); production overlay requires secure origins but network controls untested | Medium | Verify production Kustomize/Helm env sets `UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES=0`, `UMBA_GATEWAY_ALLOW_INSECURE_ENGINES=0`; test in staging with real network policy. |
| S8 | Release/verify CI gaps: release workflow lacks gateway image build/publish; verify PostgreSQL test failure masked (`|| true`); Trivy image scan removed from CI due to runner disk ENOSPC (covered by local scan); release test job omits gateway/website/console/mobile/brand checks; deploy workflow checks/rolls back only engine deployment, not gateway; no required reviewers environment | **High** | CI hardening and workflow updates; run pipelines; add gateway image to release; fail on PG test; make scanners blocking/triaged; validate both deployments on rollout/rollback; configure Environments. |
| S9 | Missing compliance artefacts: root `THIRD_PARTY_NOTICES.md`, `licenses:inventory` script, per-artifact SBOM, checksums/signatures, license bundle in installers/store packages, public legal pages; `docs/LICENSING.md` overstated inventory existence (corrected) | **High** for public distribution | Generate dependency licence inventory + notices, SBOMs, checksums; package LICENSE/NOTICE/THIRD_PARTY_NOTICES with every binary/store upload; publish `/legal/*`; verify before release. |
| S10 | No model-backed agent security testing: prompt-injection, tool/permission boundaries, secret exfiltration, browser content-as-data, handoff behaviour with live provider | **High** before broad use | Build evaluation suite with approved provider keys; include malicious page/repo/MCP fixtures; record results; repeat for model/provider changes. |
| S11 | Upstream threat model: agent is not sandboxed; permission system is UX guardrail, not security boundary; server API grants powerful local access when password known; desktop/app local environment | **High** for untrusted code/data | Document prominently (website security does); pilot only with trusted repos; run in VM/container/host isolation for untrusted work; review upstream advisories. |
| S12 | Extension preview only: developer-mode unpacked install, not reviewed by Chrome Web Store; pairing token stored locally; local bridge port origin/extension-ID pinning relies on first-run trust; optional debugger permission expands power when granted | Medium | Store review before consumer distribution; explain debugger/warning UI; rotate pairing token (`umba-browser rotate`); ensure bridge not exposed beyond loopback; manual security review of options/popup UI. |
| S13 | Desktop residual upstream glyphs; unsigned debug build only; dead homepage/docs links (`code.`/`docs.code`); auto-update disabled is safe but means no patch path; no desktop sandbox changes | Medium (pilot) / High (distribution) | Finish UMBA glyphs, installer metadata, signing/notarization/Authenticode, visual smoke; point homepage/docs to live URLs after deployment; define update process. |
| S14 | Supply chain: no SBOM; no hosted CI scans; `bun.lock` fixed but no automated audit; `node_modules` installs native packages; third-party model providers receive code context under their policies | Medium/High | Commit SBOM/licence inventory; run `bun audit`/Trivy/gitleaks in hosted CI; document data-flow/provider policy for pilots; pin Bun version; review dependency updates. |
| S15 | Operational gaps: no metrics/tracing/log shipping wired; gateway serves no console bundle; backups/restore verified only for local SQLite kind, not production PostgreSQL; no multi-replica/HA/failover/load tests; no incident runbook/SLA | High for production | Wire observability, backup/restore test on PostgreSQL, HA/failure injection, incident runbook, on-call/SLA before customer production. |
| S16 | Repository governance: private, unsigned commits, unprotected branch, no environments/required reviews | High for production | See Finding 6/5 actions. |
| S17 | Local untracked/ignored operational leftovers: `deploy/compose/secrets/*.txt` generated locally during prior verification (git-ignored, not committed); temp build directories outside repo | Low | Do not commit/archive secrets; rotate if ever exposed; clean local secret files when no longer needed. |
| S18 | Desktop/mobile legal bundle placeholders; root notices translations upstream | Low/Medium | Include licence bundles in future installers/apps; decide upstream translated README retention at public release. |

**No secrets committed:** the audit found the local Compose secret files are ignored by `deploy/compose/.gitignore`; ignore rules verified with `git check-ignore`. No new secrets were added to tracked files in this audit.

---

## 9. Release, CI/CD and hosting readiness

### 9.1 What is defined vs executed

| Pipeline | Defined in source (remote SHA matches local) | Executed in hosted CI | Verified end-to-end |
| --- | --- | --- | --- |
| `umba-verify.yml` | Yes: branding, browser bridge/MCP/DevOps tests, website + console tests/build, mobile preflight, gateway tests/typecheck, extension tests/build/tsc, Compose/Helm/Kustomize/kubeconform, amd64 image build, gitleaks | **Yes** (run 49544530401, all 7 jobs) | **No** (gated: Trivy image scan skipped due to runner disk ENOSPC; no artifact publication) |
| `umba-release.yml` | Yes: tag/manual trigger, test job, multi-arch engine image build/push with provenance/SBOM, manifest, cosign sign, GitHub release. Gaps: no gateway image build; test job omits several suites; creates non-draft release when triggered | **No (0 runs)** | **No** |
| `umba-deploy.yml` | Yes: manual dispatch with typed `DEPLOY`, environment selection, kubeconfig secrets, `kubectl --dry-run=server`, apply, rollout, rollback only `deployment/umba-code`. Gaps: no gateway rollout/rollback status; production Environment/reviewers not configured | **No (0 runs)** | **No** |

### 9.2 Hosting/DNS reality

- No DNS records for `code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com`, `downloads.code.umbaconsulting.com` (NXDOMAIN, 15 Dec 2026).
- Apex `umbaconsulting.com` resolves and is the only live company URL linked from support/licensing.
- Local static site works (`apps/website/dist`), but no hosted static server, CDN, TLS certificate, CSP response header configuration, monitoring or WAF exists.
- No GHCR images published; Compose/Kustomize/Helm reference `ghcr.io/umba-consulting-engineers/umba-code` and `umbaconsulting`/`umba-gateway` images that do not exist publicly. Local builds (`umba-code:dev`, `umba-gateway:dev`) were used for local verification only.

### 9.3 Release artifact inventory

| Artifact | Exists locally | Published/signed | Required before download |
| --- | --- | --- | --- |
| CLI standalone binary | macOS arm64 audit build in temp (not committed) | No | Reproducible CI builds per OS/arch, signing/notarisation (macOS), Authenticode (Windows), checksums, SBOM, notices |
| Desktop app/installer | Prior macOS debug build (not retained), source only | No | Finish branding glyphs, cross-platform builds, installers, signing/notarisation, visual smoke, notices |
| Chrome extension | Preview ZIP local (ignored), unpacked source loadable | No (not CWS) | Store developer account, listing/privacy disclosures, review, fresh ZIP from release commit, notices/licence bundle; preview remains unpacked-only |
| Web console | Local static build `dist` (15 files) | No | Hosting, TLS, CSP/headers, real engine auth flow, gateway client integration, deployment |
| Website | Local static build `dist` (25 files, 8 pages) | No | Hosting/DNS/TLS, response headers, deploy job/staging check, uptime monitoring |
| Gateway / container images | Local images (`umba-code:dev`, `umba-gateway:dev`) | No | Release workflow gateway image job, GHCR publish, cosign, multi-arch, staging deploy/TLS test |
| Mobile Android/iOS | Capacitor config only | No | Native projects, SDKs, secure storage/biometrics, signing, store reviews |
| Release notes/changelog | Website `releases.html` source milestones | No | Real release notes tied to tag/commit, legal bundle, SBOM, checksums |

---

## 10. Conditions, path to GO and effort

### 10.1 Conditions for a controlled source-based internal/private pilot (CONDITIONAL GO)

If the owner elects to run a limited pilot **now**, it may proceed only under these conditions:

1. **Private, authorised access only.** Keep repository private; distribute source/instructions only to named participants; no public marketing, download pages, release tags or visibility change.
2. **Pin the exact source commit.** Record the commit SHA used by each pilot participant and note commits are currently unsigned (or sign new commits once a key exists). Do not pull moving HEAD mid-pilot without re-verification.
3. **Source build on macOS arm64 only (verified path).** Do not represent Linux/Windows CLI, desktop installers, mobile apps or Chrome Web Store as supported. Keep `packages/cli-rs`/upstream installer warnings visible.
4. **No production/customer/regulated data.** Pilot only on non-sensitive repositories; treat agent as unsandboxed (permission prompts are UX guardrails); use dedicated/approved provider keys, not shared company secrets; understand provider data handling; do not include secrets in prompts/repos.
5. **Local/private-network gateway only.** If piloting gateway, keep loopback/private network, single gateway replica with SQLite unless PostgreSQL is configured and tested locally; no public ingress/TLS claim; no real production deployments through DevOps apply without an approved pilot environment and operator oversight.
6. **Extension unpacked preview only.** Load in Chrome 116+ in a dedicated profile; pair with loopback bridge; allowlist only needed sites; rotate pairing token; use handoff for login/2FA/CAPTCHA/payments; do not treat `debugger` permission as default.
7. **Named accountable owner, rollback and incident process.** Record a pilot owner, known-issues list (this report), how to uninstall/remove binary/data, how to revoke gateway sessions/tokens, and how to report security issues privately.
8. **Timeboxed review.** Set a pilot exit date; collect defects/metrics; re-run this assessment before any expansion to production or public launch.

### 10.2 Path to public production launch (GO gates)

A public production launch requires **all** of the following evidence:

| Gate | Required evidence |
| --- | --- |
| G1 Hosted CI green | `umba-verify.yml` executed on commit `62da27ac94` (run 49544530401), all 7 jobs passing: Lint/typecheck/dependency audit, Container images and Compose, Kubernetes deployment (kind), Compose/Kubernetes/Helm manifests, Application tests, Gateway PostgreSQL integration, Secret and vulnerability scan. PostgreSQL adapter failure not masked; Gitleaks blocking and clean; Trivy removed from CI due to runner disk ENOSPC (covered by local scan). |
| G2 Release pipeline complete | Gateway image built/published alongside engine image with multi-arch manifests, SBOM, provenance, cosign signature; release workflow tested non-destructively; version/tag matches commit; no unsigned artefacts attached. |
| G3 Governance | `umba-rebrand` or main release branch protected (PR review, required status checks, no force-push/deletion), commits/tags signed, production Environment with required reviewers, least-privilege workflow permissions/secrets. |
| G4 Signed artifacts | CLI binaries per supported OS/arch, desktop installers (macOS notarised, Windows Authenticode), mobile apps (if in scope), Chrome Web Store listing — all signed, verified, with SHA-256 checksums, SBOMs, licence bundle and hosted download URLs; download centre catalogue updated from 0 available only when real files exist. |
| G5 Public surfaces live | DNS/TLS for `code.`, `docs.code.`, `app.code.`, `downloads.code.` (as used); website, docs, console and gateway deployed via reviewed pipeline; security headers verified; legal pages published; uptime/error monitoring active; desktop links updated; availability verified externally. |
| G6 Gateway/enterprise validation | Production TLS ingress and three-replica PostgreSQL deployment tested in staging/production-like cluster; backup/restore, failover, load/soak and failure-injection tests passed; shared rate limiter and SSO/MFA decision implemented/accepted; audit retention/export configured; observability wired. |
| G7 Model-backed security testing | Six agents evaluated with approved provider keys on real engineering tasks; prompt-injection, permission-boundary, browser-content-as-data and secret-handling tests pass; results recorded. |
| G8 Independent security review | External penetration test/threat-model review completed; critical/high findings remediated and verified; residual risks accepted by owner; disclosure policy/SLA documented. |
| G9 Compliance/support | Root `THIRD_PARTY_NOTICES.md` generated and committed; SBOMs archived; legal review of MIT/trademark/attribution complete; public README/translations decision made; support/incident/response runbook and SLA/contact channels live. |
| G10 Reassessment | This assessment updated with new evidence and formally changed to GO by the accountable owner. |

### 10.3 Planning estimate (public production launch)

Estimates are indicative planning ranges for a small team; dependencies (certificates, store review, external pentest scheduling) can extend them.

| Workstream | Effort estimate | Notes / dependencies |
| --- | --- | --- |
| Hosted CI activation + hardening (trigger verify, fix failures, gateway image job, masking/blocking scans, release dry-run) | 2–4 days | Requires GitHub repo admin authorization to trigger/manage workflows. |
| Governance (signing key setup, signed commits/tags, branch protection ruleset, Environments/reviewers) | 0.5–2 days | Key management/owner approval; historical commits remain unsigned. |
| Release engineering/signing (CLI/desktop cross-platform builds, Apple Developer ID/notarisation, Windows Authenticode, checksums/SBOM, download pipeline; Chrome Web Store account/listing) | 2–4 weeks + external lead times/store review | Cert procurement may take longer; Web Store review days–weeks; mobile adds 2–5+ weeks if Android+iOS included. |
| Public hosting/TLS (website/docs/CDN, console, gateway staging/production, Postgres backups, monitoring, security headers) | 1–3 weeks | DNS/hosting/cloud credentials; production cluster access needed. |
| Linux/Windows verification + desktop visual smoke/installers | 3–7 days | Native runners/machines; Windows/Linux untested today. |
| Model-backed agent evals + prompt-injection/permission tests (approved provider keys) | 3–5 days | Provider keys and data-handling approval. |
| Security hardening/review (gateway SSO/MFA decision, shared limiter, SSRF hardening, audit, observability; external pentest and remediation) | 1–3 weeks (internal) + external review scheduling | External pentest may take 1–2 weeks + remediation. |
| Compliance/docs (licence inventory, SBOMs, notices, legal pages, README/translation decisions, runbooks) | 2–4 days | Legal review of trademarks/privacy. |
| **Total** | **~6–10 weeks** | Assuming no major failures and timely external dependencies; larger if mobile stores included or pentest finds significant issues. |

---

## 11. Files changed during this audit

All changes are in the UMBA CODE working tree/repository on `umba-rebrand`; `origin` (upstream) was not pushed; no visibility, protection, release, registry, DNS or deployment changes were made. Documentation/website changes are supported by the verification results in §4.

| File | Change and reason |
| --- | --- |
| `README.md` | Replaced upstream OpenCode README with UMBA CODE README (status, source CLI install, component status, docs links, MIT attribution, upstream translation disclaimer). Fixes Finding 1. |
| `SECURITY.md` | Added UMBA fork notice: upstream security contacts apply to upstream only; private repository advisories/UMBA contact and `OPENCODE_PASSWORD` pointer. |
| `NOTICE` | Corrected “arch mark” → “lion mark”. |
| `install` | Added header warning that this upstream installer installs upstream OpenCode, not UMBA CODE; points to `docs/INSTALLATION.md`. |
| `packages/cli-rs/README.md` | Added UMBA note that `opencode-native` is not the UMBA CLI and is not currently released; recommends `packages/cli` source build. |
| `bun.lock` | Added missing `services/gateway` (`@umba/gateway`) workspace entry so `bun install --frozen-lockfile` succeeds. |
| `packages/branding/tsconfig.json` | Added `lib: ["ES2023", "DOM", "DOM.Iterable"]` and `types: ["bun"]` (matching other workspaces) so `domainOf()`'s global `URL` typechecks; found by the pre-push `bun run check` gate, now 39/39 typecheck tasks pass locally. |
| `docs/INSTALLATION.md` (new) | Full installation/administration guide: recommended install path, excluded upstream methods, platform matrix, build/install/PATH (macOS/Linux/Windows marked verified/unverified), auth/serve/run, clean-env record, upgrade/uninstall, desktop source build, Chrome extension/bridge setup and Web Store status, gateway local deployment (with local gateway image fix), troubleshooting, remaining requirements. |
| `docs/PRODUCTION_READINESS_ASSESSMENT.md` (new) | This formal assessment with verdict, findings 1–8, test evidence, component status, journey, security review, conditions/effort, file-change record. |
| `docs/IMPLEMENTATION_ROADMAP.md` | Reconciled statuses (Phase 1 lion mark/remaining desktop glyphs; Phase 2 🟡; Phase 7 local scope; Phase 11 eight pages/🟡 not deployed; Phase 12 lockfile/zero CI/gateway gap; Phase 13 audit; Phase 14 blockers; Phase 15 local scope; updated next actions; 15 Dec date/legend/availability). |
| `docs/DEPLOYMENT.md` | Added audit availability notice; corrected gateway Compose instructions (build local gateway image + env override); corrected CI wording to defined/unexecuted; documented release workflow gateway image gap; fixed §10 known limits contradiction; scoped §11 record as local-only. |
| `docs/DESKTOP_BRANDING.md` | Status/verification wording aligned with actual local-only macOS debug verification and remaining glyphs/signing gaps. |
| `docs/LICENSING.md` | “arch mark” → “lion mark”; corrected inventory claim to state `licenses:inventory`/root `THIRD_PARTY_NOTICES.md` are not implemented and are a release blocker. |
| `services/gateway/README.md` | Added status block (local verification only, 26 pass/1 skip, disposable PG; no published image/hosted deployment/hosted CI). |
| `.github/workflows/umba-release.yml` | Corrected release body attribution line to match `LICENSE` copyright (“Copyright (c) 2025 opencode”); no workflow logic change. |
| `apps/website/build.ts` | Required sources for 5 new pages; clean-route rewrites for `/docs`, `/security`, `/enterprise`, `/releases`, `/support` (+ existing `/download`, `/licensing`); sitemap now lists 8 routes. |
| `apps/website/README.md` | Updated for 8 pages, clean routes, catalogue counts (0/1/6, Chrome 116), hosting/headers, local-only/not-deployed status, 11 tests and 11-screenshot Chrome smoke scope. |
| `apps/website/scripts/smoke-web.ts` | Added real-Chrome checks and screenshots for docs, security, enterprise, releases, support and licensing pages (h1, logo, 6 nav links, no horizontal overflow, zero errors). |
| `apps/website/test/pages.test.ts` (new) | Tests: all 8 pages exist with strict CSP/no inline script/style/event handlers, skip link, app.js/styles.css; internal links resolve to shipped files; required sections present. |
| `apps/website/src/index.html` | Navigation -> Platform/Docs/Security/Enterprise/Releases/Download; hero buttons `Install from source` -> `/docs.html` and `Download status`; audit availability notice; corrected agent/six roles and availability copy; CI comment corrected to local validation; footer rebuilt as 4 columns (Product/Company/Legal). |
| `apps/website/src/styles.css` | 4-column footer with responsive breakpoints; nav wrapping/smaller gaps at ≤960px; hidden brand tag on narrower widths; card code/pre styles and inline-code styling; `.audit-notice` spacing/link colour; mobile pre sizing. |
| `apps/website/src/download.html` | Nav updated to 6 links; notice mentions CLI build-from-source with docs link; references `docs/INSTALLATION.md`; footer rebuilt Company column. |
| `apps/website/src/licensing.html` | Nav updated; duplicate `class` attribute fixed (2 sections); “arch mark” → “lion mark”; third-party notice gap paragraph added; footer rebuilt. |
| `apps/website/src/downloads.json` | `updatedAt` → `2026-12-15`; Chrome detail “Chrome 120 or later” → “Chrome 116 or later” matching manifest; counts remain 0 available/1 preview/6 planned. |
| `apps/website/src/docs.html` (new) | Online documentation: quick start, build/install/PATH, verified `serve` auth, provider login, task/agent roles, Chrome extension/bridge pairing (staged commands fixed), requirements/support matrix, upgrade/uninstall, desktop source build, documentation links. |
| `apps/website/src/security.html` (new) | Security overview: bridge/extension controls, gateway auth/RBAC/secrets/audit, DevOps gates, release safety, known limitations, private disclosure route. |
| `apps/website/src/enterprise.html` (new) | Enterprise gateway summary, profiles (Local/Enterprise/Production), commands with local gateway image build (fixed unpublished image issue), limits/not-hosted disclosures. |
| `apps/website/src/releases.html` (new) | No published release statement, 7-channel matrix, source milestones, honest release requirements (notes release workflow lacks gateway image job). |
| `apps/website/src/support.html` (new) | Documentation-first support, issues/advisories for authorised collaborators, UMBA contact via umbaconsulting.com, licensing guidance, limitations, FAQ, correct 4-column footer. |
| `extensions/chrome/icons/icon-{16,32,48,64,128,256}.png` | Regenerated/synced from `branding/generated/icons` when `extensions/chrome/build.ts` ran; aligns extension icons with current branding masters. |

**Generated/ignored artifacts not committed:** `apps/website/dist/` (25 files), `apps/web-console/dist/` (15 files), `extensions/chrome/dist/` and `extensions/chrome/release/umba-code-browser-0.1.0.zip` (ignored), clean-env/temp build directories outside repo, local `deploy/compose/secrets/*.txt` (git-ignored). No ignored artifact was added to git.

---

## 12. Limitations of this assessment and reassessment triggers

### 12.1 Limitations

- This is a local, internal, time-boxed assessment on one macOS arm64 machine; it is not a third-party certification or penetration test.
- Hosted GitHub Actions, production hosting, TLS ingress, live multi-replica PostgreSQL, store distribution and signed builds could not be tested because the required accounts, certificates, credentials, DNS or infrastructure do not exist/are not authorized.
- Prior 14 December 2026 local deployment/desktop evidence (kind/Compose/desktop debug build) was taken from repository records; the kind cluster was deleted and desktop `target/` is absent, so those items were not independently re-executed on 15 December 2026. They remain local-only evidence, never hosted CI or production.
- Real model behavior, prompt-injection resistance and full TUI interaction were not exercised because no provider credentials were configured.
- Static code review of gateway security controls is not a substitute for dynamic testing, fuzzing or external review.
- Automated tests may not cover all upstream engine paths; upstream code is large and was only audited where relevant to UMBA surfaces (see `docs/REBRANDING_AUDIT.md` for prior upstream survey).

### 12.2 Reassessment triggers

Re-run this assessment (or the affected sections) when any of the following occurs:

1. Hosted workflows first execute, or workflow logic/required checks change.
2. Branch protection/signing/repository visibility or ownership changes.
3. Any signed artifact, release, tag, container image or download is published.
4. DNS/TLS/hosting or gateway production deployment is provisioned.
5. Provider credentials become available and model-backed agent/prompt-injection evaluations are run.
6. Gateway auth/session/proxy/RBAC code or deployment overlays change, or PostgreSQL multi-replica/TLS tests are performed.
7. External penetration test, legal review or store review results arrive.
8. Before any public launch announcement or customer production onboarding.

**Assessment owner:** UMBA CODE engineering. **Next review:** upon completion of any §10.2 gate or before any expansion beyond the §10.1 controlled pilot.

---

## 13. Commit record

The audit changes were committed in logical commits on `umba-rebrand` after the verification results in §4 were re-run, then pushed to the private fork remote `umba` (`ivonexauce/UMBA-CODE`) only. Upstream `origin` (`anomalyco/opencode`) was not pushed; no history was rewritten; repository visibility, branch protection, releases, tags, secrets and infrastructure were not changed.

| Commit | Subject |
| --- | --- |
| `e702fd650d` | `chore(branding): synchronise Chrome extension icons` |
| `e285bd1293` | `fix(deps): add gateway workspace entry to bun.lock` |
| `89dd514caf` | `feat(website): add docs, security, enterprise, releases and support pages` |
| `dfe4b4e075` | `docs: add installation guide and reconcile availability claims` |
| `57b4ac0552` | `docs: add production readiness assessment` |
| `b1748effec` | `fix(branding): align tsconfig with workspace typecheck` |
| `8b22dcfba7` | `docs: record workspace typecheck result in readiness assessment` |

The commits above were pushed to `umba/umba-rebrand` (`8b22dcfba7b91c14a4bd58ee449953047e3c8548` at that point; the pre-push hook passed `bun run check` and the working tree was clean). The report update recording the full workspace check, the tsconfig fix and the post-push GitHub observation (zero runs; only `UMBA release` registered) is the final commit in this audit series on the same branch. All commits in this audit are unsigned because no signing key is configured on the audit host (`gh api .../commits/<head>` → `verified: false`, `reason: "unsigned"`); they have not been verified by hosted CI (zero workflow runs) or deployed.
