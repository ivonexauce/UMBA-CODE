# UMBA CODE — Controlled Private Pilot Plan

**Plan baseline (Phase 7):** Branch `umba-rebrand`, commit `efdb9bf318` (documentation on top of `212f38fb4b`).  
**Last hosted-verified code baseline:** Commit `212f38fb4b`, hosted verify run `49615764844` (7/7 success).  
**CI status:** Runs `49623614704` (`efdb9bf318`), `49626384350` (`40513835e0`), `49629587132` and `49709789918` (`4e9fbc92bf`) were all rejected by the GitHub account billing/spending-limit block (no runner assigned, no steps executed) — not runner infrastructure and not code failures. Parent commit `212f38fb4b` passed 7/7.  
**Current branch state:** `56ca3cd928` adds dependency remediation and gateway DNS pinning; it is locally verified but **not** hosted-verified. Owner must choose whether the pilot uses the docs-only baseline `4e9fbc92bf` (code identical to `212f38fb4b`) or the new code commit after a successful hosted verify.  
**Status:** Plan prepared. No pilot environment activated. No owner authorization requested yet.  
**Classification:** Internal planning document. Pilot access is private; no public production deployment, no customer data, no signed release publication, no public container publishing, no production DNS changes.

---

## 1. Objective

Qualify UMBA CODE for a controlled, source-based internal/private pilot through operational testing and independent validation of remaining security controls. The pilot verifies that an authorized evaluator can install from source, configure, start, operate and shut down the engine and gateway on macOS ARM64, and that backup/restoration works.

**This plan prepares the pilot; it does not activate it.** Owner authorization is required before any pilot environment is activated or any evaluator is granted access.

---

## 2. Scope

### In scope (pilot)

| Component | Access model | Evidence class |
|---|---|---|
| Engine CLI (`packages/cli`) | Build from source, install on PATH, `opencode serve` on macOS ARM64 | Automated test + manual operator verification |
| Gateway (`services/gateway`) | Run locally on loopback, SQLite, single owner | Automated test + manual operator verification |
| Chrome extension (preview) | Load unpacked from source in Chrome 116+ dedicated profile | Automated test (build/ZIP); manual load-unpacked only |
| DevOps control plane (`packages/devops`) | Local request/approve/apply read path (no production apply) | Automated tests |
| Backup/restore (SQLite `.backup` API) | Local file-based snapshot and restore test | Manual operator verification |

### Out of scope (not part of pilot)

- Public container image publishing or GHCR deployment
- Signed CLI/desktop/mobile artifact publication
- Chrome Web Store submission
- Production DNS/TLS/hosting (`code.*umbaconsulting.com`)
- Multi-replica PostgreSQL gateway deployment
- Model-backed agent evaluations (blocked: no provider credentials)
- Any customer or production data
- Production apply through DevOps control plane

---

## 3. Pilot environment

| Item | Specification |
|---|---|
| Host OS | macOS ARM64 (Apple silicon) |
| Runtime | Bun 1.4.5, Node v26.8.1 |
| Source | Git checkout of `umba-rebrand` at commit `efdb9bf318` (pinned; no moving HEAD mid-pilot) |
| Engine | `packages/cli`, `opencode serve --hostname 127.0.0.1 --port 4096` |
| Gateway | `services/gateway`, `bun run src/cli.ts` on `127.0.0.1:8090`, SQLite data dir |
| Browser | Chrome for Testing 116+ (dedicated profile, unpacked extension) |
| Network | Loopback only (`127.0.0.1`); no external engine destinations |
| Secrets | Locally generated passwords/tokens; never committed; never shared company credentials |

---

## 4. Pilot access and governance

| Control | Requirement |
|---|---|
| Repository access | Private branch `umba-rebrand`; access granted to named evaluators only |
| Commit integrity | Commits are unsigned (no signing key configured); evaluators must verify they are checking out commit `efdb9bf318` exactly |
| No production data | Pilot only on non-sensitive, non-customer repositories |
| Model provider keys | Evaluator-supplied and evaluator-owned; never shared company secrets; provider data-handling policy reviewed before use |
| Auto-update | Disabled in UMBA builds (`OPENCODE_UMBA` guard); upstream `opencode upgrade/uninstall` not used |
| Incident reporting | Via `docs/PILOT_SECURITY_REVIEW.md` and `docs/INCIDENT_RESPONSE.md`; private channel only |
| Timebox | Pilot exit date set at activation; re-run readiness assessment before expansion |

---

## 5. Pilot phases

| Phase | Activity | Owner | Evidence class | Exit criterion |
|---|---|---|---|---|
| P0 | Owner authorizes pilot and grants access | Repository owner | Owner authorization record | Written authorization on file |
| P1 | Evaluator clones repo at `efdb9bf318`, verifies commit SHA | Evaluator | Manual operator verification | `git rev-parse HEAD` = `efdb9bf318cc7239defe731b1932bd6e1407f75f` |
| P2 | Install dependencies, build CLI from source | Evaluator | Manual operator verification | `bun install --frozen-lockfile` exit 0; standalone macOS ARM64 binary produced |
| P3 | Install CLI on PATH, `opencode --version`/`--help` | Evaluator | Manual operator verification | Version reports `local` or embedded version; help exits 0 |
| P4 | Start engine `opencode serve`, authenticate `401/200` | Evaluator | Manual operator verification | Unauthenticated `401`; authenticated `200` |
| P5 | Start gateway on loopback, create owner + workspace | Evaluator | Manual operator verification | Gateway `GET /healthz` returns 200; workspace created |
| P6 | Connect gateway to engine, proxy curated endpoint | Evaluator | Manual operator verification | `GET /api/info` via gateway returns 200 |
| P7 | Install Chrome extension unpacked, pair with bridge | Evaluator | Manual operator verification | Extension loads; pairing token generated |
| P8 | SQLite backup and restore test | Evaluator | Manual operator verification | Snapshot created; `PRAGMA integrity_check` = ok; restore succeeds |
| P9 | Shutdown engine and gateway cleanly | Evaluator | Manual operator verification | Processes exit 0; no data corruption |
| P10 | Record results in `PILOT_OPERATIONS_LOG.md` | Evaluator | Manual operator verification | Log complete with timestamps and hashes |

---

## 6. Success / acceptance criteria

See `docs/PILOT_ACCEPTANCE_CRITERIA.md`.

---

## 7. Risks and unresolved items (not blockers for pilot preparation)

| # | Risk | Mitigation |
|---|---|---|
| R1 | Commits unsigned; no commit provenance | Evaluators pin exact commit SHA; document unsigned status |
| R2 | 35 dependency HIGH + 118 container HIGH findings open | Documented in `SECURITY_VULNERABILITY_REGISTER.md`; none suppressed; pilot does not expose engine to public network |
| R3 | No MFA/SSO/password reset in gateway | Pilot limited to single trusted owner; SSO/MFA required before production |
| R4 | In-memory rate limiter (single process) | Pilot single-replica; shared limiter required for multi-replica production |
| R5 | No independent penetration test | Not required for source-based pilot; required before public launch (`SECURITY_VERIFICATION_PLAN.md` §7) |
| R6 | Auto-update disabled means no patch path during pilot | Acceptable for timeboxed pilot; re-evaluate before expansion |

---

## 8. Incident and reporting

- Security incidents: `docs/INCIDENT_RESPONSE.md` (private channel; no secrets in reports)
- Pilot defects: recorded in `PILOT_OPERATIONS_LOG.md`
- Pilot exit decision: repository owner, after reviewing log and re-running readiness assessment

---

## 9. Deliverables

| Document | Status |
|---|---|
| `docs/PRIVATE_PILOT_PLAN.md` | This document (prepared) |
| `docs/PILOT_ACCEPTANCE_CRITERIA.md` | Prepared |
| `docs/PILOT_OPERATIONS_LOG.md` | Template prepared (no entries — pilot not activated) |
| `docs/PILOT_SECURITY_REVIEW.md` | Prepared (code-level review only; no independent review) |

---

## 10. Next action

**Stop for owner approval.** Owner to review this plan and authorize (or reject) pilot activation before any evaluator is granted access or any environment is provisioned.
