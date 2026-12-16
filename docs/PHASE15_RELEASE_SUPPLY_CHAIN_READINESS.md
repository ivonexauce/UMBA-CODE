# UMBA CODE — Phase 15: Release and Supply-Chain Readiness

**Report date:** 16 December 2026  
**Branch / HEAD:** `umba-rebrand` @ `56ca3cd928646f86b8808180fefcca42ceb83bda`  
**Classification:** Internal engineering assessment. Publishing remains disabled.  
**Verdict contribution:** Release pipeline is **prepared but not qualified**; it does not support production publication.

---

## 1. Existing pipeline (inventory, not new implementation)

| Capability | Implementation | Evidence / status |
|---|---|---|
| Input validation and dry-run fail-closed | `.github/workflows/umba-release.yml` `plan` job; `script/release/preflight.ts`, `check-environment.ts` | Hosted dry-runs `49555037046`, `49557183147` succeeded; tag pushes are always dry-run |
| Deterministic archives | `script/release/archive.ts`, `package-cli.ts`, `package-extension.ts` | 16 release tests / 59 expects pass locally; deterministic archive test included |
| Native CLI artefacts | Five targets: linux-x64, linux-arm64, darwin-arm64, darwin-x64, windows-x64 | Built and smoke-tested (clean install/upgrade/uninstall) in hosted dry-runs |
| Multi-platform images | `deploy/docker/runtime.Dockerfile`, `gateway.Dockerfile` × amd64/arm64 | Built with `load` only in dry-run; no registry push |
| Multi-arch manifest + cosign | Workflow `publish` jobs: `cosign sign --yes` on index digest, keyless OIDC, provenance and SBOM attestation on publish | **Never executed** — gated on `publish=true` and credentials |
| SBOM / CycloneDX | `licenses/sbom.cdx.json`, regenerated with 1,138 packages; bundled by `package-cli.ts` | Present and included in dry-run bundles. No separate CycloneDX schema-validation step found — gap to add before publication |
| SHA256 checksums | `script/release/manifest.ts` writes `SHA256SUMS`; `verify-artifacts.ts` checks every bundle entry, duplicates and unlisted files | Verified in local tests and hosted dry-run; signing hooks fail closed |
| Provenance | Workflow OIDC/cosign provenance on publish path | Configured; not executed |
| CLI artefact signing | `sign-macos.sh`, `sign-windows.ps1`, `sign-linux.sh`, `test-signing-hooks.sh` | Hooks tested fail-closed; real signing **not executed** (no credentials) |
| macOS notarisation | `notarize-macos.sh`, metadata `notarized` flag when `require_signing=true` | Not executed; no Apple credentials |
| Windows Authenticode / Linux GPG | Scripts and workflow steps present | Not executed; no certificate/HSM or GPG key |
| Chrome extension | Deterministic unsigned preview ZIP only | Not submitted; no Chrome Web Store account |
| Release manifest and verification | `release-manifest.json`, `SHA256SUMS`, `DRY-RUN.txt`; `verify-artifacts.ts`, `verify-published.ts` | Dry-run verified; `verify-published.ts` never executed against a published release |
| Installation/upgrade smoke and rollback | `smoke-cli.ts` in hosted dry-run; deployment rollback documented in `docs/OPERATIONS.md` | CLI smoke passed in dry-run; live rollback against a deployment not exercised |

---

## 2. What has actually run

| Evidence level | Result |
|---|---|
| Local release-tooling tests (this phase) | 16 pass / 0 fail / 59 expects |
| Hosted `UMBA release` dry-runs (`49555037046`, `49557183147`) | Success; no publication, tag, GHCR image or signature created |
| Hosted `UMBA verify` on `212f38fb4b` and earlier | 7/7 success including release-tooling tests |
| Hosted `UMBA verify` after `212f38fb4b` | **Blocked** by GitHub account billing/spending-limit annotation; no run results |
| Publish path (`publish=true`) | **Never executed** |

No artefact, binary, image, tag, release, signature or attestation has been published. Publishing remains disabled by workflow defaults and the typed `PUBLISH <tag>` confirmation.

---

## 3. Blockers before publication

| Blocker | Detail | Status |
|---|---|---|
| GHCR / org ownership | `umba-consulting-engineers` returns 404; `gh api user/orgs` empty | Not resolved |
| Protected `release` environment | Exists but required reviewers cannot be set on the current GitHub plan | Blocked |
| Signing credentials | Apple Developer ID/notarisation, Windows Authenticode certificate/HSM, Linux GPG key/KEY_ID | Absent |
| cosign OIDC path | Wired but unexecuted; needs registry access and a publish authorization | Not qualified |
| CycloneDX validation | SBOM generated and bundled, but no dedicated schema-validation gate | To implement |
| Independent supply-chain review | Not commissioned | Blocked |
| Container HIGH findings | 118 HIGH from last hosted image scan; no patched-digest rebase validated | Owner acceptance D3 pending |
| Licence text gaps | 194 of 1,138 packages have no bundled licence text | Tracked; `licenses:check` passes |

---

## 4. Required preparation before any publish (not performed)

1. Resolve GHCR namespace/ownership and protected-environment reviewers; add repository secrets for each signing platform through the owner-controlled process.
2. Select and rebase patched base-image digests; re-run container scans to zero CRITICAL and a documented disposition for HIGH.
3. Add a CycloneDX schema-validation step and an SBOM-to-artefact consistency check.
4. Execute the publish path once in an isolated staging environment with `publish=false` semantics first, then — only after explicit owner authorization — a real publish with the typed confirmation.
5. Run `verify-published.ts` against the published artefacts; verify cosign signatures, provenance, blob signature, checksums and clean install/upgrade paths on all five CLI targets.
6. Complete installation/upgrade smoke tests and rollback on a disposable deployment; record evidence hashes.
7. Record an owner-approved release checklist sign-off; no release may be published on the strength of a dry run.

---

## 5. Conclusion

The release pipeline contains the required mechanics (deterministic builds, multi-arch images, SBOM, checksums, signatures hooks, provenance, verification) and its dry-run path is hosted-verified on older commits. However, the **publish path has never run**, credentials and governance controls are absent, CycloneDX validation is not a dedicated gate, and container findings are unresolved. Publishing stays disabled. This report is preparation only, not release qualification.

Fix a typo: "an.owner-approved" -> "an owner-approved".
