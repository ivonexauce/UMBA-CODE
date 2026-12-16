# UMBA CODE — Phase 13: Security Reassessment and Validation

**Report date:** 16 December 2026  
**Branch / HEAD:** `umba-rebrand` @ `56ca3cd928646f86b8808180fefcca42ceb83bda`  
**Classification:** Internal engineering assessment. Not an independent security review or penetration test.  
**Verdict contribution:** Supports **CONDITIONAL GO** for a controlled source-based pilot; **does not** support public production launch.

---

## 1. Scope and evidence levels

This phase reassessed dependency and container vulnerabilities, ran secret and filesystem scans, reviewed authentication, authorization, session management and secrets handling, reviewed Docker/Kubernetes security statically, validated outbound DNS behaviour, and prepared an independent penetration-testing scope.

Evidence levels are kept distinct throughout:

| Level | What was done here |
|---|---|
| Source existence | Code and manifests present in the repository |
| Local verification | `bun audit`, Gitleaks, Trivy FS, Bun tests, `bun run check`, lockfile installs, DNS pinning experiments |
| Hosted CI verification | Only older commits (`212f38fb4b` and earlier); later runs blocked by GitHub billing |
| Production availability | **Not achieved** — no deployment, no published image, no live host |

---

## 2. Tooling and integrity

| Tool | Version | Source | Integrity |
|---|---|---|---|
| Gitleaks | 8.30.1 | upstream release asset `gitleaks_8.30.1_darwin_arm64.tar.gz` | SHA256 matched published `gitleaks_8.30.1_checksums.txt` |
| Trivy | 0.77.0 | upstream release asset `trivy_0.77.0_macOS-ARM64.tar.gz` | SHA256 matched published `trivy_0.77.0_checksums.txt` |
| Bun | 1.4.5 | local toolchain | `bun --version` |
| npm | bundled with Node 26.14.0 (`/opt/homebrew/bin/node`) | local toolchain | used only for helper lockfile regeneration |

Binaries live in `~/.cache/umba-tools`, outside the repository. Trivy DB download required an empty `DOCKER_CONFIG` (`/tmp/umba-docker-config/config.json`) because the host Docker credential helper is unavailable; this did not change scan results.

---

## 3. Scan results

### 3.1 Dependencies (`bun audit`)

| Metric | Before Phase 13 | After Phase 13 |
|---|---|---|
| CRITICAL | 0 | 0 |
| HIGH | 35 | **22** |
| Moderate | 30 | 18 |
| Low | 5 | 2 |
| Total | 70 | 42 |

Remaining HIGH: 21 × `tar@7.5.24` via `pacote`, 1 × `zod@3.25.76` via `gitlab-ai-provider`. Evidence and per-finding dispositions are in `docs/SECURITY_VULNERABILITY_REGISTER.md` §3. Nothing was suppressed with an ignore file; the two remaining entries are recorded as open with owner decision D3 pending.

### 3.2 Release-helper lockfiles (Trivy FS)

`.github/release/cf/package-lock.json` and `.github/release/wrangler/package-lock.json` pinned vulnerable transitive versions through exact `miniflare` dependencies. Added explicit npm `overrides` for `sharp@0.35.6`, `undici@7.30.1` and `ws@8.23.2` to both manifests, regenerated the lockfiles, and verified `npm ci --ignore-scripts` installs the patched tree. This removed 17 Trivy HIGH findings (6 + 11).

### 3.3 Secrets (Gitleaks + Trivy secret scanner)

- `gitleaks dir . --config .gitleaks.toml` on a clean `git archive HEAD` (17,701 files, 175.26 MB): **no leaks found**.
- An unscoped `gitleaks git .` reports 255 findings across 29,777 inherited upstream commits; a `dir .` scan on the working tree also catches gitignored scanner cache. Neither is the CI configuration. The authoritative check matches CI: clean tracked checkout with the repository allowlist.
- Trivy `--scanners vuln,secret,misconfig`: **0 secrets**.

No secret material was committed, printed or stored in evidence files.

### 3.4 Filesystem vulnerabilities and misconfigurations (Trivy)

| Category | Count | Disposition |
|---|---|---|
| `tar@7.5.24` in `bun.lock` | 21 HIGH | Same finding as §3.1, not a separate suppression |
| `DS-0002` on `deploy/docker/runtime.Dockerfile` | 1 HIGH | **Fixed**: `USER umba` + pre-owned `/data`, `/workspace`, `/config/opencode`; cleared on re-scan |
| `DS-0002` on `packages/cli/Dockerfile` | 1 HIGH | Inherited upstream Dockerfile; not built or published by UMBA workflows (container-only) |
| Vendored mimalloc Dockerfiles | 34 HIGH | Third-party vendored build fixtures under `packages/desktop/vendor`; not built or published by UMBA |

No UMBA-shipped Dockerfile misconfiguration remains. Future scans should scope out `packages/desktop/vendor` so inherited fixtures are not conflated with shipped images.

### 3.5 Container images

The 62 engine and 56 gateway HIGH findings remain from hosted run `49614045170` (`a7c98611ce`). No Docker daemon is available locally and hosted CI is blocked by the GitHub billing/spending-limit annotation, so **no new image scan was performed**. These are container-only findings with no pilot applicability; production publication remains gated on a rebase to patched base digests and a fresh scan. No container HIGH was accepted on the owner's behalf.

---

## 4. Authentication, authorization, session management and secrets

Code reviewed: `services/gateway/src/{crypto,rbac,server,store,config,http}.ts`.

### 4.1 Controls confirmed

| Area | Evidence | Assessment |
|---|---|---|
| Password storage | `crypto.ts`: scrypt N=16384/r=8/p=1, 16-byte random salt, 32-byte key, `timingSafeEqual`, fixed parameter parsing | Sound baseline; constant-time verification. Below the strongest current scrypt work-factor guidance — hardening item, not a defect |
| Unknown-user timing | `server.ts` verifies against `dummyHash` when no user is found | Reduces username-enumeration timing signal |
| Sessions | 32-byte random token; only SHA-256 hash stored; SQL enforces `revoked_at IS NULL` and `expires_at > now`; disabled users rejected | Sound. Absolute TTL 8 h; no idle timeout, rotation or self-service revoke-all |
| CSRF | `SameSite=Strict` cookies, double-submit cookie/header compared with `safeEqualText`, session-bound `csrfHash`, origin check on mutating requests, bearer mode exempt | Sound for the pilot's cookie and bearer flows |
| Cookie flags | Session `HttpOnly`, `Secure` automatically when `UMBA_GATEWAY_PUBLIC_ORIGIN` is HTTPS; CSRF cookie readable by JS by design | Correct. HSTS added when the public origin is HTTPS |
| RBAC | Global roles owner/admin and workspace roles admin/member/viewer; last-owner and last-admin protections; membership checked on every proxy request; viewer routes restricted to read; engine URL exposed only to workspace admins | Sound separation; owner bypass is explicit |
| Secret storage | Engine credentials AES-256-GCM with AAD and key id; key from env or `0600` file; key rotation field reserved | Sound. Production replicas must share `UMBA_GATEWAY_ENCRYPTION_KEY` (K8s secret does) |
| Rate limiting | Login 10/5 min per IP+email; bootstrap 5/5 min; proxy 240/min per user | In-memory and per-process; with 3 K8s replicas the effective limits multiply. Production hardening item |
| Audit | Login, user/workspace changes and proxy outcomes recorded with request id, actor and IP; no passwords, CSRF tokens or bodies | Sound. Log is mutable and has no tamper-evidence; production item |
| Input boundaries | JSON content-type/length checks, body caps, ID/role validation, origin allowlist, response security headers | Sound for pilot scale |
| Trust proxy | `UMBA_GATEWAY_TRUST_PROXY=false` by default; when enabled the first `X-Forwarded-For` value is used for rate limits/audit | Pilot keeps it false. Production ingress must overwrite XFF (not append) or validate trusted proxy CIDRs before enabling |

### 4.2 Open gaps (production, not pilot blockers)

- No MFA/SSO, password reset, session idle timeout, rotation or self-service revoke-all.
- Per-pod rate limiting; no shared distributed limiter.
- Mutable audit log without tamper-evidence or central WORM storage.
- scrypt work factor below the strongest current recommendation.
- `UMBA_GATEWAY_ALLOW_PRIVATE_RANGES` defaults to `true`; the local pilot must set it to `false`. Production needs a narrow, explicit engine-destination allowlist because the gateway must reach the internal engine service.
- No account-level lockout/backoff beyond the fixed window.

No authentication, authorization, session or secret-handling defect was found that would change the pilot verdict. These gaps must be resolved or explicitly accepted before public production.

---

## 5. Outbound DNS and SSRF behaviour

### 5.1 Code change (commit `56ca3cd928`)

`proxyEngine` now:

1. Resolves the engine host with `lookup(host, { all: true, verbatim: true })` and validates every answer against `assertEngineDestination`.
2. Re-resolves immediately before fetch and rejects any answer outside the validated set (or an empty answer set).
3. Rewrites hostname destinations to a validated IP literal, so Bun's `fetch` cannot perform a third DNS lookup at connection time.
4. Preserves the original `Host` header and, for HTTPS, passes `tls.serverName = host`, keeping SNI and certificate validation tied to the configured hostname.
5. Strips IPv6 brackets before the pre-fetch `lookup`, fixing IPv6 literal engine URLs.

### 5.2 Local experiments

| Experiment | Result |
|---|---|
| Bun `fetch` with an `undici` `dispatcher` custom resolver | `lookupCalls = 0` — Bun ignores `dispatcher`; re-resolution was unproven by that route |
| `node:https` with custom `lookup` | `lookupCalls = 1` — Node honours a pinned resolver |
| Bun `fetch` to an IP with `tls.serverName: "localhost"` and matching CA | 200; certificate validated against `localhost` |
| Same without `serverName` | `ERR_TLS_CERT_ALTNAME_INVALID` — confirms SNI/cert binding is active |
| URL hostname rewriting for IPv4/IPv6 literals | Correct in both Node and Bun |
| Gateway regression tests | Hostname engine via `localhost`, Host header preserved, SNI preserved, IPv6 literal accepted; 53 pass / 1 skip / 0 fail |

Conclusion: the hostname TOCTOU class is closed for Bun `fetch` in this codebase. The approach depends on Bun-specific `tls.serverName` support; any future client replacement requires revalidation.

---

## 6. Docker/Kubernetes security review (static)

| Control | Finding |
|---|---|
| Engine runtime image | Creates UID/GID 10001 and now runs as `USER umba`; `/data`, `/workspace`, `/config/opencode` pre-owned. No root process remains in the shipped runtime image |
| Gateway image | Already `USER 10001:10001`, `HOME=/data`, health check, `VOLUME /data` |
| Kubernetes base | `runAsNonRoot`, `runAsUser/runAsGroup/fsGroup 10001`, seccomp `RuntimeDefault`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, all capabilities dropped, probes, resource requests/limits, PVCs for data/workspace, `emptyDir` for `/tmp`, secrets via `defaultMode: 0440` |
| Production overlay | 3 gateway replicas, RollingUpdate, PostgreSQL database, `UMBA_GATEWAY_DATABASE_URL` via `secretKeyRef`, secure cookies, explicit allowed origins, `REPLACE_ME` secret placeholders, no committed credentials |
| Network policy | Base policy + Helm template present; ingress namespace/egress rules configurable |
| Compose | Gateway overlay uses `read_only: true`, tmpfs `/tmp`, `no-new-privileges`, `cap_drop: ALL`, loopback port, private network. Engine base stack still writes to its own volumes; no live hardening test performed |
| Helm | Templates render cleanly; gateway config and network policy exposed as values |
| Backup/DR | CronJob with non-root/read-only settings and PVC backup manifest exist; procedures prepared, not executed |

**Not executed:** image builds, non-root runtime, read-only filesystem at runtime, health-check liveness, persistent volume behaviour, Compose networking, backup/restore, upgrade/rollback, all four Kustomize overlays applied to a cluster, Helm install/upgrade, PostgreSQL integration, secret injection from a live secret store, network policy enforcement, ingress/TLS, horizontal scaling, rolling updates, PDB behaviour and load/failure/recovery tests. Docker, `kind`, `caddy`, `kubectl`/cluster access and Trivy image scanning are unavailable locally; hosted CI is billing-blocked. See `docs/PHASE14_RUNTIME_VALIDATION_REPORT.md`.

---

## 7. Independent penetration-testing scope (prepared, not commissioned)

| Item | Proposed content |
|---|---|
| Objective | Independently validate SSRF/egress controls, authentication/session/CSRF, RBAC isolation, secret handling, container/Kubernetes posture and CI/release supply chain |
| Scope | Source at the owner-selected pilot commit; local engine/gateway; static deployment assets; no production systems |
| Rules of engagement | Written authorization, named testers, defined dates, no production data, no lateral movement, no destructive actions, no publication of findings before owner review, individual findings reported with reproduction steps and severity |
| Out of scope | Public hosts (NXDOMAIN), paid infrastructure, live provider/model keys, customer data, third-party upstream repositories |
| Required before | Owner authorization and budget; signed NDA/scope; the GitHub billing block cleared for any hosted evidence the testers may need |
| Status | **PREPARED ONLY — no tester engaged, no authorization, no findings** |

This report is engineering-self-assessed. It must not be described as an independent security review or penetration test.

---

## 8. Conclusion and owner actions

Phase 13 closed two concrete issues: the runtime container's root user and the hostname DNS TOCTOU window. It reduced dependency HIGH findings from 35 to 22 and removed 17 HIGH findings from deploy-helper lockfiles. It produced evidence-based dispositions for every remaining HIGH finding and confirmed clean secret scans on the tracked tree.

Owner actions required:

1. Record D3 risk acceptance (with expiry) for 21 `tar` + 1 `zod` dependency HIGH and for the 118 container HIGH findings before any pilot or publication.
2. Resolve GitHub Settings → Billing & plans so hosted `UMBA verify` can run on the selected pilot commit; no code workaround was applied.
3. Commission the independent penetration test before public production; this document is not a substitute.
4. Decide the pilot baseline (docs-only `4e9fbc92bf` vs locally verified code HEAD `56ca3cd928` after hosted verification) and complete `docs/PHASE11_OWNER_APPROVAL_RECORD.md`.
