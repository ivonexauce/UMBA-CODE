# UMBA CODE — Phase 18: Owner Authorization & Controlled Pilot Gate

**Report date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**Current HEAD:** `7854abca50ccc1cc7197e4c6b9aec6313c5cc8a4` (docs: README social card banner)  
**Engineering code HEAD:** `56ca3cd928646f86b8808180fefcca42ceb83bda` (fix: gateway DNS pinning)  
**Last hosted-verified code baseline:** `212f38fb4bec4eefc0ff83badd7add3951e12799` — `UMBA verify` run `49615764844`, 7/7  
**Classification:** Internal engineering authorization instrument. **NOT signed. NO authorization granted.**  
**Relationship to Phase 11:** Supersedes and extends `docs/PHASE11_OWNER_APPROVAL_RECORD.md`; all fields there remain blank and pending.

---

## 1. Current state summary (engineering-verified, not owner-asserted)

| Item | Value | Evidence level |
|---|---|---|
| Repository | `ivonexauce/UMBA-CODE`, branch `umba-rebrand` | Source existence |
| Hosted CI on HEAD `7854abca50` | Run `49721414630` — **failure**, 0 steps, empty `runner_name` | Hosted CI (attempted, blocked) |
| GitHub billing/spending-limit block | **Still active** — all post-`212f38fb4b` runs rejected before any runner assignment | Hosted CI annotation |
| Local `bun run check` | 40/40 tasks pass | Local verification |
| Local gateway tests | 53 pass / 1 skip / 0 fail (206 expects) | Local verification |
| Local release tooling tests | 16 pass / 0 fail / 59 expects | Local verification |
| Local `licenses:check` | 1,138 packages verified | Local verification |
| Gitleaks | Clean on tracked tree | Local verification |
| Trivy FS | 0 CRITICAL | Local verification |
| Dependency HIGH (open) | 22 (21 `tar`, 1 `zod`) | Local `bun audit` |
| Container HIGH (open, last hosted scan) | 118 (62 engine + 56 gateway) | Hosted CI `49614045170`, not re-scanned |
| CRITICAL findings | 0 | All scans |

**Hosted CI cannot currently be executed.** The GitHub account billing/spending-limit block remains unresolved. Per Phase 18 instruction #4, hosted CI was **not** attempted beyond observing the existing failed run `49721414630`; no code change was made to work around it, and no re-trigger loop was performed.

---

## 2. Candidate pilot baselines (owner selection required)

Engineering does **not** select a baseline on the owner's behalf. Two candidates exist:

| Candidate | SHA | Type | Code vs `212f38fb4b` | Hosted CI verified? | Pilot applicability |
|---|---|---|---|---|---|
| Docs-only baseline | `4e9fbc92bfdbfcb8ab2be72b6dd9c0f57603a6e8` | Documentation only (Phase 9 report) | Byte-identical code to `212f38fb4b` | **No** (billing block) | Pilot-ready only if owner accepts code identical to last verified baseline |
| Engineering code HEAD | `56ca3cd928646f86b8808180fefcca42ceb83bda` | Code-changing (DNS pinning + dependency remediation) | Contains Phase 13 security fixes | **No** (not hosted-verified) | Requires successful hosted `UMBA verify` before pilot use |

Current HEAD `7854abca50` is a documentation-only change on top of `56ca3cd928` and adds no executable behaviour.

---

## 3. Outstanding owner decisions (blank = blocked, not a default)

These decisions are recorded here and in `docs/PHASE11_OWNER_APPROVAL_RECORD.md`. **No field has been populated by engineering.**

### Gating criteria G6–G8 (pre-pilot authorization)

| Gate | Requirement | Owner entry | Status |
|---|---|---|---|
| **G6** | Written owner authorization for the pilot, specifying the approved pilot commit and scope | ______________________________________________ | **Pending** |
| **G7** | Named pilot evaluator(s) and their exact access scope (accounts, repositories, dates) | ______________________________________________ | **Pending** |
| **G8** | Pilot exit date or objective exit criteria, and shutdown/destruction obligation | ______________________________________________ | **Pending** |

Signature (owner): ____________________________  Date: __________________

### Owner decisions D1–D5 (required before P0–P10 execution)

| Decision | Exact decision required | Owner entry | Status |
|---|---|---|---|
| **D1** | Authorize activation of the pilot environment (P0 setup onward) | ______________________________________________ | **Pending** |
| **D2** | Confirm each evaluator's identity and access scope; confirm no production or customer data will be used | ______________________________________________ | **Pending** |
| **D3** | Accept, with an expiry date and named compensating controls, that **22 dependency HIGH** (21 `tar`, 1 `zod`) and **118 container HIGH** findings remain open after Phase 13 remediation | ______________________________________________ | **Pending** |
| **D4** | Confirm the pilot will set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`, with loopback engines allowed, and that the Compose gateway stack is **not** the pilot topology | ______________________________________________ | **Pending** |
| **D5** | Accept that no independent penetration test or external security review has been completed; assessment is engineering-self-assessed only | ______________________________________________ | **Pending** |

Signature (owner): ____________________________  Date: __________________

### Separate production-authorization record — NOT REQUESTED, NOT GRANTED

| Item | Owner entry | Status |
|---|---|---|
| Authorization to publish releases, images, tags or binaries | ______________________________________________ | **Not requested / not granted** |
| Authorization to deploy to any production environment or host | ______________________________________________ | **Not requested / not granted** |
| Authorization to change DNS, TLS, repository visibility or ownership | ______________________________________________ | **Not requested / not granted** |
| Authorization to purchase paid infrastructure or credentials | ______________________________________________ | **Not requested / not granted** |
| Authorization to accept container HIGH findings for public distribution | ______________________________________________ | **Not requested / not granted** |
| Authorization to commission and accept an independent penetration test | ______________________________________________ | **Not requested / not granted** |

Nothing in Sections 2–3 may be read as approving any row in Section "Separate production-authorization record".

---

## 4. Engineering attestation

- No evaluator account, credential, token or environment access has been created or granted.
- No pilot procedure P0–P10 has been executed; `docs/PILOT_OPERATIONS_LOG.md` has no entries.
- No image, release, tag, binary, DNS record, repository setting or cloud resource was created or changed for the pilot.
- The GitHub account billing/spending-limit block was **not** worked around with code changes; the owner must resolve it under GitHub **Settings → Billing & plans**.
- This record will be completed only by the repository owner; engineering will not fill in names, dates, risk acceptance or approvals on the owner's behalf.
- No historical audit evidence was altered. Phase 10–17 reports and scan results remain unchanged.

---

## 5. What engineering will do once owner decisions are complete

1. Re-trigger `UMBA verify` on the owner-selected pilot commit (only after the GitHub billing block is resolved).
2. If hosted CI passes, record the run ID, commit SHA and job results as Phase 10 acceptance evidence.
3. Execute P0–P10 pilot procedures only after G6–G8 and D1–D5 are satisfied.
4. Reconcile actual hosted-CI results with `docs/FINAL_PRODUCTION_READINESS_ASSESSMENT.md`.

Until then: **no pilot activation, no evaluator access, no release, no image push, no DNS change, no deployment.**
