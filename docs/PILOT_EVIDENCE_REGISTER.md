# UMBA CODE — Pilot Evidence Register

**Plan baseline:** Branch `umba-rebrand`, commit `efdb9bf318` (Phase 7 documentation).  
**Last hosted-verified code baseline:** Commit `212f38fb4b`, hosted verify run `49615764844` (7/7 success). Current branch HEAD `56ca3cd928` is locally verified only; later hosted runs were blocked by GitHub billing.  
**Date:** 16 December 2026  
**Status:** Evidence register prepared. Pilot **not activated**; no operational evidence entries exist.  
**Evidence classes:** Automated test / actual deployment / manual operator verification / independent security review / owner authorization.

---

## 1. How to use this register

Each evidence item records:
- **ID:** Unique reference (EV-###)
- **Item:** What the evidence concerns
- **Class:** One of the five evidence classes above
- **Status:** `Prepared` (not executed), `Executed — Pass`, `Executed — Fail`, `Blocked`, or `Not executed`
- **Reference:** Where the evidence is stored (run ID, test command, document section)
- **Owner decision required?** Whether owner authorization is needed before this evidence can be produced

**Rule:** An item is marked `Executed — Pass` only when it has actually been executed and passed. `Prepared` means the procedure exists but has not been run. `Blocked` means an external dependency prevents execution.

---

## 2. Pre-pilot gating evidence (G1–G8)

| ID | Item | Class | Status | Reference | Owner decision required? |
|---|---|---|---|---|---|
| EV-G1 | Repository at pinned commit `efdb9bf318` on `umba-rebrand` | Owner authorization | Prepared | `git rev-parse HEAD` = `efdb9bf318cc7239defe731b1932bd6e1407f75f` | Yes (G6) |
| EV-G2 | Hosted CI green on pilot commit | Automated test | Executed — Pass | Run `49615764844` on `212f38fb4b` — 7/7 success | No |
| EV-G3 | Gateway tests green locally | Automated test | Executed — Pass | `cd services/gateway && bun test` — 53 pass / 1 skip / 0 fail (206 expects) after Phase 13 | No |
| EV-G4 | Release tooling tests green | Automated test | Executed — Pass | `cd script/release && bun test` — 16 pass / 0 fail / 59 expects | No |
| EV-G5 | License check passes | Automated test | Executed — Pass | `bun run licenses:check` — 1,181 packages verified; 211 without bundled licence text | No |
| EV-G6 | Owner written authorization for pilot | Owner authorization | Not executed | Authorization record on file | Yes |
| EV-G7 | Named pilot evaluator(s) identified | Owner authorization | Not executed | Evaluator names and access scope | Yes |
| EV-G8 | Pilot exit date set | Owner authorization | Not executed | Date recorded in pilot plan | Yes |

**Pre-pilot gate:** EV-G1 through EV-G8 must all be `Executed — Pass` before pilot activation.

---

## 3. Operational acceptance evidence (O1–O15)

All items below are **Prepared — not executed**. No pilot environment has been activated.

| ID | Item | Class | Status | Reference | Owner decision required? |
|---|---|---|---|---|---|
| EV-O1 | CLI builds from source on macOS ARM64 | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P2 | No |
| EV-O2 | CLI reports version and help | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P3 | No |
| EV-O3 | CLI installs cleanly on PATH | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P3 | No |
| EV-O4 | Engine authenticates (401 unauth / 200 auth) | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P4 | No |
| EV-O5 | Engine uninstall clears PATH | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P3/P9 | No |
| EV-O6 | Gateway starts on loopback with SQLite | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P5 | No |
| EV-O7 | Gateway creates owner and workspace | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P6 | No |
| EV-O8 | Gateway proxies curated engine endpoint | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P6 | No |
| EV-O9 | Gateway rejects non-curated endpoints | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P6 | No |
| EV-O10 | Gateway blocks private-range destinations (`allowPrivateRanges=false`) | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P6; `proxy.test.ts` | No |
| EV-O11 | Chrome extension loads unpacked in Chrome 116+ | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P7 | No |
| EV-O12 | Extension pairing revocation works | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P7 | No |
| EV-O13 | SQLite backup snapshot created and verified | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P8 | No |
| EV-O14 | SQLite restore succeeds | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P8 | No |
| EV-O15 | Engine and gateway shutdown cleanly | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P9 | No |

---

## 4. Security acceptance evidence (S1–S7)

| ID | Item | Class | Status | Reference | Owner decision required? |
|---|---|---|---|---|---|
| EV-S1 | No CRITICAL scan findings | Automated test | Executed — Pass | `bun audit --audit-level=critical` → 0 critical; Trivy CRITICAL gates pass | No |
| EV-S2 | HIGH findings documented, not suppressed | Documentation | Executed — Pass | `SECURITY_VULNERABILITY_REGISTER.md` — 35 dep HIGH / 118 container HIGH open | No |
| EV-S3 | SSRF protections present in code | Automated test | Executed — Pass | `workspace-url.ts` `isPrivateAddress`; `assertEngineDestination`; DNS rebinding re-resolution | No |
| EV-S4 | Private-range rejection tested | Automated test | Executed — Pass | `proxy.test.ts` rejects `http://10.0.0.1` when `allowPrivateRanges=false` | No |
| EV-S5 | Redirect refusal tested | Automated test | Executed — Pass | `proxy.test.ts` 3xx → 502 `workspace_error` | No |
| EV-S6 | Secrets not committed | Manual operator verification | Executed — Pass | `deploy/compose/.gitignore`, `deploy/kubernetes/overlays/.gitignore` block `secrets/` | No |
| EV-S7 | Auto-update disabled | Automated test | Executed — Pass | `packages/cli/src/version.ts` `OPENCODE_UMBA` guard; 12 upgrade/update tests | No |

**Security caveat:** EV-S1 through EV-S7 are code-level and hosted-CI evidence only. They are **not** an independent penetration test or security certification (blocked: not procured/authorized).

---

## 5. Docker/Kubernetes validation evidence

All items below are **Prepared — not executed**. No cluster or Docker host has been provisioned.

| ID | Item | Class | Status | Reference | Owner decision required? |
|---|---|---|---|---|---|
| EV-DK1 | Docker Compose installation | Manual operator verification | Prepared | `DOCKER_KUBERNETES_VALIDATION.md` §2 | No |
| EV-DK2 | Compose persistent storage | Manual operator verification | Prepared | `DOCKER_KUBERNETES_VALIDATION.md` §2 | No |
| EV-DK3 | Compose restart and recovery | Manual operator verification | Prepared | `DOCKER_KUBERNETES_VALIDATION.md` §2 | No |
| EV-DK4 | Kubernetes installation (isolated) | Manual operator verification | Prepared | `DOCKER_KUBERNETES_VALIDATION.md` §3 | No |
| EV-DK5 | Kubernetes operational documentation validated | Manual operator verification | Prepared | `DOCKER_KUBERNETES_VALIDATION.md` §3 | No |
| EV-DK6 | Backup restoration and integrity verification | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P8 | No |
| EV-DK7 | Upgrade and rollback procedures | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P9 | No |
| EV-DK8 | Clean shutdown | Manual operator verification | Prepared | `PILOT_OPERATIONS_LOG.md` P9 | No |

---

## 6. Hosted CI evidence traceability

| Run ID | Commit | Workflow | Result | Evidence class | Notes |
|---|---|---|---|---|---|
| `49615764844` | `212f38fb4b` | `UMBA verify` | 7/7 success | Automated test | Parent code baseline; all 7 jobs green |
| `49614045170` | `a7c98611ce` | `UMBA verify` | 7/7 success | Automated test | Security remediation commit |
| `49612492581` | `a3696d1ab2` | `UMBA verify` (PR #1) | 7/7 success | Automated test | PR verification |
| `49608693312` | `075b32d51b` | `UMBA verify` | 7/7 success | Automated test | Phase 5 docs commit |
| `49623614704` | `efdb9bf318` | `UMBA verify` | Failed | Automated test | Infrastructure failure — all 7 jobs within 3 seconds, no step failures; docs-only commit |
| `49557183147` | `4a5ad1bb03` | `UMBA release` | Success (dry run) | Automated test | Publish skipped; dry-run only |

---

## 7. Items not covered by this register

| Item | Reason | Required before |
|---|---|---|
| Independent penetration test | Not procured/authorized | Public launch |
| External security review | Not procured/authorized | Public launch |
| Model-backed agent evaluation | Blocked: no `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL` | Real-mode evals |
| Signed artifact verification | No signing credentials | Release publication |
| GHCR image provenance/cosign | Blocked: GHCR ownership unresolved | Image publishing |
| Production TLS/ingress security | No DNS/hosting authorized | Public deployment |

---

## 8. Next action

**Stop for owner approval.** Owner to review EV-G6 through EV-G8 and authorize pilot activation before any operational evidence (EV-O1 through EV-O15) can be collected.
