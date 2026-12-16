# GitHub Actions Cost Optimization

**Audit date:** 16 December 2026
**Repository:** `ivonexauce/UMBA-CODE` (public)
**Branch / code baseline:** `umba-rebrand` @ `37e8cd126d7f525aa2e2276ef799540f1afdc453`
**Related documents:** [Billing diagnosis](GITHUB_ACTIONS_BILLING_DIAGNOSIS.md), [Public repository security audit](PUBLIC_REPOSITORY_SECURITY_AUDIT.md), [Public visibility decision report](PUBLIC_VISIBILITY_DECISION_REPORT.md)

---

## 1. Bottom line

- **UMBA verify is cost-neutral on the public repository:** all seven jobs use standard GitHub-hosted `ubuntu-24.04` runners, which are free for public repositories. Run `49767279858` used **702 job-seconds (11.7 job-minutes)** across seven parallel jobs, completing in **3m42s wall-clock**.
- **No larger runners, self-hosted runners, or Blacksmith labels are used by any UMBA workflow** (`umba-verify.yml`, `umba-release.yml`, `umba-deploy.yml`, `umba-web-deploy.yml`, `umba-evals.yml`).
- **The cost/operational risk is inherited upstream workflow automation**, not UMBA verify: 34 tracked workflow files contain 117 jobs, 38 Blacksmith job definitions across 18 files, 53 macOS/Windows/Blacksmith job definitions, and 46 jobs declaring write permissions. Two ungated scheduled triage workflows are active and failing, and one upstream Blacksmith job on PR #1 has been queued since 15 December 2026.
- **No billing settings, payment methods, spending limits, plans, runner groups, or repository visibility were changed by this audit.**

---

## 2. Cost model relevant to this repository

| Item | Current fact | Cost implication |
|---|---|---|
| Repository visibility | `public` (`private: false`) since `2026-12-16T09:20:51Z` | Standard GitHub-hosted runners are free for public repositories; no included-minute pool is consumed from the account |
| Standard GitHub-hosted runners | `ubuntu-24.04`, `ubuntu-latest`, `ubuntu-22.04`, `windows-2025`, `macos-15`, `macos-26-intel` are standard hosted labels | No incremental GitHub-hosted runner charge for public repos |
| Larger GitHub-hosted runners | None referenced by UMBA workflows; no larger-runner use observed in run `49767279858` | Avoid; larger runners are billed and are not covered by the public-repo free standard runner allowance |
| Third-party runners (Blacksmith) | Upstream workflows declare 38 Blacksmith jobs in 18 files | Separate third-party billing/service, not GitHub-hosted, and not provisioned for this repo (queued run `49612492789`) |
| Self-hosted runners | None configured/used | No always-on host cost; not used |
| Account billing | Pre-public jobs failed with account payment/spending-limit annotation; public standard runners worked without billing changes | Making the repo private again, or enabling paid runners, can reintroduce the billing block |
| Artifact storage | Actions artifacts from run `49767279858`: dependency audit (~4 KB), security scans (~157 KB), image scans (~220 KB), eval report (~3 KB), plus Docker build artifacts | Negligible public-repo artifact volume; no large uploads retained |

The pre-public billing failure is documented in [GITHUB_ACTIONS_BILLING_DIAGNOSIS.md](GITHUB_ACTIONS_BILLING_DIAGNOSIS.md). Public-repo standard runner eligibility is the only reason CI ran without a billing configuration change.

---

## 3. Current UMBA workflow cost profile

### 3.1 `umba-verify.yml` — measured usage

Triggered on push to `umba-rebrand`, pull requests, and `workflow_dispatch`; top-level permission is `contents: read`; concurrency cancels stale runs on the same ref.

| Job | Runner | Duration in run `49767279858` | Cost |
|---|---|---:|---|
| Compose, Kubernetes and Helm manifests | `ubuntu-24.04` | 20s | free standard public runner |
| Gateway PostgreSQL integration | `ubuntu-24.04` | 47s | free |
| Application tests | `ubuntu-24.04` | 1m22s | free |
| Lint, typecheck and dependency audit | `ubuntu-24.04` | 1m27s | free |
| Secret and vulnerability scan | `ubuntu-24.04` | 1m36s | free |
| Container images and Compose | `ubuntu-24.04` | 2m31s | free |
| Kubernetes deployment (kind) | `ubuntu-24.04` | 3m39s | free |
| **Total job time / wall clock** | 7 standard jobs | **702s ≈ 11.7 job-min / 3m42s wall** | **$0 incremental GitHub-hosted runner cost** |

The workflow already has the main cost controls: one concurrency group per ref with `cancel-in-progress: true`, read-only top-level token, no matrix fan-out, no larger runners, and no scheduled runs. The only recurring resource use is the free standard-runner compute.

### 3.2 Other UMBA workflows

| Workflow | Trigger | Runners | Gates / permissions | Cost exposure |
|---|---|---|---|---|
| `umba-verify.yml` | push `umba-rebrand`, PR, dispatch | 7 × `ubuntu-24.04` | read-only; pinned actions; concurrency cancel | Free standard runners; ~12 job-min per run |
| `umba-release.yml` | tag `v*`, dispatch | `ubuntu-24.04`; image jobs also `ubuntu-24.04-arm`; CLI matrix uses `ubuntu-24.04`, `ubuntu-24.04-arm`, `macos-15`, `macos-26-intel`, `windows-2025` | Default dry-run; publish requires dispatch + `publish=true` + exact confirmation `PUBLISH <tag>` + `release` environment; privileged `packages/id-token/attestations: write` only on image/publish jobs | No scheduled runs; tag pushes are dry-run only. On public repo these are standard hosted labels (Linux arm64 release label should be monitored against plan). No Blacksmith or larger runners. Highest compute burst if manually dispatched (~12 jobs including build matrix), still free standard public runners |
| `umba-deploy.yml` | dispatch only | 1 × `ubuntu-24.04` | Requires exact confirmation `DEPLOY`, `staging`/`production` environment, absent kubeconfig secrets; fails closed before deploy | No scheduled cost; cannot deploy with current zero secrets |
| `umba-web-deploy.yml` | dispatch only | `ubuntu-24.04` | Default dry-run; deploy requires `deploy=true` + `DEPLOY` + `web-production` environment + absent web deploy secrets | No scheduled cost; dry-run build bundle artifact 14-day retention only |
| `umba-evals.yml` | weekly schedule (`17 4 * * 1`) + dispatch | 1 × `ubuntu-24.04` | read-only; model step records `BLOCKED` without approved `UMBA_EVAL_*` secrets | Free standard runner, but weekly job duplicates harness tests/self-test already run in UMBA verify Application tests while model eval is permanently `BLOCKED` until credentials are approved |

### 3.3 Inherited upstream workflow cost exposure

Repository defaults: `allowed_actions: all`, `sha_pinning_required: false`, default workflow permissions `read`, `can_approve_pull_request_reviews: false`. There are no repository secrets or variables.

| Metric (all 34 tracked workflow files) | Count |
|---|---:|
| Workflow files tracked on `umba-rebrand` | 34 |
| Jobs declared | 117 |
| Workflows explicitly gated with `github.repository == 'anomalyco/opencode'` | 12 |
| Workflows registered/active in GitHub API | 15 (5 UMBA + 10 upstream) |
| Tracked workflow files not returned by GitHub workflows API | 19 |
| Jobs using Blacksmith labels | 38 |
| Jobs using Blacksmith, macOS, or Windows labels | 53 |
| Jobs declaring write permissions | 46 |
| Workflows using a non-standard/Blacksmith/macOS/Windows runner | 18 |

Active upstream automation observed:

1. **`triage-close-prs`** — daily schedule `0 22 * * *`, `issues: write` / `pull-requests: write`, no repo gate. Run `49766221303` (16 Dec 2026, `umba-rebrand` @ `4aaa3a2480`) failed with `403 Forbidden` after its log showed `EXECUTE: PR cleanup for anomalyco/opencode` and attempted to comment/close 10 upstream PRs using this repository's token. No upstream write succeeded; it still consumes a scheduled standard runner job and creates failed-run noise.
2. **`triage-compliance-close`** — every 30 minutes (`*/30 * * * *`), write permissions, no repo gate. Run `49661694817` failed on 15 Dec 2026; when open items have the `needs:compliance` label the script requests `.github/TEAM_MEMBERS?ref=dev`, but the remote repository has no `dev` branch. The latest scheduled run `49768972940` (16 Dec 2026 09:54Z) succeeded because it logged `No open issues/PRs with needs:compliance label` and returned first. Up to 48 scheduled jobs/day remain (free on public standard runners, but noisy and failing whenever matching items exist).
3. **`check-test`** — PR #1 (`49612492789`, 15 Dec 2026) left `unit (linux)` queued because it requests Blacksmith labels not serviceable on this repository; build matrix jobs were skipped.
4. **`triage-pr-standards` / `triage-contributor`** — active `pull_request_target` workflows with write permissions; `triage-pr-standards` failed on PR #1 (`49612492869`) for the same missing `dev` ref. They do not check out untrusted PR code and are pinned, but they are unrelated upstream automation.
5. **Repo-gated schedules** (`release`, `nightly-beta`, `bot-catalog-refresh`) ran and skipped as expected; `triage-close-linked` / `triage-slop` are gated to upstream and skip.
6. **`UMBA evals`** last run `49552179110` (dispatch, 15 Dec 2026) succeeded; weekly schedule is active.

Nineteen tracked workflow files are not listed by GitHub's workflows API despite existing in `umba-rebrand:.github/workflows`; they may become registered if triggers or GitHub parsing change. Cost review therefore covers all 34 files, not only the 15 listed as active.

---

## 4. Larger-runner and paid-runner assessment

- **Larger runners:** No UMBA workflow references a larger runner SKU (no `-large`, `-xlarge`, GPU, or custom runner-group labels). All UMBA verify jobs use standard `ubuntu-24.04`. No larger-runner billing was incurred.
- **Blacksmith:** 38 job definitions exist only in inherited upstream workflows. Blacksmith is a separate service and its runners are not GitHub-hosted; the queued `check-test` job proves they are not currently servicing this repository. Do not configure/bill Blacksmith unless the owner explicitly approves a budget.
- **macOS/Windows:** Standard hosted labels (`macos-15`, `macos-26-intel`, `windows-2025`) appear only in `umba-release.yml` CLI matrix (and upstream workflows). On a public repository these are standard hosted runners; release runs only on tags/dispatch and is dry-run by default. Monitor the `ubuntu-24.04-arm` release label on this account plan if release workflows are used.
- **GHCR / package publishing:** Publish job is gated and has not run with `publish=true`; no tags or releases exist on the remote (`git ls-remote --tags` empty; releases API count 0). Package visibility could not be checked because the token lacks `read:packages` (403); treat publication as unauthorized/not performed.

---

## 5. Recommendations (prioritized, owner actions unless delegated)

| Priority | Action | Cost/risk benefit | Authorization needed |
|---|---|---|---|
| P1 | Disable unused inherited upstream workflows in GitHub Actions settings — especially `triage-close-prs`, `triage-compliance-close`, `triage-pr-standards`, `triage-contributor`, `check-test` — or add a repo guard to every inherited workflow | Stops the daily failing upstream cleanup, risk-prone 30-minute schedule, queued Blacksmith jobs, and unintended upstream PR cleanup attempts | Owner repository settings action |
| P1 | Do not enable Blacksmith, self-hosted, or larger runners; keep UMBA verify on standard `ubuntu-24.04` | Prevents third-party/paid runner spend | Owner budget approval if ever proposed |
| P2 | Remove or disable the weekly `umba-evals` schedule until `UMBA_EVAL_*` secrets are approved; keep manual dispatch and deterministic self-test in `umba-verify` | Eliminates duplicate weekly blocked runs without losing harness tests | Code/owner approval |
| P2 | Keep `umba-verify` concurrency cancellation and read-only top-level permissions; avoid adding full-matrix jobs to push/PR path | Keeps each run ~12 free job-minutes and fast | Maintainer |
| P2 | Keep `umba-release` publish gate (`publish=true` + typed `PUBLISH <tag>` + `release` environment); add environment required reviewers before any publish attempt | Prevents accidental paid/registry/artifact publication | Owner settings + environment protection |
| P3 | Periodically review Actions usage and artifacts; reduce retention days on `web-bundle` if storage matters | Minor storage hygiene | Maintainer |
| P3 | If repository visibility is ever returned to private, resolve the account billing/spending-limit block first | Avoids immediate 0-step job failures | Owner/billing |

---

## 6. Verification commands

```bash
# Workflow inventory and runner labels
python3 - <<'PY'
import yaml, glob
files = sorted(glob.glob('.github/workflows/*.yml'))
print(len(files), 'workflow files')
PY

# Active workflows and run usage
gh api "repos/ivonexauce/UMBA-CODE/actions/workflows?per_page=100" --jq '.total_count'
gh api "repos/ivonexauce/UMBA-CODE/actions/runs/49767279858/jobs?per_page=100" \
  --jq '.jobs[] | [.conclusion,.name,.started_at,.completed_at,(.runner_name // "-")] | @tsv'

# Trigger/guard runner audit (local)
grep -rn "runs-on:" .github/workflows/
grep -rn "github.repository == 'anomalyco/opencode'" .github/workflows/
```

**Cost verdict:** incremental GitHub-hosted billing for UMBA verify on the public repository is **zero**; operational waste and potential third-party cost come from inherited upstream workflows and should be removed/disabled as owner actions.
