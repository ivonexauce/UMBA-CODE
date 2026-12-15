# UMBA CODE — GitHub Governance Requirements

**Status:** Plan requirements documented. No repository visibility change, ownership transfer, or branch protection applied.  
**Repository:** `ivonexauce/UMBA-CODE` (private), default branch `umba-rebrand`, remote `umba` only.  
**Actor:** `ivonexauce` has `admin: true` on the repo but belongs to **zero GitHub organizations** (`gh api user/orgs` = `[]`).

---

## 1. Current governance state (verified)

| Setting | Value | Source |
|---|---|---|
| Repository visibility | Private | `gh repo view` |
| Default branch | `umba-rebrand` | `gh repo view` |
| Fork | No | `gh repo view` |
| Actor permission | `admin: true` (pull, push, triage, maintain, admin) | `gh api repos/.../permissions` |
| GitHub organizations owned | 0 | `gh api user/orgs` = `[]` |
| `umba-consulting-engineers` org | 404 (not found) | `gh api orgs/umba-consulting-engineers` |
| GHCR namespace `ghcr.io/umba-consulting-engineers/*` | 403/404 | registry check |
| GitHub Environments | 4 created (`release`, `staging`, `production`, `web-production`) | `gh api .../environments` |
| Required reviewers on environments | 0 — cannot be added | Protection API returns 404/403 |
| Branch protection (`umba-rebrand`) | `protected: false` | `gh api .../branches/.../protection` |
| Branch protection API | 403 "Upgrade to GitHub Pro or make this repository public" | `PUT .../protection` |
| Repository secrets/variables | None | `gh api .../actions/secrets` |
| Commit signing | Unset (`commit.gpgsign` not configured; commits `verified: false`) | local git config + commit API |
| Signed tags | None | `git tag` empty; `gh release list` empty |

---

## 2. GitHub plan requirements

| Feature | Current plan limitation | Required action |
|---|---|---|
| Branch protection rules | 403 — requires GitHub Pro or public repository | Upgrade plan OR make repository public (owner decision) |
| Environment required reviewers | 404/403 — protection API rejected | Upgrade plan OR make repository public (owner decision) |
| Protected environments for publish/deploy | Cannot configure required reviewers | Same as above |
| Code owners / required PR reviewers | Not tested; likely available on current plan | Verify if needed |
| Actions minutes / artifact storage | Not a blocker for dry-run; publish may consume more | Monitor |

**Decision required:** Owner must decide whether to (a) upgrade the GitHub plan to enable branch protection + environment reviewers while keeping the repo private, or (b) make the repository public (which enables branch protection on the free plan but changes visibility — requires separate written authorization per RELEASE_GOVERNANCE.md).

**No action taken:** Visibility has not been changed; no plan upgrade performed.

---

## 3. Private repository branch protection options

Once the plan limitation is resolved, the following protection rules should be applied to `umba-rebrand`:

| Protection rule | Recommended setting | Rationale |
|---|---|---|
| Require a pull request before merging | `true` | No direct pushes to release branch |
| Required approving reviews | 1 | Peer review of release/direct changes |
| Dismiss stale PR approvals on new commits | `true` | Prevent stale approvals |
| Require code owner review | optional | If CODEOWNERS defined |
| Require status checks before merging | `true` | `UMBA verify` must be green |
| Required status checks | `UMBA verify` (all 7 jobs), actionlint, typecheck | CI gate |
| Require branches to be up to date | `true` | Prevent merge of stale PRs |
| Restrict pushes / force-push | `true` for admins too | Prevent history rewrite |
| Allow branch deletion | `false` | Protect release branch |
| Require signed commits | `true` (once signing key exists) | Commit provenance |
| Restrict who can dismiss PR reviews | admins only | Controlled |

**Safe execution procedure:**
1. Owner upgrades plan or authorizes public visibility.
2. Create branch protection rule via GitHub UI or `gh api PUT /repos/{owner}/{repo}/branches/umba-rebrand/protection`.
3. Verify `protected: true` via `gh api .../branches/umba-rebrand`.
4. Record in `RELEASE_GOVERNANCE.md` and this document.

---

## 4. Required reviewer configuration

Required reviewers cannot be added until the plan limitation is resolved (protection API 404/403).

**Planned environment protection:**

| Environment | Purpose | Required reviewers | Approval needed for |
|---|---|---|---|
| `release` | Publish images + GitHub release | 1+ reviewer (not self) | `UMBA release` publish job |
| `staging` | Staging cluster deploy | 1+ reviewer | `UMBA deploy` to staging |
| `production` | Production cluster deploy | 1+ reviewer (not self) | `UMBA deploy` to production |
| `web-production` | Static web hosting deploy | 1+ reviewer | `UMBA web deploy` deploy job |

**Current status:** All 4 environments exist (created 15 Dec 2026) but have `protection_rules_count: 0`. Required reviewers blocked by plan.

**`script/release/check-environment.ts`** already enforces fail-closed: if the target environment lacks required reviewers or is missing, the publish/deploy job fails. This is verified behavior — no change needed.

---

## 5. Environment protection requirements

Each environment also needs:

| Secret / variable | Purpose | Required for |
|---|---|---|
| `APPLE_SIGNING_CERTIFICATE` + password | macOS code signing | `UMBA release` macOS jobs |
| `APPLE_NOTARY_KEY_ID` / `ISSUER_ID` / `KEY` | macOS notarisation | `UMBA release` macOS jobs |
| `WINDOWS_SIGNING_CERTIFICATE` + password | Windows Authenticode | `UMBA release` Windows jobs |
| `LINUX_GPG_PRIVATE_KEY` + `KEY_ID` | Linux checksum signing | `UMBA release` publish job |
| `KUBE_CONFIG_STAGING` | Staging cluster kubeconfig | `UMBA deploy` staging |
| `KUBE_CONFIG_PRODUCTION` | Production cluster kubeconfig | `UMBA deploy` production |
| `WEB_DEPLOY_SSH_KEY` + host | Web host SSH | `UMBA web deploy` |
| `UMBA_EVAL_API_KEY` / `UMBA_EVAL_MODEL` | Model-backed evals | `UMBA evals` real mode |

**None of these secrets exist yet.** They must be added via GitHub UI or `gh api .../actions/secrets` after plan/ownership is resolved. Never commit secrets.

---

## 6. Organization ownership and access requirements

**Target:** `umba-consulting-engineers` GitHub organization owning `ghcr.io/umba-consulting-engineers/*`.

| Requirement | Detail |
|---|---|
| Organization creation | Create `umba-consulting-engineers` on GitHub (owner decision) |
| Repository transfer | Transfer `ivonexauce/UMBA-CODE` → `umba-consulting-engineers/UMBA-CODE` (owner decision; see MIGRATION.md) |
| GHCR namespace | Organization-owned; packages `umba-code`, `umba-gateway` writable by org members |
| Team permissions | `maintainers` (full), `release-engineers` (publish/deploy), `reviewers` (read + review), `security` (security advisories) |
| Actions permissions | Allow `GITHUB_TOKEN` with `contents: write` for release assets; `packages: write` for GHCR |
| Package visibility | Private until public launch authorized; then public |
| Container image naming | `ghcr.io/umba-consulting-engineers/umba-code:<tag>`, `ghcr.io/umba-consulting-engineers/umba-gateway:<tag>` |
| Member access | `ivonexauce` added as org member/owner; additional collaborators as needed |

**Remote migration:** Remote `umba` (`https://github.com/ivonexauce/UMBA-CODE.git`) would be re-pointed to the org repository. `origin` (`anomalyco/opencode`) remains untouched upstream.

---

## 7. Commands and safe execution procedure (prepared, not executed)

```bash
# 1. Verify current state (read-only)
gh api user/orgs                                          # confirm 0 orgs
gh api repos/ivonexauce/UMBA-CODE --jq '.permissions.admin'
gh api repos/ivonexauce/UMBA-CODE/environments            # list environments
gh api repos/ivonexauce/UMBA-CODE/branches/umba-rebrand/protection  # expect 403

# 2. After plan resolved: create branch protection
gh api -X PUT repos/ivonexauce/UMBA-CODE/branches/umba-rebrand/protection \
  -f required_status_checks_strict=true \
  -f required_pull_request_reviews='{"required_approving_review_count":1,"dismiss_stale_reviews":true}' \
  -f enforce_admins=true \
  -f restrictions=null

# 3. After plan resolved: add required reviewer to environments
# (GitHub UI: Settings → Environments → Add required reviewers)
# API endpoint: PUT /repos/{owner}/{repo}/environments/{name}/protection_rules
#   (not available on current plan — 404/403)

# 4. Add secrets (after ownership resolved)
gh secret set APPLE_SIGNING_CERTIFICATE --repo ivonexauce/UMBA-CODE
gh secret set KUBE_CONFIG_PRODUCTION --repo ivonexauce/UMBA-CODE
# ... etc

# 5. Verify protection is active
gh api repos/ivonexauce/UMBA-CODE/branches/umba-rebrand --jq '.protected'
gh api repos/ivonexauce/UMBA-CODE/environments/release --jq '.protection_rules'
```

**Do not execute** steps that change visibility, transfer ownership, or publish artifacts without explicit owner authorization.
