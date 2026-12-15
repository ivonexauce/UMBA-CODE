# UMBA CODE — Controlled Private Pilot Security Review

**Baseline:** Branch `umba-rebrand`, commit `212f38fb4b`, hosted verify run `49615764844` (7/7 success).  
**Status:** Code-level review prepared. **No independent security review performed.**  
**Classification:** Internal. This document records code-level security findings and pilot-specific mitigations. It is **not** an independent penetration test or security certification.

---

## 1. Purpose

Document the security controls relevant to a source-based private pilot, classify the remaining HIGH findings, and identify what owner decisions are required before pilot activation. Distinguishes:
- Code-level review evidence (this document)
- Automated test evidence (hosted CI + local tests)
- Independent security review (blocked: not procured/authorized)
- Owner authorization (required for pilot activation)

---

## 2. Gateway SSRF and outbound connection security (code-level review)

### 2.1 Controls verified in code (`services/gateway/src/`)

| Control | Location | Implementation | Test coverage |
|---|---|---|---|
| Curated engine endpoint allowlist | `engine-routes.ts` | `ENGINE_ROUTES` allowlist; anything absent unreachable | `proxy.test.ts` — 404 for non-curated paths; engine call count unchanged |
| URL path normalization | `engine-routes.ts` `normalizeEngineSegments` | URL-decode each segment; reject `""`, `.`, `..`, `/`, `\`, `>200` chars | `workspace-url.test.ts` (implicit via route tests) |
| Credentials rejected in engine URL | `workspace-url.ts` `validateEngineUrl` | Reject `url.username` or `url.password` | `proxy.test.ts` — `https://user:pass@example.com` → 400 |
| Query/fragment rejected | `workspace-url.ts` `validateEngineUrl` | Reject `url.search` or `url.hash` | `proxy.test.ts` — `http://example.com/path?x=1` → 400 |
| Metadata host rejection | `workspace-url.ts` `METADATA_HOSTS` | 169.254.169.254, metadata.google.internal, metadata.azure.internal, instance-data | `proxy.test.ts` — `http://169.254.169.254` → 400 |
| Link-local IPv4/IPv6 rejection | `workspace-url.ts` `isLinkLocalAddress` | 169.254.0.0/16, fe80::/10 | `workspace-url.test.ts` |
| Loopback rejection (configurable) | `workspace-url.ts` `isLoopbackAddress` | 127.0.0.0/8, ::1, ::ffff:127.0.0.1; gated by `allowLoopback` | `workspace-url.test.ts` |
| **RFC1918 private IPv4 rejection** | `workspace-url.ts` `isPrivateAddress` (NEW Phase 6) | 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16; gated by `allowPrivateRanges` | `workspace-url.test.ts` + `proxy.test.ts` |
| **IPv6 ULA rejection** | `workspace-url.ts` `isPrivateAddress` (NEW Phase 6) | fc00::/7, fd00::/8 | `workspace-url.test.ts` |
| **DNS rebinding mitigation** | `proxy.ts` + `workspace-url.ts` (NEW Phase 6) | `assertEngineDestination` returns resolved address set; `proxyEngine` re-resolves immediately before fetch; rejects if answers differ | Code review; proxy-level test pattern established |
| Redirect refusal | `proxy.ts` | `redirect: "manual"`; 3xx → 502 `workspace_error` | `proxy.test.ts` — redirect → 502 |
| Request/response size caps | `proxy.ts` `readLimited` | 8 MB JSON, 32 KB error | Code review |
| Upstream error mapping | `proxy.ts` | 502/503/504 without leaking upstream bodies | `proxy.test.ts` — no "stack trace secret" in response |
| SSE content-type validation | `proxy.ts` | Requires `text/event-stream` for event route | `proxy.test.ts` |
| Audit without secrets | `server.ts` `handleProxy` | Audit records method/path/status/duration; no credentials or bodies | `proxy.test.ts` — audit excludes password and session cookie |

### 2.2 Owner action required before pilot

| Control | Default | Pilot recommendation |
|---|---|---|
| `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES` | `true` (preserves existing functionality) | **Set to `false`** for pilot to block private-range engine destinations (10.x, 172.16-31.x, 192.168.x) |
| `UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES` | `true` | Keep `true` for pilot (loopback engine is the intended local configuration) |
| `UMBA_GATEWAY_ALLOW_INSECURE_ENGINES` | `false` | Keep `false` (remote engines require HTTPS) |
| `UMBA_GATEWAY_TRUST_PROXY` | `false` | Keep `false` (no reverse proxy in pilot) |

### 2.3 Residual SSRF/DNS-rebinding risk (not eliminated)

- DNS rebinding window is mitigated but not eliminated: re-resolution happens immediately before fetch, but a very fast DNS change between validation and fetch could still slip through. For pilot, loopback-only engine (`127.0.0.1`) eliminates external DNS risk.
- Private-range blocking depends on `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` being set by the operator. Default is `true` to avoid breaking existing local setups.
- No egress network proxy/firewall in pilot; network-level private-range blocking is a production concern (documented gap S5).

---

## 3. Remaining vulnerability findings (not suppressed)

Source: `docs/SECURITY_VULNERABILITY_REGISTER.md` (updated Phase 6).

### Dependency HIGH (35) — open, not suppressed

| Package | HIGH count | Reachability in pilot | Pilot risk |
|---|---|---|---|
| `tar` (node-tar) | 21 | Build-time/release tooling only; not at runtime | Low — pilot does not extract untrusted archives |
| `undici` (multiple subtrees) | 7 | Outbound HTTP to model providers/engines (not used in pilot without provider keys) | Low — no outbound model fetching in pilot |
| `sharp` | 3 | Build/test toolchain only | Low — not in server/gateway runtime |
| `happy-dom` | 2 | Test toolchain only | Low — not in server/gateway runtime |
| `ws` | 1 | Dev server WebSocket (loopback only in pilot) | Low — loopback only |
| `zod` | 1 | Schema validation of user input | Low — local pilot, trusted input |

### Container HIGH (118) — open, not suppressed

| Image | Source | CRITICAL | HIGH | Pilot relevance |
|---|---|---|---|---|
| Engine | `debian:bookworm-slim@sha256:e67ee...` | 0 | 62 | Base-image OS packages (util-linux, glibc, PAM); not reachable via application |
| Gateway | `oven/bun:1.4.5@sha256:3aa04...` | 0 | 56 | tar/undici/openssl in base image; not directly exploitable via gateway API |

**No finding is suppressed.** No CRITICAL findings in any scan. All HIGH findings documented in `SECURITY_VULNERABILITY_REGISTER.md`.

---

## 4. What is NOT covered by this review

| Item | Reason | Required before |
|---|---|---|
| Independent penetration test | Not procured/authorized | Public launch |
| External security review | Not procured/authorized | Public launch |
| Model-backed agent evaluation | Blocked: no `UMBA_EVAL_API_KEY`/`UMBA_EVAL_MODEL` | Real-mode evals |
| Signed artifact verification | No signing credentials | Release publication |
| GHCR image provenance/cosign | Blocked: GHCR ownership unresolved | Image publishing |
| Production TLS/ingress security | No DNS/hosting authorized | Public deployment |
| Multi-replica/HA security | Not exercised against live cluster | Production deployment |

---

## 5. Pilot-specific security conditions

| # | Condition | Rationale |
|---|---|---|
| C1 | Pilot only on loopback (`127.0.0.1`); no external engine destinations | Eliminates external SSRF/DNS-rebinding exposure |
| C2 | Set `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` | Blocks private-range engine destinations even if misconfigured |
| C3 | No customer/production data; non-sensitive repositories only | Limits blast radius of any gateway weakness |
| C4 | Evaluator-supplied model keys only; never shared company secrets | Prevents credential leakage |
| C5 | Auto-update disabled; upstream `opencode upgrade/uninstall` not used | Prevents upstream feed from replacing pilot build |
| C6 | Chrome extension unpacked preview only; dedicated Chrome profile | Limits extension attack surface |
| C7 | Single gateway owner; no multi-user RBAC testing in pilot | Pilot scope is single-operator |
| C8 | All secrets locally generated; never committed | Prevents secret exposure in git |

---

## 6. Owner decisions required before pilot activation

| Decision | Detail |
|---|---|
| D1 | Authorize pilot activation (review `PRIVATE_PILOT_PLAN.md`) |
| D2 | Confirm evaluator(s) and access scope |
| D3 | Accept that 35 dependency HIGH + 118 container HIGH findings remain open and unremediated for pilot |
| D4 | Confirm `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` will be set in pilot environment |
| D5 | Accept that no independent security review has been performed |

---

## 7. Evidence summary

| Evidence type | Source | Result |
|---|---|---|
| Code-level security review | This document | Controls present; gaps documented |
| Automated gateway tests | `services/gateway/bun test` | 50 pass / 1 skip / 0 fail |
| Hosted CI `UMBA verify` | Run `49615764844` | 7/7 success |
| Vulnerability register | `SECURITY_VULNERABILITY_REGISTER.md` | 35 dep HIGH / 118 container HIGH; 0 CRITICAL |
| Independent security review | — | Not performed (blocked) |

---

## 8. Next action

**Stop for owner approval.** Owner to review decisions D1–D5 and authorize pilot activation before any evaluator is granted access.
