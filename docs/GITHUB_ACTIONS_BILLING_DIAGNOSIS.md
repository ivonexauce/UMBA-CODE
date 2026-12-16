# GitHub Actions Billing Diagnosis

**Audit date:** 16 December 2026
**Repository:** `ivonexauce/UMBA-CODE` (public since `2026-12-16T09:20:51Z`)
**Branch / code baseline:** `umba-rebrand` @ `37e8cd126d7f525aa2e2276ef799540f1afdc453`
**Related documents:** [Public repository security audit](PUBLIC_REPOSITORY_SECURITY_AUDIT.md), [GitHub Actions cost optimization](GITHUB_ACTIONS_COST_OPTIMIZATION.md), [Public visibility decision report](PUBLIC_VISIBILITY_DECISION_REPORT.md)

---

## 1. Verdict

**Root cause:** GitHub Actions jobs could not start before the repository became public because of a GitHub **account-level billing / spending-limit block**, not because of workflow YAML, runner labels, or UMBA CODE source code. Every pre-public job failed in 2–3 seconds with zero steps executed and no runner allocated, carrying the annotation:

> “The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings.”

After the owner changed repository visibility to **public** at `2026-12-16T09:20:51Z`, the same workflow and same commit (`4aaa3a2480068460b6fd8ef7b08569b0ca6802d9`) immediately allocated standard GitHub-hosted `ubuntu-24.04` runners. That proved runner allocation was restored by **public-repository standard-runner eligibility**, with no billing or workflow-runner change by this audit.

Two genuine code/configuration defects then surfaced in the first runner-backed run (`49763043272`): licence inventory freshness and the read-only container runtime home. Both were fixed in commit `37e8cd126d7f525aa2e2276ef799540f1afdc453`. The subsequent hosted run **`49767279858` completed `success` with 7/7 jobs passing**.

**No billing settings, payment methods, spending limits, visibility, plans, or runner configurations were changed during this diagnosis.**

---

## 2. Evidence: pre-public failure

| Run | Event / SHA | Created | Result | Jobs | Runner | Steps |
|---|---|---|---|---|---|---|
| `49754741255` | `push`, `4aaa3a2480068460b6fd8ef7b08569b0ca6802d9` | `2026-12-16T08:35:07Z` | failure | 7/7 failed | none (`runner_name` empty) | 0 executed in every job |

Observed job pattern for all seven jobs:

| Job | Started | Completed | Duration | Steps | Runner |
|---|---|---|---|---|---|
| Kubernetes deployment (kind) | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |
| Secret and vulnerability scan | 08:35:08Z | 08:35:11Z | ~3s | 0 | — |
| Compose, Kubernetes and Helm manifests | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |
| Lint, typecheck and dependency audit | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |
| Gateway PostgreSQL integration | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |
| Application tests | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |
| Container images and Compose | 08:35:08Z | 08:35:10Z | ~2s | 0 | — |

The failure was identical across every job and every runner label, including jobs that only need `ubuntu-24.04`. No workflow step ran, no checkout occurred, and no repository artifact or cache was produced. The account billing annotation is the direct cause.

### Billing API limitation

The authenticated `gh` token has `gist`, `read:org`, `repo`, and `workflow` scopes but not `user`. Account billing endpoints (`/users/ivonexauce/settings/billing/*`) therefore returned `403`/`404`; the payment method and spending limit could not be inspected through the API. Making the repository public does not grant that missing token scope. This is consistent with the annotation and with the immediate recovery on public standard runners.

---

## 3. Public-runner recovery and the two real defects

### 3.1 First run after visibility changed

| Run | Event / SHA | Created | Result |
|---|---|---|---|
| `49763043272` | `workflow_dispatch`, `4aaa3a2480068460b6fd8ef7b08569b0ca6802d9` (same commit as failed pre-public run) | `2026-12-16T09:22:11Z` | **5 success / 2 failure**; all jobs ran on standard GitHub-hosted `ubuntu-24.04` runners (`GitHub Actions 1000001092..98`) |

| Job | Result | Duration | Evidence |
|---|---|---|---|
| Compose, Kubernetes and Helm manifests | ✅ success | 23s | Manifest/Helm/Kustomize checks |
| Gateway PostgreSQL integration | ✅ success | 41s | PostgreSQL service plus adapter tests |
| Application tests | ✅ success | 1m36s | All application test/build steps |
| Secret and vulnerability scan | ✅ success | 1m37s | Gitleaks plus Trivy filesystem scans |
| Kubernetes deployment (kind) | ✅ success | 3m1s | Kind deployment validation |
| Lint, typecheck and dependency audit | ❌ failure | 1m45s | Failed at `bun run licenses:check`; later pinning/syntax/audit CRITICAL steps skipped |
| Container images and Compose | ❌ failure | 2m1s | Failed at `Compose deployment smoke` |

This run eliminated billing as the cause of the remaining failures: jobs had runners, executed steps, and uploaded artifacts.

### 3.2 Defect 1 — cross-platform licence inventory missing

- **Failure:** `bun run licenses:check` in the lint/typecheck/dependency-audit job.
- **Cause:** `licenses/inventory.json` had been generated from a host-only install. Linux optional native packages were absent from the committed inventory, including `@img/sharp-libvips-linux-x64@1.3.5` and `@img/sharp-linux-x64@0.35.6`; a full cross-platform install revealed 13 missing sharp platform-variant entries.
- **Fix:** installed optional dependencies for all platforms (`bun install --frozen-lockfile --os="*" --cpu="*" --libc="*"`) and regenerated the licence artifacts with `bun run licenses:inventory`: 1,151 installed packages recorded (199 without a bundled licence file).
- **Files changed:** `licenses/inventory.json`, `licenses/sbom.cdx.json`, `THIRD_PARTY_NOTICES.md`.
- **Local verification:** `bun run licenses:check` passed against `bun.lock` and the 1,151 installed packages.

### 3.3 Defect 2 — container runtime home was on the read-only root filesystem

- **Failure:** `Compose deployment smoke` in the container job. The `umba-code-1` container logged `EROFS: read-only file system, mkdir '/home/umba/.local'` while the engine tried to create `/home/umba/.local/share/opencode/log`.
- **Cause:** `deploy/docker/runtime.Dockerfile` defined the `umba` user but did not place `HOME` / XDG state on the writable `/data` volume used by the read-only Compose root filesystem.
- **Fix in `deploy/docker/runtime.Dockerfile`:**
  - `HOME=/data/home`
  - `XDG_DATA_HOME=/data`
  - `XDG_CACHE_HOME=/data/cache`
  - `XDG_STATE_HOME=/data/state`
  - `XDG_CONFIG_HOME=/config`
  - `OPENCODE_CONFIG_DIR=/config/opencode`
  - auto-update and update-channel database disabled
  - `OPENCODE_PORT=4096`
- **Local limitation:** Docker/kind/kubectl are not installed on the audit workstation, so the container/Compose fix was verified by the hosted runner rather than locally. Local `bun run check` (40/40 turbo tasks), licence check, action-pinning check, gateway/devops/Phase 21/release tests all passed before the push.

### 3.4 Fix commit

Commit **`37e8cd126d7f525aa2e2276ef799540f1afdc453`** — `fix(ci): cover cross-platform licences and container data home` — changed four files:

- `deploy/docker/runtime.Dockerfile` (+13)
- `licenses/inventory.json` (+109 / -1)
- `licenses/sbom.cdx.json` (+256)
- `THIRD_PARTY_NOTICES.md` (+30 / -1)

---

## 4. Hosted verification after the fix — run `49767279858`

| Field | Value |
|---|---|
| Workflow / event | `UMBA verify` / `push` to `umba-rebrand` |
| Run ID | `49767279858` |
| URL | https://github.com/ivonexauce/UMBA-CODE/actions/runs/49767279858 |
| Head SHA | `37e8cd126d7f525aa2e2276ef799540f1afdc453` |
| Created / completed | `2026-12-16T09:45:16Z` → `2026-12-16T09:48:58Z` |
| Overall conclusion | **success (7/7 jobs)** |

| Job | Result | Start → end (UTC) | Duration | Runner |
|---|---|---|---|---|
| Compose, Kubernetes and Helm manifests | ✅ success | 09:45:19 → 09:45:39 | 20s | GitHub Actions `1000001102` |
| Gateway PostgreSQL integration | ✅ success | 09:45:20 → 09:46:07 | 47s | GitHub Actions `1000001100` |
| Application tests | ✅ success | 09:45:19 → 09:46:41 | 1m22s | GitHub Actions `1000001106` |
| Lint, typecheck and dependency audit | ✅ success | 09:45:20 → 09:46:47 | 1m27s | GitHub Actions `1000001101` |
| Secret and vulnerability scan | ✅ success | 09:45:20 → 09:46:56 | 1m36s | GitHub Actions `1000001104` |
| Container images and Compose | ✅ success | 09:45:19 → 09:47:50 | 2m31s | GitHub Actions `1000001103` |
| Kubernetes deployment (kind) | ✅ success | 09:45:19 → 09:48:58 | 3m39s | GitHub Actions `1000001105` |

All jobs ran on standard `ubuntu-24.04` GitHub-hosted runners. The lint job executed every step through `Licence inventory freshness`, `Release tooling tests`, `Workflow action pinning`, `Workflow syntax`, `Dependency audit (CRITICAL blocks)`, and artifact upload. The container job built both images, passed the read-only Compose smoke, scanned both images with Trivy, and uploaded `image-scan-results`.

### Artifacts from run `49767279858`

| Artifact | Relevant content |
|---|---|
| `security-scan-results` | Gitleaks step succeeded; Trivy filesystem CRITICAL scan passed (`trivy-fs.txt`); HIGH report `trivy-fs.sarif` has 37 results: 21 HIGH, 15 MEDIUM, 1 LOW |
| `dependency-audit` | `bun audit --json` exit `1` (reported non-blocking); 0 CRITICAL, 22 HIGH, 18 moderate, 2 LOW; the blocking `bun audit --audit-level=critical` step passed |
| `image-scan-results` | `engine: CRITICAL=0 HIGH=39`; `gateway: CRITICAL=0 HIGH=33`; 0 secrets/misconfigurations in scanner JSON; `gateway-fail.log` confirms fail-closed startup without credentials |
| `eval-report` | Deterministic harness self-test passes; model-backed evaluation records `BLOCKED` without approved provider credentials (not a pass) |

The fresh image scan numbers above are the current scan evidence for images built from `37e8cd126d`; earlier counts in `docs/SECURITY_VULNERABILITY_REGISTER.md` are stale.

---

## 5. Billing and cost implications

1. **Public standard runners are eligible.** The repository is `public`, `private: false`, default branch `umba-rebrand`; every UMBA verify job requests standard `ubuntu-24.04`. It does not request larger runners, self-hosted runners, or Blacksmith runners.
2. **No billing block remains for standard public-repo runs.** Run `49763043272` and run `49767279858` both allocated runners and completed steps without any billing change. This is the operational proof that the original block applied to private-repository paid usage / account billing standing.
3. **The block could return** if the repository is made private again, or if workflows are moved to paid larger/third-party runners while the account billing issue is unresolved. No such change is authorized or recommended in this audit.
4. **The only spending-limit fix performed is visibility as set by the owner.** No payment method, spending limit, plan upgrade, or billing setting was touched.
5. **Cost optimization and workflow hygiene** are documented in [GITHUB_ACTIONS_COST_OPTIMIZATION.md](GITHUB_ACTIONS_COST_OPTIMIZATION.md). Note that inherited upstream workflows include active scheduled triage automation (one daily failure and a 30-minute schedule that fails when matching items exist) and Blacksmith/macOS/Windows job definitions; they are separate from UMBA verify's free standard-runner path.

---

## 6. Reproduction commands

```bash
# Public state and workflow run evidence
gh api repos/ivonexauce/UMBA-CODE --jq '{visibility,private,default_branch}'
gh api "repos/ivonexauce/UMBA-CODE/actions/runs/49754741255/jobs?per_page=100"
gh api "repos/ivonexauce/UMBA-CODE/actions/runs/49763043272/jobs?per_page=100"
gh api "repos/ivonexauce/UMBA-CODE/actions/runs/49767279858/jobs?per_page=100"

# Local verification of the licence fix baseline
bun install --frozen-lockfile --os="*" --cpu="*" --libc="*"
bun run licenses:inventory
bun run licenses:check
bun run check
bun script/check-actions-pinned.ts
```

**Billing diagnosis status: resolved for public standard-runner CI on `umba-rebrand`. Remaining production and security conditions are tracked in the visibility decision report.**
