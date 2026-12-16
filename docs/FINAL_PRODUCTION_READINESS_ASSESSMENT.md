# UMBA CODE — Final Production Readiness Assessment

**Assessment date:** 16 December 2026 (updated after Phase 18)  
**Branch / HEAD:** `umba-rebrand` @ `7854abca50ccc1cc7197e4c6b9aec6313c5cc8a4`  
**Engineering code HEAD:** `56ca3cd928646f86b8808180fefcca42ceb83bda` (HEAD `7854abca50` is a documentation-only README change)  
**Last successful hosted CI:** Run `49615764844` on `212f38fb4bec4eefc0ff83badd7add3951e12799` — 7/7  
**Assessment type:** Independent engineering assessment (self-assessed; **not** an external audit or penetration test)

---

## Verdict

> **NO-GO for public production launch.**
>
> **CONDITIONAL GO for a controlled, source-based, internal/private pilot**, limited to loopback on an owner-selected commit, with no customer data, no published artefacts, no production deployment and no external evaluator access, and only after the explicit owner decisions recorded in `docs/PHASE11_OWNER_APPROVAL_RECORD.md` are completed.

This verdict is unchanged in direction from `docs/PRODUCTION_READINESS_ASSESSMENT.md`; Phases 10–17 added evidence and closed two security issues but did not remove the blockers that prevent public production qualification.

**Successful CI is not production readiness.** Every hosted success cited below belongs to a specific older commit and proves only that automated checks passed on that commit. No hosted run has succeeded after `212f38fb4b`; all later runs were rejected by a GitHub account billing/spending-limit block, not by code failures.

---

## 1. Evidence levels (kept strictly separate)

| Level | What exists | What it does **not** prove |
|---|---|---|
| Source existence | Implementation, tests, manifests, workflows and documentation are present in the repository | That they work at runtime |
| Local verification | `bun run check` 40/40; gateway 53 pass/1 skip/0 fail (206 expects); release 16 pass/0 fail; nav-menus 8 pass/0 fail; `licenses:check` 1,138 packages; Gitleaks clean; Trivy FS 0 CRITICAL; helper `npm ci` clean; Helm render clean | Hosted CI equivalence or production behaviour |
| Hosted CI verification | 7/7 on `212f38fb4b` (run `49615764844`) and earlier commits, including image builds, kind deployment, PostgreSQL integration, dry-run release and dry-run web deploy | Verification of `cc93e52dc9`, `56ca3cd928` or any later commit |
| Manual verification | **None executed** in Phases 10–17; pilot procedures P0–P10 remain templates | Any operational claim |
| Hosted verification (current) | **Blocked** — GitHub billing/spending-limit annotation on all later runs; run `49721414630` on HEAD `7854abca50` failed with 0 steps, empty `runner_name` | Any green result on the pilot or current commit |
| Production availability | **None** — no deploy, no DNS, no registry image, no release, no live host | Public readiness |

---

## 2. Commit lineage and pilot-baseline decision

| Commit | Type | Content | Hosted CI |
|---|---|---|---|
| `a7c98611ce` | Code | Gateway SSRF hardening + Phase 6 dependency updates | Verified via descendant |
| `212f38fb4b` | Docs | Phase 6 evidence | **7/7** (run `49615764844`) |
| `efdb9bf318` | Docs | Phase 7 pilot plan | Billing block |
| `40513835e0` | Docs | Phase 8 report | Billing block |
| `4e9fbc92bf` | Docs | Phase 9 qualification report | Billing block; local loop no run produced |
| `cc93e52dc9` | Code | Dependency remediation (22 HIGH from 35) | **Not verified**; local checks only |
| `56ca3cd928` | Code | Gateway DNS pinning + IPv6 fix | **Not verified**; local checks only |
| `7854abca50` | Docs | README social card banner (on top of `56ca3cd928`) | **Not verified**; billing block; adds no executable behaviour |

**Owner must select one of:**
1. **Docs-only baseline `4e9fbc92bf`** — code byte-identical to hosted-verified `212f38fb4b`; no dependency or DNS-pinning fixes; or
2. **Code HEAD `56ca3cd928`** — contains the Phase 13 security fixes; requires a successful hosted `UMBA verify` run before pilot use. Current HEAD `7854abca50` adds only documentation on top.

Engineering does not select on the owner's behalf and does not claim hosted verification for either `cc93e52dc9` or `56ca3cd928`.

**Corrected CI diagnosis:** the successive failures were attributed in Phase 8/9 documents to "runner provisioning/infrastructure". That diagnosis is **superseded**. The exact job annotation is: “The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings.” No runner was assigned and no step ran. This is an owner-controlled GitHub account setting, not a platform outage, not a code regression and not something to compensate for with code changes.

---

## 3. Domain-by-domain assessment

| Domain | Finding | Rating |
|---|---|---|
| Application functionality | Source-based CLI/engine/gateway, extension, web console, docs and download centre present. Local test suites pass. Live model-backed evaluation blocked without provider keys; no end-to-end evaluator session executed. | **Prepared, not operationally proven** |
| Architecture | Modular monorepo with clear layering; gateway SSRF allowlist, RBAC and proxy controls reviewed; no architectural change made in Phases 10–17. | **Sound with documented limits** |
| Code quality | `bun run check` 40/40 and package typechecks clean; targeted security fixes carry regression tests; no generated files edited; no changeset added. | **Good** |
| Security | Gitleaks clean; Trivy FS 0 CRITICAL; 22 dependency HIGH and 118 container HIGH open with evidence-based dispositions; two issues closed this programme (root runtime user, hostname DNS TOCTOU). No independent review. | **Not production-ready** |
| Authentication / authorization | scrypt + constant-time verify, hashed session tokens, CSRF + SameSite + origin checks, RBAC with last-owner/last-admin protections, AES-256-GCM secret storage. Gaps: no MFA/SSO/password reset, no session rotation/idle timeout, per-pod rate limiter, mutable audit log. | **Adequate for pilot only** |
| Data protection | Engine credentials encrypted at rest with rotatable key ID; secrets via env `_FILE`/K8s secret volumes; no secrets committed; pilot restricted to non-sensitive repositories. No production data-flow review or DPIA. | **Pilot-adequate** |
| Docker / Kubernetes | Non-root runtime image, read-only rootfs in K8s, probes, resources, network policies, PDBs, secret injection, all four overlays and Helm chart. Static review only; no live cluster/build/backup/restore test. | **Prepared, unverified at runtime** |
| CI/CD | Hosted `UMBA verify` 7/7 on `212f38fb4b`; later runs billing-blocked. Reused existing workflows; no workflow redesign. | **Partial (older commits only)** |
| Release engineering / supply chain | Deterministic archives, multi-arch images, SBOM, checksums, signing hooks, cosign/provenance steps, dry-run verification on older commits. Publish path never executed; credentials and GHCR org absent; CycloneDX validation not a dedicated gate. | **Not qualified** |
| Observability / backup / DR | Structured logs and procedures prepared; no central logging, dashboards, alerts, live backup/restore test or on-call rota. | **Not operational** |
| Performance / scalability | Resource limits and HPA/PDB manifests present; no load, failure-injection or recovery test; in-memory limiter is per pod. | **Unverified** |
| Licensing / legal | MIT preserved; OpenCode attribution retained; THIRD_PARTY_NOTICES, licence inventory and CycloneDX SBOM regenerated; 194 of 1,138 packages lack bundled licence text; no legal review. | **Acceptable for source pilot; review needed before distribution** |
| Documentation | Phase 8–16 reports, pilot plan, evidence register, security review, decision register and this assessment are synchronized with implementation. | **Complete for the programme** |
| Support / incident response | Severity levels, roles, seven playbooks and post-incident review exist; no exercise or on-call team. | **Prepared, not exercised** |
| Governance | Repo private; commits unsigned; branch unprotected; environments exist but required reviewers blocked by GitHub plan; no repo secrets/variables; no evaluator access granted; no publication authorized. | **Blocked** |

---

## 4. Gates and decisions

| Gate / decision | Status | Binding constraint |
|---|---|---|
| G1 — pinned commit | **Pending** | Owner selects docs-only baseline or hosted-verified code HEAD |
| G2 — hosted CI green on pilot commit | **Met only for `212f38fb4b`** | Owner must clear GitHub billing and re-run on selected commit |
| G3–G5 — local tests, licences | **Met** | Local verification only |
| G6 — written pilot authorization | **Pending** | Blank in Phase 11 record |
| G7 — named evaluators | **Pending** | Blank in Phase 11 record |
| G8 — pilot exit date/criteria | **Pending** | Blank in Phase 11 record |
| D1 — activate pilot | **Pending** | No P0–P10 procedure executed |
| D2 — evaluator identity/scope | **Pending** | No access granted |
| D3 — accept 22 dependency + 118 container HIGH | **Pending** | No risk acceptance on owner's behalf |
| D4 — `ALLOW_PRIVATE_RANGES=false` | **Pending** | Pilot topology must be loopback; Compose stack not the pilot |
| D5 — no independent pentest | **Pending** | Scope prepared, no tester engaged |
| C7–C12 — residual qualification conditions | **Open** | See `docs/PHASE9_FINAL_QUALIFICATION_REPORT.md` |
| C13 — hosted re-verification | **Blocked** | GitHub Billing & plans |

No gate above has been satisfied by engineering assertion. A blank owner field is a block.

---

## 5. Owner actions required

1. Resolve the GitHub account billing/spending-limit block (Settings → Billing & plans) so hosted `UMBA verify` can run.
2. Select the pilot commit (§2) and run hosted verification if the code HEAD is chosen.
3. Complete Sections 2–3 of `docs/PHASE11_OWNER_APPROVAL_RECORD.md` (G6–G8, D1–D5) in the owner's own hand, including risk-acceptance expiries.
4. Commission an independent penetration test before any public production consideration; no tester has been engaged.
5. Resolve GHCR/org ownership, protected-environment reviewers, signing credentials, DNS/hosting authorization and a cost budget before any publication or deployment.
6. Authorize rebase of container base images and a fresh image scan before accepting any container HIGH for distribution.

Until these are complete: no pilot activation, no evaluator access, no release, no image push, no DNS change, no deployment and no public claim of production readiness.

---

## 6. Programme outputs

| Phase | Deliverable | Outcome |
|---|---|---|
| 10 | Hosted CI investigation | Failure cause corrected to GitHub billing block; no code change |
| 11 | `docs/PHASE11_OWNER_APPROVAL_RECORD.md` | Prepared, unsigned; pilot and production authorization separated |
| 12 | P0–P10 procedures | Not executed; authorization gates not satisfied |
| 13 | `docs/PHASE13_SECURITY_VALIDATION_REPORT.md`, updated vulnerability register | 22 dependency HIGH; Gitleaks/Trivy FS clean; DNS pinning fixed; auth/secrets review |
| 14 | `docs/PHASE14_RUNTIME_VALIDATION_REPORT.md` | Static only; runtime validation blocked |
| 15 | `docs/PHASE15_RELEASE_SUPPLY_CHAIN_READINESS.md` | Publish path unexecuted; credentials and governance absent |
| 16 | `docs/PHASE16_HOSTING_OBSERVABILITY_READINESS.md` | Hosts NXDOMAIN; no live deployment or monitoring |
| 17 | This document | Explicit NO-GO / CONDITIONAL GO verdict |
| 18 | `docs/PHASE18_OWNER_AUTHORIZATION_REPORT.md`, `docs/PHASE18_PILOT_GATE_REPORT.md` | Owner authorization instrument + pilot gate A–E report; hosted CI still billing-blocked; verdict unchanged |

---

## 7. Closing statement

UMBA CODE is a coherent, well-documented, locally verified source project with a controlled pilot path. It is **not** a production-ready public platform: hosted verification is stale and blocked by an owner-controlled billing condition, security findings remain open without owner risk acceptance, no independent review exists, the release publish path has never run, and no deployment, host or DNS is authorized. The CONDITIONAL GO applies only to the tightly scoped pilot described in `docs/PRIVATE_PILOT_PLAN.md` and only after the owner decisions above are recorded.
