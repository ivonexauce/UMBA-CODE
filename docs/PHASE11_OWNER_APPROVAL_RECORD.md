# UMBA CODE — Phase 11: Owner Approval Record

**Document date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**Purpose:** Provide the exact written-approval instrument for a controlled, source-based internal/private pilot.  
**Status:** **PREPARED — NOT SIGNED. NO AUTHORIZATION HAS BEEN GIVEN.** All decision fields below are intentionally blank.

---

## 0. Rules for this record

1. This record separates **pilot authorization** from **production authorization**. Approving one does not approve the other.
2. No name, email, date, approval, budget, risk acceptance or evaluator identity has been invented by engineering. Every such field must be completed by the owner in their own hand.
3. No pilot environment has been activated, no evaluator account or access has been granted, and no production deployment, publication, DNS change or purchase has been made.
4. Engineering may continue preparation while these fields are blank. Activation of the pilot (Phase 12 procedures P0–P10) may begin only after Section 3 is complete and signed.
5. A blank field is a **block**, not a default, a "no", or an implication of approval.

---

## 1. Subject and scope of the proposed pilot

| Item | Value |
|---|---|
| Repository | `ivonexauce/UMBA-CODE`, branch `umba-rebrand` |
| Proposed pilot commit | **OWNER TO SELECT**: docs-only `4e9fbc92bfdbfcb8ab2be72b6dd9c0f57603a6e8` (code identical to hosted-verified `212f38fb4b`), or code HEAD `56ca3cd928646f86b8808180fefcca42ceb83bda` (locally verified only; requires a successful hosted `UMBA verify` run first) |
| Last hosted CI success | Run `49615764844` on `212f38fb4b` — 7/7 |
| Pilot topology | Host loopback only: engine `http://127.0.0.1:4096`, gateway `http://127.0.0.1:8090`, SQLite, single owner |
| Required gateway setting | `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`; keep `UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES=true` and `UMBA_GATEWAY_TRUST_PROXY=false` |
| Data | Non-sensitive repositories only; no customer, production or personal data |
| Exclusions | No public production launch, no published release or image, no DNS/hosting change, no paid infrastructure, no external evaluator access, no model-provider keys supplied by UMBA |

---

## 2. Gating criteria G6–G8 (pre-pilot authorization gates)

| Gate | Requirement | Owner entry (blank = blocked) | Status |
|---|---|---|---|
| **G6** | Written owner authorization for the pilot, specifying the approved pilot commit and scope | ______________________________________________ | **Pending** |
| **G7** | Named pilot evaluator(s) and their exact access scope (accounts, repositories, dates) | ______________________________________________ | **Pending** |
| **G8** | Pilot exit date (or objective exit criteria) and the shutdown/destruction obligation | ______________________________________________ | **Pending** |

Signature (owner): ____________________________  Date: __________________

---

## 3. Owner decisions D1–D5 (required before P0–P10 execution)

| Decision | Exact decision required | Owner entry (blank = blocked) | Status |
|---|---|---|---|
| **D1** | Authorize activation of the pilot environment (P0 setup onward) | ______________________________________________ | **Pending** |
| **D2** | Confirm each evaluator's identity and access scope; confirm no production or customer data will be used | ______________________________________________ | **Pending** |
| **D3** | Accept, with an expiry date and named compensating controls, that **22 dependency HIGH** (21 `tar`, 1 `zod`) and **118 container HIGH** findings remain open after Phase 13; accept the documented evidence that the pilot topology does not use the affected paths | ______________________________________________ | **Pending** |
| **D4** | Confirm the pilot will set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`, with loopback engines allowed, and that the Compose gateway stack (which needs private ranges for `http://umba-code:4096`) is **not** the pilot topology | ______________________________________________ | **Pending** |
| **D5** | Accept that no independent penetration test or external security review has been completed, and that the assessment is engineering-self-assessed only | ______________________________________________ | **Pending** |

Signature (owner): ____________________________  Date: __________________

---

## 4. Separate production-authorization record — **NOT REQUESTED, NOT GRANTED**

| Item | Owner entry | Status |
|---|---|---|
| Authorization to publish releases, images, tags or binaries | ______________________________________________ | **Not requested / not granted** |
| Authorization to deploy to any production environment or host | ______________________________________________ | **Not requested / not granted** |
| Authorization to change DNS, TLS, repository visibility or ownership | ______________________________________________ | **Not requested / not granted** |
| Authorization to purchase paid infrastructure or credentials | ______________________________________________ | **Not requested / not granted** |
| Authorization to accept container HIGH findings for public distribution | ______________________________________________ | **Not requested / not granted** |
| Authorization to commission and accept an independent penetration test | ______________________________________________ | **Not requested / not granted** |

Nothing in Sections 1–3 may be read as approving any row in Section 4.

---

## 5. Engineering attestation

- No evaluator account, credential, token or environment access has been created or granted.
- No pilot procedure P0–P10 has been executed; `docs/PILOT_OPERATIONS_LOG.md` has no entries.
- No image, release, tag, binary, DNS record, repository setting or cloud resource was created or changed for the pilot.
- The GitHub account billing/spending-limit block on hosted CI was **not** worked around with code changes; the owner must resolve it under GitHub **Settings → Billing & plans**.
- This record will be completed only by the repository owner; engineering will not fill in names, dates, risk acceptance or approvals on the owner's behalf.
