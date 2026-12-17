# Phase 22 — GitHub Governance Report

**Date:** 16–17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE)  
**Branch:** `umba-rebrand`  
**Mode:** Verification and owner-action planning only. **No repository setting was changed.**

---

## 1. Scope

This report records the actual GitHub repository and organization settings that
govern the public repository, identifies the gaps that matter for a public
open-source project, and gives the owner an executable action plan. Engineering
did not enable, disable, or relax any setting.

The relevant question is not “is the code good?” but “what can a contributor,
attacker, or accidental workflow do to this public repository today?”.

---

## 2. Verified repository state

Confirmed through the GitHub REST API on 16 December 2026.

### 2.1 Repository and access

| Setting | Current value | Assessment |
| --- | --- | --- |
| Visibility | `public` | Source and history are public; expected Phase 21 decision |
| Default branch | `umba-rebrand` | Correct |
| Archived / fork | `false` / `false` | Active standalone fork |
| Admin permission | `ivonexauce` only | Single-owner bootstrap |
| Collaborators | `ivonexauce` (`admin`) | No external writer today |
| Merge methods | merge, squash, rebase all enabled | Owner policy decision pending |
| Delete branch on merge | `false` | Stale branches accumulate |
| Web commit sign-off | `false` | Not required |
| Issues / discussions / wiki | enabled / disabled / disabled | Fine |
| CODEOWNERS | `.github/ @ivonexauce` (Phase 22) | Replaced stale upstream handles `@thdxr @Hona`, who have no review rights here |

### 2.2 Security features

| Feature | State | Risk |
| --- | --- | --- |
| Secret scanning | **disabled** | No GitHub detection of committed credentials |
| Push protection | **disabled** | No block on pushing recognized secrets |
| Non-provider patterns | **disabled** | Even non-provider secrets would pass |
| Validity checks | **disabled** | No live-credential signal |
| Dependabot alerts | **disabled** | Vulnerable dependencies are invisible in GitHub |
| Dependabot security updates | **disabled** | No automatic remediation PRs |
| Private vulnerability reporting | **disabled** | No private advisory intake |
| Code scanning / CodeQL | not configured | No first-party SAST on the public repo |

### 2.3 Branch and tag protections

| Control | State |
| --- | --- |
| Branch protection on `umba-rebrand` | **none** (`404`, `protected:false`) |
| Repository rulesets | **none** (`[]`) |
| Required reviews | none |
| Required status checks | none |
| Force-push / deletion protection | none |
| Tag protection (`v*`, release tags) | none |
| Merge queue | not configured |

Consequence: the owner (and any future writer) can force-push or delete the
default branch, merge without review or green checks, and move or delete release
tags. Commit history on the public branch is not immutable.

### 2.4 Actions and environments

| Setting | State | Risk |
| --- | --- | --- |
| Actions enabled | yes | Required for CI |
| Allowed actions | `all` | Any marketplace action is allowed by policy |
| SHA pinning required | `false` | The strong pinning practice is not enforced |
| Default workflow token | `read` | Good baseline |
| Repository secrets / variables | `0` / `0` | No long-lived repository credentials |
| Environments | `production`, `release`, `staging`, `web-production` | Names only |
| Environment protection rules | **none** | No required reviewers, wait timer, or branch policy |
| `can_admins_bypass` | **true** on all four | Owner can deploy without approval |

The `release` environment is referenced by the UMBA release publish job; the
`production` and `web-production` environments are referenced by deploy jobs.
With no reviewers and admin bypass enabled, they provide no approval gate.

### 2.5 Workflows

The inherited upstream workflow attack surface was closed at the code level in
Phase 22: 47 of 118 jobs are upstream-gated, including every active
upstream-derived workflow. See
[`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md).

This is defense in code, not a repository-settings control. A future edit can
remove a guard; branch protection and review are still required.

---

## 3. Governance findings

| ID | Finding | Severity | Effect |
| --- | --- | --- | --- |
| G-01 | Secret scanning and push protection disabled | **High** | A new credential can be committed and pushed without detection |
| G-02 | No branch protection or ruleset | **High** | Default branch is mutable; no review or CI enforcement |
| G-03 | Environments unprotected; admin bypass allowed | **High** | Release/deploy approval is nominal |
| G-04 | Private vulnerability reporting disabled | Medium | No private intake; contact-form workaround only |
| G-05 | Dependabot alerts/updates disabled | Medium | Dependency risk is not surfaced or maintained in GitHub |
| G-06 | Actions allowed `all`; SHA pinning not required | Medium | Workflow-level pinning is the only defense |
| G-07 | No tag protection | Medium | Release tags can be moved/deleted |
| G-08 | No code scanning | Medium | No public-repo SAST baseline |
| G-09 | Sole owner; no second reviewer | Process | A 1-approval rule would deadlock; bootstrap uses 0 approvals |
| G-10 | CODEOWNERS previously referenced upstream users | Low | Fixed in Phase 22 |

No finding above is a production authorization. They are prerequisites for
governing a public repository and for any release decision.

---

## 4. Recommended branch ruleset

Two ready-to-apply rulesets are provided:

| File | When to apply | Review rule |
| --- | --- | --- |
| [`docs/phase22/umba-rebrand-ruleset.json`](phase22/umba-rebrand-ruleset.json) | **Now** | PR required; **0 approvals** (solo owner cannot approve their own PR); stale-thread resolution; no bypass |
| [`docs/phase22/umba-rebrand-ruleset-reviewed.json`](phase22/umba-rebrand-ruleset-reviewed.json) | When a second maintainer exists | PR required; 1 approval; code-owner review; last-push approval; stale-thread resolution; no bypass |

Both rulesets:

- block deletion and non-fast-forward updates of `umba-rebrand`;
- require a pull request (direct pushes blocked);
- require the eight `UMBA verify` jobs:

  1. `Compose, Kubernetes and Helm manifests`
  2. `Lint, typecheck and dependency audit`
  3. `Application tests`
  4. `Core package tests`
  5. `Gateway PostgreSQL integration`
  6. `Container images and Compose`
  7. `Kubernetes deployment (kind)`
  8. `Secret and vulnerability scan`

- require the branch to be up to date before merge;
- allow **no bypass actors**.

The bootstrap ruleset deliberately sets approvals to zero. The alternative —
requiring one approval with only one collaborator — would make every merge
impossible. This is a bootstrap exception, not a claim that self-review is good
governance. Move to the reviewed ruleset as soon as a second maintainer is added.

Apply (owner only):

```bash
gh api --method POST \
  repos/ivonexauce/UMBA-CODE/rulesets \
  --input docs/phase22/umba-rebrand-ruleset.json

# Verify
gh api repos/ivonexauce/UMBA-CODE/rulesets
gh api repos/ivonexauce/UMBA-CODE/rulesets/<id>
```

The first 8/8 `UMBA verify` run now exists (implementation commit
`a1d47ad592`, run `50004742755`, 17 December 2026), so the required check
contexts exist. Applying the ruleset remains an owner action; re-verify the
check names if workflow job titles change.

---

## 5. Recommended environment protection

| Environment | Used by | Required reviewers | Admin bypass | Deployment branch policy |
| --- | --- | --- | --- | --- |
| `production` | `umba-deploy` | Owner + a second reviewer when available | **false** | Selected branches/tags only |
| `release` | `umba-release` publish job | Owner + a second reviewer when available | **false** | Release tags only |
| `web-production` | `umba-web-deploy` | Owner + a second reviewer when available | **false** | `umba-rebrand` only |
| `staging` | `umba-deploy` | Owner | **false** | `umba-rebrand` only |

With a single owner and required reviewers, GitHub will not let the owner approve
their own deployment. That is intentional while the production verdict is NO-GO:
deployments should remain blocked, not merely discouraged.

---

## 6. Security-feature action plan

### 6.1 Enable secret protection (highest priority)

GitHub UI: **Settings → Code security and analysis**

- Secret scanning: **Enable**
- Push protection: **Enable**
- Non-provider patterns: **Enable**
- Validity checks: **Enable** where available

API shape (owner must run; feature availability depends on GitHub plan):

```bash
gh api --method PATCH repos/ivonexauce/UMBA-CODE \
  --input - <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" },
    "secret_scanning_non_provider_patterns": { "status": "enabled" },
    "secret_scanning_validity_checks": { "status": "enabled" }
  }
}
JSON
```

Enabling these does **not** revoke the two historical credentials. Treat them as
exposed until the provider confirms revocation; see
[`PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md`](PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md).

### 6.2 Dependabot

```bash
gh api --method PUT repos/ivonexauce/UMBA-CODE/vulnerability-alerts
gh api --method PUT repos/ivonexauce/UMBA-CODE/automated-security-fixes
```

Then commit a `.github/dependabot.yml` only if the owner accepts update PRs; the
repository already has a licence/SBOM process, so Dependabot PRs must regenerate
those artefacts.

### 6.3 Private vulnerability reporting

```bash
gh api --method PUT repos/ivonexauce/UMBA-CODE/private-vulnerability-reporting
```

### 6.4 Actions policy

Recommended after the first green run:

- **Allowed actions:** GitHub-owned + verified marketplace, or a selected list;
- **Require SHA pinning:** enabled;
- Keep the default workflow token read-only.

Do not broaden workflow permissions to compensate for a check failure.

### 6.5 Tag protection

Add a tag ruleset for `v*` and any release tag pattern: block deletion and
non-fast-forward updates. Release publication is still separately gated by the
`release` environment and owner confirmation.

### 6.6 Code scanning

Enable CodeQL default setup or add a reviewed workflow after the core/security
gates are stable. Do not add a scanner that duplicates Trivy/Gitleaks without an
owner decision on alert ownership.

---

## 7. Merge policy recommendation

The owner should choose one merge method and record it:

- **Squash merge** is recommended for a fork with linear review history; it keeps
  `umba-rebrand` readable and makes revert straightforward.
- Enable **delete branch on merge** to avoid stale branches.
- Disable merge commits and rebase merges only if the owner accepts the history
  policy change. This is a policy choice, not a security fix.

---

## 8. Owner checklist

| # | Action | Current | Required for public source? | Required for production? |
| --- | --- | --- | --- | --- |
| 1 | Enable secret scanning + push protection + non-provider + validity | disabled | **Yes** | **Yes** |
| 2 | Enable Dependabot alerts + security updates | disabled | **Yes** | **Yes** |
| 3 | Apply bootstrap branch ruleset | none | **Yes** | **Yes** |
| 4 | Enable private vulnerability reporting | disabled | **Yes** | **Yes** |
| 5 | Protect `release`, `production`, `web-production` environments | none | Recommended | **Yes** |
| 6 | Enable tag protection for release tags | none | Recommended | **Yes** |
| 7 | Decide Actions allow-list and SHA pinning policy | permissive | Recommended | **Yes** |
| 8 | Add a second maintainer and move to the reviewed ruleset | sole owner | Recommended | **Yes** |
| 9 | Enable code scanning | none | Recommended | **Yes** |
| 10 | Revoke/rotate historical credentials if real | unknown | **Yes** | **Yes** |

---

## 9. Evidence and limitations

- Settings were read with an authenticated owner token (`repo`, `workflow`,
  `read:org`, `gist` scopes). Billing and package APIs returned `403`/`404`;
  they are not used as evidence here.
- GitHub-side settings can change outside this repository. Re-verify before any
  release decision.
- A ruleset JSON file in the repository is **not enforcement**. Only applying it
  through the GitHub API/UI changes repository behaviour.
- No collaborator invitation, deployment, release, package publication, or
  visibility change was performed.

---

## 10. Verdict

- **Public source governance:** **CONDITIONAL GO** — the repository may stay
  public while the owner completes items 1–4 and 10 of §8. Without them, a new
  credential leak or an unreviewed force-push remains possible.
- **Hosted CI:** mechanically verified separately; see
  [`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md).
- **Controlled pilot:** **NOT AUTHORIZED.** Governance alone does not satisfy the
  pilot gates.
- **Public production release:** **NO-GO.** Unprotected environments, absent
  branch protection, disabled secret detection, and unresolved risk acceptance
  are production blockers.

Phase 22 prepared the controls; it did not apply them and did not upgrade the
production verdict.
