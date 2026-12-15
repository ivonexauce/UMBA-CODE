# UMBA CODE — Controlled Release Checklist

**Status:** Prepared. Publishing and production deployment remain disabled until owner authorization.  
**Branch:** `umba-rebrand`.  
**Publishing gate:** `UMBA release` is dry-run by default (`publish=false`). Publish requires `publish=true`, typed `PUBLISH <tag>`, protected `release` environment, signing secrets, and owner authorization. All fail closed via `script/release/check-environment.ts`.

---

## Pre-release prerequisites (all must be complete)

| # | Prerequisite | Evidence | Status |
|---|---|---|---|
| PR-1 | `UMBA verify` green on release commit (all 7 jobs) | Runs `49584002591`, `49563663381`, `49557176535` — 7/7 success | ✅ Met |
| PR-2 | `UMBA release` dry-run green on same commit | Run `49557183147` (attempt 2) — success, publish skipped | ✅ Met |
| PR-3 | Registry ownership resolved | `umba-consulting-engineers` org/GHCR writable | ❌ BLOCKED |
| PR-4 | Protected `release` environment with required reviewer | Environment created; reviewers blocked by plan | ❌ BLOCKED |
| PR-5 | Signing credentials provisioned | Apple/Windows/Linux/GPG keys + Chrome Web Store account | ❌ BLOCKED |
| PR-6 | Owner authorization for specific tag | Written authorization | ❌ BLOCKED |
| PR-7 | Branch protection + signed commits | Plan limitation 403; commits unsigned | ❌ BLOCKED |
| PR-8 | HIGH findings triaged or risk-accepted | Vulnerability register created; none accepted yet | ⚠️ Open |

---

## Release versioning

| Artefact | Format | Example |
|---|---|---|
| Git tag / GitHub release | `v<major>.<minor>.<patch>-umba.<n>` | `v2.5.1-umba.1` |
| Engine container image | `ghcr.io/umba-consulting-engineers/umba-code:v<tag>` | `.../umba-code:v2.5.1-umba.1` |
| Gateway container image | `ghcr.io/umba-consulting-engineers/umba-gateway:v<semver>` | `.../umba-gateway:v0.1.0` |
| CLI archive | `umba-code-cli-<engine-semver>-umba.<n>-<os>-<arch>.tar.gz\|zip` | `umba-code-cli-2.5.1-umba.1-linux-x64.tar.gz` |
| Chrome extension preview | `umba-code-browser-<semver>.zip` | `umba-code-browser-0.1.0.zip` |
| Release manifest | `release-manifest.json` + `SHA256SUMS` + `DRY-RUN.txt` | In dry-run artifact |

Rules:
- Engine and gateway versions move independently.
- Tags, manifest digests, and published release assets are immutable. Never delete and re-push a tag.
- `latest` moved only by authorized publishing run; never referenced by Compose/Kustomize/Helm (they pin immutable tags).
- `UMBA deploy` validates `^v…-umba\.n$` (engine) / `^v…$` (gateway).

---

## Release execution flow

```
1. Owner selects release commit and tag vX.Y.Z-umba.N
2. UMBA verify green on that commit (all 7 jobs)
3. UMBA release dry-run (publish=false) green on same commit
4. Owner authorizes publish (written)
5. workflow_dispatch: tag=vX.Y.Z-umba.N, publish=true, confirm="PUBLISH vX.Y.Z-umba.N"
6. Protected release environment reviewer approves
7. Preflight: registry owner match, env exists with reviewers, no existing release
8. Signing: require_signing=true; macOS (Dev ID + notarize), Windows (Authenticode), Linux (GPG checksum)
9. Publish: GHCR push by digest, multi-arch manifests, cosign keyless sign, SHA256SUMS sign, GitHub release
10. verify-published.ts: clean-env pull/smoke, cosign verify, blob signature verify
11. Release notes published; download catalogue updated only after asset verification
```

**Fail-closed points:** Steps 4, 6, 7, 8, 10. Any missing secret, missing reviewer, failed signature, or failed verification aborts with no publication.

---

## Artifact signing

| Platform | Mechanism | Secret | Status |
|---|---|---|---|
| macOS binary | Developer ID Application signing + notarization (staple) | `APPLE_SIGNING_CERTIFICATE`, `APPLE_NOTARY_*` | ❌ No credentials |
| macOS archive | Notarize ZIP/DMG | `APPLE_NOTARY_KEY_ID`/`ISSUER_ID`/`KEY` | ❌ No credentials |
| Windows binary | Authenticode sign + timestamp | `WINDOWS_SIGNING_CERTIFICATE` + password | ❌ No credentials |
| Linux | GPG sign `SHA256SUMS`; cosign keyless for images | `LINUX_GPG_PRIVATE_KEY` + `KEY_ID` | ❌ No credentials |
| Container images | cosign keyless OIDC + provenance/SBOM attestations | Workflow OIDC token | ❌ GHCR blocked |
| Checksum manifest | GPG + cosign sign-blob | `LINUX_GPG_PRIVATE_KEY` | ❌ No credentials |

Signing hooks (`script/release/test-signing-hooks.sh`) tested locally for fail-closed behavior only. No signed artifact exists.

---

## Release manifest and checksums

Dry-run produces (verified in run `49557183147`):
- `release-manifest.json` — artefact list with SHA-256, size, signature status
- `SHA256SUMS` — checksums for all archives
- `DRY-RUN.txt` — marks artefacts as dry-run, unsigned

Publish run adds:
- Signed `SHA256SUMS` (cosign sign-blob + GPG)
- Blob signature (`cosign sign-blob`) verified by `verify-published.ts`
- Multi-arch image manifests + cosign image signatures
- Provenance + SBOM attestations

---

## Security approval

| Approval | From | Evidence |
|---|---|---|
| Vulnerability triage | Owner / security lead | `SECURITY_VULNERABILITY_REGISTER.md` — all HIGH triaged or accepted |
| Licence review | Legal | 211 packages without bundled licence text — open |
| Penetration test | External reviewer | Not procured — S18 blocker |
| Security approval for release | Owner | Documented in owner decision register |

---

## Deployment authorization

| Deployment | Environment | Secrets needed | Status |
|---|---|---|---|
| Staging cluster | `staging` | `KUBE_CONFIG_STAGING`, required reviewer | ❌ Not configured |
| Production cluster | `production` | `KUBE_CONFIG_PRODUCTION`, required reviewer | ❌ Not configured |
| Static web hosts | `web-production` | SSH key/host, required reviewer, DNS/TLS | ❌ Not configured |

`UMBA deploy` and `UMBA web deploy` have 0 runs. Deploy remains disabled.

---

## Go/no-go decision

**GO** requires all of PR-1 through PR-8 complete AND owner sign-off.  
**Current:** NO-GO — PR-3 through PR-8 blocked.

**Next action:** Owner to resolve PR-3 (org/GHCR), PR-4 (plan/environments), PR-5 (signing credentials), PR-6 (authorization), PR-7 (branch protection), PR-8 (vulnerability triage). Then execute release checklist.
