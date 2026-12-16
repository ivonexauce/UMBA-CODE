# UMBA CODE — Controlled Private Pilot Acceptance Criteria

**Plan baseline (Phase 7):** Branch `umba-rebrand`, commit `efdb9bf318` (documentation on top of `212f38fb4b`). Last hosted-verified code baseline: commit `212f38fb4b`, hosted verify run `49615764844` (7/7 success). Owner must select the pilot commit (docs-only `4e9fbc92bf` or locally verified code HEAD `56ca3cd928` after hosted verify).  
**Status:** Criteria prepared. No pilot executed; no acceptance decision made.  
**Evidence classes:** Automated test evidence / actual deployment evidence / manual operator verification / independent security review / owner authorization.

---

## 1. Purpose

These criteria define what must be true before the repository owner may declare a controlled private pilot successful. They distinguish evidence by class so that no claim is overstated. A pilot is **not** considered successful merely because preparation is complete; all applicable criteria must be evidenced.

---

## 2. Pre-pilot gating criteria (must all be met before activation)

| # | Criterion | Evidence class | Required evidence | Status |
|---|---|---|---|---|
| G1 | Repository at pinned commit `efdb9bf318` | Owner authorization | `git rev-parse HEAD` = `efdb9bf318cc7239defe731b1932bd6e1407f75f` on `umba-rebrand` | Not yet |
| G2 | Hosted CI green on pilot commit | Automated test | `UMBA verify` run `49615764844` on parent commit `212f38fb4b` — 7/7 success. Later runs were rejected by the GitHub account billing/spending-limit block (no runner, no steps) — not a code failure. Owner must clear Billing & plans and re-run on the selected pilot commit. | Met only for `212f38fb4b` |
| G3 | Gateway tests green locally | Automated test | `cd services/gateway && bun test` → 53 pass / 1 skip / 0 fail (206 expects) after Phase 13 hardening | Met |
| G4 | Release tooling tests green | Automated test | `cd script/release && bun test` → 16 pass / 0 fail / 59 expects | Met |
| G5 | License check passes | Automated test | `bun run licenses:check` → 1,138 packages verified, 194 without bundled licence text after Phase 13 | Met |
| G6 | Owner written authorization for pilot | Owner authorization | Authorization record on file | Not yet |
| G7 | Named pilot evaluator(s) identified | Owner authorization | Evaluator names and access scope recorded | Not yet |
| G8 | Pilot exit date set | Owner authorization | Date recorded in pilot plan | Not yet |

**Pre-pilot gate:** G1–G8 must all be satisfied before any evaluator accesses the repository or any pilot environment is provisioned.

---

## 3. Operational acceptance criteria (evidenced during pilot)

| # | Criterion | Evidence class | Pass condition |
|---|---|---|---|
| O1 | CLI builds from source on macOS ARM64 | Manual operator verification | `bun install --frozen-lockfile` exit 0; `script/build.ts --single --skip-web-ui` produces standalone `bin/opencode` |
| O2 | CLI reports version and help | Manual operator verification | `dist/cli-darwin-arm64/bin/opencode --version` exits 0; `--help` exits 0 |
| O3 | CLI installs cleanly on PATH | Manual operator verification | Binary copied to `~/.local/bin/opencode`; `opencode --version` resolves from PATH |
| O4 | Engine authenticates (401 unauthenticated / 200 authenticated) | Manual operator verification | `opencode serve` on loopback; unauthenticated request returns 401; with `OPENCODE_PASSWORD` returns 200 |
| O5 | Engine uninstall clears PATH | Manual operator verification | Binary removed from PATH; no residual entries |
| O6 | Gateway starts on loopback with SQLite | Manual operator verification | `bun run src/cli.ts` with admin env vars; `GET http://127.0.0.1:8090/healthz` returns 200 `{status:"ok"}` |
| O7 | Gateway creates owner and workspace | Manual operator verification | First start bootstraps owner; workspace created with engine URL `http://127.0.0.1:4096` |
| O8 | Gateway proxies curated engine endpoint | Manual operator verification | `GET /api/gateway/workspaces/<id>/engine/info` returns 200 with engine version; no engine credentials leaked in response |
| O9 | Gateway rejects non-curated endpoints | Manual operator verification | `GET /api/gateway/workspaces/<id>/engine/config` returns 404 `endpoint_not_allowed`; no request reaches engine |
| O10 | Gateway blocks private-range engine destinations when configured | Manual operator verification | With `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`, workspace creation with `http://10.0.0.1` returns 400 |
| O11 | Chrome extension loads unpacked in Chrome 116+ | Manual operator verification | Extension loads in dedicated Chrome profile; pairing token generated; allowlist UI functional |
| O12 | Extension pairing revocation works | Manual operator verification | Revoking pairing token disconnects bridge; new pairing required |
| O13 | SQLite backup snapshot created and verified | Manual operator verification | `sqlite3 .backup` snapshot; `PRAGMA integrity_check` returns `ok` |
| O14 | SQLite restore succeeds | Manual operator verification | Snapshot copied to data volume; engine starts and serves prior data |
| O15 | Engine and gateway shutdown cleanly | Manual operator verification | `SIGTERM` → process exit 0; no data corruption on restart |

---

## 4. Security acceptance criteria (code-level; not independent certification)

| # | Criterion | Evidence class | Pass condition |
|---|---|---|---|
| S1 | No CRITICAL scan findings | Automated test | `bun audit --audit-level=critical` → 0 critical; Trivy CRITICAL gates pass (0 CRITICAL) |
| S2 | HIGH findings documented, not suppressed | Automated test + documentation | `SECURITY_VULNERABILITY_REGISTER.md` lists 35 dependency HIGH + 118 container HIGH; none suppressed |
| S3 | SSRF protections present in code | Automated test | `workspace-url.ts` `isPrivateAddress()`, `assertEngineDestination` private-range blocking, DNS rebinding re-resolution before fetch |
| S4 | Private-range rejection tested | Automated test | `proxy.test.ts` rejects `http://10.0.0.1` when `allowPrivateRanges=false` |
| S5 | Redirect refusal tested | Automated test | `proxy.test.ts` 3xx → 502 `workspace_error`; no redirect followed |
| S6 | Secrets not committed | Manual operator verification | `deploy/compose/.gitignore` and `deploy/kubernetes/overlays/.gitignore` block `secrets/`; no live keys in tracked files |
| S7 | Auto-update disabled | Automated test | `packages/cli/src/version.ts` `OPENCODE_UMBA` guard; 12 upgrade/update tests block upstream upgrade |

**Security caveat:** S1–S7 are code-level and hosted-CI evidence only. They are **not** an independent penetration test or security certification (blocked: not procured/authorized).

---

## 5. Criteria that MUST NOT be claimed for a source-based pilot

| # | Claim | Reason |
|---|---|---|
| N1 | "Production-ready" | No production deployment, TLS ingress, multi-replica HA, or SLA exists |
| N2 | "Signed artifacts published" | No signing credentials; no GHCR publication; no GitHub release |
| N3 | "Download available at code.umbaconsulting.com" | Hostname returns NXDOMAIN; no DNS/hosting authorized |
| N4 | "Chrome Web Store app" | Extension is unpacked preview only; no store account or review |
| N5 | "Desktop/mobile installers available" | Source only; no signed installers; Windows/Linux/mobile builds not executed |
| N6 | "Model-backed evaluation complete" | Blocked: no `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL`; no provider contacted |
| N7 | "Penetration tested" | Not procured/authorized |
| N8 | "Signed commits/branch protection" | Commits unsigned; branch unprotected; plan API 403 |

---

## 6. Pilot exit decision

| Decision | Required evidence | Authority |
|---|---|---|
| Pilot successful | All O1–O15 and S1–S7 evidenced; log complete | Repository owner |
| Pilot unsuccessful | Any O/S criterion failed or unresolved defect | Repository owner |
| Expand to production | All pre-pilot gates + all operational criteria + resolved G3–G9 blockers + owner authorization | Repository owner (separate decision) |

---

## 7. Deliverables and evidence log

| Document | Purpose | Status |
|---|---|---|
| `docs/PILOT_OPERATIONS_LOG.md` | Timestamped record of P0–P10 execution, failures, and remediation | Template prepared; no entries yet |
| `docs/PILOT_SECURITY_REVIEW.md` | Code-level security review of gateway SSRF/private-network controls | Prepared |
| `docs/PRODUCTION_READINESS_ASSESSMENT.md` | Updated with pilot results and re-run verdict | To be updated at pilot exit |

---

## 8. Next action

**Stop for owner approval.** Owner to review criteria G1–G8 and authorize pilot activation before any evaluator is granted access.
