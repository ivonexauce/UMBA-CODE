# Phase 22 — Public Security Closure Report

**Date:** 17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)  
**Branch:** `umba-rebrand`  
**Assessment basis:** repository baseline at `3c202dad2773d9659991b7c472040822be59ff41` plus the Phase 22 hardening changes through implementation commit `a1d47ad592a08ca2f76ff9dadd5076f3a6fc9cab` (8/8 hosted run `50004742755`)  
**Type:** Internal engineering assessment; **not** an independent audit or penetration test

---

## 1. Scope and constraints

Phase 22 hardens the repository after it became public. It does **not** authorize a
production release, a pilot, a package or image publication, or a deployment.

Constraints observed throughout:

- No repository visibility change.
- No billing, payment, or spending-limit change.
- No package, image, release, DNS, hosting, or deployment action.
- No repository setting was changed without owner approval. All settings work in
  this phase is a **plan**; the current state is recorded in
  [`PHASE22_GITHUB_GOVERNANCE_REPORT.md`](PHASE22_GITHUB_GOVERNANCE_REPORT.md).
- The two historical credential-shaped values were never printed, copied into a
  command, or tested. No revocation is claimed without provider evidence.

Public source visibility is already a fact. This report distinguishes:

| Question | Verdict |
| --- | --- |
| Is it acceptable for the **source** to remain public with the current controls and open findings? | **CONDITIONAL GO** — only while the owner actions in §9 are completed, and with no production claim |
| Is a **controlled pilot** authorized? | **NO** — G6–G8 and D1–D5 remain unsigned (Phase 21/22 boundary unchanged) |
| Is a **public production release** authorized? | **NO-GO** |

---

## 2. Current repository security-control state

Verified against the GitHub API on 16 December 2026. No setting below was changed
by Phase 22.

| Control | State | Consequence |
| --- | --- | --- |
| Repository visibility | `public` | Source and full Git history are publicly readable |
| Default branch | `umba-rebrand` | Correct branch is the public default |
| Secret scanning | **disabled** | Exposed credentials are not detected by GitHub |
| Push protection | **disabled** | A contributor can push a recognized secret |
| Non-provider secret patterns | **disabled** | Only provider patterns would be detected even if enabled |
| Secret scanning validity checks | **disabled** | No automatic “is this credential live?” signal |
| Dependabot alerts | **disabled** (`404 Vulnerability alerts are disabled`) | Vulnerable dependencies are not raised in GitHub |
| Dependabot security updates | **disabled** (`enabled:false`) | No automatic fix pull requests |
| Private vulnerability reporting | **disabled** | No private GitHub advisory intake |
| Branch protection | **none** (`404`, `protected:false`) | `umba-rebrand` can be force-pushed or deleted by a writer |
| Repository rulesets | **none** (`[]`) | No required reviews, no required checks, no tag protection |
| Actions | enabled, `allowed_actions: all` | Any action can be used unless a workflow pins it |
| Actions SHA pinning policy | **not required** (`sha_pinning_required:false`) | The policy is not enforced by GitHub |
| Workflow default token | **read-only** (`default_workflow_permissions: read`) | Good baseline; individual workflows can still request write |
| Repository secrets / variables | **0 / 0** | No repository secret is available to workflows |
| Environments | `production`, `release`, `staging`, `web-production` | All have **no protection rules** and `can_admins_bypass:true` |
| Collaborators | `ivonexauce` only, `admin` | No external write access today |
| CODEOWNERS | upstream-only path and handles (`.github/ @thdxr @Hona`) | **Stale for this fork**; replaced in Phase 22 with the owner handle |

Interpretation:

- The repository has **no enforced branch or review control**. The only effective
  barrier is that the owner is currently the only collaborator.
- Secret scanning and push protection being off is a material public-repository
  gap. The clean working tree does not compensate for it.
- Environments are declarative only; they do not gate deployment today.

---

## 3. Historical credential disposition

### 3.1 What is known

A Gitleaks scan of the full history previously produced **255 generic-api-key
findings**, of which **two** were credential-shaped:

| Commit | File | Category |
| --- | --- | --- |
| `71cd84db` | `opencode.json` | Cerebras-shaped API key |
| `0bedea52` | `daytona.ts` | Daytona-shaped API key |

The values are deliberately not reproduced here. They were not tested, not
validated, and not copied into any command, log, issue, or document.

### 3.2 Exposure status

- Both commits are present in the public upstream repository
  [`anomalyco/opencode`](https://github.com/anomalyco/opencode) (verified by commit
  SHA on 16 December 2026). The exposure is therefore not unique to this fork and
  is already part of public upstream history.
- A clean working-tree scan still reports **0** findings, and the repository has
  **0** repository secrets/variables.
- UMBA has **no evidence** that either value was revoked or rotated. Absence of
  evidence is not evidence of revocation.
- UMBA cannot determine whether either value is live without testing it, which is
  prohibited. The correct assumption is **treat both as exposed**.

### 3.3 Disposition and required action

| Item | Disposition |
| --- | --- |
| Values in Git history | Remain public. History rewrite is not authorized and would not recall clones, forks, caches, or upstream copies. |
| Validity | **Unknown and untested.** Assume potentially live until the provider confirms otherwise. |
| Revocation | **Not claimed.** The credential owner/provider must revoke or rotate if the key is real. |
| GitHub detection | Secret scanning and push protection remain **disabled**; enabling them is an owner action and is not retroactive revocation. |
| Fork-specific secrets | None are configured, so no fork workflow can use a repository secret today. |

This is a **residual public-history risk**, not a closed finding. It is one reason
the production verdict remains NO-GO.

---

## 4. Dependency findings

### 4.1 Baseline and final state

`bun audit` on the pre-Phase-22 lockfile (hosted run `49767279858`):

| Severity | Count | Main packages |
| --- | ---: | --- |
| Critical | 0 | — |
| High | **22** | `tar` 21, `zod` 1 |
| Moderate | 18 | `hono`, `glob`, `css-what`, `minimatch`, `semver`, `@hono/node-server`, `fflate` |
| Low | 2 | `hono`, `@ai-sdk/provider-utils` |

A **new CRITICAL advisory** was published during Phase 22 (16–17 December):
[`GHSA-p4f5-76q4-ffq7`](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), “Vite:
Network-exposed development server permits remote code execution”, affecting
`vite` `>=4.0.0 <6.4.6`, `>=7.0.0 <7.3.8`, and `>=8.2.0 <8.2.5`. It affected
three resolved copies: `6.4.5` via `@textjs/app`, `7.3.7` via the workspace
catalog, and `8.2.4` via `@opencode/data-app` and `@opencode/site`.

Phase 22 remediated it:

- catalog `vite` `7.3.7` → `7.3.8`;
- `@opencode/data-app` and `@opencode/site` `vite` `8.2.4` → `8.2.6`;
- nested `@textjs/app` `vite` override `6.4.5` → `6.4.6`;
- the existing `vite@8.2.6` backport patch (`payloadDelivered` acknowledgement)
  applied cleanly after renaming from `vite@8.2.4.patch`.

Final `bun audit` after the vite remediation and `tar` revert:

| Severity | Count | Main packages |
| --- | ---: | --- |
| Critical | **0** | — |
| High | **22** | `tar` 21, `zod` 1 |
| Moderate | 18 | `hono`, `glob`, `css-what`, `minimatch`, `semver`, `@hono/node-server`, `fflate` |
| Low | 2 | `hono`, `@ai-sdk/provider-utils` |

The CRITICAL gate is green. The HIGH population is unchanged from baseline:
21 `tar` advisories and one provider-specific `zod` copy. None is silently
waived.

### 4.2 `tar` HIGH — override attempted and rejected

- All `tar` 7.x releases are inside the affected range; the fix line is `tar` 8.x.
  `tar` 8.1.8 was the newest version outside the three-day `minimum-release-age`
  window (`8.1.9` was too new).
- `pacote@21.5.1` declares `tar@^7.4.3`. Pinning root `tar` to `8.1.8` installed,
  but **broke runtime archive extraction**: in `tar` 8, `tar.x(...)` returns a
  `Promise` instead of a stream. `pacote` still calls stream methods on it.
- Local core tests exposed the regression: **19 failures / 20 errors** in npm,
  git, and plugin-install tests with `this.dest.on is not a function` from
  `pacote/lib/fetcher.js`. No pacote release currently supports `tar` 8
  (`21.5.3` and `22.0.2` both still require `tar@^7.4.3`).
- The override was **reverted**. Root `tar` is back to `7.5.24` (the lockfile is
  unchanged from baseline for this dependency). Targeted npm/git/supervisor
  tests then passed **51/51**, including git-package and registry extraction.
- The 21 `tar` HIGH advisories therefore remain open. Fixing them requires an
  upstream `pacote` release with `tar` 8 support (or a reviewed rewrite of the
  extraction layer), not a blind override. This is an owner/risk decision and a
  production blocker.

### 4.3 `zod` HIGH — disposition

- Advisory: [`GHSA-mrhx-c7xc-m3w5`](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5),
  “Zod can exhaust memory while validating oversized constrained collections”,
  vulnerable `<4.6.6`, patched `4.6.6`, CVSS 7.5.
- The workspace default and the `@cloudflare/config` override resolve to
  `zod@4.6.7`, which is outside the vulnerable range.
- `gitlab-ai-provider@6.25.1` requires `zod@^3.25.76`; its resolved `zod@3.25.76`
  is vulnerable and there is no patched 3.x line for this advisory.
- Forcing `zod@4.6.7` under that provider would violate its declared range and
  risks breaking the integration. That change was not made.
- Runtime reachability requires the operator to configure the GitLab provider.
  The default/local paths use `zod@4.6.7`. This is a **real but conditional**
  HIGH, not a false positive.
- **Disposition: open.** Production distribution requires either an upstream
  provider release that supports `zod` 4, a tested compatibility override, or a
  written owner risk acceptance with an expiry. The hosted audit gate blocks
  CRITICAL, so this HIGH is reported rather than silently failed.

### 4.4 Moderate and low findings

The 18 moderate and 2 low advisories remain open and are reported by
`bun audit`. They are concentrated in HTTP/utility transitive dependencies
(`hono`, `@hono/node-server`, `glob`, `minimatch`, `semver`, `css-what`,
`fflate`, `@ai-sdk/provider-utils`). None is a CRITICAL gate bypass. Each needs
either an upstream-compatible upgrade or a documented, owner-approved
disposition before distribution; no blanket risk acceptance is asserted here.

---

## 5. Container findings

Image scan evidence from hosted run `49770573441` on `3c202dad27`:

| Image | Critical | High | Secrets | Misconfigurations |
| --- | ---: | ---: | ---: | ---: |
| Engine runtime | 0 | 39 | 0 | 0 |
| Gateway | 0 | 33 | 0 | 0 |

- Both images are digest-pinned and were rebuilt during the run; the base images
  are `debian:bookworm-slim` and `oven/bun:1.4.5` (both pulled 15 December 2026).
- The HIGH findings are OS/package findings in the inherited base images. A
  digest refresh alone does not guarantee removal; the images must be rebuilt and
  rescanned against current bases, and remaining findings individually
  dispositioned before any distribution.
- Besides `49770573441`, the final implementation run `50004742755` repeated
  the `Container images and Compose` and `Secret and vulnerability scan` jobs
  successfully. Image scan counts may change when base images refresh; the table
  above is the recorded baseline scan evidence.

Container CRITICAL gates pass; **production distribution remains blocked** by
the open HIGH population and the absence of an owner risk decision.

---

## 6. Workflow and CI attack-surface closure

Before Phase 22, inherited upstream workflows could run with write permissions or
`pull_request_target` in this fork, including scheduled issue/PR automation and
Blacksmith-runner jobs that cannot execute here. Phase 22 gated **26 additional
jobs** with `if: github.repository == 'anomalyco/opencode'`, raising gated jobs
from 21 to **47 of 118**. Active risky workflows (triage close/label automation,
`check-test`, `check-bot-scope`) are now inert in the fork. Details and the final
hosted run are in
[`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md).

This is a code-level mitigation, not a settings guarantee. The owner may also
disable unused upstream workflows in repository settings; that remains an owner
action.

---

## 7. Governance and disclosure

Phase 22 replaced the upstream-only and private-repository language with:

- [`SECURITY.md`](../SECURITY.md) — UMBA CODE disclosure route, threat model, and
  out-of-scope table;
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — fork branch/PR workflow, required
  checks, dependency and secret rules;
- [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md);
- [`SUPPORT.md`](../SUPPORT.md);
- [`docs/UPSTREAM_SYNC_POLICY.md`](UPSTREAM_SYNC_POLICY.md);
- updated issue and pull-request templates.

Private vulnerability reporting is **not enabled** on GitHub yet. Until it is,
`SECURITY.md` routes reports through the UMBA contact form. This is weaker than
GitHub private advisories and is an explicit owner action.

---

## 8. Evidence summary

| Evidence | Result |
| --- | --- |
| Working-tree Gitleaks | 0 findings |
| Full-history Gitleaks | 255 generic; **2 credential-shaped**, values untouched |
| Repository secrets/variables | 0 / 0 |
| Secret scanning / push protection | disabled / disabled |
| Branch protection / rulesets | none / none |
| Environments | 4, all unprotected, admin bypass allowed |
| `bun audit` | 0 CRITICAL, 22 HIGH (21 `tar`, 1 `zod`), 18 moderate, 2 low; new `vite` CRITICAL remediated (`6.4.6` / `7.3.8` / `8.2.6`) |
| Engine image scan | 0 CRITICAL, 39 HIGH, 0 secrets, 0 misconfigs |
| Gateway image scan | 0 CRITICAL, 33 HIGH, 0 secrets, 0 misconfigs |
| Upstream-gated workflow jobs | 47 / 118 |
| Hosted `UMBA verify` | **8/8 green** on `a1d47ad592` (run `50004742755`); core job 9,051 tests, 0 fail; CRITICAL audit/scan gates pass |
| MIT licence / attribution | preserved (`LICENSE`, `NOTICE`, notices and SBOM regenerated for 1,149 packages across supported platforms) |

---

## 9. Owner actions required (not performed by engineering)

1. Enable **secret scanning**, **push protection**, **non-provider patterns**, and
   **validity checks**.
2. Enable **Dependabot alerts** and **security updates**.
3. Apply the `umba-rebrand` ruleset in
   [`docs/phase22/umba-rebrand-ruleset.json`](phase22/umba-rebrand-ruleset.json):
   pull request, one approval, stale-review dismissal, last-push approval,
   thread resolution, deletion/non-fast-forward protection, and the eight
   `UMBA verify` checks.
4. Enable **private vulnerability reporting**, or approve the contact-form route
   as the interim channel.
5. Add required reviewers to the `production`, `release`, `staging`, and
   `web-production` environments and remove admin bypass.
6. Revoke/rotate either historical credential if the provider confirms it is
   real; enable push protection so the same value cannot be re-added.
7. Decide the 21 `tar` HIGH advisories (requires an upstream `pacote` release
   with `tar` 8 support or a reviewed extraction patch), the `zod` 3.x provider
   HIGH, and the remaining moderate/low findings: upgrade, tested override, or
   written risk acceptance with expiry.
8. Authorize base-image refresh/rescan and disposition the remaining container
   HIGH before any distribution.
9. Optionally disable inherited upstream workflows in settings as a second layer.
10. Complete G6–G8 and D1–D5 before any pilot activation.

---

## 10. Verdict

- **Public source security:** **CONDITIONAL GO** — public source may remain
  readable while the owner actions above are completed, with no production or
  distribution claim. The unrevoked historical credentials and disabled secret
  scanning are the principal residual risks.
- **Local test verification:** `bun run check` passed 40/40 workspace tasks;
  the local full core run was 9,007 pass / 37 skip / 5 load-induced timeout
  failures, with the four affected files passing 38/0 on isolated rerun; hosted
  `Core package tests` passed 9,051 tests with 0 failures in run `50004742755`.
  Passing tests do not change the security disposition.
- **Controlled pilot:** **NOT AUTHORIZED.** G6–G8 and D1–D5 remain unresolved.
- **Public production release:** **NO-GO.** Open HIGH findings, unprotected
  branches/environments, disabled secret scanning, unrevoked historical
  credentials, and the unexecuted release path all remain blockers.

Phase 22 completion does **not** upgrade the production verdict.
