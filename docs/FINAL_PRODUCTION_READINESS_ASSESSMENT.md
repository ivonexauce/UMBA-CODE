# UMBA CODE — Final Production Readiness Assessment

**Assessment date:** 17 December 2026 (updated after Phase 22)  
**Branch:** `umba-rebrand` — public repository [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE)  
**Phase 22 baseline commit:** `3c202dad2773d9659991b7c472040822be59ff41` (7/7 hosted run `49770573441`)  
**Phase 22 final implementation commit:** `a1d47ad592a08ca2f76ff9dadd5076f3a6fc9cab` (**8/8** hosted run [`50004742755`](https://github.com/ivonexauce/UMBA-CODE/actions/runs/50004742755))  
**Phase 22 follow-up:** docs-only evidence update (§5.2)  
**Assessment type:** Internal engineering assessment (self-assessed; **not** an external audit or penetration test)

---

## Verdict

| Question | Verdict | Meaning |
| --- | --- | --- |
| **Public source security** | **CONDITIONAL GO** | Source and history are public. Keeping them public is acceptable only while the Phase 22 owner actions (secret scanning, push protection, Dependabot, branch ruleset, environment protection, credential disposition) are completed, with no production claim. |
| **Local test verification** | **MET (with caveat)** | `bun run check` (40/40), licence/SBOM freshness, action pinning, workflow lint, and targeted npm/git extraction tests (51/51) pass locally. Full `packages/core` run: 9,007 pass / 37 skip / 5 fail, all five load-induced timeouts; the four affected files pass 38/0 on isolated rerun. |
| **Hosted CI verification** | **MET** | `UMBA verify` passed all **8/8** jobs on `a1d47ad592` (run `50004742755`) on standard `ubuntu-24.04` runners, including the new `Core package tests` job (9,051 tests, 0 fail). Baseline was 7/7 on `3c202dad27`. |
| **Controlled pilot authorization** | **NOT AUTHORIZED** | G6–G8 and D1–D5 remain blank/unresolved. CI evidence does not authorize a pilot. |
| **Public production release authorization** | **NO-GO** | Open HIGH dependency/container findings, unprotected branches/environments, unrevoked historical credentials, no independent pentest, and an unexecuted publish path remain blockers. |

**Phase 22 completion does not upgrade the production verdict.** Successful hosted CI proves only that the automated workflow passed on that commit.

---

## 1. Evidence levels (kept strictly separate)

| Level | What exists | What it does **not** prove |
| --- | --- | --- |
| Source existence | Public repository with implementation, tests, deployment manifests, 34 workflow files (118 jobs), governance docs and Phase 22 reports | That the system is production-ready |
| Local verification | `bun run check`; `licenses:check` (1,149 packages); action-pinning check (86 refs in 5 UMBA workflows); actionlint 1.7.12; core suite result in §5; targeted npm/git extraction tests 51/51 | Hosted equivalence or production behaviour |
| Hosted CI (baseline) | 7/7 on `37e8cd126d` (run `49767279858`) and `3c202dad27` (run `49770573441`) | A hosted run on the Phase 22 commit |
| Hosted CI (Phase 22) | **8/8** on `a1d47ad592` (run `50004742755`), including the full `packages/core` job (9,051 tests, 8,716 pass, 335 skip, 0 fail, 207.41 s) and the CRITICAL dependency gate (0 CRITICAL with the new `vite` advisory remediated) | Security closure, pilot authorization, or production readiness |
| Manual / operational verification | **None executed.** Pilot procedures P0–P10 remain templates | Any operational, backup, restore, failover or incident claim |
| Production availability | **None** — no deploy, DNS, package, image, release, or live host | Public production readiness |

The earlier GitHub Actions billing/spending-limit block is **resolved for standard
public runners without any billing, payment, or spending-limit change**. Run
`49754741255` (pre-public) was 0/7 with no runner assigned; public runs now
execute normally.

---

## 2. Phase 22 changes and evidence

| Area | Change | Evidence |
| --- | --- | --- |
| Unsafe inherited workflows | 26 additional jobs gated with `if: github.repository == 'anomalyco/opencode'`; 47/118 jobs gated; all 10 active upstream workflows inert (`release.yml` via gated root `plan`) | [`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md) §3 |
| Core test coverage | Eighth `UMBA verify` job runs full `packages/core` with Node 24, Bun 1.4.5, frozen install, pinned ripgrep 16.0.0 (SHA-256 verified), `--timeout 30000 --max-concurrency=8`, log artifact on always | run `50004742755`: 9,051 tests, 8,716 pass, 335 skip, 0 fail (207.41 s) |
| Cross-platform licence inventory | Inventory rebuilt after all-platform install (`--os="*" --cpu="*" --libc="*"`): 1,149 packages; first attempted inventory omitted Linux `@rolldown/binding-linux-x64-gnu@1.2.19`, fixed in `a1d47ad592` | `licenses:check` green on macOS and hosted Linux (run `50004742755`) |
| New CRITICAL advisory | `vite` `GHSA-p4f5-76q4-ffq7`: `6.4.5`→`6.4.6`, catalog `7.3.7`→`7.3.8`, `8.2.4`→`8.2.6`; `vite@8.2.6` backport patch applied | `bun audit`: **0 CRITICAL** |
| `tar` HIGH findings | Root override to `8.1.8` tested and **reverted**: `tar` 8 returns a Promise from `tar.x`, breaking `pacote` extraction (`this.dest.on is not a function`, 19 failures); no pacote release supports tar 8 yet | [`PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md`](PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md) §4.2 |
| Open dependency findings | 22 HIGH (21 `tar`, 1 `zod` via `gitlab-ai-provider`), 18 moderate, 2 low | same report §4 |
| Container findings | Engine 0 CRITICAL / 39 HIGH; gateway 0 CRITICAL / 33 HIGH; 0 secrets, 0 misconfigs | hosted image scan artifacts |
| Governance documents | New `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `UPSTREAM_SYNC_POLICY.md`, UMBA issue/PR templates, `CODEOWNERS` owner | repository files |
| Governance settings | **No setting changed.** Secret scanning, push protection, Dependabot, rulesets, environment reviewers, private vulnerability reporting all still disabled/absent | [`PHASE22_GITHUB_GOVERNANCE_REPORT.md`](PHASE22_GITHUB_GOVERNANCE_REPORT.md) §2 |
| Historical credentials | Two credential-shaped values (`71cd84db`, `0bedea52`) remain in public history (both commits also upstream); never printed or tested; **no revocation evidence** | security closure report §3 |

---

## 3. Domain-by-domain assessment

| Domain | Finding | Rating |
| --- | --- | --- |
| Application functionality | Source-based CLI/engine/gateway, extension, web console, docs and download centre present. Hosted application and core suites pass; live model-backed evaluation remains blocked without provider keys. | **Prepared, not operationally proven** |
| Architecture | Modular monorepo with clear layering; gateway SSRF/RBAC/proxy controls retained; Phase 22 changed no application runtime code. | **Sound with documented limits** |
| Code quality | `bun run check` passes (40/40 tasks); hosted application and core suites pass (core: 9,051 tests, 0 fail); Vite upgrade is patch-level with the existing backport patch applied. | **Good** |
| Security | 0 CRITICAL dependency findings after Vite remediation; 22 dependency HIGH (21 tar, 1 zod) and 72 container HIGH (39 engine, 33 gateway) open with dispositions; two historical credential-shaped values unrevoked; secret scanning/push protection disabled; no independent review. | **Not production-ready** |
| Authentication / authorization | Unchanged: scrypt + constant-time verify, hashed session tokens, CSRF/SameSite/origin checks, RBAC protections, AES-256-GCM secret storage. Gaps: no MFA/SSO/password reset, no session rotation/idle timeout, per-pod rate limiter, mutable audit log. | **Adequate for pilot only** |
| Data protection | Unchanged: encrypted engine credentials, env `_FILE`/K8s secret volumes, no repository secrets; no DPIA or production data-flow review. | **Pilot-adequate** |
| Docker / Kubernetes | Non-root runtime image, read-only rootfs, probes, resources, network policies, PDBs, overlays and Helm chart. Hosted image build, Compose fail-closed checks, and kind deployment pass on the Phase 22 commit; no production cluster or backup/restore test. | **Prepared; pilot-level evidence only** |
| CI/CD | 8/8 hosted `UMBA verify` on the final commit; billing block resolved; core suite now covered; unsafe upstream workflows gated; required checks not yet enforced by ruleset. | **Green, not enforced** |
| Release engineering / supply chain | Deterministic archive/SBOM/signing scripts and dry-run paths; publish path never executed; no GHCR/release credentials; no published artefacts; tag protection absent. | **Not qualified** |
| Observability / backup / DR | Structured logs and procedures prepared; no central logging, dashboards, alerts, live backup/restore test or on-call rota. | **Not operational** |
| Performance / scalability | Resource limits and HPA/PDB manifests present; no load, failure-injection or recovery test; in-memory limiter is per pod. | **Unverified** |
| Licensing / legal | MIT and OpenCode attribution preserved; notices/inventory/SBOM regenerated for 1,149 packages across supported platforms (199 without bundled licence text); no legal review. | **Acceptable for source; review needed before distribution** |
| Documentation | Phase 22 security, CI and governance reports added; README, SECURITY, CONTRIBUTING and this assessment synchronized to the public state. | **Complete for the programme** |
| Support / incident response | Severity levels, roles, playbooks and post-incident review exist; support policy published; no exercise or on-call team. | **Prepared, not exercised** |
| Governance | Public repo; single admin; no branch protection/ruleset; no environment reviewers; secret scanning/Dependabot/private reporting disabled; no repository secrets/variables; no publication authorized. | **Blocked pending owner actions** |

---

## 4. Gates and decisions

| Gate / decision | Status | Binding constraint |
| --- | --- | --- |
| G1 — pinned commit | **Pending** | Owner must designate the final Phase 22 commit (or another commit) as pilot baseline |
| G2 — hosted CI green on pilot commit | **Met for `a1d47ad592`** (run `50004742755`) | Owner designation still required; green CI is not pilot authorization |
| G3–G5 — local tests, licences | **Met** | Local/CI verification only; not production validation |
| G6 — written pilot authorization | **Pending** | Blank in the Phase 11/18 record |
| G7 — named evaluators | **Pending** | No evaluator named or granted access |
| G8 — pilot exit date/criteria | **Pending** | Not recorded |
| D1 — activate pilot | **Pending** | No P0–P10 procedure executed |
| D2 — evaluator identity/scope | **Pending** | No access granted |
| D3 — accept dependency/container HIGH | **Pending** | 22 dependency HIGH (21 `tar`, 1 `zod`) + 72 container HIGH (39 engine, 33 gateway); no owner risk acceptance |
| D4 — `ALLOW_PRIVATE_RANGES=false` loopback-only pilot | **Pending** | Pilot topology must be agreed |
| D5 — no independent pentest | **Pending** | Scope prepared; no tester engaged |
| C7–C12 — residual qualification conditions | **Open** | See [`PHASE9_FINAL_QUALIFICATION_REPORT.md`](PHASE9_FINAL_QUALIFICATION_REPORT.md) |
| C13 — hosted re-verification | **Met** | Billing block resolved; 8/8 Phase 22 run `50004742755` |

---

## 5. Local and hosted test verification

### 5.1 Local verification

- `bun run check` — **40/40 workspace tasks pass** (repository lint and typecheck).
- `bun run licenses:check` — 1,149 packages verified against `bun.lock` after the documented all-platform install (`--os="*" --cpu="*" --libc="*"`).
- `bun script/check-actions-pinned.ts` — 86 refs in 5 UMBA workflows pass.
- `actionlint 1.7.12` — all 34 workflows, 0 errors (custom Blacksmith labels ignored).
- Targeted extraction tests (`test/npm.test.ts`, `test/git.test.ts`,
  `test/plugin/supervisor.test.ts`) — **51 pass / 0 fail**, run through the
  project test runner with isolated HOME/XDG after reverting the `tar` override.
- `bun run test` in `packages/core` (isolated HOME/XDG, three shards,
  `--timeout=30000`) — **9,049 tests / 430 files: 9,007 pass, 37 skip, 5 fail**.
  The five failures were all per-test timeouts on a host under load average
  12–18 on 8 vCPU. Re-running the four affected files together through the same
  runner gave **38 pass / 0 fail / 1 skip** in 11.96 s.

Two local environment artifacts are recorded rather than hidden:

- `packages/util` has one test that fails when the workspace path contains a
  space (Bun percent-encodes `UMBA CODE` to `UMBA%20CODE` when spawning a
  module). This is a local path artifact; the test is not part of the hosted
  matrix.
- A direct `bun test` from `packages/core` against the developer’s real HOME
  hung on user-environment-dependent tests. The project runner isolates
  HOME/XDG and is the local source of truth; hosted runners start with a clean
  HOME, and the hosted `core` job uses direct `bun test` with a concurrency cap.

### 5.2 Hosted verification

### 5.2 Hosted verification

Implementation commit `a1d47ad592a08ca2f76ff9dadd5076f3a6fc9cab` — hosted run
[`50004742755`](https://github.com/ivonexauce/UMBA-CODE/actions/runs/50004742755)
completed **8/8 jobs green** on 17 December 2026 on standard `ubuntu-24.04`
runners (07:53:23Z–07:57:19Z). `Core package tests` ran **9,051 tests across 430
files: 8,716 pass, 335 skip, 0 fail** in 207.41 s (artifact `core-test-log`);
`Lint, typecheck and dependency audit` verified 1,149 licence packages and 0
CRITICAL dependency findings.

The first hosted attempt, run
[`50003677277`](https://github.com/ivonexauce/UMBA-CODE/actions/runs/50003677277)
on `48fcdacd3a`, passed 6/8 and exposed two reproducibility gaps fixed in
`a1d47ad592`:

1. the licence inventory had omitted Linux-only
   `@rolldown/binding-linux-x64-gnu@1.2.19` because it was generated on macOS
   only; regenerated with the documented all-platform install;
2. the hosted image has no `rg` on `PATH` and the core test harness refuses
   downloads, causing 25 ripgrep/search failures; the core job now installs the
   pinned ripgrep 16.0.0 Linux x64 asset with SHA-256 verification.

Full job breakdown is in
[`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md)
§7. The docs-only commit containing this update changes no code, workflow,
lockfile or licence artefact; its `UMBA verify` run is verified separately in
the GitHub Actions run history.

---

## 6. Owner actions required

1. Enable **secret scanning**, **push protection**, **non-provider patterns**,
   **validity checks**, **Dependabot alerts**, **Dependabot security updates**,
   and **private vulnerability reporting**.
2. Apply the bootstrap ruleset
   [`docs/phase22/umba-rebrand-ruleset.json`](phase22/umba-rebrand-ruleset.json)
   (0 approvals while sole owner; required checks, no bypass); move to
   [`umba-rebrand-ruleset-reviewed.json`](phase22/umba-rebrand-ruleset-reviewed.json)
   when a second maintainer exists.
3. Add required reviewers to `production`, `release`, `staging`, and
   `web-production`; remove admin bypass. Protect release tags.
4. Decide the open risk items: 21 `tar` HIGH (needs upstream `pacote` support or
   a reviewed extraction patch), 1 `zod` HIGH under `gitlab-ai-provider`,
   18 moderate / 2 low, and 72 container HIGH (39 engine, 33 gateway;
   base-image refresh/rescan or written risk acceptance with expiry).
5. Revoke/rotate either historical credential if the provider confirms it is
   real; treat both as exposed.
6. Complete Sections 2–3 of the owner approval record (G6–G8, D1–D5).
7. Commission an independent penetration test before public production.
8. Resolve GHCR/org ownership, signing credentials, DNS/hosting authorization,
   and a cost budget before any publication or deployment.
9. Designate the pilot baseline commit if a pilot is ever authorized.

Until these are complete: no pilot activation, no evaluator access, no release,
no image or package push, no DNS change, no deployment, and no public claim of
production readiness.

---

## 7. Programme outputs

| Phase | Deliverable | Outcome |
| --- | --- | --- |
| 10 | Hosted CI investigation | Failure cause corrected to GitHub account billing block; no code change |
| 11 | [`PHASE11_OWNER_APPROVAL_RECORD.md`](PHASE11_OWNER_APPROVAL_RECORD.md) | Prepared, unsigned; pilot and production authorization separated |
| 12 | P0–P10 procedures | Not executed; authorization gates not satisfied |
| 13 | [`PHASE13_SECURITY_VALIDATION_REPORT.md`](PHASE13_SECURITY_VALIDATION_REPORT.md), vulnerability register | 22 dependency HIGH; Gitleaks/Trivy FS clean; DNS pinning fix; auth/secrets review |
| 14 | [`PHASE14_RUNTIME_VALIDATION_REPORT.md`](PHASE14_RUNTIME_VALIDATION_REPORT.md) | Static only; runtime validation blocked |
| 15 | [`PHASE15_RELEASE_SUPPLY_CHAIN_READINESS.md`](PHASE15_RELEASE_SUPPLY_CHAIN_READINESS.md) | Publish path unexecuted; credentials and governance absent |
| 16 | [`PHASE16_HOSTING_OBSERVABILITY_READINESS.md`](PHASE16_HOSTING_OBSERVABILITY_READINESS.md) | Hosts NXDOMAIN; no live deployment or monitoring |
| 17 | This document | Explicit NO-GO / conditional-source verdict |
| 18 | [`PHASE18_OWNER_AUTHORIZATION_REPORT.md`](PHASE18_OWNER_AUTHORIZATION_REPORT.md), [`PHASE18_PILOT_GATE_REPORT.md`](PHASE18_PILOT_GATE_REPORT.md) | Owner authorization instrument + pilot gate report; verdict unchanged |
| 21 | [`PUBLIC_VISIBILITY_DECISION_REPORT.md`](PUBLIC_VISIBILITY_DECISION_REPORT.md), [`GITHUB_ACTIONS_BILLING_DIAGNOSIS.md`](GITHUB_ACTIONS_BILLING_DIAGNOSIS.md), [`PUBLIC_REPOSITORY_SECURITY_AUDIT.md`](PUBLIC_REPOSITORY_SECURITY_AUDIT.md), [`GITHUB_ACTIONS_COST_OPTIMIZATION.md`](GITHUB_ACTIONS_COST_OPTIMIZATION.md) | Public source decision; billing block resolved without billing change; 7/7 baseline |
| 22 | [`PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md`](PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md), [`PHASE22_HOSTED_CI_INTEGRITY_REPORT.md`](PHASE22_HOSTED_CI_INTEGRITY_REPORT.md), [`PHASE22_GITHUB_GOVERNANCE_REPORT.md`](PHASE22_GITHUB_GOVERNANCE_REPORT.md) | Unsafe workflows gated; core tests hosted (8/8 run `50004742755`, 9,051 tests, 0 fail); Vite CRITICAL remediated; tar override rejected with evidence; all-platform licence inventory fixed; governance actions prepared; production NO-GO preserved |

---

## 8. Closing statement

UMBA CODE is a coherent, increasingly well-controlled open-source project with an
8-job hosted verification pipeline, a passing core suite, gated inherited
workflows, and clear disclosure and contribution policies. It is **not** a
production-ready platform: open HIGH dependency and container findings remain
without owner risk acceptance, secret scanning and branch protection are not
enabled, historical credentials are unrevoked, no independent review exists, the
publish path has never run, and no host, DNS, package or image is authorized.

Public source availability is not production authorization. Phase 22 raises the
quality of the public source and its CI evidence; it does not change the
production verdict.
