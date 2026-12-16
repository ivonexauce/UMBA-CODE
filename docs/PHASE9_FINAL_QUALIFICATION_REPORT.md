# UMBA CODE — Phase 9: Final Pilot Qualification & Owner Authorization Readiness

**Report date:** 16 December 2026  
**Branch:** `umba-rebrand`  
**HEAD at Phase 9:** `40513835e0dd53cbbd8f5c70c219500da1e40522`  
**Branch HEAD after Phase 13:** `56ca3cd928` (code-changing; not hosted-verified)  
**Last verified code baseline:** `212f38fb4bec4eefc0ff83badd7add3951e12799`  
**Last successful hosted CI:** Run `49615764844` on `212f38fb4b` — 7/7 success  
**Classification:** Internal engineering qualification report. Pilot **not activated**. No owner authorization obtained.

> **Correction (16 December 2026, Phase 13):** every hosted failure previously attributed here to “GitHub Actions runner provisioning/infrastructure” was in fact a **GitHub account billing/spending-limit block**. The job annotation is: “The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings.” No runner was assigned and no step executed. This report retains its historical numbered findings; statements about the cause are superseded by this note and by `docs/PHASE13_SECURITY_VALIDATION_REPORT.md`.

---

## 1. Repository Integrity

| Check | Result | Evidence |
|---|---|---|
| Branch | `umba-rebrand` | `git branch --show-current` |
| HEAD | `40513835e0dd53cbbd8f5c70c219500da1e40522` | `git rev-parse HEAD` |
| Working tree | Clean | `git status --short` returns empty |
| Remote `origin` | `https://github.com/anomalyco/opencode.git` (untouched) | `git remote -v` |
| Remote `umba` | `https://github.com/ivonexauce/UMBA-CODE.git` | `git remote -v` |
| Upstream pushed | No | `origin` has no new commits from this branch |
| MIT licensing | Preserved | `LICENSE` file intact; upstream attribution retained |
| Unrelated changes | None | Working tree clean; all changes are documentation |

Both `efdb9bf318` and `40513835e0` (Phase 9 HEAD) are **documentation-only commits** containing zero application-code changes relative to `212f38fb4b`. The tree diff `212f38fb4b` → `40513835e0` contains only 7 documentation files (1,120 insertions). `4e9fbc92bf` is a further documentation-only descendant (Phase 9 qualification report).

**After Phase 9 the branch advanced with two code-changing commits:** `cc93e52dc9` (dependency remediation, 9 files) and `56ca3cd928` (gateway DNS pinning, 3 files). Neither has hosted CI verification; they are not members of the docs-only pilot baseline and must not be represented as verified. The last application-code commit verified by hosted CI remains `a7c98611ce` via `212f38fb4b`.

---

## 2. Pilot Commit Recommendation

### Commit comparison

| Commit | Full SHA | Parent | Type | Code changes? | Hosted CI |
|---|---|---|---|---|---|
| `a7c98611ce` | `a7c98611ce164b42d101c7c4b6b9f8c2f4cc53cf` | `075b32d51b` | Security fix (code) | Yes — gateway SSRF + dependency updates | Not directly (run on parent) |
| `212f38fb4b` | `212f38fb4bec4eefc0ff83badd7add3951e12799` | `a7c98611ce` | Docs (Phase 6 evidence) | No | **7/7 success** (run `49615764844`) |
| `efdb9bf318` | `efdb9bf318cc7239defe731b1932bd6e1407f75f` | `212f38fb4b` | Docs (Phase 7 plan) | No | Failed (run `49623614704` — billing block) |
| `40513835e0` | `40513835e0dd53cbbd8f5c70c219500da1e40522` | `efdb9bf318` | Docs (Phase 8 report) | No | Failed (run `49626384350` — billing block) |
| `4e9fbc92bf` | `4e9fbc92bfdbfcb8ab2be72b6dd9c0f57603a6e8` | `40513835e0` | Docs (Phase 9 report) | No | Failed (run `49629587132`; dispatch `49709789918` — billing block) |
| `cc93e52dc9` | `cc93e52dc9ed496578c75f8a924a46a1a9c1d7ae` | `4e9fbc92bf` | Dependency remediation (code) | **Yes** | Not verified; billing block |
| `56ca3cd928` | `56ca3cd928646f86b8808180fefcca42ceb83bda` | `cc93e52dc9` | Gateway DNS pinning (code) | **Yes** | Not verified; local checks only |

### Recommendation (Phase 9 recommendation, superseded for selection)

**Phase 9 recommended pilot commit: `40513835e0dd53cbbd8f5c70c219500da1e40522`**, with `4e9fbc92bfdbfcb8ab2be72b6dd9c0f57603a6e8` as an equivalent documentation-only descendant.

**Rationale at Phase 9:**
- The commit contains the complete Phase 7/8 pilot documentation.
- It contains **zero application-code changes** from `212f38fb4b` — the code is byte-identical to the last hosted-verified code baseline.
- A docs-only descendant may be proposed as the approved pilot baseline without changing executable behaviour.

**Important caveat:** The last hosted CI success was on `212f38fb4b` (run `49615764844`, 7/7). No later commit has hosted verification because all subsequent runs were rejected by the GitHub billing/spending-limit block (see §3). Hosted verification is **not** claimed for any later commit.

**Owner decision now required (Phase 13 update):** the branch advanced to `56ca3cd928`, which changes dependency resolutions and the gateway proxy. The owner must choose either (a) the docs-only pilot baseline `4e9fbc92bf` with code identical to `212f38fb4b`, or (b) the code HEAD `56ca3cd928`, which must first pass a successful hosted `UMBA verify` run. This choice is recorded in `docs/FINAL_PRODUCTION_READINESS_ASSESSMENT.md`; no default is asserted by engineering.

---

## 3. Hosted CI Status

### Run evidence

| Run ID | Commit | Event | Conclusion | Duration | Jobs | Notes |
|---|---|---|---|---|---|---|
| `49615764844` | `212f38fb4b` | push | **success** | ~5.5 min | 7/7 success | Last verified code baseline |
| `49623614704` | `efdb9bf318` | push | **failure** | ~3 s | 7/7 failure | Billing/spending-limit block (docs-only commit) |
| `49626384350` | `40513835e0` | push | **failure** | ~3 s | 7/7 failure | Billing/spending-limit block (docs-only commit) |
| `49629587132` | `4e9fbc92bf` | push | **failure** | ~3 s | 7/7 failure | Billing/spending-limit block |
| `49709789918` | `4e9fbc92bf` | workflow_dispatch | **failure** | ~3 s | 7/7 failure | Billing/spending-limit block |
| `49661694817` | scheduled triage | schedule | **failure** | ~3 s | 7/7 failure | Same billing annotation |

### Failure analysis (corrected)

Every failed run exhibits the identical signature:
- All 7 jobs are rejected within ~3 seconds with `runner_name` empty and **zero steps**
- The exact job annotation is: “The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings.”
- The commits include documentation-only changes; no application step ever ran
- The parent commit `212f38fb4b` passed 7/7 on run `49615764844`

**Conclusion:** This is a GitHub **account billing/spending-limit block**, not a runner outage and not a code regression. No code change is required or warranted; retrying in a loop does not help.

### Required action

**Owner must resolve the failed payment or increase the spending limit under GitHub Settings → Billing & plans for the account owning `ivonexauce/UMBA-CODE`.** After that, re-trigger `UMBA verify` on the owner-selected pilot commit (or approved descendant). Hosted verification is **not** reported as passed until a successful run is observed.

---

## 4. Security Assessment

### Scope

Focused technical assessment of the gateway security implementation in `services/gateway/src/`:
- `workspace-url.ts` — URL validation, address classification, DNS rebinding mitigation
- `proxy.ts` — Outbound proxy, fetch execution, redirect handling
- `engine-routes.ts` — Curated engine API allowlist, path normalization
- `server.ts` — Config wiring, proxy invocation, defense-in-depth checks

### 4.1 IPv4/IPv6 Address Classification

| Classifier | IPv4 ranges | IPv6 ranges | File:line | Test coverage |
|---|---|---|---|---|
| `isPrivateAddress` | 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 | fc00::/7 (fc, fd prefixes) | `workspace-url.ts:21-33` | `workspace-url.test.ts` |
| `isLinkLocalAddress` | 169.254.0.0/16 | fe80::/10 (fe8-feb) | `workspace-url.ts:35-46` | `workspace-url.test.ts` |
| `isLoopbackAddress` | 127.0.0.0/8 | ::1, ::ffff:127.0.0.1 | `workspace-url.ts:70-79` | `workspace-url.test.ts` |
| `isUnsafeAddress` | 0.x.x.x, 169.254.x.x, 100.64-127.x.x, >=224.x.x.x | ::, link-local, multicast (ff), ::ffff:169.254.x | `workspace-url.ts:48-68` | `workspace-url.test.ts` |

All classifiers are correctly implemented per RFC standards:
- RFC1918 private IPv4 ranges: correct
- IPv6 ULA (fc00::/7): correct (`fc`/`fd` prefix check)
- IPv6 link-local (fe80::/10): correct (`fe8`-`feb` prefix check)
- Loopback IPv4/IPv6: correct
- Multicast, unspecified, CGNAT: correctly classified as unsafe

### 4.2 URL Normalization and Traversal Protection (`normalizeEngineSegments`)

| Check | Implementation | Result |
|---|---|---|
| Empty segments filtered | `raw.split("/").filter(part => part !== "")` | ✅ |
| URL-decode each segment | `decodeURIComponent(part)` with try/catch | ✅ |
| Reject decoded empty / `.` / `..` | Explicit check | ✅ |
| Reject segments containing `/` or `\` | `decoded.includes("/") \|\| decoded.includes("\\")` | ✅ |
| Reject segments > 200 chars | `decoded.length > 200` | ✅ |
| Path traversal rejection | `..` segments produce `undefined` → 404 | ✅ |

### 4.3 SSRF Protections (`validateEngineUrl` + `assertEngineDestination`)

| Control | Implementation | Status |
|---|---|---|
| Scheme must be http/https | `url.protocol` check | ✅ |
| Credentials rejected | `url.username` or `url.password` → 400 | ✅ |
| Query/fragment rejected | `url.search` or `url.hash` → 400 | ✅ |
| Host required | Empty host → 400 | ✅ |
| Metadata host rejection | `METADATA_HOSTS` set (169.254.169.254, metadata.google.internal, etc.) | ✅ |
| Link-local rejection | `isLinkLocalAddress()` | ✅ |
| Loopback rejection (configurable) | `isLoopbackAddress()` gated by `allowLoopback` | ✅ |
| Private IPv4 rejection (configurable) | `isPrivateAddress()` gated by `allowPrivateRanges` | ✅ |
| IPv6 ULA rejection (configurable) | `isPrivateAddress()` checks `fc`/`fd` prefix | ✅ |
| Unsafe address rejection | `isUnsafeAddress()` (multicast, 0.x, CGNAT) | ✅ |
| Remote HTTP rejection | HTTP requires loopback/private or `allowHttp` | ✅ |
| Path traversal in URL | `path.includes("..")` → 400 | ✅ |

### 4.4 DNS Rebinding Resistance — TOCTOU Analysis

**Critical finding:** DNS re-resolution alone does **not** establish that the actual outbound connection uses the validated IP. Bun's `fetch()` when given a URL string containing a hostname will independently resolve the hostname via the OS DNS resolver at connection time.

**TOCTOU chain:**
1. `assertEngineDestination(hostname)` → resolves DNS → set A (validated)
2. `proxyEngine` re-resolves immediately before fetch → set B (validated against A)
3. `fetch(target)` where `target` contains `hostname` → Bun's HTTP client resolves hostname → set C (NOT validated against A)

If an attacker controls DNS and can change the answer between step 2 and step 3, the actual connection could use IP C which is not in validated set A.

**Pilot impact:** **None.** The pilot uses `http://127.0.0.1:4096` — a **literal IPv4 address**. When the URL contains a literal IP, Bun's `fetch` connects directly to that IP without DNS resolution. **There is no TOCTOU gap for the pilot use case.**

**Remote engine URL impact:** Theoretical TOCTOU gap exists for hostname-based engine URLs. However:
- Remote engines require HTTPS (`allowHttp` defaults to `false`; remote non-loopback/non-private must use HTTPS)
- The DNS re-resolution narrows the window to milliseconds
- The pilot does not use remote engines

**Decision:** No code change manufactured. The current re-resolution mitigation is a standard, industry-reasonable approach. Implementing DNS pinning (resolving to IP and fetching the IP directly) would break HTTPS certificate validation (cert is for hostname, not IP) and could break `localhost` resolution (::1 and 127.0.0.1). For the pilot (loopback literal IP), there is no gap. Documented as a production hardening item.

### 4.5 Redirect Refusal

| Control | Implementation | Test |
|---|---|---|
| `redirect: "manual"` in fetch options | Prevents automatic redirect following | ✅ |
| 3xx response → 502 `workspace_error` | `upstream.status >= 300 && < 400` → throw | ✅ (`proxy.test.ts`) |

### 4.6 Request/Response Size Limits

| Limit | Value | Location |
|---|---|---|
| JSON response body | 8 MB | `proxy.ts` `MAX_JSON_BYTES`, `readLimited()` |
| Error response body | 32 KB | `proxy.ts` `MAX_ERROR_BYTES` |

### 4.7 Credentials / Query / Fragment Rejection

| Check | Implementation | Test |
|---|---|---|
| `user:pass@host` rejected | `url.username` / `url.password` → 400 | ✅ (`proxy.test.ts`) |
| `?query` rejected | `url.search` → 400 | ✅ (`proxy.test.ts`) |
| `#fragment` rejected | `url.hash` → 400 | ✅ (`proxy.test.ts`) |

### 4.8 Engine Endpoint Allowlist (`ENGINE_ROUTES`)

Curated allowlist of ~30 engine API paths (info, event, session, agent, permission/request). Anything absent is unreachable through the gateway. Path traversal segments produce `undefined` from `normalizeEngineSegments` → 404 `endpoint_not_allowed`. No request reaches the engine for non-curated paths.

### 4.9 Defense-in-Depth (`server.ts`)

| Check | Location | Purpose |
|---|---|---|
| `isLoopbackAddress(engineHostname)` | `server.ts:590` | Blocks loopback when `allowLoopbackEngines=false` |
| `isPrivateAddress(engineHostname)` | `server.ts:593` | Blocks private ranges when `allowPrivateRanges=false` |
| Both checked before `proxyEngine` call | `server.ts:589-595` | Second layer of defense |

### 4.10 Security Test Results

| Test file | Tests | Pass | Skip | Fail |
|---|---|---|---|---|
| `workspace-url.test.ts` | 21 | 21 | 0 | 0 |
| `proxy.test.ts` | 9 | 9 | 0 | 0 |
| Full gateway suite | 51 | 50 | 1 | 0 |

All security tests pass. The 1 skip is the conditional PostgreSQL integration test (no DB URL in local environment).

---

## 5. Outstanding HIGH Findings

Source: `docs/SECURITY_VULNERABILITY_REGISTER.md` (updated Phase 6). Scan data from hosted `UMBA verify` run `49614045170` (commit `a7c98611ce`).

### Summary

| Source | CRITICAL | HIGH | Moderate | Low | Total |
|---|---|---|---|---|---|
| Dependency audit (`bun audit`) | 0 | 35 | 30 | 5 | 70 |
| Container engine image | 0 | 62 | — | — | 62 |
| Container gateway image | 0 | 56 | — | — | 56 |
| Filesystem scan | 0 | 0 | — | — | 0 |
| Secret scan (Gitleaks) | 0 | — | — | — | 0 |

**0 CRITICAL in all scans.** All CRITICAL gates pass.  
**35 dependency HIGH + 118 container HIGH open, none suppressed.** Dependency HIGH reduced from 41 → 35 via Phase 6 updates.

### 5.1 Dependency HIGH Findings (35) — 6 packages affected

| # | Package | Version(s) | Type | Pilot exposure | Exploitability | Patched version | Upgrade compatibility | Disposition |
|---|---|---|---|---|---|---|---|---|
| 1 | `tar` (node-tar) | 7.5.24 | Transitive (locked by parent `^7.x`) | Low — build/release tooling only; not at runtime | Low — pilot does not extract untrusted archives | `7.x` (fixed upstream) | Locked by parent semver | Partially remediated (7.5.22→7.5.24, 1 CVE fixed). Remaining 21 locked by semver. Owner risk acceptance. |
| 2 | `undici` | 6.29.2 / 7.x / 8.x | Transitive (multiple subtrees) | Low — no outbound model fetching in pilot | Low — HTTP client, only reachable when proxying to remote engines | `6.x`+`7.x`+`8.x` (fixed upstream) | Locked by parent semver (miniflare, wrangler, node-gyp) | Partially remediated (node-gyp subtree 6.29.1→6.29.2). Remaining locked by semver. Owner risk acceptance. |
| 3 | `sharp` | 0.34.5 / 0.35.4 | Transitive (build toolchain) | None — not in server/gateway runtime | Low — image processing library, not used in pilot | `0.35.x`+ | Locked by parent semver | Not remediated. Owner risk acceptance. |
| 4 | `happy-dom` | 20.11.1 | Transitive (test toolchain) | None — not in server image runtime | Low — DOM parsing test library | `21.x`+ | Locked by parent semver | Not remediated. Owner risk acceptance. |
| 5 | `ws` | 8.23.2 | Transitive | Low — dev server WebSocket, loopback only | Low — DoS via pong responses, local only | `8.x`+ | Locked by parent semver | Partially remediated (8.21.0→8.23.2). Remaining 1 HIGH may affect 8.23.2 or another subtree. Owner risk acceptance. |
| 6 | `zod` | — | Transitive | None — schema validation library | Low — memory exhaustion on oversized collections | `3.x`+`4.x` | Locked by parent semver | Not remediated. Owner risk acceptance. |

**fast-uri:** Eliminated — upgraded 3.1.5 → 3.1.9 (5 HIGH fixed in Phase 6).

### 5.2 Container HIGH Findings (118) — Base Image OS Packages

All container HIGH findings are in **base image OS packages**, not application code:

| Image | Base image | Digest | HIGH count | Affected packages | Pilot relevance |
|---|---|---|---|---|---|
| Engine | `debian:bookworm-slim` | `sha256:e67eead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` | 62 | util-linux (15), glibc (2), PAM (4), compression (2) | None — base-image OS packages not reachable via application |
| Gateway | `oven/bun:1.4.5` | `sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18` | 56 | tar (22), undici (11), fast-uri (5), openssl/libssl (6), sharp (4), libc/glibc (3), compression (2), happy-dom (2), ws (2) | None — base image packages not directly exploitable via gateway API |

**Container remediation:** Rebase to patched base image digests when Debian/Bun publish fixes. No application code changes available for OS package CVEs.

### 5.3 Classification Summary

| Classification | Count | Examples | Pilot impact |
|---|---|---|---|
| Applicable to source-based pilot | 0 | — | No HIGH finding is directly exploitable in the pilot configuration (loopback, single owner, no external engine destinations, no untrusted archive extraction) |
| Applicable only to unused container images | 118 | OS packages in engine/gateway base images | None — images not published or deployed |
| Applicable to future production deployment | 35 dependency + 118 container | All | Required before public launch (G9 gate) |

**No finding is suppressed.** No risk has been accepted on the owner's behalf. All HIGH findings documented in `SECURITY_VULNERABILITY_REGISTER.md` with recommended dispositions.

---

## 6. Operational Readiness

### Tests actually executed (evidence available)

| Test | Result | Evidence |
|---|---|---|
| `bun run check` | **Pass** | 40/40 tasks, exit 0 |
| `services/gateway` tests | **Pass** | 50 pass / 1 skip / 0 fail at Phase 9; 53 pass / 1 skip / 0 fail (206 expects) after Phase 13 |
| `bun run licenses:check` | **Pass** | 1,181 packages verified, 211 without bundled licence text |
| `script/release` tests | **Pass** | 16 pass / 0 fail, 59 expects |
| Hosted `UMBA verify` | **Pass (parent commit)** | Run `49615764844` on `212f38fb4b`, 7/7 |

### Operational procedures (prepared, NOT executed)

| Procedure | Document | Status | Executed? |
|---|---|---|---|
| macOS ARM64 source installation | `PILOT_OPERATIONS_LOG.md` P2–P3 | Template | No |
| CLI installation on PATH | `PILOT_OPERATIONS_LOG.md` P3 | Template | No |
| CLI version/help | `PILOT_OPERATIONS_LOG.md` P3 | Template | No |
| Engine startup & auth (401/200) | `PILOT_OPERATIONS_LOG.md` P4 | Template | No |
| Engine uninstall/PATH cleanup | `PILOT_OPERATIONS_LOG.md` P3/P9 | Template | No |
| Gateway startup (loopback, SQLite) | `PILOT_OPERATIONS_LOG.md` P5 | Template | No |
| Gateway workspace creation | `PILOT_OPERATIONS_LOG.md` P6 | Template | No |
| Gateway curated proxy | `PILOT_OPERATIONS_LOG.md` P6 | Template | No |
| Gateway non-curated rejection | `PILOT_OPERATIONS_LOG.md` P6 | Template | No |
| Chrome extension unpacked load | `PILOT_OPERATIONS_LOG.md` P7 | Template | No |
| Extension pairing + revocation | `PILOT_OPERATIONS_LOG.md` P7 | Template | No |
| SQLite backup + integrity check | `PILOT_OPERATIONS_LOG.md` P8 | Template | No |
| SQLite restore | `PILOT_OPERATIONS_LOG.md` P8 | Template | No |
| Engine/gateway shutdown | `PILOT_OPERATIONS_LOG.md` P9 | Template | No |
| Docker Compose installation | `DOCKER_KUBERNETES_VALIDATION.md` §2 | Template | No |
| Docker Compose persistence | `DOCKER_KUBERNETES_VALIDATION.md` §2 | Template | No |
| Docker Compose recovery | `DOCKER_KUBERNETES_VALIDATION.md` §2 | Template | No |
| Kubernetes installation (kind) | `DOCKER_KUBERNETES_VALIDATION.md` §3 | Template | No |
| Kustomize render (all 4 overlays) | `DOCKER_KUBERNETES_VALIDATION.md` §3.2 | **Executed — clean** | Static render only |
| Helm render (chart + gateway) | `DOCKER_KUBERNETES_VALIDATION.md` §3.3 | **Executed — clean** | Static render only |
| Backup/restore test | `PILOT_OPERATIONS_LOG.md` P8 | Template | No |
| Upgrade/rollback | `PILOT_OPERATIONS_LOG.md` P9 | Template | No |
| Clean shutdown | `PILOT_OPERATIONS_LOG.md` P9 | Template | No |

**Rule applied:** No operational test is marked as passed unless executed. All P0-P10 procedures and Docker/Kubernetes live deployments are prepared but **not executed** — no pilot environment has been activated.

### Docker/Kubernetes static validation (executed)

- `kubectl kustomize` on all 4 overlays (local, staging, production, enterprise): **clean**
- `helm template` with `gateway.enabled=true`: **clean**
- These are static YAML renders only; no cluster was provisioned

---

## 7. Remaining Owner Decisions

Source: `docs/OWNER_DECISION_REGISTER.md`, `docs/PILOT_ACCEPTANCE_CRITERIA.md` §2, `docs/PILOT_SECURITY_REVIEW.md` §6.

### Pre-pilot gate (G6–G8) — owner authorization required

| # | Decision | Status | Required before |
|---|---|---|---|
| G6 | Owner written authorization for pilot | Not yet | Pilot activation |
| G7 | Named pilot evaluator(s) identified | Not yet | Pilot activation |
| G8 | Pilot exit date set | Not yet | Pilot activation |

### Pilot-specific security decisions (D1–D5)

| # | Decision | Status | Required before |
|---|---|---|---|
| D1 | Authorize pilot activation | Not yet | Pilot activation |
| D2 | Confirm evaluator(s) and access scope | Not yet | Pilot activation |
| D3 | Accept 35 dependency HIGH + 118 container HIGH findings open | Not yet | Pilot activation |
| D4 | Confirm `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` in pilot | Not yet | Pilot activation |
| D5 | Accept no independent security review performed | Not yet | Pilot activation |

### Broader governance (block publishing/deployment, not pilot)

| # | Decision | Status |
|---|---|---|
| A1–A6 | GitHub plan/org/branch protection/secrets | All pending |
| B1–B4 | GHCR namespace/image publishing | All pending |
| C1–C6 | Signing credentials (Apple/Windows/Linux/Chrome Store) | All pending |
| D1–D4 | DNS/hosting/TLS/deploy authorization | All pending |
| E1–E4 | Pentest/legal/vulnerability acceptance/eval keys | All pending |
| F1–F4 | Release tag/staging deploy/production deploy/governance | All pending |

### Pilot activation status

**Not authorized.** No pilot environment activated, no evaluator access granted, no customer data processed.

---

## 8. Changes Made and Commits Created

No new commits were created during Phase 9. All work was assessment and documentation review. The existing commit `40513835e0` (Phase 9 HEAD) already contains all Phase 7/8 documentation. No application code changes were made during Phase 9. Phase 13 later added code-changing commits `cc93e52dc9` and `56ca3cd928`.

### Files reviewed (no changes)
- `services/gateway/src/workspace-url.ts`
- `services/gateway/src/proxy.ts`
- `services/gateway/src/engine-routes.ts`
- `services/gateway/src/server.ts`
- `services/gateway/src/config.ts`
- `docs/SECURITY_VULNERABILITY_REGISTER.md`
- `docs/PRIVATE_PILOT_PLAN.md`
- `docs/PILOT_ACCEPTANCE_CRITERIA.md`
- `docs/PILOT_EVIDENCE_REGISTER.md`
- `docs/PILOT_SECURITY_REVIEW.md`
- `docs/PILOT_OPERATIONS_LOG.md`
- `docs/DOCKER_KUBERNETES_VALIDATION.md`
- `docs/PHASE8_EXECUTION_REPORT.md`
- `docs/OWNER_DECISION_REGISTER.md`

---

## 9. Tests Actually Executed

| Test | Result | Date | Evidence |
|---|---|---|---|
| `bun run check` | 40/40 pass | 16 Dec 2026 | Local execution |
| `services/gateway/bun test` | 50 pass / 1 skip / 0 fail at Phase 9; 53 pass / 1 skip / 0 fail after Phase 13 | 16 Dec 2026 | Local execution; 197 then 206 expects |
| `bun run licenses:check` | Pass (1,181 packages) | 16 Dec 2026 | Local execution |
| `script/release/bun test` | 16 pass / 0 fail | 16 Dec 2026 | Local execution, 59 expects |
| `kubectl kustomize` (4 overlays) | Clean render | 16 Dec 2026 | Static validation |
| `helm template` (chart + gateway) | Clean render | 16 Dec 2026 | Static validation |
| `UMBA verify` run `49615764844` | 7/7 success | 15 Dec 2026 | Hosted CI, commit `212f38fb4b` |
| `UMBA verify` run `49623614704` | Failed (GitHub billing/spending-limit block) | 15 Dec 2026 | Hosted CI, commit `efdb9bf318` — docs-only |
| `UMBA verify` run `49626384350` | Failed (GitHub billing/spending-limit block) | 15 Dec 2026 | Hosted CI, commit `40513835e0` — docs-only |

**Not executed:** All P0-P10 pilot operational procedures, Docker Compose live deployment, Kubernetes cluster deployment, backup/restore live test, upgrade/rollback live test.

---

## 10. Final Pilot Qualification Verdict

### Verdict: **CONDITIONAL GO**

UMBA CODE is **technically qualified and governance-ready** for a controlled, source-based internal/private pilot, subject to the conditions below. This is **not** a production release, not an independent security certification, and not pilot activation.

### Conditions met (evidence available)

| # | Condition | Status | Evidence |
|---|---|---|---|
| C1 | Code is stable and verified | ✅ for docs-only baseline | Last verified code baseline `212f38fb4b` passed 7/7 hosted CI; `4e9fbc92bf` is docs-only on top. Post-Phase-13 code commits are local-verified only. |
| C2 | Security controls implemented and tested | ✅ | 50 gateway tests pass; SSRF, private-range, redirect, traversal protections in code |
| C3 | No CRITICAL vulnerabilities | ✅ | 0 CRITICAL in all scans |
| C4 | HIGH findings documented, not suppressed | ✅ | `SECURITY_VULNERABILITY_REGISTER.md` — 35 dep + 118 container HIGH open |
| C5 | Local verification passes | ✅ | check (40/40), gateway (50/1/0), licenses, release tests |
| C6 | Pilot documentation complete | ✅ | Plan, acceptance criteria, operations log, security review, evidence register |

### Conditions NOT yet met (owner action required)

| # | Condition | Status |
|---|---|---|
| C7 | Owner written authorization (G6) | Not yet |
| C8 | Named pilot evaluators (G7, D2) | Not yet |
| C9 | Pilot exit date (G8) | Not yet |
| C10 | Risk acceptance for open HIGH findings (D3) | Not yet |
| C11 | Gateway private-range blocking confirmation (D4) | Not yet |
| C12 | Acceptance of no independent security review (D5) | Not yet |
| C13 | Hosted CI re-verification on pilot commit | Blocked — GitHub account billing/spending-limit block; owner must fix Billing & plans |

### Explicit GO / CONDITIONAL GO / NO-GO

> **CONDITIONAL GO for a controlled, source-based internal/private pilot.**

The codebase is technically ready: security controls are implemented and tested, no CRITICAL vulnerabilities exist, all local tests pass, and the last hosted CI run on the code baseline was 7/7 success. However, pilot activation is **blocked** pending:
1. Owner written authorization (G6, D1)
2. Named evaluators and access scope (G7, D2)
3. Pilot exit date (G8)
4. Owner risk acceptance for open HIGH findings (D3)
5. Owner confirmation of `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` (D4)
6. Owner acceptance of no independent security review (D5)
7. Owner resolves GitHub Billing & plans, then re-trigger hosted CI on the selected pilot commit

**No pilot environment will be activated and no evaluator will be granted access until all owner decisions above are recorded.**

---

## Authorization Boundary Reminder

The following actions were **not** taken and require explicit owner authorization:
- Pilot environment activation
- Evaluator access granting
- Paid infrastructure provisioning
- Docker image / binary / release publishing
- DNS changes
- Production deployment
- Repository visibility/ownership transfer
- Certificate or service purchase
- Vulnerability risk acceptance on the owner's behalf

`origin` (upstream `anomalyco/opencode`) is untouched. MIT licensing and upstream attribution are preserved. No repository visibility, ownership, DNS, registry, or production infrastructure changes were made.
