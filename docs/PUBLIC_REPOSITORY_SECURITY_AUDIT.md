# Public Repository Security Audit

**Audit date:** 16 December 2026
**Repository:** `ivonexauce/UMBA-CODE` — public, default branch `umba-rebrand`
**Code baseline audited:** `37e8cd126d7f525aa2e2276ef799540f1afdc453` (this audit documentation is committed after the baseline and does not change application code)
**Related documents:** [Billing diagnosis](GITHUB_ACTIONS_BILLING_DIAGNOSIS.md), [Cost optimization](GITHUB_ACTIONS_COST_OPTIMIZATION.md), [Public visibility decision report](PUBLIC_VISIBILITY_DECISION_REPORT.md)

---

## 1. Executive summary

The repository is public (owner action, `2026-12-16T09:20:51Z`) and hosted `UMBA verify` is green on the audited code baseline: **run `49767279858`, 7/7 jobs passed** on `37e8cd126d7f525aa2e2276ef799540f1afdc453`. The working tree secret scan is clean, action references are SHA-pinned, the MIT licence and upstream attribution are preserved, and no repository secrets or variables are configured.

However, **public source visibility carries unresolved security conditions**, and **public production release remains NO-GO**:

| Area | Audit result | Status |
|---|---|---|
| GitHub security features | Secret scanning, push protection, validity checks, non-provider patterns, and Dependabot security updates all `disabled`; Dependabot vulnerability alert endpoint returned `404` | **Open — owner action** |
| Branch / environment governance | Branch protection returned `404 Branch not protected` (API `protected: false`, enforcement off); rulesets `[]`; 4 environments with zero protection rules, `can_admins_bypass: true`, no deployment branch policy | **Open — owner action** |
| Secret scan — current tree | Gitleaks clean archive scan: **0 findings**; hosted Gitleaks step passed on `37e8cd126d`; no tracked `.env`; repository secrets/variables = 0 | **Clean** |
| Secret scan — git history | 29,790 commits / 943.68 MB scanned: **255 `generic-api-key` findings** in 47 files, 63 commits. 251 are fixture/prose/generated/identifier false positives, 2 are public-by-design identifiers, **2 are credential-shaped provider API keys from inherited upstream history** (not in HEAD) | **Open — treat as exposed; verify revocation upstream** |
| Workflow security | 34 workflow files / 117 jobs; 15 registered active workflows; 293 direct `uses:` references all SHA/digest/local pinned; default workflow permission `read`; `allowed_actions: all`, `sha_pinning_required: false`; 46 jobs declare write permissions; inherited active scheduled triage workflows fail and one attempts upstream PR writes (403) | **Open — disable/guard inherited automation** |
| Dependency vulnerabilities | `bun audit`: **0 CRITICAL**, 22 HIGH, 18 moderate, 2 LOW. Trivy FS HIGH report: 21 HIGH, 15 MEDIUM, 1 LOW. Fresh image scans: engine 39 HIGH, gateway 33 HIGH, both 0 CRITICAL, 0 secrets/misconfigs | **Open HIGH — D3 risk acceptance pending** |
| Tests | Local full core suite passes with `node` on `PATH` and `--timeout 30000`: **9,012 pass / 37 skip / 0 fail** (9,049 tests, 430 files, 256.46s). Hosted Application tests passes but **does not run `packages/core` tests** | **Pass locally; hosted coverage gap** |
| Documentation freshness | `README.md`, `SECURITY.md`, and `docs/GITHUB_GOVERNANCE.md` still describe the repository as private; `docs/SECURITY_VULNERABILITY_REGISTER.md` records an older SHA and older container counts | **Low — update docs** |
| Production readiness | Phase 21 / final assessment gates **G6–G8 and D1–D5 remain pending**; no risk acceptance for HIGH findings; no signing/Vault/deployment secrets; no tags or GitHub releases | **NO-GO for public production release** |

No repository settings, visibility, security features, environments, secrets, budgets, or billing settings were changed by this audit. All settings changes below are owner actions.

---

## 2. Verified repository and governance state

Queried from the GitHub REST API on 16 December 2026:

| Setting | Observed value |
|---|---|
| Repository | `ivonexauce/UMBA-CODE` |
| Visibility / private | `public` / `private: false` |
| Created / last visibility update | `2026-12-14T09:16:46Z` / `2026-12-16T09:20:51Z` |
| Default branch | `umba-rebrand` |
| Licence | `MIT` (SPDX `MIT`); upstream copyright/licence retained |
| Remote state | `umba-rebrand` @ `37e8cd126d`; remote `security-remediation` branch still exists; no tags; releases API count `0` |
| Branch protection (`umba-rebrand`) | `404 Branch not protected`; branch API `{protected: false, enforcement_level: "off"}` |
| Rulesets | `[]` |
| Actions enabled | `true` |
| Allowed actions | `all` (`sha_pinning_required: false`) |
| Default workflow permissions | `read`; `can_approve_pull_request_reviews: false` |
| Repository secrets / variables | `total_count: 0` / `total_count: 0` |
| Environments | `production`, `release`, `staging`, `web-production`; all have `protection_rules: []`, `deployment_branch_policy: null`, `can_admins_bypass: true` |
| `security_and_analysis` | `secret_scanning: disabled`, `secret_scanning_push_protection: disabled`, `secret_scanning_validity_checks: disabled`, `secret_scanning_non_provider_patterns: disabled`, `dependabot_security_updates: disabled` |
| Dependabot vulnerability alerts endpoint | `404` |
| GHCR package visibility | Not verifiable: token lacks `read:packages` (`403`) |
| Local git remotes | `origin` = `anomalyco/opencode` (upstream, never pushed); `umba` = `ivonexauce/UMBA-CODE` (only push target) |

The owner making the repository public removes the previous private-plan limitation on branch protection and environment reviewers, but **those protections have not been applied**. The repository currently permits direct pushes and unprotected environment targeting by admins.

---

## 3. Workflow security audit

### 3.1 Inventory

| Metric | Count / result |
|---|---:|
| Tracked workflow files on `umba-rebrand` | 34 |
| Jobs declared across all files | 117 |
| Workflows returned by GitHub Actions workflows API (`state: active`) | 15 |
| Tracked workflow files not returned by the API | 19 |
| Workflows explicitly gated with `github.repository == 'anomalyco/opencode'` | 12 |
| Direct `uses:` references in workflow files | 293 (87 local `./`, 206 remote) |
| Unpinned remote action references | **0** (all full 40-char commit SHAs; no `docker://` actions) |
| Local composite action references | `.github/actions/setup-bun/action.yml` and `.github/actions/prefetch-ghostty/action.yml` use SHA-pinned actions |
| UMBA workflow pinning check | `bun script/check-actions-pinned.ts`: **passed (82 references in 5 UMBA workflows)** |
| Jobs declaring write permissions | 46 |
| Jobs using Blacksmith runner labels | 38 (across 18 workflow files) |
| Jobs using Blacksmith, macOS, or Windows labels | 53 |
| `pull_request_target` workflows | 4 (`triage-close-linked`, `triage-contributor`, `triage-pr-standards`, `triage-slop`) |
| Reusable `workflow_call` workflows | 3 (`_build-desktop`, `_build-engines`, `check-test`) |

Registered active workflows (15): five UMBA workflows (`UMBA verify`, `UMBA release`, `UMBA deploy`, `UMBA web deploy`, `UMBA evals`) and ten inherited upstream workflows (`bot-catalog-refresh`, `check-bot-scope`, `check-test`, `nightly-beta`, `release`, `triage-close-linked`, `triage-close-prs`, `triage-compliance-close`, `triage-contributor`, `triage-pr-standards`).

Tracked files not returned by the workflows API (19): `_build-desktop.yml`, `_build-engines.yml`, `bot-nix-hashes.yml`, `check-ai-rs.yml`, `check-cli-rs.yml`, `check-desktop.yml`, `check-docs.yml`, `check-nix.yml`, `check-process-daemon.yml`, `check.yml`, `deploy-files.yml`, `deploy-site.yml`, `deploy-update.yml`, `deploy.yml`, `release-ai-rs.yml`, `release-cli-rs.yml`, `release-process-daemon.yml`, `triage-close-issues.yml`, `triage-slop.yml`. They are still part of the reviewed supply-chain scope and may register later if triggers/parser state change.

### 3.2 Positive controls

- Every direct action reference in all 34 workflow files is pinned to a full commit SHA; no floating tags.
- The five UMBA workflows use top-level `permissions: contents: read`. Write permissions are isolated to release publish/image jobs (`packages: write`, `id-token: write`, `attestations: write` on the image/publish path; `contents: write` only on the gated publish job) and are gated by plan/preflight/verify or publish inputs.
- `umba-release` defaults to dry-run; publishing requires `workflow_dispatch`, `publish=true`, typed confirmation `PUBLISH <tag>`, signing checks, and the `release` environment (currently unprotected).
- `umba-deploy` requires typed `DEPLOY`, an environment selection, immutable tag formats, and a kubeconfig secret that is not configured (fails closed).
- `umba-web-deploy` defaults to dry-run; deployment requires `deploy=true`, typed `DEPLOY`, `web-production` environment, and secrets that are absent.
- `umba-evals` records model-backed evaluation as `BLOCKED` when credentials are absent (not passed).
- `UMBA verify` uses only standard `ubuntu-24.04` runners with concurrency cancellation and read-only top-level token.

### 3.3 Active inherited automation findings

These are **upstream workflows carried in the fork**, not UMBA workflows:

1. **`triage-close-prs` — unintended upstream PR cleanup attempt.**
   Schedule `0 22 * * *`, permissions `contents: read`, `issues: write`, `pull-requests: write`, no upstream-repo gate. Run `49766221303` (16 Dec 2026 09:39:29Z on `4aaa3a2480`) printed `EXECUTE: PR cleanup for anomalyco/opencode`, fetched 1,423 upstream PRs, matched 10, and attempted to comment/close them using this repository's `GITHUB_TOKEN`. The first write failed: `GitHub request failed: 403 Forbidden — Resource not accessible by integration`. No upstream write succeeded because the token is scoped to `ivonexauce/UMBA-CODE`. The workflow still runs daily, consumes a runner job, and attempts unintended writes against another repository. **Disable/remove it or gate it before any token scope changes.**
2. **`triage-compliance-close` — every 30 minutes; fails when matching items exist.**
   Schedule `*/30 * * * *`, top-level write permissions (`issues: write`, `pull-requests: write`), no repo gate. It queries `.github/TEAM_MEMBERS?ref=dev` when open items carry the `needs:compliance` label; the remote has no `dev` branch. Run `49661694817` (15 Dec 2026) failed on that missing ref; the latest scheduled run `49768972940` (16 Dec 2026 09:54Z) succeeded because it logged `No open issues/PRs with needs:compliance label` and returned before requesting the missing ref. It still schedules up to 48 runs/day and fails whenever matching items exist.
3. **`triage-pr-standards` and `triage-contributor` — active `pull_request_target` workflows with write permissions.**
   Neither checks out untrusted PR code and both use SHA-pinned `actions/github-script`; `triage-pr-standards` failed on PR #1 (run `49612492869`) because `.github/TEAM_MEMBERS?ref=dev` does not exist in this repository. They operate on this fork rather than only upstream and add PR checks/comments; disable if not intentionally wanted.
4. **`check-test` — queued Blacksmith job.**
   PR #1 run `49612492789` (15 Dec 2026) has `unit (linux)` queued indefinitely because it targets `blacksmith-*` runner labels that are not provisioned for this repository. Build jobs were skipped.
5. **Gated upstream workflows** (`triage-close-linked`, `triage-slop`, `bot-catalog-refresh`, `nightly-beta`, `release`) correctly skipped or gated to `anomalyco/opencode`.
6. **Other inherited workflows** (17 upstream files not repo-gated) still define write-capable jobs and Blacksmith/macOS/Windows runners; see [Cost optimization](GITHUB_ACTIONS_COST_OPTIMIZATION.md) for the full label breakdown.

**Risk:** Active upstream scheduled/PR automation is unnecessary for UMBA CODE, produces failed/queued runs, and could cause unintended or abusive actions if tokens/permissions change. The `pull_request_target` workflows do not execute PR-controlled code, and all action references are pinned, limiting direct compromise; the main issue is integrity/noise and token-scope safety.

### 3.4 Workflow hardening recommendations (owner action)

- Disable all unused inherited upstream workflows (Actions UI) or delete/gate them with `github.repository == 'ivonexauce/UMBA-CODE'`; at minimum disable `triage-close-prs`, `triage-compliance-close`, `triage-pr-standards`, `triage-contributor`, `triage-slop`, `triage-close-linked`, and `check-test`.
- Enable branch protection or a repository ruleset on `umba-rebrand`: require PR review, require status checks (all seven `UMBA verify` jobs plus workflow syntax/pinning), block force-push and deletion, require signed commits if desired, enforce for admins.
- Add required reviewers and deployment branch policies to `release`, `production`, `staging`, and `web-production` environments; set `can_admins_bypass: false` after reviewers exist.
- Consider restricting `allowed_actions` or enabling `sha_pinning_required` after confirming local composite actions and needed action allowlist; currently all action refs are already pinned.
- Keep `UMBA verify` read-only and standard-runner-only; do not add write scopes to unrelated jobs.

---

## 4. Secret and history audit

### 4.1 Current working tree — clean

| Check | Result |
|---|---|
| Gitleaks directory scan on exported clean `HEAD` archive (`4aaa3a2480`, pre-fix tree, 175.27 MB scanned) | **0 findings** |
| Hosted Gitleaks step in run `49767279858` on `37e8cd126d` | **Success** (job `Secret and vulnerability scan` step 3) |
| Tracked `.env` files / local credential files | No `.env` tracked; `.env.example` is empty-placeholder template; no real keys present |
| `git grep` known token patterns (AWS keys, GitHub tokens, `sk-…`, `ghp_…`, private key headers) | Only obvious test fixtures in `test/` and docs/examples, excluded/ignored; no live credentials in tracked HEAD |
| Repository secrets / variables | `0` / `0` |
| Local `.cache/trivy` | Git-ignored scanner cache; not part of HEAD; clean archive used to avoid false positives |

`.gitleaks.toml` retains upstream fixture/prose allowlists (`test/`, `tests/`, `docs/`, `*.test.ts`, `.env.example`, known generated/i18n paths). The clean-tree result should therefore be read together with the full history triage below.

### 4.2 Full git history — 255 gitleaks findings triaged

Command: `gitleaks git . --config .gitleaks.toml --redact --report-format json --report-path /tmp/gl_umba_git.json --exit-code 0`.

| Metric | Value |
|---|---:|
| Commits scanned | 29,790 |
| Data scanned | 943.68 MB |
| Findings | 255, all rule `generic-api-key` |
| Unique files / commits with findings | 47 files / 63 commits |
| Findings in current HEAD tree | 0 (all historical; files removed or lines changed) |

Historical findings are inherited from upstream OpenCode history. Triage by category:

| Category | Files / findings | Disposition |
|---|---|---|
| Desktop golden fixture JSON (`packages/desktop/apps/desktop/golden/*.json`) | 4 files / 150 | False positives — synthetic fixture keys/IDs |
| Generated SDK stats (`.stats.yml` in `packages/tui/sdk`, `packages/sdk/go`, `packages/sdk`) | 3 files / 40 | False positives — generated metrics/identifiers |
| Translation catalogues (`packages/console/app/src/i18n/*`, `services/www/site/src/i18n/*`) | 26 files / 39 | False positives — translated prose containing API words |
| Other generated/keyword lines (`cloud/app/src/routes/workspace/[id].tsx` synthetic `oc_test_`/`oc_live_sk_` fixture keys, `tab-strip.tsx`, `sdk.gen.ts`, `layout.tsx`, `stripe/webhook.ts` UUID idempotency key, `tool-count-summary.tsx`) | 6 files / 18 | False positives — synthetic fixtures, keyboard shortcuts, UUIDs, type keys |
| Identifier false positives (`packages/app/src/context/language.tsx`, `packages/server/src/handlers/v2/permission.ts`, `packages/opencode/src/server/routes/instance/httpapi/handlers/v2/permission.ts`, `internal/llm/models/models.go`) | 4 files / 4 | False positives — camelCase identifiers (e.g. `PluralKey`, `savedPermissionHandlers`, `claude-3.5-sonnet`) |
| Public-by-design identifiers (`packages/opencode/src/plugin/digitalocean.ts` OAuth `DO_OAUTH_CLIENT_ID`; `packages/console/app/package.json` `VITE_STRIPE_PUBLISHABLE_KEY=pk_test_…`) | 2 files / 2 | Not secrets: OAuth client IDs and Stripe publishable test keys are public by design; no action |
| **Credential-shaped provider API keys** in removed upstream files (values not reproduced here) | **2 files / 2** | **Treat as exposed; verify revocation upstream** |
| **Total** | **47 files / 255** | |

#### Credential-shaped historical findings requiring action

1. **Cerebras-style API key in root `opencode.json`** — commit `71cd84dbbb59c3655ef9647e9cb1280eb16e73cb` (2025-08-01, “force models.dev refresh on auth login”), line 6, `provider.cerebras.options.apiKey = "csk-…"`. The file is not present in HEAD.
2. **Daytona API key in `daytona.ts`** — commit `0bedea52b19515c69057866ec958769004147f66` (2026-04-16), line 15, `apiKey: "dtn_…"`. The next day's commit `72d7cb717d` (2026-04-17) is titled “remove accidental commit of daytona plugin (#23030)”. The file is not present in HEAD.

Both commits are ancestors of `HEAD` and `origin/dev`; they are in the public upstream OpenCode history and therefore reachable through `ivonexauce/UMBA-CODE` now that the fork is public. The values were **not** printed in this report, and no attempt was made to validate whether they are still active (that would use the credentials). **Recommended action:** notify upstream maintainers / the providers to confirm revocation and rotate if still valid; decide with the owner whether coordinated history rewriting is warranted. Rewriting this fork's history alone would not remove the commits from upstream and would break all SHAs, so it is not performed here and requires explicit owner authorization.

### 4.3 Deploy and credential hygiene

- `.env.example` contains empty placeholders and says not to commit real values.
- Helm/Compose/Kubernetes manifests reference `OPENCODE_PASSWORD`, `KUBE_CONFIG_PRODUCTION`, `KUBE_CONFIG_STAGING`, `WEB_DEPLOY_SSH_KEY`, `WEB_DEPLOY_KNOWN_HOSTS`, `WEB_DEPLOY_HOST`, `WEB_DEPLOY_USER`, `UMBA_EVAL_*`; **none are stored in repository secrets**; privileged workflows fail closed or record `BLOCKED`.
- No deployment secrets, signing certificates, or cloud credentials were found in tracked files or untracked workspace secrets scan.
- Historical PR #1 branch `security-remediation` remains on remote; merged PR metadata/old branch is harmless but can be deleted as cleanup.

---

## 5. Dependency and container vulnerability findings

### 5.1 Hosted dependency audit (`dependency-audit` artifact from run `49767279858`)

| Severity | Count | Packages |
|---|---:|---|
| CRITICAL | 0 | — |
| HIGH | 22 | `tar` 21 advisories; `zod` 1 advisory |
| Moderate | 18 | `@hono/node-server` 2, `css-what` 3, `fflate` 1, `glob` 3, `hono` 4, `minimatch` 2, `semver` 2, `tar` 1 |
| Low | 2 | `@ai-sdk/provider-utils` 1, `hono` 1 |
| **Total** | **42** | `bun audit --json` exit code `1`, uploaded as report |

The lint job's blocking step is only `bun audit --audit-level=critical`; because CRITICAL = 0, the job passes while the 22 HIGH advisories remain open. This is not a clean dependency audit.

### 5.2 Trivy filesystem scan (hosted artifact)

- CRITICAL scan: **0 CRITICAL** (`trivy-fs.txt` reports clean lockfile targets; blocking step passed).
- HIGH report SARIF: **37 results** — 21 HIGH (`error`), 15 MEDIUM (`warning`), 1 LOW (`note`), all with fixes available (`ignore-unfixed: true`). Top packages: `tar` (22 results across chain), `hono`, `glob`, `@hono/node-server`, `minimatch`, `fflate`, `semver`, `cookie`.
- Secret enrichment in SARIF: **0 secrets**.
- Local Trivy scan was not used as authoritative because the local DB download timed out; hosted artifact is current for `37e8cd126d`.

### 5.3 Fresh container image scans (hosted `image-scan-results` artifact, run `49767279858`)

| Image | CRITICAL | HIGH | Secrets | Misconfigurations | Policy |
|---|---:|---:|---:|---:|---|
| Engine `umba-code:verify` | **0** | **39** | 0 | 0 | Passes CRITICAL-only gate |
| Gateway `umba-gateway:verify` | **0** | **33** | 0 | 0 | Passes CRITICAL-only gate |

High advisories include 21 `tar` chain advisories and Debian base-image/OpenSSL/libc advisories with fixes available. Both images built and passed licence/notice file checks, read-only Compose smoke, credential fail-closed check, and Trivy scans. **No CRITICAL findings exist; HIGH findings remain open and no risk acceptance has been granted.**

`docs/SECURITY_VULNERABILITY_REGISTER.md` still records older counts (currently listing 22 dependency HIGH, 21 local FS HIGH, and older container counts 62/56 from a previous commit); this audit's fresh hosted numbers above should replace that stale evidence when the register is updated. Owner decision **D3** (accept/remediate 22 dependency + container HIGH) remains pending and blocks production distribution.

---

## 6. Test verification

### 6.1 Local core suite

Command (from `packages/core`):

```bash
PATH="$HOME/.bun/bin:/opt/homebrew/bin:$PATH" bun test --timeout 30000
```

| Metric | Result |
|---|---:|
| Tests / files | **9,049 tests across 430 files** |
| Pass | **9,012** |
| Skip | **37** |
| Fail | **0** |
| `expect()` calls | 451,980 |
| Duration | 256.46s (~4m16s) |
| Exit code | **0** |

Environment note: an earlier run using a PATH that omitted `/opt/homebrew/bin` (where `node` v26.14.0 lives) and Bun's default 5,000 ms timeout produced 39 failures: 16 spawn/MCP tests failed with `Executable not found in $PATH: "node"` and 23 tests timed out at 5.0–5.4s under local load. Re-running the 9 affected files with `node` on PATH and `--timeout 30000` gave 197 pass / 1 skip / 0 fail; the authoritative full re-run above then gave **0 failures**. These were environment/test-timeout issues, not failures in the CI fix commit.

### 6.2 Other local verification and hosted tests

| Check | Result |
|---|---|
| `bun run check` (turbo lint/typecheck) | 40/40 tasks success |
| `bun run licenses:check` | Passed: committed artifacts verified against `bun.lock` and 1,151 installed packages |
| `bun script/check-actions-pinned.ts` | Passed: 82 refs in 5 UMBA workflows |
| Gateway tests | 53 pass / 1 skip / 0 fail |
| DevOps tests | 24 pass / 0 fail |
| Phase 21 core tests (`agent-role.test.ts`, `delegation.test.ts`) | 20 pass / 0 fail |
| Release tooling tests (`script/release`) | 16 pass / 0 fail (three consecutive local runs and hosted lint job step) |
| Hosted Application tests job (`49767279858`) | Success: all test/build steps incl. browser-bridge, browser-mcp, devops, CLI, website, web-console, mobile preflight, docs, web deploy config, eval harness/self-test, gateway tests/typecheck, Chrome extension, typechecks. Model-backed eval records `BLOCKED` (not a pass) |
| **Coverage gap** | Hosted Application tests does **not** execute `packages/core` suite; core tests currently run locally only (upstream `check-test` uses Blacksmith and is queued/unserviceable). Owner should add a standard-runner `packages/core` test job with `node` available and `--timeout 30000` |

---

## 7. Security verdict and conditions

**Public source visibility: CONDITIONAL GO** — the source is already public; the MIT licence and upstream attribution are intact, clean-tree secret scan is zero, all actions are SHA-pinned, UMBA workflows use read-only defaults and standard runners, and hosted CI is 7/7 green on `37e8cd126d`.

**Conditions / owner actions before treating public visibility as fully hardened:**

1. Enable GitHub secret scanning, push protection, validity checks, non-provider patterns, Dependabot alerts, and Dependabot security updates.
2. Apply branch protection or a repository ruleset on `umba-rebrand` with PR review, required `UMBA verify` checks, no force-push/deletion, and admin enforcement.
3. Add required reviewers and deployment branch policies to all four environments; disable admin bypass.
4. Disable or gate inherited upstream workflows; stop the active daily triage failure and every-30-minute triage schedule (which fails when matching items exist), queued Blacksmith `check-test`, and unintended upstream PR cleanup attempt.
5. Escalate the two historical credential-shaped values to upstream/providers for revocation; decide separately whether coordinated history cleanup is authorized.
6. Remediate or obtain explicit owner risk acceptance (D3) for the 22 dependency HIGH and 39 engine / 33 gateway HIGH container findings; rescan until policy acceptable for production.
7. Add `packages/core` tests to hosted CI and update stale private-repository references in `README.md`, `SECURITY.md`, `docs/GITHUB_GOVERNANCE.md`, and the vulnerability register.

**Public production release: NO-GO.** Public source visibility is not production authorization. Gates G6–G8 and D1–D5 remain unresolved, HIGH findings are unaccepted, signing/deployment secrets are absent, and production governance is not enforced. See [PUBLIC_VISIBILITY_DECISION_REPORT.md](PUBLIC_VISIBILITY_DECISION_REPORT.md) for the final decision table.
