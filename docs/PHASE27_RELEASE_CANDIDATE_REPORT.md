# Phase 27 — Release Candidate Report

**Date:** 17 December 2026
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)
**Branch:** `umba-rebrand`
**Remote:** `umba` = `https://github.com/ivonexauce/UMBA-CODE.git`; `origin` untouched
**HEAD commit:** `42742be4956f8027d669c1ca63f118502bb2009a`
**Working tree:** clean
**Remote synchronization:** verified — `git ls-remote umba refs/heads/umba-rebrand` == local HEAD
**Production verdict:** **NO-GO** (carried forward from Phase 26; Phase 27 gates not yet satisfied)

---

## 1. Release candidate baseline

| Field | Value |
| --- | --- |
| Release candidate commit | `42742be4956f8027d669c1ca63f118502bb2009a` (`docs: add phase 26 end-of-phase report`) |
| Phase 26 implementation commit | `0524cc833d` (`feat(gateway): phase 26 enterprise control plane`) |
| Phase 26 documentation commit | `42742be4956f8027d669c1ca63f118502bb2009a` |
| Phase 25 commit | `3815a9fe379411d758b4030e5b4ebd746721da8f` |
| Phase 24 commit | `00093f11b113d8c4c23d2a9d5c0aa014f762069d` |
| Branch | `umba-rebrand` (default branch) |
| Remote `umba` | `https://github.com/ivonexauce/UMBA-CODE.git` (push + fetch) |
| Remote `origin` | `https://github.com/anomalyco/opencode.git` (untouched) |
| Tag | none created yet |

---

## 2. Dependency versions

| Component | Version | Source |
| --- | --- | --- |
| Bun | 1.4.5 | `bun --version` |
| TypeScript (catalog) | `npm:@typescript/typescript6@6.0.2` | root `package.json` |
| `@types/bun` | catalog (`1.4.3` in root) | root `package.json` |
| `@umba/gateway` | 0.1.0 | `services/gateway/package.json` |
| Gateway image base | `oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18` | `deploy/docker/gateway.Dockerfile` |
| Engine image tag | `ghcr.io/umba-consulting-engineers/umba-code:2.5.1-umba.0` | `deploy/kubernetes/base/deployment.yaml` |
| Gateway image tag | `ghcr.io/umba-consulting-engineers/umba-gateway:0.1.0` | `deploy/kubernetes/base/gateway-deployment.yaml` |
| PostgreSQL image | `postgres:17.6` | `deploy/kubernetes/base/postgres-statefulset.yaml` |
| Caddy (TLS proxy) | `caddy:2.10-alpine` | `deploy/compose/compose.yaml` |

No dependency manifest or lockfile changes were introduced in Phase 26.

---

## 3. Test baseline (actual measured evidence)

| Check | Result |
| --- | --- |
| Gateway test suite (`bun test`, 11 files) | **72 pass / 1 skip / 0 fail**, 282 expect() calls |
| Gateway typecheck (`bun check --no-script`) | **35 files, no type errors** |
| Root typecheck (`bun run typecheck` via turbo) | **40/40 tasks pass** |
| Root lint (`bun run lint`) | **exit 0** (only pre-existing `anti-slop` warnings in `packages/ui`) |
| Pre-push turbo typecheck | **40/40 tasks pass** |
| Secret scan (`rg` on `services/gateway/src` + `test`) | **no matches** |
| `git diff --check` | clean |
| Phase 25 workflow suite | **22 pass / 0 fail**, 501 expect() calls (unchanged) |
| Phase 24/23 regression (6 files) | **81 pass / 0 fail**, 243 expects (unchanged) |
| Full core suite | **9,069 pass / 37 skip / 19 fail** (carried from Phase 25) |
| Full-suite failures | 1 pre-existing `V1Migration` concurrency test; 18 load-induced 5s timeouts (8 Snapshot, 9 Vcs, 1 Instance vanilla) — all pass in isolation except `V1Migration` |

The full-core-suite failures are pre-existing and unrelated to Phase 26 changes. They are carried forward as outstanding defects.

---

## 4. Migration status

Gateway (`services/gateway/src/db/types.ts`):

- All migrations are `CREATE TABLE IF NOT EXISTS` and run idempotently on every boot via `migrate()`.
- Phase 26 additive tables: `tenants`, `tenant_members`, `tenant_workspaces`, `sso_providers`, `user_identities`, `oidc_login_states`, `model_providers`, `workspace_model_routes`, `workspace_ides`, `ide_tickets`, `ide_sessions`, `usage_events`, `billing_accounts`, `billing_checkouts`, `billing_events`.
- `bun run script/migration.ts --check` was clean at Phase 25; no schema changes introduced since.

Core (`packages/core`):

- Phase 25 migration `20261217121613_add_workflow` created `workflow_project`, `workflow_run`, `workflow_item`, `workflow_test`.
- Schema files regenerated at Phase 25; `--check` clean.
- No destructive migrations in any phase.

No migration has been run against PostgreSQL in this environment (no local PostgreSQL available). PostgreSQL migration behavior is unexercised.

---

## 5. Outstanding defects (carried forward)

### 5.1 Pre-existing test failures (not introduced by Phase 26)

| Test | Failure | Status |
| --- | --- | --- |
| `V1Migration database workflow > serializes concurrent callers and migrates each session once` | Concurrency migration serialization | Pre-existing; present in Phase 23/24/25 baselines; persists in isolation |
| Full-suite 5s load timeouts: `Snapshot` (8), `Vcs` (9), `Instance vanilla` (1) | Load-induced timing only; all pass in isolation | Pre-existing; flake, not regression |

### 5.2 Unverified components (Phase 26 known limitations)

| Component | Limitation |
| --- | --- |
| PostgreSQL integration | Conditional test skip; no local PostgreSQL; `UMBA_TEST_POSTGRES_URL` not set |
| Docker / Compose / Kubernetes | Not available in this environment; manifests exist but are unexercised |
| GHCR image state | Unverifiable (HTTP 403); no published gateway image |
| OIDC end-to-end | Unit-style with in-memory JWKS/issuer fakes; no real IdP (Google/Azure/Okta) |
| IDE gateway | Config schema defined (`ideProxy`); no routes, tickets, or tests |
| Web console | Read-only static preview; no auth/tenant/admin surfaces |
| Production deploy | Not performed; not authorized |

### 5.3 Deferred features (explicitly out of Phase 26 scope)

- IDE gateway integration (code-server / Remix upstream proxy, short-lived tickets, WebSocket proxying)
- Functional web console workspace UX (dashboard, projects, AI workforce, governance)
- Provider model inference calls through the gateway
- New deployment service manifests (Postgres, Redis, object storage, backup CronJobs for gateway)
- Product website and legal documentation
- Live billing (sandbox-only; live refused by config validation)

---

## 6. Security findings (carried forward from Phase 24/25)

| Finding | Count | Severity | Status |
| --- | --- | --- | --- |
| Dependency HIGH (`tar`) | 21 | HIGH | Open; pre-existing |
| Dependency HIGH (`zod`) | 1 | HIGH | Open; pre-existing |
| Container HIGH (engine) | 39 | HIGH | Open; pre-existing |
| Container HIGH (gateway) | 33 | HIGH | Open; pre-existing |
| G6–G8 gates | — | — | Unsigned |
| D1–D5 gates | — | — | Unsigned |
| Historical credential revocation | — | — | Unverified; no revocation evidence |
| GHCR package state | — | — | Blocked (403) |

---

## 7. Owner-only governance actions (pending, from Phase 22/24)

| Action | Status |
| --- | --- |
| Secret scanning / push protection validity verification | Pending |
| Dependabot enablement | Pending |
| Bootstrap ruleset / branch protection | Pending |
| Environment protection, reviewer configuration, admin bypass removal | Pending |
| Private vulnerability reporting | Pending |
| Tag protection / Actions policy / code scanning | Pending |
| Second maintainer | Pending |

None of these were changed, bypassed, or performed by engineering. All require explicit owner authorization.

---

## 8. Deferred capabilities inventory

### Implemented (Phase 23–26)

- Workforce Governance Engine: delegation, QC, agent roles, audit, durable transactional state (Phase 23/24)
- E2E workflow: Project → Run → Item → Test → Review → Human approval → progress (Phase 25)
- Internal simulated pilot (synthetic identities, labeled, no real-user claims) (Phase 25)
- Gateway identity: scrypt password hashes, HttpOnly session cookies + CSRF, bearer tokens (pre-existing)
- Gateway workspaces: engine URL registry with AES-256-GCM encrypted credentials, curated engine proxy allowlist, audit (pre-existing)
- Gateway RBAC: global roles owner/admin/member/viewer; workspace roles admin/member/viewer (pre-existing)
- Multi-tenancy: tenants, plans, quotas, tenant members, workspace→tenant binding (Phase 26)
- OIDC SSO: discovery, ID token verification (RS/ES), account linking, auto-provision, session revocation (Phase 26)
- Model registry: provider-independent providers, encrypted API keys, workspace model routing (Phase 26)
- Usage accounting: monthly engine_request/model_tokens counters, quota enforcement at 429 (Phase 26)
- Sandbox billing: simulated checkouts, no external payment provider (Phase 26)
- Prometheus metrics at `/metrics` (Phase 26)
- SQLite backup/restore with integrity check (Phase 26)

### Deferred to Phase 27

- IDE gateway: code-server / Remix upstream proxy, short-lived workspace tickets, ticket revocation, WebSocket proxying
- Functional web console: dashboard, projects, workspaces, AI workforce, governance, organization administration
- Provider model inference routing through gateway
- PostgreSQL backup/restore qualification (SQLite VACUUM INTO is implemented; PostgreSQL is not)
- Docker/Compose/Kubernetes service manifests for new gateway services
- Product website, onboarding, commercial model, legal documentation
- External/real-user pilot (requires explicit owner authorization)
- Live billing

---

## 9. Release blockers

| Blocker | Owner | Required for |
| --- | --- | --- |
| Phase 27 comprehensive test matrix | Engineering | GO / CONDITIONAL GO |
| Phase 27 security audit | Engineering + security review | GO / CONDITIONAL GO |
| Phase 27 infrastructure qualification (Docker, Postgres, Redis, object storage, TLS, backup/restore, observability) | Engineering | GO / CONDITIONAL GO |
| Phase 27 operational readiness | Engineering | GO / CONDITIONAL GO |
| Owner action register verification (secret scanning, push protection, Dependabot, rulesets, environment protection, credential revocation, G6–G8/D1–D5) | Owner | GO / CONDITIONAL GO |
| Pilot validation (controlled internal or authorized external) | Engineering + owner | GO |
| Product/legal documentation readiness | Engineering + legal review | GO |
| Release tag creation (only after owner approval) | Owner | GO |

---

## 10. Stage 1 conclusion

The release candidate baseline is established at commit `42742be495` on `umba-rebrand`, pushed to `umba`, with a clean working tree and remote synchronized. All Phase 23–26 implementation is committed and verified at source level. Production verdict remains **NO-GO**.

Stage 1 is complete. Proceeding to Stage 2 — Complete the Engineering Product (IDE gateway integration, functional web console, unified product experience).
