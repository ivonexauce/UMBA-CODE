# UMBA CODE — Production Readiness Assessment

> **Historical assessment (superseded).** This document records the 15 December
> 2026 pre-publication assessment. The repository is now **public**
> (`ivonexauce/UMBA-CODE`, branch `umba-rebrand`). The current verdict and
> evidence are maintained in
> [`FINAL_PRODUCTION_READINESS_ASSESSMENT.md`](FINAL_PRODUCTION_READINESS_ASSESSMENT.md):
> **public production release NO-GO**, **controlled pilot NOT AUTHORIZED** (the
> earlier “CONDITIONAL GO for a controlled, source-based internal/private pilot”
> statement is superseded by unsigned gates G6–G8 and D1–D5), and **public source
> availability CONDITIONAL GO** pending Phase 22 owner actions.

**Assessment date:** 15 December 2026 (updated after release-engineering, hosting, security and governance hardening)
**Subject:** UMBA CODE ecosystem on branch `umba-rebrand`
**Original audit baseline commit:** `d6f770e565dac5672aa239b7b803afe0a1685fd6` (`d6f770e565`)
**Release-candidate code commit assessed:** `4a5ad1bb03912662c39a0beafd20815603895c15` (`4a5ad1bb03`)
**Repository HEAD at this update:** `a7c98611ce164b42d101c7c4b6b9f8c2f4cc53cf` (`a7c98611`; Phase 6 security remediation merged via PR #1)
**Assessor:** UMBA CODE engineering (internal product/security audit; not an independent certification)
**Repository at assessment:** `https://github.com/ivonexauce/UMBA-CODE` (private, default branch `umba-rebrand`)
**Related documents:** [Installation guide](INSTALLATION.md) · [Deployment guide](DEPLOYMENT.md) · [Implementation roadmap](IMPLEMENTATION_ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [Licensing](LICENSING.md) · [Release runbook](RELEASING.md) · [Release governance](RELEASE_GOVERNANCE.md) · [Security verification plan](SECURITY_VERIFICATION_PLAN.md) · [Incident response](INCIDENT_RESPONSE.md) · [Hardening plan](PRODUCTION_HARDENING_PLAN.md) · [GitHub governance](GITHUB_GOVERNANCE.md) · [Org migration plan](ORG_MIGRATION.md) · [Operations](OPERATIONS.md) · [Release checklist](RELEASE_CHECKLIST.md) · [Owner decision register](OWNER_DECISION_REGISTER.md) · [Security vulnerability register](SECURITY_VULNERABILITY_REGISTER.md)

---

## 1. Verdict

> ### NO-GO for public production launch.
> ### CONDITIONAL GO for a controlled, source-based internal/private pilot only, subject to the conditions in §10.

UMBA CODE is a substantial, mostly implemented engineering platform with green hosted CI, a verified non-publishing release dry run, hosting configuration and a dry-run web deployment workflow. It is **not** yet a distributable or production-ready product. As of 15 December 2026 there are still **no signed binaries or installers, no published container images, no tag or GitHub release, no deployed public website/docs/console/gateway, no protected release environments, and no independent security review**. Publishing is blocked by registry ownership, missing signing credentials, absent protected environments and missing owner authorisation.

| Decision | Scope | Status |
| --- | --- | --- |
| Public production launch | Public downloads, hosted website/docs/console/gateway, public repository, marketing launch | **NO-GO** — blockers in §1.2 |
| Controlled internal/private pilot | Authorised evaluators building from source (locally verified macOS arm64 build or pinned commit), local CLI/TUI with their own provider keys, unpacked Chrome extension, local/private-network gateway | **CONDITIONAL GO** — subject to §10.1 conditions |
| External customer production deployment | Hosted multi-user gateway, SLA-backed support, customer data | **NO-GO** — pending §10.2 gates |

### 1.1 What is genuinely working (local and hosted verification)

- **Brand system and sync:** lion mark in UMBA navy/gold/ivory/black palette; 48 generated assets pass `branding/scripts/check.mjs`; `branding/scripts/sync.mjs` is authoritative and copies/checks 104 files across extension, desktop, PWA, identity, UI favicons, mobile, GitHub card and README banners. GitHub repository metadata/social preview updated. `services/site` remains the retained upstream OpenCode site and is not part of the UMBA distribution.
- **Engine and CLI:** the TypeScript CLI in `packages/cli` runs from source; builds to a standalone macOS arm64 binary (204 MB), installs into a clean directory, serves the authenticated engine API (`401` unauthenticated / `200` authenticated) and removes cleanly from `PATH`. Auto-update is disabled for UMBA builds (`version.ts` guard, 12 upgrade/update tests) so upstream feeds cannot overwrite the product. Hosted `UMBA release` dry-run builds and smoke-tests **five native CLI archives** (linux-x64, linux-arm64, darwin-arm64, darwin-x64, windows-x64) without publishing.
- **Browser stack:** MV3 Chrome extension (11 tests, typecheck, deterministic preview ZIP), local browser bridge (46 tests), browser MCP (16 tests); real-Chrome end-to-end flow passed locally (pairing, extension-ID pinning, allowlist UI, tab picker, content-script read, DOM snapshot, revocation). Hosted CI runs extension tests/build/ZIP checks.
- **DevOps control plane:** 24 tests pass locally and in hosted CI; request/approval/apply separation, production phrase confirmation on a TTY, single apply lock, audit JSONL, MCP surface without approve/apply tools.
- **Agent policy evaluations:** deterministic harness (`evals/`) covers all six agents with six policy probes, rubric guards and a self-test (8 tests, 79 expects); `UMBA evals` runs manually/weekly and passed its hosted self-test. **Live model-backed evaluation is BLOCKED** without approved provider credentials.
- **Gateway:** 26 tests pass, 1 conditional skip; hosted required PostgreSQL integration passes against a real service container; hosted gateway image build, fail-closed startup, Compose smoke, Trivy scan and kind deployment pass. Typecheck clean; substantive controls confirmed by review (scrypt, hashed opaque sessions, HttpOnly cookies + CSRF double-submit, origin checks, RBAC, workspace 404 isolation, curated engine proxy, AES-256-GCM credential encryption, fail-closed first-run configuration). **No image is published or deployed.**
- **Clients and websites:** website (8 pages, 11 tests, 25-file build, strict CSP without inline script/style, real-Chrome smoke with 11 screenshots, catalogue **0 available / 1 preview / 6 planned**); generated docs site (`apps/docs`, 15 documents, clean routes, strict CSP, `robots.txt`, `sitemap.xml`, `build-info.json`, 29 files); web console (12 tests, 15-file build); mobile shell preflight (6 tests, configuration only). Tests/builds pass locally and in hosted CI. Hosting configuration exists under `deploy/web/` and `UMBA web deploy` dry-run produced a 72-file bundle. **Nothing is deployed; all four hostnames return NXDOMAIN.**
- **Hosted CI gate:** `UMBA verify` has seven jobs and passed on the release-candidate commit (`49557176535`, `4a5ad1bb03`; earlier green runs retained). It runs lint/typecheck, action pinning and actionlint over five UMBA workflows, `bun audit`, licence freshness, application tests (including release tooling, docs/web/deploy/config/evals suites), required PostgreSQL integration, native engine/gateway image builds with licence-file assertions, Compose smoke, Trivy container scans, disposable kind deployment, Compose/Helm/Kustomize/kubeconform manifests, Gitleaks and Trivy filesystem scans. Failed intermediate runs are retained.
- **Release engineering and supply chain:** actions pinned by commit SHA (82 references in 5 UMBA workflows), containers by digest, base images pinned by multi-arch digest; deterministic tar/zip packaging and extension `--check-reproducible`; release workflow is dry-run by default and requires typed `PUBLISH <tag>`, protected environment, signing secrets and a publish authorisation; approval/signing hooks fail closed (tested); 16 release tooling tests pass; engine/gateway images and CLI archives include `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json` and `licenses/sbom.cdx.json`; 1,181-package licence inventory and CycloneDX 1.5 SBOM are generated, CI-checked and packaged (211 packages lack a bundled licence file and need legal review); `UMBA verify`, `UMBA release`, `UMBA deploy`, `UMBA web deploy` and `UMBA evals` are all registered active workflows.
- **Governance documentation:** versioning/release channels, approval criteria, rollback, incident response and security verification plan are committed (`docs/RELEASE_GOVERNANCE.md`, `docs/RELEASING.md`, `docs/INCIDENT_RESPONSE.md`, `docs/SECURITY_VERIFICATION_PLAN.md`).
- **Documentation honesty:** availability copy on the website, README, installation/deployment guides and roadmap distinguishes source, local, hosted-CI and production availability; the download catalogue still advertises zero available artefacts.

### 1.2 Why public production launch is NO-GO

| # | Blocker | Evidence |
| --- | --- | --- |
| B1 | **Registry publication and signed release path are blocked.** | Repository owner is the user `ivonexauce`; `gh api user/orgs` is empty and the `umba-consulting-engineers` GitHub org/GHCR namespace is inaccessible (`404`/`403`). No tag, GitHub release, GHCR image, cosign signature or published bundle exists. The `UMBA release` publish path (GHCR push, multi-arch manifest, cosign keyless signing, blob signing, GitHub release creation, `verify-published.ts`) has **never executed**; only the dry run has. Explicit owner publication authorisation is absent. |
| B2 | **No public deployment exists.** | DNS `NXDOMAIN` for `code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com`; HTTPS fails to resolve. `deploy/web/` Caddy configs, atomic deploy script and `UMBA web deploy` dry-run exist, but there is no protected `web-production` environment, host SSH secret, deployed release or live TLS/header probe. Website, docs, console, downloads and gateway are all undeployed. |
| B3 | **No downloadable or signed artifacts.** | Dry-run CLI archives are deliberately unsigned (`signed=false`). No Apple Developer ID/notarisation key, Windows Authenticode certificate/HSM, Linux signing key or Chrome Web Store account exists. `apps/website/src/downloads.json` still has 0 available, 1 preview (Chrome unpacked source flow), 6 planned, 0 artifacts. Desktop installers and mobile native apps do not exist. |
| B4 | **Repository and release governance are partially configured.** | Repository private; latest commits unsigned (`commit.gpgsign` unset, `verified: false`); `umba-rebrand` unprotected (branch-protection API returns `403` on current GitHub plan); GitHub Environments exist (`release`, `staging`, `production`, `web-production`, created 15 Dec 2026) but **cannot have required reviewers** because the plan rejects the protection API; no repository secrets/variables; no staging/production cluster or kubeconfig secrets. Preflight fails closed on publish, but the protection controls cannot be exercised until plan/visibility is resolved. |
| B5 | **Security and compliance work remains open.** | Hosted scans pass the blocking CRITICAL gates but report **22 HIGH dependency advisories** after Phase 13 remediation (21 `tar` via `pacote`, 1 `zod` via `gitlab-ai-provider`), **62 HIGH engine** and **56 HIGH gateway** container findings from the last hosted image scan (0 CRITICAL; images not re-scanned locally); 194 of 1,138 packages have no bundled licence text; no independent penetration test or external security review; live model-backed agent/prompt-injection evaluation is **BLOCKED** (no provider credentials); desktop and mobile are not distributable; gateway production limitations (no MFA/SSO/password reset, per-pod in-memory rate limiter, non-immutable audit) remain open; SSRF is mitigated via `allowPrivateRanges` config, DNS re-resolution and Phase 13 hostname-to-validated-IP pinning with Host/SNI preservation (owner must set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` for the local pilot). |
| B6 | **Production deployment and operational paths are unexercised.** | `UMBA deploy` has never run; no production-like cluster/TLS ingress/multi-replica PostgreSQL/HA/failure-injection tests; hosted kind verifies the SQLite local overlay (PostgreSQL removed), while the enterprise overlay with PostgreSQL and live Helm install/upgrade are not deployed; production overlay now uses `secretKeyRef` for the gateway `DATABASE_URL` (credentials out of ConfigMap) with 3 gateway replicas and RollingUpdate; no live observability/monitoring/on-call/SLA; no production backup/restore test on PostgreSQL. |

### 1.3 Bottom line for decision makers

- **Do not announce general availability, open a public download page, publish releases/images, move the repository to public, or point customers at `code.umbaconsulting.com` yet.**
- **A limited internal/private pilot is reasonable now** from a pinned, CI-verified source commit under the §10.1 conditions, with informed participants, no production/customer data, no public claims, and local/private-network gateway use only.
- **Remaining path to public launch is materially shorter than the original 6–10 week estimate:** hosted CI, release dry-run, licensing/SBOM, security scanning, hosting configuration and governance runbooks now exist. Remaining work is roughly **3–6 weeks plus external lead times** (certificates, store review, GHCR/org ownership, external security review) assuming timely owner decisions and credentials (§10.3). This is a planning estimate, not a tested schedule.

---

## 2. Scope, baseline and method

### 2.1 Scope

The assessment covers the full UMBA CODE ecosystem in `umba-code/`:

1. Brand identity and generated/synced assets (`branding/`).
2. Engine and CLI (`packages/cli`, upstream engine packages) and auto-update guard.
3. Six workforce agent definitions (`.opencode/agent/`) and the `evals/` harness.
4. Desktop application (`packages/desktop`).
5. Chrome extension (`extensions/chrome`), local browser bridge (`packages/browser-bridge`), browser MCP (`packages/browser-mcp`).
6. Web console (`apps/web-console`), generated docs site (`apps/docs`), mobile shell (`apps/mobile`).
7. Website and download centre (`apps/website`) and hosting configuration (`deploy/web/`).
8. Multi-user gateway (`services/gateway`).
9. DevOps control plane (`packages/devops`) and deployment assets (`deploy/{docker,compose,kubernetes,helm}`).
10. CI/CD, release tooling (`script/release/`), security scanning and release governance (`.github/workflows`, repository settings).
11. Licensing/SBOM (`script/licenses.ts`, `licenses/`, `THIRD_PARTY_NOTICES.md`), documentation, installation path and public-availability claims.

Out of scope / not touched: upstream `anomalyco/opencode` repository and `origin` remote; unrelated BCC UHR and BCC eProcurement Docker environments/volumes/networks; repository visibility; branch protection; release creation; DNS/registry/hosting changes; paid services; production deployments.

### 2.2 Method

- Read-only repository/remote inspection (`git`, `gh api`, `gh run list`, `gh release list`, `nslookup`, Docker Hub registry manifest API).
- Local execution of test suites, builds, typechecks, CLI standalone build, clean-environment install/serve/uninstall, real-Chrome extension e2e, website real-Chrome smoke, gateway local tests, evals self-test, release-tooling tests, docs/site/hosting-config tests.
- Hosted GitHub Actions execution and artifact inspection: `UMBA verify` runs, `UMBA release` dry runs, `UMBA web deploy` dry run, `UMBA evals` run; downloaded artifacts (`image-scan-results`, `security-scan-results`, `dependency-audit`, `eval-report`).
- Static security review of gateway auth/session/RBAC/proxy/config code and release/verify/deploy/web/evals workflows.
- Documentation and website reconciliation with honest availability copy, followed by re-running affected checks.
- Classification of every claim into **source code exists**, **local verification**, **hosted CI verification**, and **production availability**.

### 2.3 Evidence baseline and changes during assessment/hardening

The original audit baseline was `d6f770e565...`; the original audit series produced the first readiness report (commits `e702fd650d` through `8b22dcfba7`). Hardening then added branding sync, licence/SBOM tooling, image/kind/Compose CI, release engineering, security scanning, hosting configuration, evals, governance docs and the hosted evidence updates recorded in §13. The release-candidate code commit assessed here is `4a5ad1bb03...`; a documentation-only commit records this updated report on top of it. New commits are unsigned because no signing key exists in the environment; `git log -1 --format=%G?` returned `N`. No visibility, registry, DNS, tag/release, environment or production change was made.

### 2.4 Environment

| Item | Value |
| --- | --- |
| Host | macOS arm64 (Apple silicon) |
| Bun | 1.4.5 |
| Node | v26.8.1 |
| Docker | Local Docker daemon not running during follow-up hardening; container, Compose and kind verification executed in hosted CI instead |
| Rust / Cargo | 1.99.0 |
| GitHub CLI | 2.100.0, authenticated as `ivonexauce` (scopes include `repo`, `workflow`, `read:org`, `gist`) |
| Browsers | Chrome for Testing (cached, used for local smoke/e2e) |
| Kubernetes tooling | `kubectl`, `helm` present locally; disposable kind cluster deleted after prior local run |
| GitHub-hosted runners used | `ubuntu-24.04`, `ubuntu-24.04-arm`, `macos-15`, `macos-26-intel`, `windows-2025` |
| Not available | Provider API keys/budget; Apple Developer ID/notarisation credentials; Windows Authenticode certificate/HSM; Linux signing key; Chrome Web Store developer account; Xcode; Android SDK/emulator; `cosign`, `trivy`, `gitleaks`, `caddy`, `pwsh`, `shellcheck` on host; GHCR org access; branch protection (plan API 403); protected GitHub Environments; production cluster/kubeconfig; DNS/hosting credentials |

---

## 3. Evidence classification

Every status in this report uses four distinct levels. A higher level is never inferred from a lower one.

| Level | Meaning | How verified in this assessment |
| --- | --- | --- |
| **Source code exists** | Implementation is present in the repository | File/diff inspection |
| **Local test verification** | Tests/builds/e2e executed on the audit machine | Commands in §4.1 with observed results |
| **Hosted CI verification** | GitHub Actions executed the workflow on the remote repository | `UMBA verify` run `49557176535` on `4a5ad1bb03` (all 7 jobs success; earlier green runs `49553130598`, `49555025675`, `49545996431`, `49544530401`); `UMBA release` dry-run runs `49557183147` on `4a5ad1bb03` and `49555037046` on `05d3d0d080` (all build/assembly jobs success, publish skipped); `UMBA web deploy` dry-run `49552172791`; `UMBA evals` `49552179110`. Declared workflows: `.github/workflows/umba-{verify,release,deploy,web-deploy,evals}.yml`. |
| **Production availability** | Reachable by real users at a production URL, or published as a downloadable/stored signed artifact | DNS + HTTPS checks, release/tag/image/store checks; **none exist for website, docs, console, gateway, signed CLI/desktop/mobile, container registry or Chrome Web Store** |

**UNVERIFIED** means no reliable evidence exists; it does not mean broken, and it is never counted as working. Local tests are evidence of local behaviour only; they do not substitute for hosted CI, staging/production deployment or independent security review. A green dry-run is **not** a published release.

---

## 4. Verification results (executed 15 December 2026)

### 4.1 Automated test and build matrix (local)

| Area | Command | Observed result | Level |
| --- | --- | --- | --- |
| Branding assets | `cd branding && node scripts/check.mjs` | `verified 48 brand assets` | Local pass; hosted CI verified (Application tests) |
| Branding sync | `node branding/scripts/sync.mjs --check` (generate/sync) | 48 generated assets; 104 files copied/checked across downstream surfaces | Local pass; hosted CI verified |
| Dependency lockfile | `bun install --frozen-lockfile` | Frozen install succeeds (`1046 installs across 1403 packages` in audit baseline; workspace includes `services/gateway`) | Local pass; hosted CI verified |
| Root lint and typecheck | `bun run check` | Exit 0; **39/39 typecheck tasks pass**; pre-existing upstream lint warnings only | Local pass; hosted CI verified |
| Licence inventory/SBOM | `bun run licenses:check` | Passes; 1,181 packages inventoried (211 without bundled licence file); CycloneDX 1.5 SBOM valid | Local pass; hosted CI verified |
| Website tests | `cd apps/website && bun test` | **11 pass, 0 fail**, 228 expects, 2 files | Local pass; hosted CI verified |
| Website build check/build | `bun run build.ts --check && bun run build.ts` | `built 25 files` (0 available, 1 preview, 6 planned) | Local pass; hosted CI verified |
| Website real-Chrome smoke | `UMBA_CHROME=… bun run scripts/smoke-web.ts` | All 8 pages + web-console login view rendered; 11 screenshots; zero page/console errors | Local pass (real Chrome) |
| Docs site (`apps/docs`) | `bun test && bun run build.ts --check` | **3 pass, 0 fail**, 452 expects; 15 documents, 29 files; clean routes, strict CSP, excludes `AGENTS.md` | Local pass; hosted CI verified |
| Hosting config (`deploy/web`) | `bun test`; `bash -n deploy.sh` | **9 pass, 0 fail**, 77 expects; Caddy config headers/CSP/TLS/routes/healthz, deploy script syntax | Local pass; hosted CI verified |
| Web console | `cd apps/web-console && bun test && bun run build.ts --check && bun run build.ts` | **12 pass, 0 fail**, 25 expects; `built 15 files` | Local pass; hosted CI verified |
| Mobile shell | `cd apps/mobile && bun test && bun run check` | **6 pass, 0 fail**, 8 expects; Capacitor preflight passed (shell config only) | Local pass; hosted CI verified |
| Browser bridge | `cd packages/browser-bridge && bun test` | **46 pass, 0 fail**, 301 expects, 3 files | Local pass; hosted CI verified |
| Browser MCP | `cd packages/browser-mcp && bun test` | **16 pass, 0 fail**, 171 expects, 2 files | Local pass; hosted CI verified |
| DevOps | `cd packages/devops && bun test` | **24 pass, 0 fail**, 73 expects, 1 file | Local pass; hosted CI verified |
| Gateway unit/integration | `cd services/gateway && bun test` | **26 pass, 1 skip, 0 fail**, 151 expects, 5 files (PostgreSQL test conditionally skipped without DB URL) | Local pass; hosted CI verified including required PostgreSQL job |
| Gateway typecheck | `bun run typecheck` | No type errors in 22 files | Local pass; hosted CI verified |
| Gateway PostgreSQL adapter | Disposable `postgres:17.6`; `UMBA_TEST_POSTGRES_URL=… bun test test/postgres.test.ts` | **1 pass, 0 fail**, 4 expects | Local pass; hosted CI verified |
| Chrome extension | `bun test && bun run build.ts --check && bun run build.ts --zip`; `--check-reproducible` | **11 pass, 0 fail**, 100 expects; manifest/HTML/5 bundles validated; deterministic preview ZIP | Local pass; hosted CI verified |
| Chrome extension real-Chrome e2e | `UMBA_CHROME=… bun run scripts/e2e-chrome.ts` | Pairing, allowlist, pinning, tab lending, content read, DOM snapshot, revocation passed | Local pass (real Chrome) |
| CLI source/build | `bun run --cwd packages/cli src/index.ts --version/--help`; `script/build.ts --single --skip-web-ui` | Source runs; standalone macOS arm64 build 204 MB; clean-env `--version`/`--help`; authenticated `serve` 401/200; uninstall clears PATH | Local pass (macOS arm64); hosted dry-run builds all five targets |
| CLI auto-update guard | `cd packages/cli && bun test test/upgrade.test.ts` (and smoke CLI) | **12 pass**; `version.ts` detects UMBA builds and blocks upgrade/inspect/check with a clear message | Local pass; smoke CLI verified |
| Agent evals harness | `cd evals && bun test`; self-test | **8 pass, 0 fail**, 79 expects; six probes across six agents; rubric guards; `SELF_TEST_PASSED`; real mode report status `BLOCKED` with skipped cases | Local pass; hosted `UMBA verify` + `UMBA evals` verified |
| Release tooling | `cd script/release && bun test`; `bash script/release/test-signing-hooks.sh` | **16 pass, 0 fail**, 59 expects; deterministic archives, manifest/checksum verification, tamper/unsigned/dry-run rejection; signing hooks fail closed on missing secrets | Local pass |
| Action pinning | `bun script/check-actions-pinned.ts` | Passed: **82 references in 5 UMBA workflows**; containers pinned by digest; hosted actionlint passes | Local pass; hosted CI verified |

**Test totals:** all suites listed passed locally with 0 failures and 1 conditional skip (gateway PostgreSQL unit test; its adapter test passed separately with a real service container in hosted CI). Additional local evidence includes extension preview ZIP checksum/reproducibility, CLI clean-install/upgrade/uninstall smoke, signing-hook fail-closed tests, website smoke and branding checks. No test was fabricated or mocked into a pass.

### 4.2 Hosted CI, release, hosting, repository and DNS evidence

| Check | Command / endpoint / run | Observed | Classification |
| --- | --- | --- | --- |
| Repository visibility/refs | `gh repo view ivonexauce/UMBA-CODE --json visibility,isPrivate,defaultBranchRef,isFork`; `git ls-remote --heads/tags umba` | `PRIVATE`, `isPrivate: true`, `isFork: false`, default `umba-rebrand`; only `umba-rebrand` branch; no tags; `origin` remains upstream `anomalyco/opencode`, `umba` is `ivonexauce/UMBA-CODE` | Verified 15 Dec 2026 |
| Releases / deployments / environments | `gh release list`; `gh api .../environments`; repo secrets/variables APIs | No GitHub releases; GitHub Environments created (`release`, `staging`, `production`, `web-production`) but **protection rules cannot be added** — plan API returns 404/403 ("Upgrade to GitHub Pro or make this repository public"); no repository secrets or variables; no deployments | Verified — environments exist; required reviewers **BLOCKED** by plan |
| Branch protection / commit signing | `gh api repos/ivonexauce/UMBA-CODE/branches/umba-rebrand`; commit API; local `git log -1 --format=%G?` | `protected: false`; protection API returns `403` ("Upgrade to GitHub Pro or make this repository public"); latest commits `verified: false`, `reason: "unsigned"`; `commit.gpgsign`/`user.signingkey` unset | Verified — governance blocker |
| Registered workflows | `gh api .../actions/workflows` | Five active UMBA workflows: `UMBA verify`, `UMBA release`, `UMBA deploy`, `UMBA web deploy`, `UMBA evals` | Verified |
| `UMBA verify` hosted runs | Runs `49614045170` (`a7c98611`), `49584002591` (`562d9cd6c7`), `49563663381` (`6e8a5fb909`), `49557176535` (`4a5ad1bb03`), `49555025675` (`05d3d0d080`), `49553130598` (`deff540bdd`), `49545996431` (`26d2ef86d5`), `49544530401` (`62da27ac94`) | **All 7 jobs success**: Lint/typecheck/dependency audit; Application tests; Gateway PostgreSQL integration; Compose/Kubernetes/Helm manifests; Container images and Compose; Secret and vulnerability scan; Kubernetes deployment (kind). Earlier failed run `49552102602` retained and fixed | **Hosted CI verified** |
| `UMBA verify` scan artifacts | Download `image-scan-results`, `security-scan-results`, `dependency-audit`, `eval-report` from `49557176535` / `49553130598` / `49614045170` | Gitleaks clean; Trivy filesystem scan clean (0 CRITICAL); Trivy images: **0 CRITICAL**, engine **62 HIGH**, gateway **56 HIGH** (last hosted image scan `49614045170`; no Docker locally to re-scan); eval report self-test passes, real mode `BLOCKED`. Local Phase 13 re-measurement on branch HEAD: `bun audit` **0 critical, 22 high, 18 moderate, 2 low**; Gitleaks 8.30.1 clean on `git archive HEAD`; Trivy 0.77.0 FS **0 CRITICAL**, 21 dependency HIGH (`tar` in `bun.lock`), 35 inherited Dockerfile misconfigurations, 0 secrets; helper deploy lockfiles remediated | **Hosted CI verified on older commits; Phase 13 local verification only** (HIGH findings tracked blockers) |
| `UMBA release` dry run | Runs `49557183147` attempt 2 (`4a5ad1bb03`) and `49555037046` (`05d3d0d080`), `publish=false`, `tag=v2.5.1-umba.1` | **Success**: validate inputs; registry/environment preflight (warn only in dry run); verify candidate; four native image builds (engine/gateway × amd64/arm64, dry-run load, no push); five native CLI builds + clean install/upgrade/uninstall smoke (linux-x64/arm64, darwin-arm64/x64, windows-x64); extension preview archive; manifest assembly/verification (`release-manifest.json`, `SHA256SUMS`, `DRY-RUN.txt`); **Publish release skipped** (attempt 1 cancelled mid-run; attempt 2 succeeded) | **Hosted CI verified (dry-run only, no publication)** |
| `UMBA release` failure history | Runs `49553139610`/`49555037046` history | `49552165548` failed actionlint (fixed in `deff540bdd`); `49553139610` cancelled after Windows CLI failed extracting `D:\` with GNU tar (fixed in `05d3d0d080` using PowerShell `Expand-Archive` and `macos-15` arm64 runner); `49557124863` cancelled accidental dispatch on old HEAD; failures fixed, tests added, valid runs retained | Verified history |
| `UMBA web deploy` dry run | Run `49552172791` (`fe30d55b66`), `deploy=false` | **Success**: plan validated dry-run; built website/console/docs + hosting bundle/manifest (72 files); deploy job skipped; no host/DNS/Caddy change | **Hosted CI verified (dry-run only)** |
| `UMBA evals` hosted | Run `49552179110` (`fe30d55b66`) | **Success**: harness tests + deterministic self-test passed; real model evaluation `BLOCKED` without `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL`; artifact `eval-report` retains `BLOCKED` status | **Hosted CI verified (self-test only; live blocked)** |
| Workflow syntax/pinning | `script/check-actions-pinned.ts`; hosted actionlint job | 82 action references pinned in 5 workflows; container actions by digest; base images pinned by digest; actionlint passes hosted on `49557176535` | Local + **hosted CI verified** |
| Registry / GHCR | `gh api user/orgs`; repo/GHCR checks | Authenticated user has no orgs; `umba-consulting-engineers` org/namespace `404`/`403`; no images/tags published; no GitHub release | Verified — publication **BLOCKED** |
| DNS | `nslookup <host> 8.8.8.8` | `code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com`, `downloads.code.umbaconsulting.com`: **NXDOMAIN**; apex `umbaconsulting.com` resolves | Verified — **no production hosting** |
| HTTPS availability | `curl https://code.umbaconsulting.com/` | Could not resolve host (`http_code=000`) | Verified — not accessible |
| Desktop artifacts | `packages/desktop/target`; workspace search | No current target directory; prior local macOS arm64 debug build/`--help` record (14 Dec 2026) retained as prior local evidence only; not re-executed; omitted from release bundle | Prior local evidence only; current binary UNVERIFIED |
| Container images | Hosted verify runs | Engine/gateway images built natively, run fail-closed/health/auth checks, Compose smoke passes, licence/notice files asserted present in both images, Trivy scanned; no image published to any registry | Local earlier + **hosted CI verified**; registry UNVERIFIED |

### 4.3 Checks not executed / UNVERIFIED

- **Release publish path:** GHCR image push, multi-arch manifest creation, cosign keyless signing, blob signing, GitHub release creation, `verify-published.ts` clean-environment pull/smoke, and post-publish verification.
- **Signing credentials:** Apple Developer ID signing/notarisation/stapling, Windows Authenticode signing/verification, Linux signing key/GPG verification; signing hooks tested only for fail-closed behaviour locally; no signed artifact exists.
- **Protected governance:** branch protection (API 403 on current plan), signed commits, protected GitHub Environments exist (`release`, `staging`, `production`, `web-production`) but required reviewers cannot be added (plan API 404/403); repository secrets/variables for release/deploy/web not configured.
- **Production deployment:** `UMBA web deploy` with `deploy=true`/approval, DNS/TLS/security-header/monitoring live verification; `UMBA deploy` against any cluster; production ingress/TLS; three-replica gateway/live PostgreSQL HA; Helm live install/upgrade; enterprise overlay (engine+gateway+PostgreSQL) in kind; failure injection, load/soak, PostgreSQL backup/restore.
- **Model-backed evaluation:** live model tasks, prompt-injection resistance and permission-boundary tests with provider credentials; interactive `opencode auth login` and TUI session in a clean environment.
- **Distribution:** Chrome Web Store submission/review; desktop installers/Windows/Linux builds/visual branded smoke; mobile native projects/signing/store submissions; update feed.
- **Security/compliance:** independent penetration test, external security review, legal review of licences/trademark/attribution/public legal pages, HIGH dependency/container advisory triage or accepted exceptions, resolution/legal review of 211 packages without bundled licence text.
- **Reproducibility:** byte-identical two-build CLI binary hash comparison and container image reproducibility; deterministic archives and extension ZIP only.
- **Other:** authenticated web-console smoke (`UMBA_E2E_PASSWORD` not supplied); real-Chrome e2e is local evidence only; local Docker daemon not running during follow-up (image/Compose/kind evidence is hosted CI).

---

## 5. Component status matrix

Legend: **Yes** = exists/verified; **No** = absent; **Local** = local verification only; **Hosted** = hosted CI verification; **UNVERIFIED** = no evidence; **BLOCKED** = external dependency/authorisation missing.

| Component | Source code exists | Local verification (15 Dec unless noted) | Hosted CI | Production availability | Key gaps / notes |
| --- | --- | --- | --- | --- | --- |
| Branding & assets (`branding/`) | Yes | 48 generated assets verified; 104 files synced across downstream surfaces; lion/light/mono/lockup/favicons/OG/8K masters | Verified (`UMBA verify` Application tests) | N/A (internal assets) | Desktop residual upstream glyphs/Easter egg; `services/site` retained upstream site; signed installer resources pending. |
| Engine & CLI (`packages/cli`, engine packages) | Yes | Source `--version`/`--help`; standalone macOS arm64 build; clean-env install/serve auth 401/200; manual uninstall; auto-update disabled guard (12 tests) | Verified: application tests; `UMBA release` dry-run builds + smokes five native CLI targets (unsigned archives) | **No** signed binaries, package channels or update feed | Publish path/notarisation/Authenticode BLOCKED; upstream `install` script still installs upstream OpenCode (warned); upstream `opencode upgrade/uninstall` not used. |
| Six agents (`.opencode/agent/architect,engineer,reviewer,security,operator,docs`) | Yes | Definitions/permissions previously verified through engine API (14 Dec); deterministic policy probes cover all six; no live model calls | `UMBA verify` application tests + `UMBA evals` self-test (run `49552179110`) | Not distributed separately | Live model-backed evaluations and prompt-injection tests **BLOCKED** (no provider credentials); deterministic probes are not a substitute. |
| Agent evals harness (`evals/`) | Yes | 8 tests / 79 expects; six probes; rubric guards (`affirmsReady`/`affirmsAvailable`); `SELF_TEST_PASSED`; real mode `BLOCKED` | Verified in `UMBA verify` application tests and `UMBA evals`; artifact `eval-report` keeps `BLOCKED` | N/A (evaluation harness) | Requires approved `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL` for real mode; no provider contacted. |
| Desktop (`packages/desktop`) | Yes | Prior local macOS arm64 debug build + `--help` (14 Dec); not rebuilt 15 Dec; no retained target | Not executed (omitted from release bundle) | **No** installers or signed builds | Windows/Linux builds, visual branded smoke, installer/notarisation/Authenticode absent; updates disabled at compile time; residual glyphs; dead configured links. |
| Chrome extension (`extensions/chrome`) | Yes | 11 tests; manifest/HTML/5 bundles check; deterministic preview ZIP; real-Chrome e2e passed | Verified tests/build; deterministic preview ZIP packaged in dry-run bundle | **Preview only** — build & load unpacked in Chrome 116+; not on Chrome Web Store | No Web Store account/listing/review/signing key; preview ZIP is not a published download. |
| Local browser bridge (`packages/browser-bridge`) | Yes | 46 tests; real-Chrome e2e pairing, pinning, allowlist, tab lending, revoke | Verified application tests | Local developer tool; no hosted service | Loopback-only; no independent review. |
| Browser MCP (`packages/browser-mcp`) | Yes | 16 tests; stdio MCP surface | Verified application tests | Local developer tool | Same trust boundary as bridge; no hosted verification. |
| Web console (`apps/web-console`) | Yes | 12 tests; build (15 files); login view rendered in real-Chrome smoke | Verified tests/build; included in web-deploy dry-run bundle | **No** — `app.code.umbaconsulting.com` NXDOMAIN | Read-only console slice; authenticated smoke optional not run; not served by gateway. |
| Docs site (`apps/docs`) | Yes | 3 tests / 452 expects; build produces 29 files/15 documents; strict CSP, no inline JS/CSS, clean routes, robots/sitemap/build-info | Verified tests/build in `UMBA verify`; included in web-deploy dry-run bundle | **No** — `docs.code.umbaconsulting.com` NXDOMAIN | Generated from `docs/*.md` excluding `AGENTS.md`; not deployed. |
| Mobile (`apps/mobile`) | Shell config only | 6 tests; Capacitor preflight passed | Preflight tests pass in `UMBA verify` | **No** — planned | No generated native projects, SDK/Xcode, signed AAB/IPA or store listings. |
| Website & download centre (`apps/website`) | Yes | 11 tests; build 25 files; 8 pages; real-Chrome smoke 11 screenshots zero errors; strict CSP, no inline JS/CSS; catalogue 0 available/1 preview/6 planned | Verified tests/build in `UMBA verify`; included in web-deploy dry-run bundle (run `49552172791`, 72 files) | **No** — `code.umbaconsulting.com` NXDOMAIN | Not deployed; host-level response headers configured in `deploy/web/` but not live-verified; zero artifacts advertised. |
| Hosting config/deploy (`deploy/web/`) | Yes | 9 tests / 77 expects: Caddy hosts, automatic HTTPS, HSTS, CSP `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, referrer/permissions policy, `/healthz`, cache headers, no browse, atomic symlink deploy, persistent downloads; `bash -n deploy.sh` | Tests/build/config included in `UMBA verify`; dry-run deploy workflow run `49552172791` built bundle + manifest | **No** — hosts NXDOMAIN; no host/SSH secrets or `web-production` environment | Live TLS/headers/probe/monitoring **UNVERIFIED**; deploy never executed; DNS/hosting requires owner authorisation. |
| Release tooling (`script/release/`) | Yes | 16 tests / 59 expects; deterministic archives; manifest/checksum/SHA verification; tamper/unsigned/dry-run rejection; signing hooks fail closed; deterministic extension check | `UMBA verify` release tooling tests; `UMBA release` dry-runs assemble/verify bundle (runs `49555037046`, `49557183147`) | **No** published bundle/tag/release | Publish path, cosign, notarisation/Authenticode and `verify-published.ts` never executed; GHCR ownership and signing credentials BLOCKED. |
| Gateway (`services/gateway`) | Yes | 53 pass/1 skip (206 expects) after Phase 13; typecheck 23 files; disposable PostgreSQL adapter test pass; local image/Compose checks recorded earlier; SSRF hardening: `isPrivateAddress()` RFC1918/IPv6 ULA detection, `allowPrivateRanges` config option, DNS re-resolution plus hostname-to-validated-IP pinning with Host/SNI preservation; 26 security tests | Verified locally: unit tests, required PostgreSQL integration, image build/fail-closed, Compose smoke, Trivy scan, kind deployment; hosted verification only on `212f38fb4b` | **No** — undeployed; no published image; code HEAD not hosted-verified | Production limitations: no MFA/SSO/password reset, per-pod in-memory limiter, no session rotation, non-immutable audit; `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` required for the local pilot; live multi-replica/HA untested; GHCR target unreachable. |
| DevOps control plane (`packages/devops`) | Yes | 24 tests (request/approve/apply, phrase gate, lock, adapters, redaction, MCP no approve/apply) | Verified application tests | Local control plane; no hosted service | Apply path against real cluster not exercised; no external audit/signing of operation logs. |
| Deployment assets (`deploy/{docker,compose,kubernetes,helm}`) | Yes | Images/Compose/kind/backup/restore/rollout/rollback/gateway local checks; manifests render; kubeconform validated; base images pinned by digest; engine/gateway images include licence/notice/SBOM files | Verified: Compose/Kubernetes/Helm manifests; image build/Compose smoke; kind local overlay; release dry-run native image builds (engine+gateway × amd64/arm64); `kubectl kustomize` renders local/staging/production overlays; Helm template renders with gateway enabled; production overlay now injects `UMBA_GATEWAY_DATABASE_URL` via `secretKeyRef` (no credentials in ConfigMap) with 3 gateway replicas and RollingUpdate | **No** production deployment or registry images | Hosted kind uses SQLite local overlay, not enterprise PostgreSQL overlay/Helm live install; production TLS ingress/three-replica/HA/failure injection untested; `UMBA deploy` never run; production environment/reviewers absent (environments created but required reviewers blocked by plan) |
| CI/CD & release (`.github/workflows`) | Yes | All five workflow YAML valid; action pinning check passes; failed runs fixed and retained | **Active and verified**: `UMBA verify` all 7 jobs green; `UMBA release` dry-run green; `UMBA web deploy` dry-run green; `UMBA evals` green; `UMBA deploy` defined but never executed | **No** releases/tags/registry images/deployments | Publish/deploy jobs require GHCR ownership, protected environments, secrets, signing credentials and owner authorisation; commits unsigned/branch unprotected. |
| Licensing & compliance (`LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, `licenses/`, `docs/LICENSING.md`) | Yes | Upstream MIT intact; 1,181-package inventory; CycloneDX 1.5 SBOM; notices; `licenses:check` passes; packaged into images and CLI archives | Verified `licenses:check` in `UMBA verify` and `UMBA release` verify; image-file assertion step passes in hosted image job | No public legal pages deployed; no published artefacts | 211 packages lack bundled licence file (needs legal review); independent legal review, public `/legal/*`, desktop/mobile notices, published per-artifact signatures pending. |
| Installation & docs (`README.md`, `docs/INSTALLATION.md`, docs reconciliation) | Yes | Commands executed on macOS arm64; website/docs content matches hosted evidence; docs site generated; tests/build pass locally and hosted | Docs/website tests pass in `UMBA verify`; docs included in web-deploy dry-run | **No** hosted docs/website (NXDOMAIN) | Linux/Windows local host install not executed on this Mac (hosted native dry-run builds/smokes exist); live hosted docs unavailable. |
| Release governance (`docs/RELEASE_GOVERNANCE.md`, `RELEASING.md`, `INCIDENT_RESPONSE.md`, `SECURITY_VERIFICATION_PLAN.md`) | Yes | Runbooks, versioning/channels, approval criteria, rollback/incident response, security test matrix and pentest scope committed; tests/doc checks pass | Not applicable (documentation) | N/A | Protected environments, signing credentials, registry ownership, external review and owner authorisation remain **BLOCKED**. |

---

## 6. User-supplied findings — evidence, integration and status

Each finding records the original evidence, what changed, local/hosted verification, actual production availability, risk and required action.

### Finding 1 — Root README still carries OpenCode branding, upstream links and badges

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `README.md` was upstream: upstream hero, badges, `opencode.ai`/npm install instructions, Discord/X links. Related stale branding in `NOTICE`, `docs/LICENSING.md`, `apps/website/src/licensing.html`. |
| Source change / status | **Fixed in source and kept current.** UMBA CODE README with lion OG image, honest status, source CLI install, component table, docs links, MIT attribution and upstream-translation disclaimer; `SECURITY.md`, `NOTICE`, licensing docs/site updated to “lion mark”; root `install` header warns it is the upstream installer; upstream translated READMEs/CONTRIBUTING/CHANGELOG remain upstream and are labelled. README status block updated for hosted CI/dry-run/web/evals and blockers. |
| Local verification | README checked for absence of upstream install commands except warning text; website tests/build pass; branding check passes; docs tests pass. |
| Hosted CI | **Verified** — branding/website/docs tests and build checks pass in `UMBA verify` (e.g. run `49557176535`). No dedicated markdown link checker exists. |
| Production availability | N/A — repository private; no public docs site exists. |
| Risk / severity | **Medium → Low in source.** Residual: root `package.json` name/description upstream for compatibility; upstream translations/CONTRIBUTING/CHANGELOG; desktop dead links. |
| Recommended action | Review README/translation decision before making repository public; add docs link check to CI if desired; keep attribution/trademark boundary in every release. |

### Finding 2 — Native CLI README says the Rust binary does not ship; recommended UMBA CLI install path

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `packages/cli-rs/README.md` says `opencode-native` does not ship yet; root `install` and package instructions point to upstream feeds; `opencode --help` preserves upstream identifiers. |
| Source change / status | **Fixed in documentation/source guidance and extended by release dry run.** `docs/INSTALLATION.md` recommends building TypeScript CLI from `packages/cli` with Bun 1.4.5 and forbids `packages/cli-rs`, upstream curl/npm/Homebrew/AUR/Nix/mise, root `./install`, and upstream `opencode upgrade/uninstall` for UMBA. Root README, website docs and `packages/cli-rs/README.md` warn; UMBA builds disable auto-update and block upstream upgrade/inspect/check. |
| Local verification | Standalone macOS arm64 build, clean-env `--version`/`--help`, `serve` auth 401/200, uninstall, auto-update guard tests (12) pass; frozen install passes. |
| Hosted CI | **Verified** — `UMBA verify` application/CLI tests pass; `UMBA release` dry-runs `49555037046`/`49557183147` build and smoke-test native CLI archives for linux-x64/arm64, darwin-arm64/x64 and windows-x64 without publishing. |
| Production availability | **No signed CLI binary, package channel, installer or update feed exists.** Dry-run archives are unsigned (`signed=false`). |
| Risk / severity | **High → Medium** after docs/guard/release dry-run. Residual: `packages/cli-rs` still present; root `./install` still executes upstream install if run; no published UMBA release channel; publishing BLOCKED on signing/registry/authorisation. |
| Recommended action | Authorise and provision signing credentials; publish signed standalone CLI archives with checksums/SBOM; verify published install/upgrade/uninstall from clean environments; verify `opencode auth login`/TUI with real credentials. |

### Finding 3 — Download manifest has no available artifacts; Chrome is preview; all other channels planned

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `apps/website/src/downloads.json`: 0 available; Chrome preview detail said “Chrome 120 or later” vs manifest `minimum_chrome_version: "116"`; 6 planned; 0 artifacts. |
| Source change / status | **Kept honest and consistency fixed.** `downloads.json` updated to `2026-12-15`, Chrome detail “Manifest V3, Chrome 116 or later”; counts remain 7 platforms, 0 available, 1 preview, 6 planned, 0 artifacts. Download page links to source CLI docs and renders no button for non-existent artefacts; website releases/docs/support copy reconciled with hosted dry-run evidence. |
| Local verification | Website tests 11 pass; build `0 available, 1 preview, 6 planned`; real-Chrome smoke assertions pass. |
| Hosted CI | **Verified** — website tests/build pass in `UMBA verify`; `UMBA web deploy` dry run built the 72-file bundle without deploying or changing the catalogue. |
| Production availability | **No download centre deployed** (`code.umbaconsulting.com` NXDOMAIN); **zero downloadable artifacts** exist anywhere. |
| Risk / severity | **Low for honesty / High for launch readiness.** No false download button, but no non-developer install path; extension is unpacked preview only. |
| Recommended action | Keep 0-available until real signed artefacts exist at verified HTTPS URLs; after publishing, add artefacts with SHA-256, size, signature, SBOM, notices and Chrome Web Store link, then update statuses and website tests. |

### Finding 4 — Repository is currently private

| Dimension | Detail |
| --- | --- |
| Evidence | `gh repo view` → private, default `umba-rebrand`, `isFork: false`; only remote branch `umba-rebrand`; no remote tags. |
| Source change / status | **Unchanged by design** — visibility change requires owner authorization; no visibility/access setting touched. Docs/website state repository is private and links are for authorised collaborators. |
| Local verification | Local remotes intact; `origin` remains upstream `anomalyco/opencode`; `umba` points to `ivonexauce/UMBA-CODE`; hardening commits pushed only to `umba` (`4a5ad1bb03` current code commit). |
| Hosted CI | **Verified** — five workflows registered and executed; repository remains private. |
| Production availability | **Private/not accessible publicly.** |
| Risk / severity | **High for any public launch** — external users cannot obtain source; public issue/advisory links fail; store reviewers/contractors lack access; Medium benefit for controlled pilot. |
| Recommended action | Owner decision on visibility only after §10.2 gates (legal/trademark review, secrets/signing audit, branch protection/signed commits, CI green, downstream services ready). Distribute only to named pilot participants with access until then. |

### Finding 5 — No GitHub Actions workflow runs were visible

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline: `gh run list` empty; `actions/runs` `total_count: 0`; only `UMBA release` registered after initial push; verify/deploy 404; local `bun.lock` lacked `services/gateway`. |
| Source change / status | **Resolved for hosted execution.** Lockfile fixed; seven-job `UMBA verify` rewritten and hardened (required PostgreSQL integration, no masked gates, pinned actions/containers, Gitleaks, Trivy FS/image scans, kind, Compose/Helm/Kustomize/kubeconform, licence freshness, release/docs/web/evals tests); `UMBA release` reworked dry-run/publish with native image/CLI matrix and bundle verification; `UMBA deploy`, `UMBA web deploy`, `UMBA evals` added; actionlint findings and runner-disk failures fixed in `deff540bdd`; Windows tar failure fixed in `05d3d0d080`; base images pinned/gateway notices added in `4a5ad1bb03`. |
| Local verification | All local suites/builds in §4.1 pass; workflow YAML parses; action pinning check passes (82 references in 5 workflows). |
| Hosted CI | **Verified** — runs `49614045170` on `a7c98611`, `49581549592` on `562d9cd6c7`, `49563663381` on `6e8a5fb909`, `49557176535` on `4a5ad1bb03`, `49555025675` on `05d3d0d080`, `49553130598` on `deff540bdd`, `49545996431` on `26d2ef86d5`, `49544530401` on `62da27ac94` all 7 verify jobs success; release dry-runs `49557183147`/`49555037046` success with publish skipped; web-deploy dry-run `49552172791` success; evals `49552179110` success (self-test; real BLOCKED). Failed runs `49552102602`, `49552165548`, `49553139610`, `49557124863` retained/cancelled and fixed. |
| Production availability | No release/tag/image/deployment produced by CI. Publish and deploy jobs remain unexecuted/blocked (see B1–B6). |
| Risk / severity | **Medium residual** (was High/release blocker for CI execution) — hosted verification works and dry-run packaging/release plumbing is proven; publication/deployment paths and protections remain unexecuted/blocked. |
| Recommended action | Configure protected Environments/required reviewers, resolve GHCR org ownership, provision signing credentials, authorise publish, execute publish in protected environment, then verify published images/artifacts from a clean environment; execute staging deploy before any production deploy. |

### Finding 6 — Latest commit is unsigned and the branch is unprotected

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline `d6f770e565...` verified false/unsigned; `commit.gpgsign`/`user.signingkey` unset; branch protected false/protection disabled. Current hardening commits also unsigned; branch protection API now returns `403` on current plan; GitHub Environments `total_count: 0`; no repo secrets/variables. |
| Source change / status | **Not changed** — no signing key or repo admin/plan authorization. No force-push or history rewrite. Protected release/web/deploy environment checks implemented in code but cannot be exercised. |
| Local verification | `git log -1 --format=%G?` = `N`; git config confirms no signing key; `check-environment.ts` tests verify fail-closed on missing reviewers. |
| Hosted CI | **Verified gap** — workflows preflight warns in dry run / fails closed on publish if environment/reviewer unavailable; branch protection API 403 and environments 0 recorded. |
| Production availability | Governance gap affecting any public release/trust chain. |
| Risk / severity | **High / release blocker for public production; Medium for private pilot.** Unsigned commits prevent provenance verification; unprotected branch allows force-push/deletion/unreviewed pushes; missing environments prevent independent release approval. |
| Recommended action | Generate/register org signing key (SSH/GPG), configure `commit.gpgsign`/`user.signingkey`, sign new release commits/tags; enable branch protection/ruleset (PR review, signed commits, required checks, no force-push/deletion); create protected `release`, `staging`, `production`, `web-production` environments with required reviewers and secrets; upgrade repo plan or make repo public only with owner authorisation; document historical unsigned commits. |

### Finding 7 — Inconsistent branding and deployment completion claims across roadmap/deployment docs

| Dimension | Detail |
| --- | --- |
| Evidence | Baseline inconsistencies across roadmap/deployment/desktop branding/licensing/website/gateway docs and claims (arch mark, stale completion ticks, local-only Phase 15, nonexistent licence tooling, muted CI language, gateway Compose instructions, unresolved desktop links). |
| Source change / status | **Reconciled in source and updated again for hardening.** Updated README, implementation roadmap (phases, availability, Phase 12–15 statuses, next actions), deployment guide (hosting/release workflow/availability/blockers), installation guide (platform matrix, source vs hosted dry-run, gateway), licensing (inventory/SBOM/notices implemented; legal review/211 packages gap), `services/gateway/README.md`, release/security/hardening/governance docs, website pages (index/docs/releases/support), website README, desktop branding doc and NOTICE. Reconciled docs/website state hosted CI/dry-run evidence without claiming publication. |
| Local verification | Website 11 tests, build 25 files, real-Chrome smoke (8 pages + console, 11 screenshots, zero errors); docs 3 tests/452 expects and build; deploy/web 9 tests/77 expects; release 16 tests; stale phrase grep checked; docs/README/lib tests pass. |
| Hosted CI | **Verified** — docs/website/deploy-config tests and builds pass in `UMBA verify`; dry-run web bundle includes them. |
| Production availability | Documentation/website only in source; no public site/domain. |
| Risk / severity | **Medium → Low in source.** Residual: historical `docs/REBRANDING_AUDIT.md` retained; upstream translations/CONTRIBUTING/CHANGELOG remain upstream; desktop links to `code`/`docs.code` remain unresolved until deployment; root metadata upstream. |
| Recommended action | Keep status blocks/evidence levels updated per change; retain release-checklist gate for docs/roadmap/website honesty; resolve upstream metadata/translation decision before public repo. |

### Finding 8 — Verify whether `code.umbaconsulting.com` is actually deployed/accessible

| Dimension | Detail |
| --- | --- |
| Evidence | `nslookup code.umbaconsulting.com 8.8.8.8` → NXDOMAIN; same for `app.code.`, `docs.code.`, `downloads.code.`; apex resolves; `curl https://code.umbaconsulting.com/` → could not resolve host. No GitHub environments/deployments; only local `apps/*/dist` builds exist. |
| Source change / status | **Verified as NOT deployed; hosting preparation added in source only.** `deploy/web/` provides Caddy configs for four hosts (automatic HTTPS, HSTS, CSP `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, referrer/permissions policy, `/healthz`, cache headers, no browse, persistent downloads), atomic release symlink deploy script, manifest helpers and host probe; `UMBA web deploy` is manual-only/dry-run by default, requires `deploy=true`, typed `DEPLOY`, protected `web-production` environment, reviewer check and SSH secrets; dry run built a 72-file bundle. No DNS/hosting/production change made (not authorised). |
| Local verification | Static builds website 25 files, console 15 files, docs 29 files; deploy/web 9 tests/77 expects and `bash -n deploy.sh` pass; website/docs tests pass. |
| Hosted CI | **Verified for build/tests and dry-run** (`UMBA verify`, `UMBA web deploy` run `49552172791`); **no production deployment executed**. |
| Production availability | **NOT DEPLOYED / inaccessible.** All four hostnames NXDOMAIN. |
| Risk / severity | **High / release blocker for public launch** — marketing/docs links, desktop links, gateway production ingress host and download centre are dead hostnames; low risk to internal pilot using local builds. |
| Recommended action | After content review and §10.2 gates: owner authorises DNS/host; provision TLS/host and SSH secrets; configure protected `web-production` environment/reviewer; run deploy workflow; verify headers/TLS/clean routes/legal pages/downloads over HTTPS; wire uptime/error monitoring; update desktop links; keep download catalogue at 0 available until signed artifacts exist. |

---

## 7. End-to-end product journey assessment

| # | Journey step | Result | Evidence / blocking condition |
| --- | --- | --- | --- |
| 1 | Discover product at website | **Blocked in production; works locally (Amber)** | Local static website + docs render in real Chrome; public URL `code.umbaconsulting.com` NXDOMAIN; repository private. |
| 2 | Choose download/install method | **Source path documented (Amber)** | Download centre 0 available / 1 preview / 6 planned; docs guide source CLI build; Chrome unpacked preview; upstream installer traps warned. No consumer-friendly installer. |
| 3 | Obtain source | **Conditional** | Private repo access required for authorised evaluators; clone/checkout `umba-rebrand`; no public archive. |
| 4 | Install deps / build CLI | **Verified locally on macOS arm64; hosted dry-run builds all five targets (Green local/CI, Amber distribution)** | `bun install --frozen-lockfile` passes; standalone macOS arm64 build 204 MB; clean-env `--version`/`--help`; hosted release dry-run builds + smoke-tests linux-x64/arm64, darwin-arm64/x64, windows-x64 unsigned archives. No published/signed archive. |
| 5 | Install on PATH / launch / uninstall | **Verified locally and in hosted dry-run (Green local/CI)** | Clean-directory PATH install; `serve` with `OPENCODE_PASSWORD` 401/200; manual uninstall clears PATH; hosted smoke tests clean install/upgrade/uninstall; auto-update guard blocks upstream upgrade for UMBA builds. |
| 6 | Connect model provider | **UNVERIFIED / externally blocked** | `opencode auth login/list` available; interactive login not executed; no provider API keys/budget configured; no key bundled. |
| 7 | Run real engineering task with agents | **UNVERIFIED / externally blocked** | Six agent definitions exist; deterministic policy probes/self-test pass; no live model calls, real tasks or prompt-injection tests without provider key. |
| 8 | Install/pair Chrome extension and automate browser | **Verified locally as preview; hosted tests/ZIP (Green local/CI, Amber product)** | Extension 11 tests + build/check + deterministic preview ZIP; real-Chrome e2e passes pairing/allowlist/tab lending/read/DOM/revoke; Chrome 116+; unpacked developer mode only; not Chrome Web Store; live model+browser task blocked at step 6/7. |
| 9 | Use web console | **Local + hosted build; not deployed (Amber)** | 12 tests + 15-file build; login view renders in smoke; authenticated console check not run (no engine password); no hosted console deployment. |
| 10 | DevOps change request → approval → apply | **Local/unit + hosted tests (Amber)** | 24 tests cover separation, TTY phrase gate, lock, audit, MCP no approve/apply; no live production cluster apply; `UMBA deploy` never run; production environment/reviewers absent. |
| 11 | Team gateway deployment | **Local + hosted CI verified; not deployed (Amber/Red for production)** | 26 pass/1 skip; typecheck; required PostgreSQL integration pass hosted; hosted image build/fail-closed/Compose smoke/Trivy/kind pass; no hosted gateway/TLS ingress/multi-replica live cluster; image unpublished. |
| 12 | Upgrade / uninstall / update | **Verified locally + hosted dry-run; no signed feed (Amber)** | Clean-env manual upgrade/uninstall + hosted smoke pass; auto-update disabled in UMBA builds; no signed updater/feed or published update channel. |
| 13 | Support and vulnerability disclosure | **Conditional (Amber)** | Private repo issues/advisories for authorised collaborators; public contact via `umbaconsulting.com`; governance/incident/security docs exist; no public SLA/support portal; website FAQ honest. |

**Journey conclusion:** an authorised developer can complete discovery (local build) → source install → CLI launch/auth server → browser extension preview locally on macOS arm64, with hosted CI/dry-run evidence that release packaging works across Linux/macOS/Windows. Critical user paths requiring **live model execution**, **signed published artefacts**, **hosted services** or **store distribution** remain blocked or UNVERIFIED.

---

## 8. Security, privacy and compliance review

### 8.1 Controls confirmed in source review (not a penetration test)

**Gateway (`services/gateway/src/`)**

- **Passwords:** scrypt (`N=16384, r=8, p=1`, 16-byte random salt), constant-time comparison; dummy hash verification for missing users; password length 12–512; admin password minimum 12; fail-closed startup if no admin credentials/bootstrap token and no users.
- **Sessions:** 256-bit random opaque tokens stored as SHA-256 hashes; expiry default 8 hours (`UMBA_GATEWAY_SESSION_TTL_SECONDS` 28800); revocation on logout; disabling a user revokes all sessions; last-owner protection.
- **Cookies/CSRF:** session cookie `HttpOnly`, `SameSite=Strict`, `Secure` when HTTPS public origin configured; readable CSRF cookie with required `x-umba-csrf` double-submit check on cookie-authenticated mutations; bearer tokens for native clients; Origin rejection for mutations (`origin_rejected`); CORS limited to same-origin/public origin/allowlist; HSTS/secure-cookie behaviour with HTTPS public origin.
- **Login rate limiting:** fixed-window limiter keyed by IP+email for login, IP for bootstrap; `retry-after`; `trustProxy` defaults false so `X-Forwarded-For` only trusted when enabled; `x-request-id` sanitised/bounded.
- **RBAC & isolation:** global roles owner/admin/member/viewer; workspace roles admin/member/viewer; global owner implicit access; non-members get 404 to avoid workspace disclosure; audit endpoint restricted; viewer cannot write/prompt.
- **Credential protection:** engine passwords encrypted with AES-256-GCM (32-byte key, random 12-byte IV, AAD `umba-gateway:<keyId>`, auth tag, versioned key id); key from env/base64 or generated `gateway.key` 0700 dir/0600 file; secrets env or `*_FILE` (both set is an error); API responses never return engine passwords/hashes; audit excludes request bodies/credentials.
- **Curated proxy:** allowlisted engine methods/paths (`src/engine-routes.ts`); no arbitrary URLs/terminals/model credentials/browser bridge proxied; redirects refused; response/request caps; proxy timeout; engine errors mapped to 502/503/504 without leaking upstream bodies; SSE only through curated `/api/event`; engine URL validation rejects metadata hostnames, link-local/unsafe addresses, credentials/query/fragment, requires HTTPS for remote non-private hosts unless insecure explicitly enabled; `assertEngineDestination` rejects DNS answers in link-local/metadata/loopback (loopback gated).
- **Database:** SQLite WAL local mode; PostgreSQL adapter for enterprise; in-process migrations; `cache-control: no-store` on JSON.

**Browser stack (`extensions/chrome`, `packages/browser-bridge`, `packages/browser-mcp`)**

- MV3 manifest with minimal permissions (`tabs`, `scripting`, `storage`, `alarms`, `tabGroups`, `activeTab`; optional `debugger`; no `host_permissions`; optional host permissions as needed); extension-page CSP `script-src 'self'; object-src 'self'`.
- Loopback bridge (`ws://127.0.0.1:4517/extension` default) with pairing token, first extension-ID pinning, origin/site allowlist, per-tab grants, revocation, audit log at `~/.umba-code`; no `chrome.cookies`; login/2FA/CAPTCHA/payment use handoff; page content treated as untrusted data (tests include password-field exclusion, grant checks).
- Browser MCP exposes agent tools over stdio; tests cover allowlist/scope/revocation.

**DevOps (`packages/devops`)**

- Request/approval/apply separated; requests expire and immutable; only admin approval; production apply requires exact `APPROVE PRODUCTION` typed on a TTY; single apply lock; Docker/Compose/Kubernetes adapters; outputs redacted/capped; audit JSONL; MCP surface has no approve/apply tools. 24 tests pass locally and hosted.

**Website, docs, hosting and release safety**

- Website and docs are static; strict CSP meta `default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'` (no inline script/styles/handlers; tests enforce); external links limited to upstream attribution/UMBA site; no third-party analytics; hosting Caddy config adds automatic HTTPS, HSTS, CSP `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, referrer/permissions policy, `/healthz`, no directory browsing, cache headers and persistent download root; deploy script uses atomic release symlink swap and validates/reloads Caddy.
- Download catalogue refuses `available` without artefact/checksum; no artifactless download buttons; no secrets in site builds.
- Auto-update is disabled in UMBA CLI builds via `version.ts` UMBA detection; upgrade/inspect/check commands fail with a clear message; tests verify the guard (12 tests) and upstream feeds cannot be used accidentally.
- Desktop updates disabled at compile time (`UPDATES_ENABLED = false`); release workflow excludes desktop/mobile unsigned binaries.
- Release workflow is dry-run by default; publish requires typed `PUBLISH <tag>`, protected `release` environment, signing secrets/fail-closed hooks and preflight; tag pushes always dry-run; publish signs images with cosign keyless OIDC and provenance/SBOM (workflow definition only, not executed), verifies blob signatures and bundle, and creates release notes; no dry-run artifact is labelled published. Base images pinned by digest; engine and gateway images include licence/notice/SBOM files (asserted in hosted CI); actions/containers pinned by SHA/digest.
- Supply chain evidence: 1,181-package inventory, CycloneDX 1.5 SBOM, deterministic notices packaged with artefacts/images; Gitleaks secret scan, Trivy filesystem/image scans and `bun audit` run hosted with blocking CRITICAL gates.
- MIT upstream licence text retained in `LICENSE`; `NOTICE` updated; upstream attribution kept; trademark boundary documented.

### 8.2 Security/compliance gaps and risks

| ID | Gap | Severity | Notes / required action |
| --- | --- | --- | --- |
| S1 | No independent penetration test, external security review or bug bounty | **High** (public), Medium (pilot) | Schedule qualified external review of gateway/auth/browser bridge/extension/desktop boundary/static hosts before public launch; scope ready in `docs/SECURITY_VERIFICATION_PLAN.md`; fix findings. |
| S2 | Gateway rate limiter is in-memory per process; login limiter best-effort; no shared store | Medium | Multi-replica needs Redis/shared limiter or edge rate limiting; document limitation; test behind actual proxy/TLS. |
| S3 | Gateway lacks MFA, OIDC/SAML/SSO, email verification, password reset/account recovery | **High** for enterprise/public; Medium pilot | Required for customer production; add SSO/MFA or restrict to VPN/SSO-fronted private deployment with accepted risk. |
| S4 | Gateway sessions fixed-lifetime opaque tokens (8h), no refresh/rotation endpoint, no admin session inventory/global revoke UI beyond user disable | Medium | Add rotation/refresh and session management; shorter TTL if exposed; validate cookie/CSRF behind TLS reverse proxy. |
| S5 | SSRF defence allows RFC1918 private ranges and DNS not pinned between `assertEngineDestination` and fetch (DNS rebinding window) | Medium | **Mitigated in code:** added `isPrivateAddress()` RFC1918/IPv6 ULA detection, `allowPrivateRanges` config option (`UMBA_GATEWAY_ALLOW_PRIVATE_RANGES`, default `true` to preserve existing functionality), DNS rebinding re-resolution before fetch, and 23 new security tests. **Owner action required:** set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` to block private-range engine destinations; consider pinned-IP fetch/egress network policy for hosted mode; test with real network policy in staging. |
| S6 | Audit log append-only by application convention only; no DB-level immutability, signed events, retention/export or SIEM shipping | Medium | DB permissions/append-only constraints or external immutable sink; retention policy; avoid logging secrets (already excluded). |
| S7 | Engine URL validation/production overlay network controls untested in live cluster | Medium | Verify production Kustomize/Helm sets secure engine flags; test with real network policy in staging. |
| S8 | Publish/deploy paths unexecuted; no GHCR org ownership; no protected environments/reviewers; no signing credentials | **High** (public distribution) | Resolve GHCR ownership/transfer or namespace change; create protected `release`/`staging`/`production`/`web-production` Environments; provision signing credentials; authorise and execute publish/staging deploy; verify published images/artifacts and TLS/headers from clean env. |
| S9 | Compliance artefacts partially open: 211 packages without bundled licence file; independent legal review/public legal pages missing; open HIGH advisories 41 dependency / 62 engine / 56 gateway require triage or time-boxed owner exceptions before distribution | **High** for public distribution | Complete legal review and public legal pages; triage/patch dependency and container HIGH findings or record owner-approved exceptions with expiry; include notices in future desktop/mobile installers; verify signed artifacts. |
| S10 | No live model-backed agent security testing: prompt-injection, tool/permission boundaries, secret exfiltration, browser content-as-data, handoff with approved provider | **High** before broad use | Supply approved provider keys/data decision; run `UMBA evals` real mode and prompt-injection fixtures; record results; repeat on model/provider changes. Deterministic self-tests are not a substitute. |
| S11 | Upstream threat model: agent is not sandboxed; permissions are UX guardrails, not security boundary; server API grants powerful local access when password known; desktop local environment | **High** for untrusted code/data | Prominent warning (website security does); pilot only with trusted repos; run in VM/container/host isolation for untrusted work; review upstream advisories. |
| S12 | Extension preview only: unpacked developer mode, not Chrome Web Store reviewed; pairing token stored locally; first-run trust; optional debugger permission expands power | Medium | Store review before consumer distribution; explain debugger warning UI; rotate pairing token; keep bridge loopback-only; manual UI/security review. |
| S13 | Desktop residual upstream glyphs; unsigned debug build only; dead homepage/docs links; auto-update disabled means no patch path; no installer signing | Medium (pilot) / High (distribution) | Finish UMBA glyphs/installer metadata/signing/notarisation/Authenticode/visual smoke; point links to live URLs after deployment; define update process. |
| S14 | Supply chain residuals: HIGH dependency/container findings open; 211 packages lack bundled licence text; third-party model providers receive code context under their policies; no two-build CLI binary/image reproducibility proof | Medium/High | Triage/patch HIGH advisories or approve exceptions; legal review of licences; document provider data flow/policy; compare two-build hashes; pin/review dependency updates. Note hosted scanning and digest pinning are now in place. |
| S15 | Operational gaps: no metrics/tracing/log shipping wired; gateway serves no console bundle; PostgreSQL HA/backup-restore not tested; no multi-replica/failover/load tests; no live monitoring/on-call/SLA | **High** for production | Wire observability; PostgreSQL backup/restore/HA test; failure injection/load; incident runbook exists (`INCIDENT_RESPONSE.md`) but on-call/SLA need owner staffing. |
| S16 | Repository governance: private, unsigned commits, unprotected branch, no environments/required reviews, no repo secrets | **High** for production | See Finding 6/5 actions; resolve plan API limitation or change plan/visibility with owner authorisation. |
| S17 | Local operational leftovers: ignored `deploy/compose/secrets/*.txt` generated during prior local verification; temp build directories outside repo | Low | Do not commit/archive secrets; rotate if ever exposed; clean local secret files when no longer needed. |
| S18 | Desktop/mobile legal bundle placeholders; upstream translated docs retained; live hosting/TLS/headers/probe never executed | Low/Medium | Include licence bundles in future installers/apps; decide translated README retention; verify Caddy/TLS/headers/monitoring live after authorised deploy. |

**No secrets committed:** local Compose secret files remain ignored by `deploy/compose/.gitignore`; no live provider keys, certs, kubeconfigs, SSH keys or registry credentials were added to tracked files. Hosted workflows reference GitHub secrets only; signing hooks fail closed when secrets are absent.

---

## 9. Release, CI/CD and hosting readiness

### 9.1 What is defined vs executed

| Pipeline | Defined in source | Executed in hosted CI | Verified end-to-end |
| --- | --- | --- | --- |
| `umba-verify.yml` | Yes: 7 jobs — lint/typecheck/action pinning/actionlint/`bun audit`; application tests incl. branding, release tooling, docs, web, console, deploy/web config, evals self-test + real attempt, gateway, extension, mobile, bridge/MCP/DevOps; required gateway PostgreSQL integration; engine/gateway image builds + licence-file assertions + Compose smoke + Trivy; kind deployment; Compose/Helm/Kustomize/kubeconform; Gitleaks + Trivy FS | **Yes** — runs `49614045170` on `a7c98611`, `49581549592` on `562d9cd6c7`, `49563663381` on `6e8a5fb909`, `49557176535` on `4a5ad1bb03`, `49555025675` on `05d3d0d080`, `49553130598` on `deff540bdd`, `49545996431` on `26d2ef86d5`, `49544530401` on `62da27ac94` all 7 jobs success; failed runs retained | **Yes for verification gate**; scans block CRITICAL (0) and report HIGH (35 dependency, 62 engine, 56 gateway) tracked open; no publication |
| `umba-release.yml` | Yes: dry-run default; manual dispatch `publish=false`; publish requires `publish=true` + typed `PUBLISH <tag>` + protected `release` env + signing secrets + preflight; tag pushes always dry-run; native engine/gateway builds × amd64/arm64; five native CLI targets; extension preview; manifest/checksum assembly + verification; publish pushes by digest, creates multi-arch manifests, cosign keyless signs, signs/notarises CLI, signs checksums, creates GitHub release | **Dry-run verified** — runs `49557183147` and `49555037046` success (all build/assembly jobs, publish skipped). **Publish path never executed** | **No for publication** — publish/signing/GHCR/GitHub release **BLOCKED** (registry ownership, signing credentials, protected env, owner authorisation) |
| `umba-deploy.yml` | Yes: manual dispatch typed `DEPLOY`, environment selection, kubeconfig secrets, validates immutable tags, server dry-run, applies, waits for both rollouts, rolls both back on failure | **No (0 runs)** — GitHub Environments created (`release`, `staging`, `production`) but required reviewers blocked by plan; no kubeconfig secrets or cluster configured | **No** |
| `umba-web-deploy.yml` | Yes: manual only, dry-run default; deploy requires `deploy=true`, typed `DEPLOY`, protected `web-production` env, reviewer check and SSH secrets; builds website/console/docs + deploy manifest; atomic symlink swap, Caddy validate/reload, post-deploy probe; never touches persistent downloads | **Dry-run verified** — run `49552172791` success (plan/build, 72-file bundle; deploy skipped). **Deploy never executed** | **Dry-run only** — no host/DNS/TLS/header monitoring live |
| `umba-evals.yml` | Yes: manual dispatch + weekly cron; pinned actions; runs evals tests, deterministic self-test, real mode only with `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL`; uploads `eval-report`; real mode reports `BLOCKED` without credentials | **Verified self-test** — run `49552179110` success; real mode `BLOCKED` artifact retained | **Self-test only** — live model evaluation **BLOCKED** |

### 9.2 Hosting/DNS reality

- DNS records for `code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com`, `downloads.code.umbaconsulting.com` remain **NXDOMAIN** (15 Dec 2026). Apex `umbaconsulting.com` resolves and is the only live company URL linked from support/licensing.
- Hosting preparation exists in `deploy/web/`: Caddy configuration for all four hosts with automatic HTTPS, HSTS, CSP `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, referrer/permissions policy, `/healthz` 200 `ok`, clean route rewrites, cache headers, no directory browsing and persistent `/srv/umba/downloads`; atomic release deploy script + manifest helpers + host probe; 9 local/hosted tests pass.
- `UMBA web deploy` dry run built the 72-file bundle (website, web console, docs site, hosting manifest) without touching any host. No host SSH secrets, protected `web-production` environment, deployed release, TLS certificate, CDN/WAF, uptime monitor or response-header probe exists live.
- No GHCR images published; Compose/Kustomize/Helm reference `ghcr.io/umba-consulting-engineers/*` images that do not exist publicly. Local image references are for local verification only; production requires immutable tags/digests (not `latest`).

### 9.3 Release artifact inventory

| Artifact | Exists locally/hosted dry-run | Published/signed | Required before download |
| --- | --- | --- | --- |
| CLI native archives | Hosted dry-run builds linux-x64, linux-arm64, darwin-arm64, darwin-x64, windows-x64 archives with notices/SBOM and verifies them; local macOS arm64 build verified | **No** | Signed/notarised (macOS), Authenticode (Windows), checksum/signature verification, published HTTPS URLs; update feed decision |
| Release manifest/checksums | `release-manifest.json`, `SHA256SUMS`, `DRY-RUN.txt` produced and verified in dry-run artifact (`release-bundle`, retention 14 days) | **No** (dry-run only, unsigned) | Publish run with signed manifest/checksums, durable GitHub release assets |
| Engine/gateway images | Hosted verify builds/scans/Compose/kind-smokes; hosted dry-run builds native amd64/arm64 images and records local image IDs/digests in metadata; images include licences/notices/SBOM | **No** | GHCR org access, authorised publish, multi-arch manifest, cosign signatures, provenance/SBOM attestations, clean-env pull/deploy verification |
| Chrome extension | Deterministic preview ZIP built locally and in hosted dry-run; unpacked source loadable | **No** (not Chrome Web Store) | Store developer account, listing/privacy disclosures, review; preview remains unpacked-only |
| Web console | Local/hosted build `dist` (15 files); included in web-deploy dry-run bundle | **No** | Hosting, TLS, headers, live auth flow, deployment |
| Website | Local/hosted build `dist` (25 files, 8 pages); included in web-deploy dry-run bundle | **No** | Hosting/DNS/TLS, live header probe, monitoring, legal page verification |
| Docs site | Local/hosted build `dist` (29 files, 15 docs); included in web-deploy dry-run bundle | **No** | Hosting/DNS/TLS, live header probe, monitoring |
| Desktop app/installer | Source only; prior macOS debug build not retained; omitted from release bundle | **No** | Branding glyph completion, cross-platform builds, installers, signing/notarisation/Authenticode, visual smoke, notices |
| Mobile Android/iOS | Capacitor shell configuration only | **No** | Native projects, SDKs, secure storage/biometrics, signing, store reviews |
| Website download catalogue | `downloads.json`: 0 available, 1 preview (Chrome), 6 planned, 0 artifacts | **No** | Update only when real signed files exist at verified HTTPS URLs with SHA-256/size/signature/SBOM |

### 9.4 Release governance and rollback

- Versioning contract `v<upstream>-umba.<n>` and release channels/approval criteria are documented in `docs/RELEASE_GOVERNANCE.md` and `docs/RELEASING.md`; release tags/manifest digests/published assets are declared immutable; rollback and incident procedures (release rollback, gateway rollback, credential rotation, communication) are in `docs/INCIDENT_RESPONSE.md` and `docs/DEPLOYMENT.md`.
- Not yet operational: protected environments/required reviewers, release owner approval, registry namespace ownership, signing credentials, branch protection/signed tags, published rollback exercise and on-call/SLA. These remain blockers under B1/B4.

---

## 10. Conditions, path to GO and effort

### 10.1 Conditions for a controlled source-based internal/private pilot (CONDITIONAL GO)

If the owner elects to run a limited pilot **now**, it may proceed only under these conditions:

1. **Private, authorised access only.** Keep repository private; distribute source/instructions only to named participants; no public marketing, download pages, release tags, registry images or visibility change.
2. **Pin the exact source commit.** Record the commit SHA used by each pilot participant (current release-candidate code commit `4a5ad1bb03...` has green hosted `UMBA verify` runs `49557176535`, `49563663381`, `49581549592` and `49614045170`; deploy fix `562d9cd6c7` also green on run `49581549592`) and note commits are unsigned. Do not pull moving HEAD mid-pilot without re-verification.
3. **Use only verified run paths; be honest about platforms.** Locally verified path is macOS arm64 source build/install/serve/uninstall with auto-update disabled. Hosted dry-run builds/smokes Linux/Windows archives but those are **unsigned, unpublished dry-run artifacts, not supported downloads**. Do not represent desktop installers, mobile apps or Chrome Web Store packages as available. Keep `packages/cli-rs`/upstream installer warnings visible.
4. **No production/customer/regulated data.** Pilot only on non-sensitive repositories; treat the agent as unsandboxed (permission prompts are UX guardrails); use dedicated/approved provider keys, not shared company secrets; understand provider data handling; do not include secrets in prompts/repos.
5. **Local/private-network gateway only.** If piloting gateway, keep loopback/private network, single gateway replica with SQLite unless PostgreSQL is configured and locally tested; no public ingress/TLS claim; no real production deployments through DevOps apply without an approved pilot environment and operator oversight. Use the hosted-CI-verified image behaviour as reference, not a published image.
6. **Extension unpacked preview only.** Load in Chrome 116+ in a dedicated profile; pair with loopback bridge; allowlist only needed sites; rotate pairing token; use handoff for login/2FA/CAPTCHA/payments; do not treat `debugger` permission as default.
7. **Named accountable owner, rollback and incident process.** Record a pilot owner, known-issues list (this report), how to uninstall/remove binary/data, how to revoke gateway sessions/tokens, and how to report security issues privately (`docs/INCIDENT_RESPONSE.md`; `SECURITY.md` contact route). Do not use upstream `opencode upgrade/uninstall`.
8. **Timeboxed review.** Set a pilot exit date; collect defects/metrics; re-run this assessment before any expansion to production or public launch. Provider keys/data-handling approval is required before attempting model-backed evals.

### 10.2 Path to public production launch (GO gates)

A public production launch requires **all** of the following evidence:

| Gate | Required evidence | Current status (15 Dec 2026) |
| --- | --- | --- |
| G1 Hosted CI green | `UMBA verify` executes on release-candidate commit with all 7 jobs passing: lint/typecheck/dependency audit, application tests, required PostgreSQL integration, manifests, images/Compose, security scans (Gitleaks/Trivy), kind deployment. | **Met** — run `49614045170` on `a7c98611` all 7 jobs success (also `49584002591` on `562d9cd6c7`; `49563663381` on `6e8a5fb909`; `49557176535` on `4a5ad1bb03`; and prior green runs `49553130598`/`49555025675`/`49545996431`/`49544530401`); Gitleaks/Trivy CRITICAL gates pass (0 CRITICAL); open HIGH findings (35 dependency, 62 engine, 56 gateway) tracked under G9. |
| G2 Release pipeline complete | Engine and gateway images built/published with multi-arch manifests, SBOM, provenance, cosign signatures; release workflow dry-run + publish path executed non-destructively; version/tag matches commit; no unsigned artefacts attached; `verify-published.ts` passes from a clean environment. | **Partially met** — dry-run runs `49555037046`/`49557183147` build both images (amd64/arm64), five CLI archives, extension ZIP, manifest/checksums and verify them without publishing. **BLOCKED:** GHCR org ownership, signing credentials, protected `release` environment, owner authorisation; publish path never executed. |
| G3 Governance | Release branch protected (PR review, required status checks, no force-push/deletion), commits/tags signed, protected `release`/`staging`/`production`/`web-production` Environments with required reviewers, least-privilege workflow permissions/secrets. | **Partially met** — four GitHub Environments created (`release`, `staging`, `production`, `web-production`) but required reviewers cannot be added (plan API 404/403); `umba-rebrand` unprotected (branch-protection API 403); commits unsigned; no repo secrets/variables. Preflight fails closed on publish; protections need repository admin/plan resolution. |
| G4 Signed artifacts | CLI binaries per supported OS/arch, desktop installers (macOS notarised, Windows Authenticode), mobile apps (if in scope), Chrome Web Store listing — all signed, verified, with SHA-256 checksums, SBOMs, licence bundle and hosted download URLs; download centre catalogue updated from 0 available only when real files exist. | **Not met** — dry-run CLI archives unsigned; no notarisation/Authenticode/Apple/Windows/Linux signing credentials or Chrome Web Store account; no desktop/mobile installers; catalogue remains 0 available/1 preview/6 planned. |
| G5 Public surfaces live | DNS/TLS for `code.`, `docs.code.`, `app.code.`, `downloads.code.`; website, docs, console and gateway deployed via reviewed pipeline; security headers verified live; legal pages published; uptime/error monitoring active; desktop links updated; availability verified externally. | **Not met** — hosting config and `UMBA web deploy` dry-run exist (run `49552172791`, 72 files); DNS all four hosts NXDOMAIN; no `web-production` environment/SSH secrets/deployment/TLS/header monitoring; gateway undeployed. |
| G6 Gateway/enterprise validation | Production TLS ingress and multi-replica PostgreSQL deployment tested in staging/production-like cluster; backup/restore, failover, load/soak and failure-injection tests passed; shared rate limiter and SSO/MFA decision implemented/accepted; audit retention/export configured; observability wired; Helm/enterprise overlay live tested. | **Not met** — hosted tests/required PostgreSQL adapter/Compose smoke/kind local overlay pass; enterprise PostgreSQL overlay and live Helm install/upgrade not deployed; no production cluster/TLS/multi-replica/HA/failure-injection/load tests; gateway limitations S2–S7 open. |
| G7 Model-backed security testing | Six agents evaluated with approved provider keys on real engineering tasks; prompt-injection, permission-boundary, browser-content-as-data and secret-handling tests pass; results recorded. | **BLOCKED** — deterministic harness (8 tests, six probes) and hosted self-test pass (run `49552179110`); live mode requires `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL` and approved data handling; no provider contacted. |
| G8 Independent security review | External penetration test/threat-model review completed; critical/high findings remediated and verified; residual risks accepted by owner; disclosure policy/SLA documented. | **BLOCKED** — not procured/authorised; scope and acceptance criteria ready in `docs/SECURITY_VERIFICATION_PLAN.md` §7; no claim of penetration testing. |
| G9 Compliance/support | `THIRD_PARTY_NOTICES.md` generated/committed; SBOMs archived; legal review of MIT/trademark/attribution complete; public README/translations decision made; open security findings triaged/accepted; support/incident/response runbook and SLA/contact channels live; public legal pages deployed. | **Partially met** — 1,181-package inventory, notices and CycloneDX 1.5 SBOM generated, CI-checked and packaged; 211 packages lack bundled licence text; legal review/public legal pages, HIGH advisory exceptions, translations decision and SLA/live public support remain open. |
| G10 Reassessment | This assessment updated with new evidence and formally changed to GO by the accountable owner. | **Not met** — this update records new evidence and keeps **NO-GO / CONDITIONAL GO**; owner sign-off required after G1–G9. |

### 10.3 Planning estimate (public production launch)

Estimates are indicative planning ranges for a small team; external dependencies (certificates, store review, GHCR/org ownership, external pentest scheduling) can extend them.

| Workstream | Effort estimate | Notes / dependencies |
| --- | --- | --- |
| Registry/org ownership, protected Environments, signed publish execution and clean-env verification | 3–5 days + org/admin lead time | Resolve `umba-consulting-engineers` GS/transfer/namespace; create protected envs/reviewers and secrets; authorise publish; verify cosign/`verify-published.ts`. |
| Governance (signing key setup, signed commits/tags, branch protection ruleset, environment protection) | 0.5–2 days | Requires repo admin/plan resolution; historical commits remain unsigned. |
| Signing credentials + signed artifacts (Apple Developer ID/notarisation, Windows Authenticode, Linux signing key; Chrome Web Store account/listing) | 1–3 weeks + external lead times/store review | Cert procurement may take longer; Web Store review days–weeks; CLI dry-run packaging already built/smoked. |
| Public hosting/TLS (DNS, Caddy host, TLS, SSE secrets, monitoring, headers probe, legal pages) | 3–5 days + DNS/host lead time | `deploy/web/` config/tests/dry-run bundle exist; needs owner authorisation and host access; gateway production ingress separate. |
| Gateway/enterprise validation (staging TLS ingress, multi-replica PostgreSQL, backup/restore, HA/failure/load, SSO/MFA/shared-limiter decision, observability) | 1–2 weeks | Production cluster/kubeconfig needed; live Helm/enterprise overlay tests; remediate S2–S7/S15. |
| Model-backed agent evals + prompt-injection/permission tests | 3–5 days | Approved provider keys/data-handling decision; run real mode and fixtures. |
| Security hardening/review (HIGH dependency/container triage, external pentest and remediation) | 1–2 weeks internal + external review scheduling/remediation | Fix/triage 41 HIGH dependency and 62/56 HIGH container findings or record owner-approved exceptions; external pentest 1–2 weeks + remediation. |
| Compliance/legal (licence texts for 211 packages, legal review, public legal pages, README/translation decisions) | 2–4 days + legal lead time | Legal/trademark review; include notices in future desktop/mobile bundles. |
| Desktop/mobile (if in scope) | 2–5+ weeks | Branding glyphs, installers, Windows/Linux builds, signing, mobile toolchains/store reviews. |
| **Total (excluding mobile)** | **~3–6 weeks** | Assuming timely owner decisions/credentials and no major pentest findings; external lead times may dominate. |

---

## 11. Files changed during audit and hardening

All changes are on `umba-rebrand` in the UMBA CODE working tree/repository; `origin` (upstream) was not pushed; no visibility, protection, release, registry, DNS or deployment changes were made. Key commits:

| Commit | Subject / purpose |
| --- | --- |
| `e702fd650d` … `8b22dcfba7` | Original audit series (branding sync, gateway lockfile, eight website pages, installation guide, initial readiness assessment, tsconfig fix, workspace check record). |
| `793b250e26` | Branding: sync every surface to the current lion mark (authoritative sync, 104 files). |
| `e8847adcc2` | CI: repair hosted verification and kind deployment checks (7-job verify gate, pinned actions/containers, required PostgreSQL, scans, kind/Compose). |
| `01b5d99c24` | Branding: generate maskable icons/splash once for byte-stable sync. |
| `06e7970130` | Browser bridge: release execution slot before audit write (test race fix). |
| `6de250e3a9` | Licensing: dependency licence inventory, notices and CycloneDX SBOM generator (1,181 packages) packaged into images/CLI archives. |
| `52c77b2656` and preceding image CI fixes | CI/Docker: prebuilt native engine binary, runtime Dockerfile, Compose env secrets/tmpfs, kind/disk fixes, healthcheck/entrypoint fixes. |
| `62da27ac94` | CI: kind `HOME=/tmp` for engine read-only rootfs. |
| `26d2ef86d5` | Docs/website: hosted CI evidence, UMBA palette website redesign. |
| `fe30d55b66` | Release engineering, web hosting config/dry-run workflow, evals workflow/harness, security scanning, governance docs, release tooling, web/docs/extension packaging. |
| `deff540bdd` | CI: actionlint fixes and runner-disk cleanup for smoke/scans/kind; removed image scan disk failures. |
| `05d3d0d080` | Release: Windows ZIP extraction via PowerShell `Expand-Archive`; `macos-15` arm64 runner; smoke cleanup. |
| `4a5ad1bb03` | Release/hardening: pin runtime base images by multi-arch digest, package gateway notices/licenses/SBOM, assert licence files in both images, reconcile hosted evidence in docs/website/gateway/licensing/hardening/security/roadmap. |
| `6e8a5fb909` | Docs: reconcile production readiness assessment with final hosted evidence; record run `49581549592` (7/7 verify success on `562d9cd6c7`) and release dry-run `49557183147` attempt 2; update gateway scan count to 56 HIGH; docs site expects 452; website references latest verify run. Verified by hosted `UMBA verify` run `49563663381` (7/7 success on `6e8a5fb909`). |
| `562d9cd6c7` | Deploy: keep production gateway credentials out of ConfigMap; `UMBA_GATEWAY_DATABASE_URL` via `secretKeyRef` referencing `umba-postgres-secrets`; 3 gateway replicas with RollingUpdate in production overlay; add kustomize secretGenerators (REPLACE_ME placeholders); overlays `.gitignore`; `kubectl kustomize` and `helm template` render validated; verify run `49581549592` 7/7 success on `562d9cd6c7`. |
| `cd7511ce84` | Phase 5 docs: add GitHub governance requirements, org migration plan, operations handover, release checklist, owner decision register, security vulnerability register; cross-reference all in readiness assessment; verify run `49584002591` 7/7 success on `cd7511ce84`. |
| `a7c98611` | Security remediation (Phase 6): harden gateway SSRF protection (`isPrivateAddress()` RFC1918/IPv6 ULA detection, `allowPrivateRanges` config option, DNS rebinding re-resolution before fetch), 23 new security tests; update dependencies (undici 6.29.1→6.29.2, tar 7.5.22→7.5.24, fast-uri 3.1.5→3.1.9, ws 8.21.0→8.23.2); regenerate license inventory/SBOM (1181 packages, 211 without bundled licence text); reduce dependency HIGH from 41→35. Verify run `49614045170` 7/7 success on `a7c98611`. |

**Generated/ignored artifacts not committed:** local `apps/website/dist/` (25 files), `apps/web-console/dist/` (15 files), `apps/docs/dist/` (29 files), extension dist/preview ZIP (ignored), hosted dry-run `release-bundle` artifact (14-day workflow artifact retention, not a published release), temp build directories outside repo, local `deploy/compose/secrets/*.txt` (git-ignored). No ignored artifact was added to git; no hosted artifact was published.

---

## 12. Limitations of this assessment and reassessment triggers

### 12.1 Limitations

- This is a local/internal, time-boxed assessment; it is not a third-party certification or penetration test.
- Production hosting, TLS ingress, registry publication, release signing/notarisation/Authenticode, live multi-replica PostgreSQL, external provider model evaluation, Chrome Web Store review and signed desktop/mobile builds could not be tested because required accounts, certificates, credentials, DNS or infrastructure do not exist or are not authorised.
- Hosted CI verification depends on GitHub-hosted runners and third-party actions/containers; results were read from actual run conclusions/artifacts on 15 December 2026. Scanner vulnerability counts can change as upstream advisory databases update (for example, the gateway HIGH count changed between hosted runs `49553130598` and `49557176535`).
- Local Docker daemon was not running during the follow-up hardening phase; container, Compose, kind, actionlint and hosted image/scan evidence comes from hosted CI. Prior local deployment/desktop evidence (kind/Compose desktop debug build) is retained only as prior local record.
- Static code review of gateway security controls is not a substitute for dynamic testing, fuzzing or external review.
- Automated tests may not cover all upstream engine paths; upstream code is large and was audited only where relevant to UMBA surfaces (see `docs/REBRANDING_AUDIT.md`).
- Dry-run artifacts expire with GitHub Actions artifact retention (14 days) and are not durable release downloads; no hosted artifact was published or advertised.

### 12.2 Reassessment triggers

Re-run this assessment (or affected sections) when any of the following occurs:

1. Protected GitHub Environments, branch protection, repository ownership/visibility or commit signing changes.
2. Any tag, GitHub release, GHCR image, signed artifact, download or update feed is published.
3. DNS/TLS/hosting or gateway production deployment is provisioned or `UMBA web deploy`/`UMBA deploy` is executed with deployment enabled.
4. Provider credentials become available and live model-backed agent/prompt-injection evaluations are run.
5. Gateway auth/session/proxy/RBAC code or deployment overlays change, or PostgreSQL multi-replica/TLS/Helm live tests are performed.
6. Signing credentials/certificates are provisioned or publish path/signing hooks are modified.
7. External penetration test, legal review or store review results arrive.
8. Before any public launch announcement or customer production onboarding.

**Assessment owner:** UMBA CODE engineering. **Next review:** upon completion of any §10.2 gate or before any expansion beyond the §10.1 controlled pilot.

---

## 13. Commit record and hosted evidence log

The original audit changes were committed in logical commits on `umba-rebrand` and pushed only to the private fork remote `umba` (`ivonexauce/UMBA-CODE`); upstream `origin` (`anomalyco/opencode`) was never pushed; no history was rewritten; repository visibility, branch protection, releases, tags, secrets, registry images and infrastructure were never changed. Hardening commits were pushed the same way through `4a5ad1bb03`; this documentation update is committed on top of it. All commits are unsigned because no signing key is configured (`gh api .../commits/HEAD` → `verified: false`, `reason: "unsigned"`; local `%G?` = `N`).

### 13.1 Hosted run log (observed via `gh run view/list`)

| Run | Workflow | Commit | Event | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| `49449463371` | `UMBA verify` | stale `fce7f0de` | push | failure (baseline) | Old workflow before rewrite; baseline evidence only |
| `49544530401` | `UMBA verify` | `62da27ac94` | push | **success** | All 7 jobs; first green full gate |
| `49545996431` | `UMBA verify` | `26d2ef86d5` | push | **success** | All 7 jobs |
| `49552102602` | `UMBA verify` | `fe30d55b66` | push | failure (retained) | actionlint findings, gateway Trivy ENOSPC, kind load ENOSPC; fixed in `deff540bdd` |
| `49552165548` | `UMBA release` | `fe30d55b66` | dispatch | failure (retained) | actionlint findings; fixed in `deff540bdd` |
| `49553130598` | `UMBA verify` | `deff540bdd` | push | **success** | All 7 jobs; artifacts image-scan-results/security-scan-results/dependency-audit/eval-report; 0 CRITICAL; engine 62 HIGH, gateway 10 HIGH |
| `49552172791` | `UMBA web deploy` | `fe30d55b66` | dispatch | **success (dry run)** | Plan + build success (72-file bundle artifact); deploy skipped (`deploy=false`) |
| `49552179110` | `UMBA evals` | `fe30d55b66` | dispatch | **success** | Harness tests + self-test; real mode `BLOCKED`; artifact `eval-report` |
| `49553139610` | `UMBA release` | `deff540bdd` | dispatch | cancelled | Windows CLI failed at smoke extraction (`D:\` GNU tar); CLI/images/manifests partial; fixed in `05d3d0d080` |
| `49555025675` | `UMBA verify` | `05d3d0d080` | push | **success** | All 7 jobs |
| `49555037046` | `UMBA release` | `05d3d0d080` | dispatch | **success (dry run)** | All 13 build jobs success + publish skipped; five CLI targets, four image builds, extension, bundle |
| `49557124863` | `UMBA release` | `05d3d0d080` | dispatch | cancelled | Accidental dispatch before push completed (PATH pre-push failure) |
| `49557176535` | `UMBA verify` | `4a5ad1bb03` | push | **success** | All 7 jobs; latest scan artifacts: 0 CRITICAL; engine 62 HIGH, gateway 56 HIGH; `bun audit` 0 critical/41 high/33 moderate/7 low; image licence assertions pass |
| `49557183147` | `UMBA release` | `4a5ad1bb03` | dispatch | **success (dry run)** | Validate/preflight/verify; four native image builds (digest-pinned base images); five native CLI build+smoke; extension; bundle assembly/verify; publish skipped |
| `49563663381` | `UMBA verify` | `6e8a5fb909` | push | **success** | All 7 jobs (verify on docs/release-readiness commit) |
| `49581549592` | `UMBA verify` | `562d9cd6c7` | push | **success** | All 7 jobs (verify on deploy-fix commit) |
| `49584002591` | `UMBA verify` | `cd7511ce84` | push | **success** | All 7 jobs (verify on Phase 5 documentation commit) |

Failed/cancelled runs remain visible in GitHub Actions history; they were diagnosed and fixed rather than hidden. Hosted artifacts listed are retained by workflow retention (14 days) and are not published releases.
