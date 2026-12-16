# Public Visibility Decision Report

**Decision date:** 16 December 2026
**Repository:** `ivonexauce/UMBA-CODE` — `public`, default branch `umba-rebrand`
**Audited code baseline:** `37e8cd126d7f525aa2e2276ef799540f1afdc453`
**Visibility changed by owner:** `2026-12-16T09:20:51Z` (`updated_at`)
**Related documents:** [Billing diagnosis](GITHUB_ACTIONS_BILLING_DIAGNOSIS.md), [Public repository security audit](PUBLIC_REPOSITORY_SECURITY_AUDIT.md), [Cost optimization](GITHUB_ACTIONS_COST_OPTIMIZATION.md)

---

## 1. Decisions

| Decision | Verdict | Summary |
|---|---|---|
| **Public source visibility** | **CONDITIONAL GO** (already public) | Source can remain publicly visible: MIT licence and OpenCode attribution preserved, hosted `UMBA verify` is 7/7 green on standard public runners, current tree has 0 Gitleaks findings, and action references are SHA-pinned. Conditions in §3 remain open and should be closed promptly. |
| **Public production release / deployment** | **NO-GO** | Public source visibility is not production authorization. Production gates G6–G8 and D1–D5 remain pending, HIGH dependency/container findings remain open with no D3 risk acceptance, branch/environment protections are absent, signing/deployment secrets are not configured, and no release has been published. |

This report makes **no change** to repository visibility, billing/payment settings, branch protections, environments, secrets, packages, images, tags, releases, DNS, or hosting. The owner made the repository public; this audit records evidence and the conditions that follow.

---

## 2. Final audit report table

| Required area | Status | Evidence and findings |
|---|---|---|
| **Billing root cause** | **Resolved for public standard runners** | Pre-public run `49754741255` (push, `4aaa3a2480068460b6fd8ef7b08569b0ca6802d9`, 08:35:07Z) failed **7/7 jobs in 2–3s with 0 steps and no runner**, annotation: recent account payments failed / spending limit needs increase. Account billing API was inaccessible (`403`/`404`, token lacks `user` scope). After owner made repo public, same SHA/run `49763043272` allocated standard runners without any billing change. No billing settings changed. |
| **Public runner eligibility** | **Eligible and verified** | Repo is `public`; all seven `UMBA verify` jobs request standard `ubuntu-24.04`. Run `49767279858` executed all seven jobs on GitHub-hosted standard runners (`GitHub Actions 1000001100..06`); public standard-runner usage is free/included without account minute billing. |
| **Larger runners** | **Not used / no paid exposure in UMBA workflows** | All seven UMBA verify jobs use standard `ubuntu-24.04`. No UMBA workflow uses larger runner SKUs, self-hosted runners, or Blacksmith. Inherited upstream workflows declare 38 Blacksmith job definitions (18 files) and 53 macOS/Windows/Blacksmith job definitions; PR #1 `check-test` has been queued since 15 Dec because Blacksmith is not provisioned. Release CLI matrix uses standard hosted macOS/Windows/Linux labels only on tag/dispatch with dry-run/publish gates. |
| **Workflow security** | **Conditional — open hardening actions** | 34 tracked workflow files / 117 jobs; 15 registered active (5 UMBA + 10 upstream), 19 tracked files not returned by workflows API. 293 direct `uses:` refs all SHA/local pinned (0 unpinned); UMBA check passed (82 refs / 5 files). Default workflow token permission `read`; `allowed_actions: all`, `sha_pinning_required: false`; 46 jobs declare write perms. Active inherited `triage-close-prs` (daily, ungated) attempted upstream PR cleanup and failed with `403` (no writes succeeded); `triage-compliance-close` (every 30m, ungated) failed on missing `dev` branch when matching items existed (latest run succeeded with no matching items); `triage-pr-standards`/`triage-contributor` are active `pull_request_target` writers. Branch protection returns `404` (unprotected), rulesets `[]`; four environments have zero protection rules, admin bypass allowed. Owner actions: enable protections, disable unused upstream workflows. |
| **Secret / history audit** | **Clean tree; 2 historical credential-shaped values exposed** | Clean archive scan at `4aaa3a2480`: **0 Gitleaks findings** (175.27 MB); hosted Gitleaks step passed on `37e8cd126d`; no tracked `.env`; repo secrets/variables = 0. Full history scan: 29,790 commits / 943.68 MB → **255 `generic-api-key` findings** (47 files / 63 commits): 251 false positives (golden fixtures 150, `.stats.yml` 40, i18n 39, generated/keyword false positives 18, identifier false positives 4), 2 public-by-design identifiers (DigitalOcean OAuth client ID, Stripe `pk_test_` publishable key), **2 credential-shaped provider API keys from inherited upstream history** (Cerebras key in `opencode.json` commit `71cd84db`; Daytona key in `daytona.ts` commit `0bedea52`, removed next day). Neither is in HEAD; both are reachable in public history. Values not printed/used. GitHub secret scanning/push protection/validity checks/Dependabot security updates are disabled; alerts endpoint 404. Owner action: enable settings and verify revocation upstream. |
| **Core test suite** | **Local pass; hosted coverage gap** | Local `packages/core` full run with `node` v26.14.0 on PATH and `bun test --timeout 30000`: **9,049 tests across 430 files — 9,012 pass, 37 skip, 0 fail**, 451,980 expects, 256.46s, exit 0. Earlier default PATH/5s run had 39 environment-induced failures (16 missing `node` in PATH, 23 5s timeouts); targeted rerun of 9 files with PATH + 30s timeout gave 197 pass/1 skip/0 fail. Hosted `Application tests` (run `49767279858`) passed all its test/build steps but **does not run `packages/core` tests**; add core test job. |
| **Dependency scan** | **0 CRITICAL; HIGH findings open** | Dependency audit artifact: 42 advisories — **0 CRITICAL, 22 HIGH** (21 `tar`, 1 `zod`), 18 moderate, 2 LOW; blocking `--audit-level=critical` step passed, JSON report exit 1. Trivy FS SARIF: 37 results (21 HIGH, 15 MEDIUM, 1 LOW), 0 secrets. Fresh images from `37e8cd126d`: **engine 39 HIGH, gateway 33 HIGH, both CRITICAL=0, secrets 0, misconfigs 0** (ignore-unfixed). Open HIGH remain unaccepted; D3 pending; higher counts replace stale register values. |
| **Public visibility** | **CONDITIONAL GO (source only)** | Repo is public with MIT licence and upstream attribution retained; no current-tree secrets; hosted CI green on free standard runners. Conditions: enable GitHub security features; branch protection/ruleset; environment reviewers; disable upstream automation; handle historical credential exposure; remediate/accept HIGH vulnerabilities; add core tests to CI; update docs that still say private/stale. |
| **Hosted CI (run ID / SHA / results)** | **PASS — 7/7 jobs** | Run **`49767279858`** (`UMBA verify`, push, `umba-rebrand`, SHA **`37e8cd126d7f525aa2e2276ef799540f1afdc453`**), created `2026-12-16T09:45:16Z`, completed `09:48:58Z`, **conclusion `success`**: Lint/typecheck/dependency audit (1m27s), Application tests (1m22s), Gateway PostgreSQL integration (47s), Container images and Compose (2m31s), Kubernetes deployment kind (3m39s), Compose/Kubernetes/Helm manifests (20s), Secret and vulnerability scan (1m36s). Pre-fix public run `49763043272` was 5/7 (2 code defects fixed in `37e8cd126d`); pre-public run `49754741255` was 0/7 (billing, zero steps). |
| **Owner actions** | **Pending — see §4** | Enable secret scanning/push protection/Dependabot; configure branch protection/ruleset and environment reviewers; disable/guard inherited upstream scheduled and PR-target workflows and Blacksmith jobs; verify/revoke historical credentials with upstream/providers; remediate or explicitly accept HIGH dependency/container findings (D3); add `packages/core` tests to hosted CI; update stale private-repo documentation; complete production gates G6–G8 / D1–D5 and signing/secrets authorizations before any release or deploy. |

---

## 3. Why public source remains Conditional GO — and what stays NO-GO

### 3.1 Basis for source visibility

- The repository licence is **MIT** and the upstream OpenCode copyright/licence text is intact; branding and attribution docs remain in place.
- Standard hosted runners are available on public repositories, restoring CI without any billing change; code baseline `37e8cd126d` is **7/7 green** in run `49767279858`.
- Current tree secret scan is clean (0 findings), hosted Gitleaks step passed, no repository secrets/variables exist, and every direct action reference across all 34 workflow files is SHA/digest pinned.
- UMBA workflows use read-only top-level permissions, gated publish/deploy inputs, and only standard `ubuntu-24.04` runners on the normal verification path.

### 3.2 Open conditions on public visibility

1. **GitHub security features disabled**: `secret_scanning`, `secret_scanning_push_protection`, `secret_scanning_validity_checks`, `secret_scanning_non_provider_patterns`, and `dependabot_security_updates` are all `disabled`; vulnerability alerts endpoint returns `404`.
2. **No branch governance**: `umba-rebrand` is unprotected (`404`, enforcement off), rulesets `[]`; direct pushes/force-pushes/deletions are not restricted and required checks are not enforced.
3. **No environment protection**: `production`, `release`, `staging`, `web-production` have no protection rules, no deployment branch policy, and `can_admins_bypass: true`.
4. **Historical credential exposure**: two credential-shaped provider keys exist in inherited upstream history (Cerebras in `opencode.json` commit `71cd84db`; Daytona in `daytona.ts` commit `0bedea52`, removed next day). They are reachable from the now-public fork history even though absent from HEAD and never printed or used here.
5. **Inherited workflow automation**: active ungated scheduled `triage-close-prs` attempts upstream PR comment/close actions and fails `403`; `triage-compliance-close` runs every 30 minutes and fails when matching items exist because the `dev` branch is missing (most recent run succeeded with no matching items); `triage-pr-standards`/`triage-contributor` are active `pull_request_target` writers; `check-test` remains queued for unprovisioned Blacksmith runners. Two active scheduled triage workflows produce recurring failed or risk-prone runs.
6. **Open HIGH vulnerabilities**: 22 dependency HIGH advisories and container HIGH findings (engine 39, gateway 33) remain open with CRITICAL = 0; D3 risk acceptance is pending. Public source does not equal secure distribution.
7. **Hosted coverage gap**: `packages/core` tests pass locally (9,012 pass / 0 fail with correct PATH and 30s timeout) but are not part of hosted `UMBA verify`; default environment had produced 39 env-induced failures.
8. **Stale docs**: `README.md`, `SECURITY.md`, and `docs/GITHUB_GOVERNANCE.md` still say the repository is private; `docs/SECURITY_VULNERABILITY_REGISTER.md` has an older SHA and container counts; update to reflect public visibility and fresh scan evidence.
9. **Stale remote branch**: merged PR #1 head branch `security-remediation` still exists on remote; optional cleanup.

### 3.3 Why production remains NO-GO

- Phase 21 / final production readiness gates **G6 (written pilot authorization), G7 (named evaluators), G8 (pilot exit date/criteria), and D1–D5** remain pending; no record in `docs/PHASE11_OWNER_APPROVAL_RECORD.md` authorizes pilot/production execution.
- **D3** (accept/remediate HIGH findings) is unresolved; this audit does not accept risk on the owner's behalf.
- No signing/notarization credentials, registry publication authorization, deployment secrets, or package publishing have been approved/configured; release/deploy defaults are dry-run/fail-closed and no tags/releases exist.
- No protected release environment or branch protection prevents unauthorized publish/deploy; §3.2 conditions are prerequisites to safe public operation.
- GHCR package state could not be verified with current token (`403`, missing `read:packages`); production publication is unverified and unauthorized. Do not treat public source availability as launch approval.

---

## 4. Owner action register

| Priority | Action | Evidence / location | Notes |
|---|---|---|---|
| **P0** | Keep production release/deploy on **NO-GO**; do not dispatch `umba-release` with publish=true or `umba-deploy`/`umba-web-deploy` with deploy=true | Gates G6–G8 / D1–D5; no secrets; no protection rules | Public source visibility only |
| **P0** | Enable GitHub secret scanning, push protection, validity checks, non-provider patterns, Dependabot alerts and Dependabot security updates | Repo Settings → Code security; API currently all disabled | Public repo free security features; no action taken by audit |
| **P0** | Disable/gate unused inherited upstream workflows, at least `triage-close-prs`, `triage-compliance-close`, `triage-pr-standards`, `triage-contributor`, `triage-slop`, `triage-close-linked`, and `check-test` | Active workflows API; run `49766221303` attempted upstream writes; run `49661694817` failed on missing `dev` ref when matching items existed (latest run `49768972940` succeeded with no items); PR #1 `check-test` queued Blacksmith | Prevents unintended upstream actions, failed-run noise, queued Blacksmith jobs, future paid/third-party runner use |
| **P1** | Configure branch protection or ruleset on `umba-rebrand`: require PR review, required status checks (all 7 `UMBA verify` jobs), no force-push/deletion, admin enforcement | Branch API currently `protected: false`, rulesets `[]` | Now available on public repo; protect release source |
| **P1** | Add required reviewers, deployment branch policy, and disable admin bypass on `release`, `production`, `staging`, `web-production` environments | Environments API: zero protection rules, `can_admins_bypass: true` | Required before any publish/deploy gating is trustworthy |
| **P1** | Handle historical credential exposure upstream: notify `anomalyco/opencode`/providers for commits `71cd84db` and `0bedea52`; confirm revocation/rotation; decide on coordinated history scrub only with explicit authorization | Full-history Gitleaks triage; values not printed/used | Rewriting fork history alone is incomplete/destructive; not done |
| **P1** | Remediate or explicitly risk-accept (D3) 22 dependency HIGH and container HIGH (engine 39, gateway 33); update base images/dependencies and rescan | `dependency-audit`, `image-scan-results`, `security-scan-results` artifacts from run `49767279858` | 0 CRITICAL does not mean clean; HIGH remain open |
| **P2** | Add `packages/core` test job to `UMBA verify` with `node` on PATH and `--timeout 30000`; ensure standard `ubuntu-24.04` runner | Local pass: 9,012 pass / 37 skip / 0 fail across 9,049 tests; hosted Application tests omit core | Also update `SECURITY_VULNERABILITY_REGISTER.md` with fresh scan/test evidence |
| **P2** | Update `README.md`, `SECURITY.md`, `docs/GITHUB_GOVERNANCE.md`, `docs/SECURITY_VULNERABILITY_REGISTER.md` from private/old baseline to public/current baseline; remove stale merged `security-remediation` branch | Docs currently say private or old SHA/counts | Documentation consistency for public visitors |
| **P2** | Keep UMBA verify on standard `ubuntu-24.04`; do not enable larger/Blacksmith/self-hosted runners; review whether weekly `umba-evals` schedule is needed while model eval is `BLOCKED` | Cost report: no paid runners in UMBA workflows; 702 job-seconds in last run | Avoid third-party billing and noise |
| **P3** | Verify GHCR namespace/package state and ownership/transfer decisions (A2/A3 from governance register) before any release | Token lacks `read:packages` (403); `umba-consulting-engineers` org status previously 404 | Only after publication authorization; see `OWNER_DECISION_REGISTER.md` |
| **P3** | If repository is ever made private again, fix account billing/spending-limit issue before relying on Actions | Pre-public run `49754741255`: 0 steps, billing annotation | No billing changes made |

---

## 5. Evidence index

| Evidence | Value / location |
|---|---|
| Hosted successful run | `49767279858`, https://github.com/ivonexauce/UMBA-CODE/actions/runs/49767279858 — `success`, 7/7, SHA `37e8cd126d7f525aa2e2276ef799540f1afdc453` |
| First public run (pre-fix) | `49763043272`, SHA `4aaa3a2480068460b6fd8ef7b08569b0ca6802d9` — 5 success / 2 failure (licence inventory; Compose read-only home) |
| Pre-public billing-blocked run | `49754741255`, SHA `4aaa3a2480068460b6fd8ef7b08569b0ca6802d9` — 7/7 failure, 0 steps, no runner |
| Fix commit | `37e8cd126d` — `fix(ci): cover cross-platform licences and container data home` (4 files: runtime Dockerfile, inventory, SBOM, notices) |
| Hosted artifacts | `dependency-audit`: 42 advisories (22 HIGH, 18 moderate, 2 LOW, 0 CRITICAL); `security-scan-results`: 37 SARIF results (21 HIGH, 15 MEDIUM, 1 LOW), 0 secrets, CRITICAL scan pass; `image-scan-results`: engine 0 CRITICAL/39 HIGH, gateway 0 CRITICAL/33 HIGH; `eval-report`: harness self-test pass, model eval `BLOCKED` |
| Local Gitleaks clean tree | 0 findings on clean archive (`4aaa3a2480`); hosted Gitleaks step passed on `37e8cd126d` |
| Local Gitleaks history | 29,790 commits / 943.68 MB; 255 `generic-api-key` findings, 47 files, 63 commits; triage: 251 false positives, 2 public-by-design identifiers, 2 historical credential-shaped provider keys |
| Local core suite | 9,049 tests / 430 files: 9,012 pass, 37 skip, 0 fail, 451,980 expects, 256.46s, exit 0 (`bun test --timeout 30000`, Bun 1.4.5, Node v26.14.0 on PATH) |
| Other local checks | `bun run check` 40/40; `bun run licenses:check` pass (1,151 packages); `bun script/check-actions-pinned.ts` pass (82 refs/5 UMBA workflows); gateway 53 pass/1 skip; devops 24 pass; Phase 21 20 pass; release tooling 16 pass/0 fail |
| Repo settings snapshot | public/default `umba-rebrand`/MIT; branch protection 404; rulesets `[]`; 4 environments no protection; secrets/vars 0; security_and_analysis all disabled; Actions allowed all, SHA pinning not required, workflow token read |
| Sibling audit documents | `docs/GITHUB_ACTIONS_BILLING_DIAGNOSIS.md`, `docs/PUBLIC_REPOSITORY_SECURITY_AUDIT.md`, `docs/GITHUB_ACTIONS_COST_OPTIMIZATION.md`, this report |

**Final status:** public source visibility **CONDITIONAL GO**; hosted CI **7/7 PASS** on `37e8cd126d`; public production release **NO-GO** pending owner actions and unresolved gates.
