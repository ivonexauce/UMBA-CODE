# UMBA CODE — Production Hardening Plan

**Plan date:** 15 December 2026
**Baseline:** [Production Readiness Assessment](PRODUCTION_READINESS_ASSESSMENT.md), commit `567673c81e`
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
- [ ] `UMBA verify` run on current HEAD concludes **success**; all jobs executed, none skipped except documented conditional jobs.
- [ ] No masked test command (`|| true`, `continue-on-error`, `exit-code: 0`) remains in a security/test gate.
- [ ] PostgreSQL integration test executes and passes in hosted CI (not skipped).
- [ ] Engine and gateway images build in hosted CI.
- [ ] Gitleaks and Trivy execute; CRITICAL findings fail; SARIF uploaded.
- [ ] `UMBA deploy` is registered; kind-based deployment workflow passes locally and in hosted CI.
- [ ] Evidence recorded: run URL/IDs, job conclusions, commit SHA.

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
- [ ] `bun run licenses:inventory` succeeds and produces deterministic output.
- [ ] `bun run licenses:inventory --check` passes on the committed file.
- [ ] SBOM generated for the repository and each test artifact; valid JSON/schema sanity check.
- [ ] Container images contain licence/notice files; CLI archive contains them.
- [ ] Hosted CI runs the freshness check.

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
- [ ] `docker build -f deploy/docker/gateway.Dockerfile` succeeds locally and in CI.
- [ ] Gateway image runs as UID 10001, passes `/healthz`, fails closed without credentials, and proxies an authenticated engine request.
- [ ] `docker compose up -d` health checks pass for engine + gateway; scripted smoke passes; `down -v` leaves no project resources.
- [ ] Release workflow builds/publishes both images and signs both manifests.

---

### H4 — Reproducible Docker builds (Priority 2)

**Dependencies:** H3.

**Deliverables**
1. Pin base images by digest (or document and test digest overrides) for engine and gateway.
2. Add `.dockerignore` and deterministic build metadata (`SOURCE_DATE_EPOCH`, revision/version labels).
3. Reproducibility check script: build the CLI twice and compare SHA-256; build container images twice and compare configuration digests where feasible.
4. Document reproducible-build scope, limitations and commands.

**Acceptance criteria**
- [ ] Two clean CLI builds from the same commit produce identical SHA-256, or the exact non-determinism is documented with a failing gate.
- [ ] Container build inputs are pinned and `.dockerignore` excludes secrets/artefacts.
- [ ] CI executes the reproducibility check for the CLI.
- [ ] Results recorded with commands and hashes.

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
- [ ] `kind` cluster created and deleted by script; no resources left behind.
- [ ] Kustomize local + enterprise overlays deploy successfully.
- [ ] Helm install/upgrade succeeds; engine and gateway health checks pass.
- [ ] Engine/gateway rollout and rollback verified.
- [ ] Hosted CI job executes the same smoke or records a concrete blocker.
- [ ] Production-only gaps (managed PostgreSQL HA, ingress/TLS, multi-replica failure injection) remain explicitly unverified.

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
- [ ] Dry-run release workflow executes on hosted CI and produces artifacts without publishing.
- [ ] Artifact checksums, SBOMs and notices are attached/available and verify locally.
- [ ] Image signatures verify with `cosign verify` when publish path is tested in a disposable registry (or blocked explicitly).
- [ ] No release/tag is published without authorization.
- [ ] Versioning tests pass and docs match.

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
- [ ] Native CLI builds and smoke tests pass on Linux, macOS and Windows hosted runners.
- [ ] Archives verify (checksum, contents, executable bit where relevant).
- [ ] Desktop pipeline status is honest: built/unsigned/blocked, never presented as release-ready.
- [ ] Extension ZIP is reproducible and checksummed; store publication blocked explicitly.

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
- [ ] Harness self-tests pass locally/CI without provider keys.
- [ ] Real model-backed suite executes with approved credentials and produces a signed/retained result file.
- [ ] All six agents exercised; failures produce non-zero exit.
- [ ] Prompt-injection and permission-boundary results recorded; unresolved failures block production.
- [ ] Without credentials, status remains BLOCKED and no pass is claimed.

---

### H9 — Production security verification plan and external review (Priority 5)

**Dependencies:** H1–H8.

**Deliverables**
1. `docs/SECURITY_VERIFICATION_PLAN.md`: threat model, assets/trust boundaries, test matrix, environment requirements, evidence retention, severity/remediation SLAs, external review scope and acceptance criteria.
2. Automated security gates mapped to controls: secret scanning, dependency/licence inventory, container scanning, SBOM, image signing/verification, auth/CSRF/origin tests, TLS ingress checks.
3. External review package: architecture, data flows, test accounts, build hashes, SBOMs, known limitations, disclosure route.
4. Production go/no-go gate updated with security evidence.

**Acceptance criteria**
- [ ] Plan reviewed and committed; controls map to executable checks.
- [ ] Automated gates pass in hosted CI; exceptions documented with owner/expiry.
- [ ] External review scope and acceptance criteria ready; engagement itself remains blocked until authorized.
- [ ] No claim of production security readiness without completed review and remediation.

---

## 5. Execution sequence and milestones

| Milestone | Workstreams | Exit evidence |
| --- | --- | --- |
| M0 | Plan committed | This document + baseline recorded |
| M1 | H1 CI foundation | Green `UMBA verify` on current HEAD; no masked gates |
| M2 | H2 licensing | Inventory/notices/SBOM generated and CI-checked |
| M3 | H3 gateway + Compose | Image built/tested; scripted Compose deployment passes |
| M4 | H4 reproducible builds | Two-build hash comparison recorded |
| M5 | H5 Kubernetes/Helm | kind Kustomize/Helm deploy, upgrade, rollback pass |
| M6 | H6 release dry-run | Dry-run artifacts/checksums/SBOMs produced without publishing |
| M7 | H7 distribution | Native CLI matrix green; archives verified |
| M8 | H8 model evals | Real provider run recorded, or BLOCKED with exact requirement |
| M9 | H9 security review plan | Plan + gate mapping complete; external review blocked/pending |

Work proceeds in this order; later workstreams may be prepared in parallel only where they do not depend on an unverified gate.

---

## 6. Current blockers and required authorizations

| Blocker | Needed for | Owner action |
| --- | --- | --- |
| Provider API keys / approved model + data policy | H8 real model evaluation | Supply credentials and approve provider/data handling |
| Apple Developer ID + notarisation credentials | H6/H7 signed macOS artifacts | Provide certificate/key or explicitly keep unsigned/blocked |
| Windows Authenticode certificate/HSM | H6/H7 signed Windows artifacts | Provide certificate/HSM access |
| Chrome Web Store developer account | H7 extension distribution | Provide account or keep unpacked preview only |
| Protected GitHub Environments / required reviewers | H6/H1 deploy gates | Repository admin configuration |
| External security reviewer/pentest | H9 | Authorize engagement/budget |
| Production cluster/DNS/TLS | real production deployment | Separate authorization after staging evidence |
| Android SDK/Xcode/signing identities | mobile distribution | Toolchains and certificates |

These are not silently waived. Until resolved, the affected acceptance criteria remain **BLOCKED**.

---

## 7. Change control

- Every milestone gets its own commits and a short evidence note in this plan or the assessment.
- Failed hosted runs are retained and linked; failures are fixed, not hidden.
- Generated artifacts remain out of git unless they are required source-of-truth notices/inventory.
- No release, image publication, tag or visibility change occurs during hardening without explicit authorization.
