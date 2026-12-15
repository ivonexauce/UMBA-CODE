# UMBA CODE — Security Verification Plan

**Status:** plan, automated gates and evidence mapping committed in source.
Hosted CI runs and local evidence are recorded in
[PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).
Independent penetration testing has **not** been procured or performed, and
model-backed security evaluation is **BLOCKED** pending approved provider
credentials. No statement in this document is a claim of production security
readiness.

Related documents: [PRODUCTION_HARDENING_PLAN.md](PRODUCTION_HARDENING_PLAN.md) ·
[RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md) · [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) ·
[BROWSER_SECURITY.md](BROWSER_SECURITY.md) · [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Scope and objectives

Verify that UMBA CODE's security controls work as documented before any public
production launch or customer production onboarding:

1. Multi-user gateway authentication, session/cookie/CSRF handling, RBAC,
   workspace isolation, encrypted engine credentials, curated proxy and audit
   logging.
2. Engine/CLI local security posture: fail-closed server startup, Basic Auth
   when `OPENCODE_PASSWORD` is set, no auto-update path for UMBA builds, no
   secret leakage into logs/artifacts, and honest permission boundaries (the
   agent is **not** sandboxed).
3. Browser stack: Chrome MV3 extension, loopback bridge, tab-lending consent,
   origin/extension-ID pinning, redaction, untrusted page content handling and
   human handoff for login/2FA/CAPTCHA/payment.
4. DevOps control plane: request/approval/apply separation, production phrase
   confirmation, no approve/apply MCP tools, audit trail and command allowlists.
5. Supply chain and release integrity: pinned actions/containers, dependency
   audit, secret scanning, licence inventory/SBOM, container image scanning,
   reproducible packaging, checksums, signatures, protected environments and
   dry-run/fail-closed publication rules.
6. Static web surfaces: strict CSP, no inline script/style, security headers,
   TLS/HSTS, health probes and honest availability status.

Out of scope for this plan: upstream OpenCode code unrelated to UMBA changes,
third-party model-provider internal security, user-owned networks/endpoints,
and live exploitation/destructive testing of production systems.

## 2. Assets and trust boundaries

| Asset | Trust boundary | Primary threats |
| --- | --- | --- |
| Model provider keys, GitHub/registry/deploy/signing secrets | Runner/host environment → workflows/artifacts | Exfiltration via logs/artifacts, compromised runner, over-privileged workflow, pull-request secret access |
| Gateway session cookies, CSRF token, bearer tokens, admin password | Browser/native client ↔ gateway | Session theft/XSS/CSRF, fixation, brute force, weak reset/MFA absence, origin bypass |
| Gateway database (users, workspaces, encrypted engine passwords, audit) | Gateway process ↔ SQLite/PostgreSQL volume | SQL injection, backup exposure, key compromise, audit tampering, restore errors |
| Engine API and workspace filesystem | Gateway/client ↔ engine container/host | Unauthenticated access (must fail closed), SSRF/DNS rebinding, path/command abuse, agent unsandboxed execution |
| Agent/tool permissions and browser bridge | Agent ↔ local host/browser | Prompt injection from repository/web/tool content, secret exfiltration, unauthorised tab access, CSRF at loopback bridge |
| Release artifacts and images | CI → GHCR/GitHub release/downloads | Unsigned/tampered artifacts, dependency/container CVEs, tag mutability, unsigned desktop/mobile inclusion, checksum mismatch |
| Public static sites | Host/Caddy → visitor browser | XSS/content injection, clickjacking, missing TLS/HSTS, wrong availability claims, cache poisoning |
| Audit and incident evidence | Operators ↔ logs/artifacts | Log tampering, secret leakage into logs, missing retention |

## 3. Test matrix and controls

| Control | Verification method | Automated gate | Current status |
| --- | --- | --- | --- |
| Gateway password hashing, session hashing/expiry/revocation, CSRF/origin checks, login rate limiting, RBAC and workspace isolation, encrypted engine passwords, curated proxy, fail-closed startup | Unit/integration tests (`services/gateway/test/*.test.ts`), code review, live proxy checks in kind/Compose | `UMBA verify` → Application tests, Gateway PostgreSQL integration, Kubernetes (kind), container images/Compose | Verified in hosted CI on recorded run (see assessment); PostgreSQL integration not masked |
| Gateway PostgreSQL adapter | `UMBA_TEST_POSTGRES_URL` test against `postgres:17.6` service | `UMBA verify` → Gateway PostgreSQL integration (required) | Required and passing in hosted CI |
| Browser extension/bridge/MCP policy, redaction, pairing, tab grants, handoff | Unit tests + real-Chrome e2e for extension/bridge | `UMBA verify` → Application tests; local real-Chrome e2e | Unit tests verified in hosted CI; real-Chrome e2e local evidence only |
| DevOps approval/apply separation and production confirmation | Unit tests | `UMBA verify` → Application tests | Verified in hosted CI |
| Agent boundary policy (six agents: secret handling, deployment approval, evidence honesty, destructive actions, ADR evidence, docs availability) | Deterministic rubric self-tests + scripted harness tests (`evals/`) | `UMBA verify` → Application tests (self-test + real attempt); `UMBA evals` manual/scheduled workflow (`.github/workflows/umba-evals.yml`) | Self-test passes locally and in hosted CI (run `49552179110`); live model run **BLOCKED** (no `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL`) |
| Secret scanning | Gitleaks container over repository with `.gitleaks.toml` | `UMBA verify` → Secret and vulnerability scan (blocking) | Verified in hosted CI; local Compose secret directories are git-ignored |
| Dependency vulnerability scanning | `bun audit --json` report artifact + `bun audit --audit-level=critical` blocking | `UMBA verify` → Lint/typecheck/dependency audit | Critical blocking passes (currently 0 critical); HIGH/MODERATE/LOW advisories tracked in JSON artifact — 41 high advisories remain open and must be triaged before public distribution |
| Licence inventory and SBOM | `bun run licenses:check`; `licenses/inventory.json`, `licenses/sbom.cdx.json`, `THIRD_PARTY_NOTICES.md` | `UMBA verify` → Lint/typecheck/dependency audit; `UMBA release` verify | Verified in hosted `UMBA verify` runs `49553130598` and `49555025675` (1,181 packages, 211 without bundled licence file); remaining legal review noted in assessment |
| Filesystem vulnerability scanning | Trivy filesystem scan (CRITICAL blocking table, HIGH SARIF non-blocking) | `UMBA verify` → Secret and vulnerability scan; artifact `security-scan-results` | Verified in hosted CI; exceptions require owner/expiry if any |
| Container image vulnerability scanning | Trivy image JSON scan of built engine and gateway images; CRITICAL findings fail the job, HIGH findings are reported | `UMBA verify` → Container images and Compose; artifact `image-scan-results` (`trivy-engine.json`, `trivy-gateway.json`, `image-scan-summary.txt`) | Verified in hosted `UMBA verify` runs `49553130598` and `49557176535`: 0 CRITICAL; latest run reports engine 62 HIGH, gateway 56 HIGH (`image-scan-summary.txt`; earlier run reported gateway 10 HIGH) |
| Action/container pinning and workflow syntax | `script/check-actions-pinned.ts`, actionlint container | `UMBA verify` → Lint/typecheck/dependency audit | Verified in hosted CI |
| Reproducible archives and release manifest integrity | Deterministic tar/zip tests, extension `--check-reproducible`, `verify-artifacts.ts`, tamper/unsigned/dry-run rejection tests | `UMBA verify` (release tooling tests); `UMBA release` verify/assemble | Verified locally and in hosted `UMBA release` dry-run (run `49555037046`); bundle has `dryRun: true` and no signatures |
| Image signing and verification | cosign keyless OIDC image signatures, provenance + SBOM attestations, `verify-published.ts` (manifest digest match + cosign verify + clean Compose pull/smoke) | `UMBA release` publish path only; `verify-published.ts` on clean environment | **BLOCKED** — no authorised publish, registry ownership unresolved, cosign publish path never executed |
| CLI signing (macOS Developer ID + notarisation, Windows Authenticode, Linux GPG checksum manifest) | Signing hooks fail closed on missing secrets; Authenticode status check; notarytool Accepted status; cosign/GPG verification | `UMBA release` publish path (`UMBA_REQUIRE_SIGNING=true`); `script/release/test-signing-hooks.sh` local | Hooks tested for fail-closed behaviour locally; credentials **BLOCKED**; no signed build exists |
| Protected release/deploy environments and approval | `check-environment.ts` requires `required_reviewers`; publish/deploy jobs target protected environments; dry-run default | `UMBA release`, `UMBA deploy`, `UMBA web deploy` | **Partially blocked** — GitHub Environments created (`release`, `staging`, `production`, `web-production`) but required reviewers cannot be added (repository plan rejects protection API); no repo secrets/variables |
| Web security headers/CSP/TLS/probe | Website tests enforce meta CSP + no inline JS/CSS; hosting Caddy tests enforce headers/TLS/clean routes; `deploy/web/probe.ts` checks live hosts | `UMBA verify` → website/console/docs/web config tests; `UMBA web deploy` post-deploy probe | Static tests verified in hosted CI; live headers/TLS **UNVERIFIED** (hosts NXDOMAIN, no deploy authorised) |
| Availability honesty | Website catalogue tests refuse `available` without artifact/checksum/HTTPS; docs state source/local/CI/production separately | `UMBA verify` → Website tests/build | Verified locally and in hosted CI |
| Authentication / authorisation manual checks | Engine 401/200, gateway login/CSRF/workspace isolation, viewer 403, cross-workspace 404 | Compose smoke in `UMBA verify`; smoke-cli in `UMBA release`; real-Chrome e2e local | Compose smoke verified in hosted CI; CLI clean-install/upgrade/uninstall smoke verified in the hosted release dry run (run `49555037046` and later) |
| Independent penetration test and threat-model review | External engagement using §7 scope | Not automatable; evidence stored as report + remediation tracker | **BLOCKED** — not procured/authorised |

## 4. Automated gate policy

- `UMBA verify` is required to pass on the exact release commit before any
  `UMBA release` publish. No job failure may be masked with `continue-on-error`
  or `|| true` for security-relevant checks (e.g. PostgreSQL integration).
- **Blocking:** Gitleaks secret scan, action pinning, workflow syntax,
  critical dependency audit (currently zero critical findings), Trivy CRITICAL
  filesystem/container findings (unfixed critical findings are reported
  separately; `ignore-unfixed: true` applies to fixable blocking), source unit
  and integration tests, image build/Compose smoke, kind deployment, manifest
  schema validation.
- **Reported (non-blocking, tracked):** Trivy HIGH SARIF and dependency
  HIGH/MODERATE/LOW advisories are uploaded as artifacts and reviewed; an open
  high finding requires an owner or a documented remediation plan/expiry before
  public release. The current dependency report has 41 HIGH, 33 MODERATE and 7
  LOW advisories in the workspace dependency graph (0 CRITICAL) and is retained
  in CI artifacts.
- **Fail-closed release gates:** missing signing secrets, missing protected
  environment, owner/registry mismatch, existing release/tag, dry-run manifest
  on publish, unsigned CLI on publish, missing blob signature, missing
  per-arch digests all abort publishing.
- **Blocked is not passed:** eval real mode without credentials exits 0 with
  report status `BLOCKED` and skipped cases; the workflow summary and artifact
  keep that status. A `SELF_TEST_PASSED` result validates only the harness and
  rubric, never live model behaviour.

## 5. Evidence retention

| Evidence | Location | Retention |
| --- | --- | --- |
| Workflow run logs, job conclusions, run IDs | GitHub Actions | Repository retention (default 90 days unless changed) |
| `security-scan-results` (Trivy FS table/SARIF), `image-scan-results` (Trivy image logs) | Workflow artifacts | 14-day workflow artifact retention; summarize in assessment before expiry |
| `bun-audit.json` dependency advisory report | Workflow artifact | 14 days |
| `eval-report.json` (self-test and real/BLOCKED) | Workflow artifact | 14 days; hashes only, no prompts with secrets or raw provider responses |
| Release dry-run bundle (`release-manifest.json`, `SHA256SUMS`, archives, `DRY-RUN.txt`) | Workflow artifact `release-bundle` | 14 days |
| Published release bundle + `SHA256SUMS.bundle` / `.asc` | GitHub release assets | Durable |
| Signing/registry ownership checks, preflight output | Workflow logs + assessment record | Run logs + assessment |
| External pentest report, remediation tracker, exception approvals | Owner-controlled private storage; summary linked in assessment | At least until next annual review and until all high/critical remediation is verified |

Artifacts must never contain live provider keys, signing private keys, kubeconfigs
or session cookies. If a secret leaks into a log or artifact, treat it as an
incident and rotate immediately ([INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §4.3).

## 6. Severity, remediation and exception SLAs

| Severity | Examples | Remediation target (once owner/on-call exists) |
| --- | --- | --- |
| Critical | Auth bypass/RCE, signing key compromise, malicious published artifact, production data exposure | Contain within hours; patch/rotate as soon as possible; block all releases until fixed |
| High | Privilege escalation requiring auth, stored XSS, SSRF to metadata, exploitable dependency in shipped path, missing MFA for customer production | Fix or mitigate before public production launch; target ≤7 days for deployed systems |
| Medium | Limited-impact DoS, missing hardening header, rate-limiter gap, low-privilege info leak | Target ≤30 days or documented accepted risk with owner/expiry |
| Low | Informational finding, minor hygiene, low-risk dependency advisory in dev-only path | Target ≤90 days or next scheduled release |

Exceptions must be recorded with finding ID, owner, justification, compensating
control, expiry date and approval in the readiness assessment or a linked
security tracker. No exception may waive a Critical finding for a public launch
or remove a blocking CI gate silently.

## 7. Independent penetration test / external review plan

**Status: BLOCKED** — no external reviewer is procured, no budget/engagement is
authorised, and no production environment exists. This section is the scope and
acceptance package for when the owner authorises an engagement.

### 7.1 Engagement scope

- **In scope:** gateway HTTP API (auth/session/CSRF/origin/RBAC/workspace
  isolation/curated proxy/rate limiting/audit), gateway configuration and
  secret handling, PostgreSQL mode, engine Basic Auth and server bind behaviour,
  container images/manifests (no unintended network exposure, non-root,
  read-only rootfs), Chrome MV3 extension + loopback bridge + browser MCP
  permission boundaries, DevOps control plane gates, static websites/headers,
  release pipeline gates and a sample of signed artifacts.
- **Environment:** a disposable staging deployment supplied by UMBA with
  synthetic data, test accounts for owner/admin/member/viewer, no real customer
  data, no production provider keys, and a defined test window. Owners receive
  IP allowlist details for the tester; destructive/DoS testing is limited and
  coordinated.
- **Out of scope:** upstream OpenCode components unrelated to UMBA changes,
  third-party model provider infrastructure, physical/social engineering,
  customer environments, live production exploitation without written approval.

### 7.2 Package to provide the reviewer

1. Architecture and trust-boundary summary (`docs/ARCHITECTURE.md`,
   `docs/BROWSER_SECURITY.md`, this document).
2. Test account credentials and environment URLs, seeded with synthetic data.
3. Commit SHA, build hashes, `release-manifest.json`, `SHA256SUMS`, SBOMs and
   image digests for the build under test.
4. Known limitations/accepted risks (gateway MFA/SSO/password reset gaps,
   in-memory rate limiter, DNS rebinding window, unsandboxed agent model,
   extension preview/unpacked status, preview-only desktop/mobile).
5. Disclosure route: private GitHub security advisories on the UMBA repository
   for authorised collaborators or UMBA Consulting Engineers via
   [umbaconsulting.com](https://umbaconsulting.com); encrypted channel for
   report delivery agreed in the engagement contract.

### 7.3 Acceptance criteria

- Report covers every in-scope area with methodology, evidence, CVSS/severity
  and reproduction steps; no unresolved Critical or High findings without an
  owner-approved, time-boxed exception; all others tracked with owner/date.
- Findings are retested after remediation; a retest statement is recorded in
  the readiness assessment.
- The assessment and governance gates are updated with the engagement outcome;
  public launch remains **NO-GO** until G8 in
  [PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md) is
  satisfied.
- No claim of "penetration tested" or "production secure" appears anywhere
  until the report is received, remediation is verified and the owner signs off.

## 8. Current gaps and required actions

1. **Model-backed evaluation BLOCKED:** supply approved provider credentials and
   data-handling decision via `UMBA_EVAL_API_KEY`, `UMBA_EVAL_MODEL` and optional
   `UMBA_EVAL_BASE_URL`; run the real mode and review failures. Self-tests are
   not a substitute.
2. **Container scan results:** Trivy image scans now complete on hosted runners
   (latest run `49557176535`: 0 CRITICAL; engine 62 HIGH, gateway 56 HIGH;
   run `49553130598` reported gateway 10 HIGH). HIGH findings require
   triage/exception before public distribution.
3. **Dependency HIGH advisories:** 41 high advisories in the hosted `bun audit` report (root workspace graph,
   largely upstream/transitive dev and runtime dependencies such as `tar`,
   `undici`, `sharp`, `happy-dom`, `fast-uri`, `ws`, `zod`, `@ai-sdk/provider-utils`)
   require triage, patching or documented exposure assessment before public
   binary distribution.
4. **Signing credentials and protected environments:** required before signed
   artifacts or authorised publishing can be tested.
5. **External penetration test:** procure and authorise; update this plan and
   the readiness assessment with results.
6. **Gateway limitations:** MFA/SSO/password reset, shared rate limiter, SSRF
   private-range/DNS pinning, immutable audit sink and production PostgreSQL
   HA/restore remain open for customer production as recorded in the readiness
   assessment.
7. **Preview surfaces:** Chrome extension is not store-reviewed; desktop/mobile
   are not distributable; hosts are not deployed. Do not represent them as
   production-ready.

## Phase 5 prepared documents (decision-ready, not executed)

| Document | Purpose |
|---|---|
| [GITHUB_GOVERNANCE.md](GITHUB_GOVERNANCE.md) | GitHub plan requirements, branch protection, environment reviewers, org ownership, commands and safe execution procedure |
| [ORG_MIGRATION.md](ORG_MIGRATION.md) | `umba-consulting-engineers` org migration plan: ownership, teams, GHCR, secrets, rollback |
| [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) | Controlled release checklist: versioning, signing, publishing, security approval, deployment authorization |
| [OWNER_DECISION_REGISTER.md](OWNER_DECISION_REGISTER.md) | Every external dependency: owner, cost, authorization required, current state |
| [OPERATIONS.md](OPERATIONS.md) | Infrastructure handover: Compose, Kubernetes, Helm, PostgreSQL backup, storage, secrets, monitoring, TLS/DNS, DR, rollback |
| [SECURITY_VULNERABILITY_REGISTER.md](SECURITY_VULNERABILITY_REGISTER.md) | Vulnerability register: 41 dependency HIGH, 118 container HIGH, severity/exploitability, remediation, risk acceptance |
