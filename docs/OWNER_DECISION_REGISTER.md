# UMBA CODE — Owner Decision Register

**Register date:** 15 December 2026  
**Status:** Decisions pending. Every item below requires an explicit owner decision and/or authorization before it can proceed.  
**Principle:** Engineering prepares; owner decides. No item is executed without authorization. No blocked work is claimed as complete.

---

## How to use this register

1. Review each decision item below.
2. For items marked "Owner decision required," provide a written decision (approve / defer / reject).
3. For items marked "Owner authorization required," provide explicit written authorization before execution.
4. Record the decision, date, and authorizer in the "Decision" column or a linked record.
5. Re-review at every reassessment trigger (see §12.2 of `PRODUCTION_READINESS_ACSESSMENT.md`).

---

## A. Repository and platform governance

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| A1 | Upgrade GitHub plan OR make repository public (to enable branch protection + environment required reviewers) | Repository owner | GitHub Pro fee (if upgrade) or visibility change (if public) | Yes — written | Plan API returns 403; branch protection unavailable | Pending |
| A2 | Transfer repository `ivonexauce/UMBA-CODE` → org `umba-consulting-engineers` | Repository owner | None (GitHub org free) | Yes — written | Org `umba-consulting-engineers` 404; repo private under `ivonexauce` | Pending |
| A3 | Create GitHub organization `umba-consulting-engineers` | Repository owner | None | Yes — written | `gh api user/orgs` = `[]`; org does not exist | Pending |
| A4 | Configure branch protection on `umba-rebrand` (PR review, status checks, signed commits, no force-push) | Repository owner | None | Yes (after A1) | `protected: false`; API 403 | Pending |
| A5 | Add required reviewers to environments `release`, `staging`, `production`, `web-production` | Repository owner | None | Yes (after A1) | Environments created; 0 protection rules; API 404/403 | Pending |
| A6 | Configure repository secrets/variables (`APPLE_*`, `WINDOWS_*`, `LINUX_GPG_*`, `KUBE_CONFIG_*`, `WEB_DEPLOY_SSH_KEY`, `UMBA_EVAL_*`) | Repository owner / infra admin | None | Yes — per secret | No secrets configured | Pending |

---

## B. Container registry and image publishing

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| B1 | Authorize creation/use of GHCR namespace `ghcr.io/umba-consulting-engineers/*` | Repository owner | None (GHCR free for private packages) | Yes — written | Namespace 404/403; no images published | Pending |
| B2 | Authorize first image publish (engine `umba-code`, gateway `umba-gateway`) | Repository owner | None | Yes — written | No images pushed; digest-pinned bases ready | Pending |
| B3 | Set package visibility (private → public at launch) | Repository owner | None | Yes — at public launch | Packages would be private by default | Pending |
| B4 | Approve multi-arch manifest + cosign signing strategy | Release engineer / security | None | Yes — as part of B2 | Publish path defined, never executed | Pending |

---

## C. Signing and artifact distribution

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| C1 | Procure Apple Developer ID + notarization account | Repository owner | ~$99/year (Apple Developer Program) | Yes — procure | No credentials | Pending |
| C2 | Procure Windows Authenticode certificate / HSM | Repository owner | ~$200–$400/year (CA cert) | Yes — procure | No credentials | Pending |
| C3 | Provision Linux GPG signing key | Release engineer | None | Yes — generate | No key | Pending |
| C4 | Procure Chrome Web Store developer account | Repository owner | $25 one-time | Yes — procure | No account | Pending |
| C5 | Authorize signed CLI/desktop/mobile artifact publication | Repository owner | None | Yes — written | Dry-run archives unsigned; no installers | Pending |
| C6 | Approve auto-update feed and UMBA signing infrastructure | Repository owner | Infrastructure cost TBD | Yes — written | Auto-update disabled in UMBA builds | Pending |

---

## D. Hosting and DNS

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| D1 | Authorize DNS changes for `code.`, `app.code.`, `docs.code.`, `downloads.code.umbaconsulting.com` | Domain owner (Hostinger) | None for records; hosting cost TBD | Yes — written | All 4 hostnames NXDOMAIN | Pending |
| D2 | Authorize hosting provisioning (Caddy host, TLS, SSH) | Repository owner / infra | Hosting cost TBD | Yes — written | `deploy/web/` config ready; nothing deployed | Pending |
| D3 | Authorize `UMBA web deploy` execution (with `deploy=true`) | Repository owner | None | Yes — per deploy | Dry-run only (run `49552172791`); 0 deploy runs | Pending |
| D4 | Approve TLS certificate provider (cert-manager/letsencrypt or Caddy auto) | Infra admin | None (Let's Encrypt free) or paid | Yes | No TLS cert exists | Pending |

---

## E. Security and compliance

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| E1 | Commission independent penetration test / external security review | Repository owner | $10k–$30k+ (estimate) | Yes — budget | Not procured; scope ready in `SECURITY_VERIFICATION_PLAN.md` §7 | Pending |
| E2 | Legal review of MIT/trademark/attribution/public legal pages | Legal counsel | Legal fee TBD | Yes — engage | 211 packages lack bundled licence text; no public legal pages | Pending |
| E3 | Accept or remediate HIGH vulnerability findings (41 dependency + 118 container) | Owner / security lead | Engineer time for remediation | Yes — risk acceptance | All HIGH open; none accepted | Pending |
| E4 | Approve model-backed eval provider + data handling policy | Repository owner | Provider API cost (paid) | Yes — written | No provider key; real eval mode BLOCKED | Pending |

---

## F. Release and deployment

| # | Decision | Responsible owner | Cost implication | Authorization required | Current state | Decision |
|---|---|---|---|---|---|---|
| F1 | Authorize first release tag `v2.5.1-umba.1` and GitHub release | Repository owner | None | Yes — written | No tags/releases exist | Pending |
| F2 | Authorize staging cluster deploy (`UMBA deploy` to staging) | Repository owner | Cluster cost TBD | Yes — written | No cluster/kubeconfig; 0 deploy runs | Pending |
| F3 | Authorize production cluster deploy (`UMBA deploy` to production) | Repository owner | Cluster cost TBD | Yes — written | No production cluster | Pending |
| F4 | Approve release governance (versioning, channels, approval criteria) | Repository owner | None | Yes — written | `RELEASE_GOVERNANCE.md` defined, not operational | Pending |

---

## G. Summary of blocking decisions

The following decisions **block all publishing and deployment**. Until each is resolved, the corresponding workstream stays blocked:

| Workstream | Blocking decisions |
|---|---|
| GHCR image publishing | A1, A2, A3, B1, B2 |
| Signed CLI/desktop artifacts | A1, C1–C6 |
| Staging/production cluster deploy | A1, A4, A5, A6, F2, F3 |
| Static web hosting deploy | A1, A5, A6, D1–D4 |
| Model-backed evals | A6, E4 |
| Public launch | A1, A2, A3, B3, C5, D1–D4, E1, E2, E3 |

---

## Next action

Owner to review and record decisions for items A1–A6, B1–B2, C1–C6, D1–D4, E1–E4, F1–F4. Engineering will not execute any item without a recorded decision. Update this register with decisions, dates, and authorizers as they are made.
