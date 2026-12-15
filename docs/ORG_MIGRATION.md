# UMBA CODE — UMBA Organization Migration Plan

**Status:** Plan documented only. No transfer executed.  
**Current:** `ivonexauce/UMBA-CODE` (private), remote `umba` only; `origin` = upstream `anomalyco/opencode` untouched.  
**Target:** `umba-consulting-engineers/UMBA-CODE` under GitHub org `umba-consulting-engineers` (does not yet exist — 404).

---

## 1. Migration scope

| Migrates | Does not migrate |
|---|---|
| `ivonexauce/UMBA-CODE` repository (all branches, tags after release, history) | Upstream `anomalyco/opencode` (`origin`) — never touched |
| GitHub Environments (`release`, `staging`, `production`, `web-production`) | Repository visibility (stays private unless separately authorized) |
| GitHub Actions workflows + secrets + variables | BCC UHR / BCC eProcurement environments — explicitly out of scope |
| Issue/PR history, releases, tags (after first release) | AWS resources, DNS, Hostinger, hosting credentials |
| Branch protection rules (after plan resolved) | GHCR images (none published yet) |

---

## 2. Preconditions (all owner decisions)

| # | Precondition | Owner action |
|---|---|---|
| P1 | Create GitHub organization `umba-consulting-engineers` | Owner creates org |
| P2 | Resolve GitHub plan limitation (branch protection + env reviewers) | Upgrade plan or make repo public (separate authorization) |
| P3 | Authorize repository transfer from `ivonexauce` to org | Written owner authorization |
| P4 | Provision org members and teams | Owner adds `ivonexauce` + collaborators |
| P5 | Configure GHCR namespace + package write permissions | Org settings |
| P6 | Authorize first publish to GHCR | Written owner authorization |

---

## 3. Team permissions model

| Team | Members | Repo access | GHCR access | Actions |
|---|---|---|---|---|
| `Owners` | `ivonexauce` (+ org owner) | Admin | Admin | Full |
| `Release Engineers` | release engineers | Write (push release branch) | Write (push images) | Can run publish/deploy workflows with env approval |
| `Reviewers` | security reviewers, architects | Read | Read | Can review PRs, approve environments |
| `Security` | security lead | Read (security advisories) | Read | Triage Dependabot/Trivy findings |

---

## 4. GitHub Actions permissions (org level)

| Setting | Value | Rationale |
|---|---|---|
| Workflow permissions (`GITHUB_TOKEN`) | `contents: write`, `packages: write` | Release assets + GHCR push |
| Allowed actions | Local + GitHub-owned only (pinned by SHA) | Supply-chain control (82 references pinned) |
| Fork PR workflow access | First-time contributor approval | Standard |
| Public repository fork | Not applicable (private) | N/A |

All workflow actions already pinned by full commit SHA; container actions by digest; base images by digest.

---

## 5. GHCR namespace and package visibility

| Item | Value |
|---|---|
| Registry | `ghcr.io` |
| Namespace | `umba-consulting-engineers` |
| Packages | `umba-code` (engine), `umba-gateway` (gateway) |
| Visibility | Private until public launch authorized |
| Image naming | `ghcr.io/umba-consulting-engineers/umba-code:<tag>`, `ghcr.io/umba-consulting-engineers/umba-gateway:<tag>` |
| Tag immutability | Tags never overwritten; `latest` only on authorized publish |

---

## 6. Container image naming (post-migration)

| Component | Current reference | Post-migration reference |
|---|---|---|
| Engine image | `ghcr.io/umba-consulting-engineers/umba-code:<tag>` | Same (namespace becomes org-owned) |
| Gateway image | `ghcr.io/umba-consulting-engineers/umba-gateway:<tag>` | Same |
| Kustomize/Compose/Helm | Reference `ghcr.io/umba-consulting-engineers/*` | Unchanged strings; org ownership enables push |

No image strings need to change — only the org's ownership of the namespace.

---

## 7. Remote migration and rollback

**Primary remote:** `umba` → re-point to `https://github.com/umba-consulting-engineers/UMBA-CODE.git`  
**Upstream remote:** `origin` → `https://github.com/anomalyco/opencode.git` (untouched)

**Execution procedure (not executed):**
```bash
# 1. Org created, repo transferred via GitHub Settings → Transfer
# 2. Re-point remote (local only)
git remote set-url umba https://github.com/umba-consulting-engineers/UMBA-CODE.git
git fetch umba
# 3. Verify branch
git branch --show-current   # umba-rebrand
git rev-parse umba/umba-rebrand
# 4. Push any unpinned commits
git push umba umba-rebrand
```

**Rollback:** If transfer fails or is reverted, remote `umba` is re-pointed back to `ivonexauce/UMBA-CODE`; no data loss (history is distributed git).

---

## 8. Secrets and environment migration

| Item | Migration approach |
|---|---|
| GitHub Environments | Recreated in org repo (or transferred with repo) |
| Required reviewers | Reconfigured after plan limitation resolved |
| Repo secrets (`APPLE_*`, `WINDOWS_*`, `LINUX_GPG_*`, `KUBE_CONFIG_*`, `WEB_DEPLOY_SSH_KEY`, `UMBA_EVAL_*`) | Re-entered in org repo settings (never exported from git) |
| Variables | Re-entered |
| Workflow files | Migrate with repository (committed code) |

**No secrets are exported or committed.** Secrets are re-provisioned in the target repository via GitHub UI/`gh secret set`.

---

## 9. Rollback criteria

Abort/reverse the migration if:
- Org creation fails or name unavailable
- Repository transfer loses issues/PRs/history
- GHCR namespace not writable by org
- Required reviewers/branch protection still unavailable after plan resolution
- Owner withdraws authorization at any step

---

## Next action for objective 3

Owner to: (a) create `umba-consulting-engineers` org, (b) authorize repository transfer, (c) provision teams/secrets. Document the decision in `OWNER_DECISION_REGISTER.md`. Do not execute transfer without authorization.
