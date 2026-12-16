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
| **DNS rebinding + TOCTOU mitigation** | `proxy.ts` + `workspace-url.ts` (Phase 6, closed Phase 13) | `assertEngineDestination` returns the resolved address set; `proxyEngine` re-resolves immediately before fetch, rejects changed answers, then rewrites hostname destinations to a validated IP literal so no third lookup can occur. The original `Host` header is preserved; HTTPS passes the hostname as `tls.serverName` so SNI/certificate validation remains tied to the configured hostname. | `proxy.test.ts` — hostname pinning, Host/SNI preservation, IPv6 literal test; 53 pass / 1 skip total |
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

### 2.3 Residual SSRF/DNS-rebinding risk

- **Hostname TOCTOU is closed in code (Phase 13):** the outbound URL is rewritten to a DNS-validated IP literal before fetch, so Bun cannot re-resolve the hostname at connection time. Certificate validation still uses the configured hostname via `tls.serverName`, and the original `Host` header is preserved. This relies on Bun's `tls.serverName` support, which is verified locally; Node-compatible clients should be re-validated before adoption.
- **Pilot topology:** loopback engine `http://127.0.0.1:4096` and gateway on `127.0.0.1:8090`, with `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false`, eliminates external DNS and private-network destinations.
- **Do not confuse this with the Compose gateway stack:** `deploy/compose/compose.gateway.yaml` uses `http://umba-code:4096` on a private Compose network and intentionally leaves private ranges enabled. That stack is not the pilot topology.
- No egress firewall in pilot; network-level private-range enforcement remains a production hardening item (gap S5).

---

## 3. Remaining vulnerability findings (not suppressed)

Source: `docs/SECURITY_VULNERABILITY_REGISTER.md` (updated Phase 13).

### Dependency HIGH (22) — open, not suppressed

| Package | HIGH count | Reachability in pilot | Pilot risk |
|---|---|---|---|
| `tar` 7.5.24 (via `pacote`) | 21 | Plugin/package installation path only; pilot does not install untrusted plugins or extract untrusted archives | Low — owner risk acceptance D3 pending |
| `zod` 3.25.76 (via `gitlab-ai-provider`) | 1 | Advisory range `<4.6.6` includes v3, but the vulnerable `$ZodArray`/`handleArrayResult` path is v4-only and the provider imports only the v3 API | Low — range-over-inclusive, unreachable path; D3 pending |

Phase 13 remediated all other workspace HIGH dependencies: `fast-uri`, `undici`, `sharp`, `happy-dom`, `ws`, `node-gyp` subtree `tar`, `@cloudflare/config` `zod`, plus the `.github/release/cf` and `.github/release/wrangler` helper lockfiles. Nothing was suppressed.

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
| D3 | Accept that 22 dependency HIGH (21 `tar`, 1 `zod`) + 118 container HIGH findings remain open after Phase 13 remediation |
| D4 | Confirm `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES=false` will be set in pilot environment |
| D5 | Accept that no independent security review has been performed |

---

## 7. Evidence summary

| Evidence type | Source | Result |
|---|---|---|
| Code-level security review | This document | Controls present; gaps documented |
| Automated gateway tests | `services/gateway/bun test` | 53 pass / 1 skip / 0 fail (206 expects) after Phase 13 |
| Hosted CI `UMBA verify` | Run `49615764844` | 7/7 success on `212f38fb4b`; later runs blocked by GitHub billing, no code failure |
| Vulnerability register | `SECURITY_VULNERABILITY_REGISTER.md` | 22 dep HIGH / 118 container HIGH; 0 CRITICAL |
| Independent security review | — | Not performed (blocked) |

---

## 8. Next action

**Stop for owner approval.** Owner to review decisions D1–D5 and authorize pilot activation before any evaluator is granted access.
