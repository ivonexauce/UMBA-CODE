# Phase 24 — Security Qualification Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Baseline commit:** `b8d7ae03d5ea3ad5f5d3f42d43b629393a7343f8` (Phase 23 final) + Phase 24 implementation
**Production-readiness verdict:** **NO-GO** for public launch; source-level security controls qualified for controlled internal engineering use only
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective

Evaluate whether the qualified workforce controls preserve UMBA CODE security
invariants: deny-by-default, least privilege, no self-approval, independent
review, fail-closed authorization, tamper-evident durable audit, no secret
exposure, and no weakening of prior gates.

## 2. Control assessment

| Threat | Control | Evidence |
| --- | --- | --- |
| Unauthorized tool execution | Role capability check at `Tool.executeTool`; unmapped tools denied | 8 runtime tool-boundary tests; `agent-role.test.ts` 16/16 |
| Read-only role writing/executing | Separate `filesystem:read` / `filesystem:write`, `terminal:execute` | Reviewer write denied (direct/nested/Code Mode/durable); operator write/shell denied |
| Privilege escalation by agent | Role bindings immutable from agent config; no self-elevation path | `agent-role.test.ts`; unchanged bindings |
| Self-approval / self-review | Approver role must be reviewer/architect/security and not delegatee; QC reviewer/accept actor must not be submitter | Delegation approval tests; QC self-review/self-accept tests |
| Unauthorized approval/deployment | Role and identity checks; QC passed verification mandatory | Approval/QC/deploy/rework tests |
| Race/duplicate execution | CAS state transitions in transactions; terminal state protection; conflict denial audit | Concurrent complete/review/accept tests; duplicate/terminal retry tests |
| State/audit divergence | Task/verification update and allow audit row inserted in one DB transaction | Restart and DB-failure atomicity tests |
| Denials invisible | Explicit durable deny audit with actor, resolved role, reason, metadata | Denial assertions in tool, delegation, and QC tests |
| Evidence-free acceptance | Empty/blank evidence rejected; accept requires `passed`; non-pending review rejected | Evidence, review-status, and acceptance tests |
| Secret exposure in changes | No credentials added; pattern scan of changed files and `git diff --check` clean | See §3 |
| Dependency risk introduction | No dependency manifest/lockfile changes | `git diff --stat`: only source/test/docs files |

## 3. Hygiene checks

| Check | Result |
| --- | --- |
| Secret-shaped pattern scan of changed source/test files (`sk-*`, `ghp_*`, `github_pat_*`, `AKIA*`, private-key blocks, password assignments) | no matches |
| `git diff --check` (whitespace/conflict markers) | clean |
| New dependencies / lockfile changes | none |
| Production deploy, billing/payment activation, DNS changes | none performed |
| Branch/remote integrity | `umba-rebrand` → `umba` only; `origin` untouched |

## 4. Residual risks and open findings (visible, not waived)

1. **Legacy compatibility bypass:** agents without a declared role skip
   capability enforcement and role checks are skipped when `Agent.Service` is
   absent. Production workforce agents declare roles; legacy agents remain
   intentionally compatible.
2. **Optional audit in core graphs:** if `Audit.Service` is absent from a graph,
   transitions still work without durable audit rows. The production server
   graph registers `Audit.node`.
3. **SQLite contention:** lock timeout fails fast and rolls back; no retry
   scheduler; single-writer scaling limit.
4. **Cross-aggregate operations:** QC acceptance and delegation approval are
   not one transaction.
5. **Pre-existing dependency findings:** 22 HIGH dependency findings (21 `tar`,
   1 `zod`) and 72 container HIGH findings (39 engine, 33 gateway) from Phase
   22 remain open; no dependency remediation was attempted in Phase 24.
6. **Unsigned governance gates:** G6–G8 and D1–D5 remain unsigned.
7. **Owner-only GitHub actions:** secret scanning/push protection validity,
   Dependabot, bootstrap ruleset, environment protection/reviewers and admin
   bypass removal, private vulnerability reporting, tag protection, Actions
   policy, code scanning, and second maintainer remain pending owner action.
8. **Credential revocation evidence:** historical credential-shaped values
   remain unrevoked/unverified; no revocation evidence is claimed.
9. **GHCR package state** remains unverifiable from this environment (403).

## 5. Verdict

Phase 24 code-level security controls pass qualification for controlled
internal engineering use. Production remains **NO-GO** until owner-only GitHub
controls, dependency/container findings, signed gates, credential revocation
evidence, and Phase 27 release qualification are complete.
