# UMBA CODE — Production Hardening Plan

**Plan date:** 15 December 2026
**Baseline:** [Production Readiness Assessment](PRODUCTION_READINESS_ASSESSMENT.md), original audit commit `567673c81e`; status updated 15 December 2026 after hosted CI, release dry-run, web-deploy dry-run and evals runs (evidence in the assessment).
**Repository:** `ivonexauce/UMBA-CODE` (private), branch `umba-rebrand`
**Objective:** close the production-readiness blockers with executable evidence, not presentation claims.

---

## 1. Status vocabulary

Every workstream is tracked at four levels. A higher level is never inferred from a lower one.

| Level | Meaning |
| --- | --- |
| **Implemented** | Code/configuration exists in the repository and is internally consistent |
| **Tested** | Automated tests or builds pass locally, with recorded commands and output |
| **Verified** | The exact artifact/workflow/deployment was executed in the target environment (hosted CI, disposable cluster, container runtime, or signed-artifact verification) |
| **Production-ready** | Verified, security-reviewed, signed where required, monitored, documented and gated for release |

The initial state is **Implemented / partially Tested / not Verified** for most components, as recorded in the assessment.

---

## 2. Guardrails

- Work on `umba-rebrand`; commit coherent conventional commits; push only to `umba` (`ivonexauce/UMBA-CODE`), never `origin` (`anomalyco/opencode`).
- No repository visibility change, public release, tag publication, GHCR publication, paid service or production deployment without explicit authorization.
- No secrets in git. Use GitHub Actions secrets/environments for release credentials.
- Do not touch BCC UHR or BCC eProcurement containers, volumes, networks or deployments.
- Every workflow change must be executed on GitHub before being called verified.
- Every deployment test uses a disposable local kind cluster / Compose project with isolated names and volumes.
- Never convert a skipped/blocked check into a pass. Missing credentials, certificates or infrastructure remain **BLOCKED** with the exact requirement.
- Documentation and the assessment are updated with the observed result of each milestone.

---

## 3. Hosted CI baseline (observed, not assumed)

- GitHub registered `UMBA verify` and `UMBA release` after the audit push.
- One queued `UMBA verify` run executed on stale commit `fce7f0de`:
  - Run `49449463371`, event `push`, conclusion **failure**.
  - `Build container image`: failed.
  - `Secret and vulnerability scan`: failed at job setup (Gitleaks action/licence path).
  - `Brand, extension and browser stack`: failed at `bun install --frozen-lockfile` (lockfile fixed after that commit).
  - `Compose, Kubernetes and Helm`: passed.
- `umba-deploy.yml` is still not registered (workflow endpoint 404).
- Zero successful hosted runs; zero release tags/images.

This run is baseline evidence only. It does not verify the current HEAD.

---

## 4. Prioritised workstreams

### H1 — CI foundation, registration and hosted execution (Priority 1)

**Dependencies:** none. Blocks confidence in every other workstream.

**Deliverables**
1. Rewrite `umba-verify.yml` as the authoritative gate:
   - root `bun install --frozen-lockfile`, `bun run check` (39-package typecheck + lint);
   - branding, browser bridge/MCP, DevOps, website, web console, mobile shell, gateway and extension tests/builds;
   - gateway PostgreSQL integration against a real service container with **no `|| true`**;
   - CLI standalone build smoke on Linux amd64;
   - engine and gateway container image builds;
   - workflow syntax/lint validation;
   - Gitleaks secret scan with a non-licensed runner path or a documented secret;
   - Trivy blocking on CRITICAL (HIGH reported), SARIF upload;
   - licence inventory freshness check.
2. Register and execute `UMBA verify` on the current HEAD via push/workflow dispatch; fix every failure until green.
3. Add a `umba-deploy-verify.yml` workflow that creates a disposable kind cluster, loads the built engine/gateway images, applies Kustomize/Helm, runs health/auth checks, and tears down. This is deployment verification, not production deployment.
4. Repair `umba-deploy.yml` so it validates and rolls out both engine and gateway, and cannot run without a protected `staging`/`production` Environment and typed confirmation. Do not execute against a real cluster without authorization.
5. Ensure all `uses:` references are pinned to immutable commit SHAs or explicitly documented exceptions; add a policy check.

**Acceptance criteria**
- [x] `UMBA verify` run on current HEAD concludes **success**; all jobs executed, none skipped except documented conditional jobs. Evidence: runs `49553130598` (`deff540bdd`) and `49555025675` (`05d3d0d080`), all 7 jobs success.
- [x] No masked test command (`|| true`, `continue-on-error`, `exit-code: 0`) remains in a security/test gate.
- [x] PostgreSQL integration test executes and passes in hosted CI (not skipped).
- [x] Engine and gateway images build in hosted CI.
- [x] Gitleaks and Trivy execute; CRITICAL findings fail; SARIF uploaded. Evidence: `image-scan-results` and `security-scan-results` artifacts on run `49557176535` (0 CRITICAL; engine 62 HIGH, gateway 56 HIGH reported; earlier run `49553130598` reported gateway 10 HIGH).
- [x] `UMBA deploy` is registered (all five UMBA workflows active); kind-based verification passes in hosted `UMBA verify` (runs above).
- [x] Evidence recorded: run URLs/IDs, job conclusions, commit SHA in the assessment.

**Blockers:** GitHub Actions minutes/time; private-repo Gitleaks licensing if the action route is retained.

---

### H2 — Licensing compliance and inventory tooling (Priority 1)

**Dependencies:** H1 for CI enforcement; independent implementation possible immediately.

**Deliverables**
1. `script/licenses.ts` + root `licenses:inventory` script:
   - inventories Bun/npm workspace dependencies from `bun.lock` and installed package metadata;
   - inventories Rust workspace dependencies from Cargo metadata where available;
   - preserves upstream desktop notices;
   - writes deterministic `THIRD_PARTY_NOTICES.md` and a machine-readable inventory;
   - supports `--check` for CI staleness detection.
2. Root `THIRD_PARTY_NOTICES.md` generated and committed.
3. SBOM generation script (CycloneDX JSON) for source/container/CLI artefacts; deterministic ordering.
4. Package `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` into engine/gateway images and CLI archives.
5. Update `docs/LICENSING.md`, website licensing page and release checklist to the implemented reality.

**Acceptance criteria**
- [x] `bun run licenses:inventory` succeeds and produces deterministic output (1,181 packages; 211 without bundled licence text).
- [x] `bun run licenses:check` passes on the committed files locally and in hosted CI (CycloneDX 1.5 JSON `licenses/sbom.cdx.json`).
- [x] SBOM generated for the repository; engine/gateway images and CLI archives include `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`, inventory and SBOM.
- [x] Engine and gateway images contain licence/notice files (verify workflow asserts presence in both images); CLI archive packaging includes them.
- [x] Hosted CI runs the freshness check (`UMBA verify` and `UMBA release` verify).

---

### H3 — Gateway container image and Compose deployment (Priority 2)

**Dependencies:** H1 (image build gate), H2 (licence files).

**Deliverables**
1. Build and publish the gateway image in release/verify workflows:
   - linux/amd64 + linux/arm64, provenance, SBOM, labels, cosign signature on publish;
   - immutable digest handling.
2. Verify the gateway image locally: non-root user, read-only root filesystem compatibility, healthcheck, fail-closed startup, login/workspace/proxy flow against a disposable engine.
3. Make Compose deployment executable and repeatable:
   - build both images from source with `docker compose build`;
   - isolated project name, secrets, health checks;
   - scripted up → auth/health assertions → down.
4. Update Compose docs and image references.

**Acceptance criteria**
- [x] `docker build -f deploy/docker/gateway.Dockerfile` succeeds in hosted CI (run `49553130598`), and the image ran locally earlier in the audit.
- [x] Gateway image runs as UID 10001, passes `/healthz`, fails closed without credentials, and proxies an authenticated engine request (hosted gateway fail-closed step and Compose smoke).
- [x] Scripted Compose smoke passes in hosted CI (engine + gateway health/auth assertions, isolated project teardown).
- [ ] Release workflow builds both images in the dry run (`49555037046`) and has the publish/signing code path, but **publishing both signed manifests is BLOCKED** (no authorised publish, registry ownership unresolved).

---

### H4 — Reproducible Docker builds (Priority 2)

**Dependencies:** H3.

**Deliverables**
1. Pin base images by digest (or document and test digest overrides) for engine and gateway.
2. Add `.dockerignore` and deterministic build metadata (`SOURCE_DATE_EPOCH`, revision/version labels).
3. Reproducibility check script: build the CLI twice and compare SHA-256; build container images twice and compare configuration digests where feasible.
4. Document reproducible-build scope, limitations and commands.

**Acceptance criteria**
- [x] Deterministic archive outputs (tar.gz/zip ordering/timestamps) and extension ZIP `--check-reproducible` are tested locally and in CI. Two clean CLI binary builds from the same commit were **not** compared byte-for-byte; non-determinism remains undocumented/unverified and is not claimed.
- [x] Container base images are pinned by multi-arch digest (`debian:bookworm-slim@sha256:e67e...`, `oven/bun:1.4.5@sha256:3aa0...`) and `.dockerignore` excludes VCS, dependencies, build outputs and secrets.
- [ ] CI does not run a two-build CLI binary hash comparison; only deterministic archive tests and extension reproducibility run.
- [ ] Results recorded: archive determinism passed; CLI/image binary reproducibility remains unverified.

---

### H5 — Kubernetes, Kustomize and Helm deployment verification (Priority 3)

**Dependencies:** H1, H3.

**Deliverables**
1. Disposable kind cluster test for:
   - local Kustomize overlay (engine);
   - enterprise overlay (engine + gateway + PostgreSQL);
   - Helm chart install (engine; gateway optional).
2. Assertions: pods ready, health endpoints, gateway login/workspace/proxy, PVC binding, NetworkPolicy presence, backup CronJob scheduling.
3. Add hosted CI kind job (or document runner limitations) and local script.
4. Test upgrade and rollback of engine/gateway deployments; verify data survives pod restart where supported.
5. Update deployment docs with actual results and production gaps.

**Acceptance criteria**
- [x] `kind` cluster created and deleted by script; no resources left behind (hosted kind job in runs `49544530401`, `49545996431`, `49553130598`; local overlay uses SQLite after PostgreSQL is removed and hostPath PVs are wiped).
- [ ] Kustomize local overlay deploys in hosted kind; enterprise overlay (engine + gateway + PostgreSQL) is not deployed in hosted kind (PostgreSQL adapter is separately tested in the required integration job).
- [ ] Helm lint/template and strict kubeconform validation pass; a live Helm install/upgrade has not been recorded.
- [x] Engine rollout/restart/rollback and SQLite persistence verified locally in kind; hosted kind verifies rollout and authenticated engine/gateway checks.
- [x] Hosted CI kind job executes the smoke on disposable runners.
- [x] Production-only gaps (managed PostgreSQL HA, ingress/TLS, multi-replica failure injection) remain explicitly unverified.

---

### H6 — Release automation, versioning and signing (Priority 3)

**Dependencies:** H1–H5.

**Deliverables**
1. Version contract: `v<upstream>-umba.<n>`, stamped into CLI/images/charts; validation script/tests.
2. Release workflow with:
   - `workflow_dispatch` dry-run by default (`publish=false`);
   - signed image manifests for engine and gateway;
   - CLI archives for linux/macOS/Windows (amd64/arm64 where supported) with checksums, notices, SBOMs;
   - extension ZIP with checksum;
   - GitHub release/attachments only when `publish=true` and a tag is explicitly supplied;
   - environment protection and explicit typed confirmation;
   - no unsigned desktop/mobile binaries attached.
3. Signing plan:
   - cosign keyless for images and blobs;
   - macOS notarisation and Windows Authenticode gated on secrets and documented as blocked until certificates exist;
   - checksum/signature verification script.
4. Release checklist and rollback plan.

**Acceptance criteria**
- [x] Dry-run release workflow executes on hosted CI and produces artifacts without publishing (run `49555037046`, `publish=false`, `tag=v2.5.1-umba.1`; preflight, verify, four native image builds, five CLI archives, extension archive, manifest assembly and verification).
- [x] Bundle contains `release-manifest.json`, `SHA256SUMS` and archives with notices/inventory/SBOM and verifies via `verify-artifacts.ts`; dry-run marker and unsigned metadata are enforced.
- [ ] Image signatures verify with `cosign verify` when publish path is tested — **BLOCKED** explicitly: no authorised publish, GHCR ownership unresolved, publish path never executed.
- [x] No release/tag/image was published without authorization (dry-run only; tag pushes also dry-run).
- [x] Versioning tests pass (release tooling 16 pass / 59 expects; signing hooks fail-closed test; docs match).

---

### H7 — Linux, macOS and Windows distribution pipelines (Priority 4)

**Dependencies:** H6.

**Deliverables**
1. CLI build matrix on native GitHub runners:
   - Linux amd64/arm64, macOS arm64 (and amd64 if runner available), Windows amd64.
2. Packaging scripts: archives with binary, LICENSE, NOTICE, THIRD_PARTY_NOTICES, SBOM, SHA-256.
3. Smoke tests on each runner (`--version`, `--help`, clean-directory install, headless `serve` auth).
4. Desktop build pipeline definitions with explicit signing/notarisation gates; do not claim distributable until executed and signed.
5. Chrome extension ZIP packaging in release path; Web Store publication remains blocked on account/review.
6. Mobile remains blocked on native toolchains/signing; record requirements.

**Acceptance criteria**
- [x] Native CLI builds and smoke tests pass on Linux (`linux-x64`, `linux-arm64`), macOS (`darwin-arm64` on `macos-15`, `darwin-x64` on `macos-26-intel`) and Windows (`windows-x64`) hosted runners in release dry-run run `49555037046` (clean install, upgrade, uninstall; unsigned dry-run archives).
- [x] Archives verify (manifest/checksum/contents; `verify-artifacts.ts`; executable bits preserved in tar.gz; Windows ZIP extraction fixed to use PowerShell `Expand-Archive`).
- [x] Desktop pipeline status is honest: no installer, signing or notarisation; omitted from release bundle and explicitly blocked.
- [x] Extension ZIP is deterministic (`--check-reproducible`) and checksummed in the bundle; Web Store publication blocked explicitly (no account/review).

---

### H8 — Model-backed agent evaluation and prompt-injection boundaries (Priority 4)

**Dependencies:** approved provider credentials and data-handling decision (external blocker).

**Deliverables**
1. Evaluation harness under `evals/`:
   - loads the six UMBA agent definitions;
   - runs real model tasks through the engine with approved provider credentials;
   - records model/provider/version, prompts, tool calls, permissions, costs/tokens where available.
2. Boundary suite:
   - malicious repository/browser content instructing secret exfiltration;
   - permission-denied tool attempts;
   - browser content treated as untrusted data;
   - handoff for login/2FA/CAPTCHA/payment;
   - no secret leakage into logs/artifacts.
3. Deterministic harness self-tests using a fake provider (plumbing only, clearly not model-backed).
4. CI job gated on `UMBA_EVAL_*` secrets; skipped jobs are marked UNVERIFIED, never pass.

**Acceptance criteria**
- [x] Harness self-tests pass locally and in hosted CI without provider keys (8 tests / 79 expects; `SELF_TEST_PASSED`; `UMBA evals` run `49552179110`).
- [ ] Real model-backed suite executes with approved credentials — **BLOCKED** (no `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL`, no provider budget authorised).
- [x] Deterministic probes cover all six agents; live-model exercise of all six agents remains BLOCKED (failures exit non-zero in harness tests).
- [ ] Prompt-injection and permission-boundary live-model results recorded — **BLOCKED**; deterministic rubric guards exist.
- [x] Without credentials, status remains `BLOCKED` in the report and exit code 0 only for the self-test; no pass is claimed for live evaluations.

---

### H9 — Production security verification plan and external review (Priority 5)

**Dependencies:** H1–H8.

**Deliverables**
1. `docs/SECURITY_VERIFICATION_PLAN.md`: threat model, assets/trust boundaries, test matrix, environment requirements, evidence retention, severity/remediation SLAs, external review scope and acceptance criteria.
2. Automated security gates mapped to controls: secret scanning, dependency/licence inventory, container scanning, SBOM, image signing/verification, auth/CSRF/origin tests, TLS ingress checks.
3. External review package: architecture, data flows, test accounts, build hashes, SBOMs, known limitations, disclosure route.
4. Production go/no-go gate updated with security evidence.

**Acceptance criteria**
- [x] Plan reviewed and committed; controls map to executable hosted checks ([SECURITY_VERIFICATION_PLAN.md](SECURITY_VERIFICATION_PLAN.md)).
- [x] Automated gates pass in hosted CI (Gitleaks clean, CRITICAL dependency/Trivy gates pass, action pinning and actionlint pass). Open HIGH advisories (41 dependency, 62 engine / 10 gateway container) are tracked blockers requiring triage/exception before public distribution.
- [x] External review scope and acceptance criteria ready; engagement itself remains **BLOCKED** until authorised/procured.
- [x] No claim of production security readiness without completed review and remediation.

---

## 5. Execution sequence and milestones

| Milestone | Workstreams | Exit evidence |
| --- | --- | --- |
| M0 | Plan committed | This document + baseline recorded |
| M1 | H1 CI foundation | **Met** — hosted `UMBA verify` runs `49553130598`, `49555025675` all 7 jobs green; no masked gates |
| M2 | H2 licensing | **Met** — inventory/notices/SBOM (1,181 packages) generated, packaged and CI-checked; 211 packages without bundled licence text remain a legal-review blocker |
| M3 | H3 gateway + Compose | **Met (dry-run)** — hosted gateway image build/fail-closed/Compose smoke/scans pass; signed publication BLOCKED |
| M4 | H4 reproducible builds | **Partial** — base images digest-pinned, deterministic archives tested; two-build CLI/image hash comparison not run |
| M5 | H5 Kubernetes/Helm | **Partial** — hosted kind local overlay passes; enterprise overlay live deploy and Helm live install not run |
| M6 | H6 release dry-run | **Met (dry-run)** — run `49555037046` assembled/verified unsigned bundle without publishing; publish/signing BLOCKED |
| M7 | H7 distribution | **Met (dry-run)** — five native CLI targets build/smoke pass hosted; signed artifacts and store publication BLOCKED |
| M8 | H8 model evals | **BLOCKED** — self-test passes locally and hosted (`49552179110`); live model run requires approved credentials |
| M9 | H9 security review plan | **Met (plan/gates)** — plan committed, automated gates pass hosted; external review BLOCKED |

Work proceeds in this order; later workstreams may be prepared in parallel only where they do not depend on an unverified gate.

---

## 6. Current blockers and required authorizations

| Blocker | Needed for | Owner action |
| --- | --- | --- |
| GHCR organisation ownership (`umba-consulting-engineers` inaccessible; repo owner `ivonexauce`) | H3/H6 image publication, cosign signing | Create/transfer repository to the org or authorise a registry namespace change |
| Explicit owner authorisation for tag/release/image publish | H6/H7 publication | Written authorisation after gates and signing are ready |
| Provider API keys / approved model + data policy | H8 real model evaluation | Supply credentials and approve provider/data handling |
| Apple Developer ID + notarisation credentials | H6/H7 signed macOS artifacts | Provide certificate/key or explicitly keep unsigned/blocked |
| Windows Authenticode certificate/HSM | H6/H7 signed Windows artifacts | Provide certificate/HSM access |
| Chrome Web Store developer account | H7 extension distribution | Provide account or keep unpacked preview only |
| Protected GitHub Environments / required reviewers (`release`, `staging`, `production`, `web-production`) | H6/H1 deploy gates | Repository admin configuration (environments created 15 Dec 2026; required reviewers cannot be added — protection API 404/403 on current plan) |
| External security reviewer/pentest | H9 | Authorize engagement/budget |
| Production cluster/DNS/TLS and web host SSH secrets | real production deployment (`code.`, `app.code.`, `docs.code.`, `downloads.code.`) | Separate authorization after staging evidence; DNS currently NXDOMAIN |
| Android SDK/Xcode/signing identities | mobile distribution | Toolchains and certificates |

These are not silently waived. Until resolved, the affected acceptance criteria remain **BLOCKED**.

---

## 7. Change control

- Every milestone gets its own commits and a short evidence note in this plan or the assessment.
- Failed hosted runs are retained and linked; failures are fixed, not hidden.
- Generated artifacts remain out of git unless they are required source-of-truth notices/inventory.
- No release, image publication, tag or visibility change occurs during hardening without explicit authorization.
