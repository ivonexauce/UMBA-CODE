# Releasing UMBA CODE

**Status (15 December 2026):** release automation is implemented and defaults to
a non-publishing dry run. **No tag, GitHub release, GHCR image, signed CLI
archive or public download has been published.** Publication is blocked on
registry ownership, protected GitHub Environments, signing credentials and
explicit owner authorisation. This document is the operating contract and
runbook; evidence of what has actually run is tracked in
[PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).
Governance and approval rules are in [RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md).

## 1. Version contract

| Artefact | Format | Source | Example |
| --- | --- | --- | --- |
| Engine version / Git tag / GitHub release | `v<major>.<minor>.<patch>-umba.<n>` | Explicit `workflow_dispatch` tag input | `v2.5.1-umba.1` |
| Engine image | `ghcr.io/umba-consulting-engineers/umba-code:<tag>` | Same as release tag | `v2.5.1-umba.1` |
| Gateway image | `ghcr.io/umba-consulting-engineers/umba-gateway:<tag>` | `services/gateway/package.json` version (currently `0.1.0`) | `v0.1.0` |
| CLI archives | `umba-code-cli-<version>-<target>.{tar.gz,zip}` | `script/release/package-cli.ts` | `umba-code-cli-2.5.1-umba.1-linux-x64.tar.gz` |
| Extension preview | `umba-code-browser-<version>.zip` | `script/release/package-extension.ts` | `umba-code-browser-0.1.0.zip` |

Targets: `linux-x64`, `linux-arm64`, `darwin-arm64`, `darwin-x64`,
`windows-x64` (Windows archive is a `.zip`, others `.tar.gz`). Engine and
gateway versions move independently; `gateway_tag` is optional on dispatch but
must equal the package version if supplied. Tags are immutable; `latest` is
published only on publish and must never be referenced by manifests. Desktop
and mobile artifacts are omitted because they are not signed/distributable.
`packages/cli-rs` does not ship. UMBA builds disable auto-update
(`packages/cli/src/version.ts` + `services/updater.ts`).

## 2. Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `UMBA verify` (`.github/workflows/umba-verify.yml`) | Push to `umba-rebrand`, PR, manual | 7 jobs: lint/typecheck/action pinning/actionlint/dependency audit; application tests incl. branding, docs, web, console, extension, mobile, gateway, evals self-test + real attempt, release tooling tests; required gateway PostgreSQL integration; engine/gateway image builds + Compose smoke + container scanning; kind deployment; Compose/Helm/Kustomize/kubeconform; Gitleaks + Trivy filesystem/container scans |
| `UMBA release` (`.github/workflows/umba-release.yml`) | `v*` tag push (always dry-run) or manual dispatch | Plan → preflight → verify candidate → native image builds for engine/gateway × amd64/arm64 → CLI matrix on 5 native runners → extension archive → bundle assembly/verification → optional publish job |
| `UMBA web deploy` (`.github/workflows/umba-web-deploy.yml`) | Manual dispatch only | Tests/builds website, console, docs and hosting config; builds a static bundle + manifest; dry-run by default; deploys over SSH only with confirmation/approval/secrets; probes hosts |
| `UMBA deploy` (`.github/workflows/umba-deploy.yml`) | Manual dispatch only | Validates immutable tags, requires typed `DEPLOY`, protected environment and kubeconfig secrets, renders and server-validates overlay, applies, waits for engine + gateway rollouts, rolls both back on failure |
| `UMBA evals` (`.github/workflows/umba-evals.yml`) | Manual dispatch or weekly schedule | Runs agent harness tests + deterministic self-test (never PASS) and model-backed policy evaluation when `UMBA_EVAL_*` credentials are configured; otherwise records status BLOCKED and skipped cases |

Every action is pinned by full commit SHA, container actions by digest, and
the engine/gateway runtime base images (`debian:bookworm-slim`,
`oven/bun:1.4.5`) by multi-arch index digest;
`script/check-actions-pinned.ts` and actionlint run in CI. All publishing and
deploying jobs have least-privilege permissions.

## 3. Dry-run release (safe, no publication)

Run `UMBA release` via `workflow_dispatch` with:

- `tag`: e.g. `v2.5.1-umba.1` (must match `^v[0-9]+\.[0-9]+\.[0-9]+-umba\.[0-9]+$`)
- `publish`: `false` (default)
- `confirm`: empty
- `require_signing`: `false` (default; set `true` only to test fail-closed
  signing hooks with credentials present)

Tag pushes to `v*` are automatically dry-run and never publish, even if
confirmation fields are present. A dry run:

1. **plan** validates tag, gateway tag, publish/confirm/signing policy
   (`script/release/plan.ts`) and writes outputs.
2. **preflight** checks repository owner vs registry owner, protected `release`
   environment and existing release. On dry-run, blockers are printed as
   `::warning::` lines and the job still succeeds so the rest of the pipeline
   can be validated; they remain visible in the log.
3. **verify** installs frozen workspace deps, runs `bun run check`,
   `licenses:check`, release tooling tests, action pinning, actionlint,
   bridge/MCP/DevOps/gateway/website/console/mobile/docs/web tests, extension
   tests/build, Helm lint and production Kustomize render.
4. **image** builds engine binaries natively and builds native linux/amd64 and
   linux/arm64 images for `umba-code` and `umba-gateway`; dry-run loads them
   locally and records image IDs (`script/release/image-meta.ts`); no push/login.
5. **cli** builds native binaries on `ubuntu-24.04`, `ubuntu-24.04-arm`,
   `macos-15`, `macos-26-intel`, `windows-2025`; packages deterministic archives
   with LICENSE, NOTICE, THIRD_PARTY_NOTICES.md, `licenses/inventory.json`,
   `licenses/sbom.cdx.json`; without signing secrets archives are marked
   `signed: false` and a skip message is printed; runs clean install, version,
   help, serve auth, upgrade guard, in-place upgrade and uninstall smoke
   (`script/release/smoke-cli.ts`).
6. **extension** tests/builds and produces a deterministic preview ZIP with
   `--check-reproducible`.
7. **image-manifest** reports dry-run image metadata and creates nothing.
8. **assemble** downloads artifacts, writes `release-manifest.json` with
   `dryRun: true`, `publicationAuthorized: false`, artifacts/images/checksums,
   writes `SHA256SUMS`, adds `DRY-RUN.txt`, runs `verify-artifacts.ts` and
   uploads the `release-bundle` workflow artifact (14 days).
9. **publish** is skipped (`if: publish == 'true'`).

Dry-run success proves plumbing and packaging. It is **not** a published
release and its unsigned artifacts must never be presented as downloadable
production builds.

## 4. Publishing a release (requires authorisation)

Publishing requires **all** prerequisites in §5 and §6 plus explicit written
owner authorisation for the specific tag. Dispatch `UMBA release` with:

- `tag`: `v<version>-umba.<n>`
- `gateway_tag`: optional; leave empty or match `services/gateway/package.json`
- `publish`: `true`
- `confirm`: exactly `PUBLISH <tag>` (e.g. `PUBLISH v2.5.1-umba.1`)
- `require_signing`: ignored/forced true when `publish=true`

Behaviour on publish:

1. Preflight fails closed if repository owner doesn't match
   `umba-consulting-engineers`, `release` environment has no required reviewer,
   or a GitHub release for the tag already exists (tag collision). It also
   requires `RELEASE_PREFLIGHT_TOKEN` if default `GITHUB_TOKEN` cannot read
   environment protection.
2. Images are built on native runners with `provenance: true`, `sbom: true`,
   pushed by digest to GHCR, then `image-manifest` creates multi-arch manifests
   for `:tag` and `:latest` and signs the index digest with cosign keyless OIDC
   (`docker buildx imagetools create` + `cosign sign --yes`).
3. Signing is mandatory (`require_signing=true`):
   - macOS binaries: `script/release/sign-macos.sh` imports the Developer ID
     certificate into a temp keychain, codesigns with hardened runtime +
     entitlements, verifies; `script/release/notarize-macos.sh` submits a zip
     containing the extracted signed binary to `notarytool --wait` and requires
     status `Accepted`; metadata records `notarized: true`.
   - Windows binary: `script/release/sign-windows.ps1` imports the base64 PFX
     to a temp directory, signs with `signtool` SHA-256 + RFC 3161 timestamp and
     requires `Get-AuthenticodeSignature` status `Valid`.
   - Any missing secret or failed signing/notarisation aborts the job.
4. CLI archives are packaged with `--signed` when `require_signing=true`.
5. `assemble` requires `--publish`; manifest records exact dashes/digests and
   `verify-artifacts.ts --forbid-dry-run --require-signed` enforces no dry-run
   marker, all CLI metadata signed, and 4 image builds with digests.
6. **publish** job runs in `environment: release`, re-runs publish preflight,
   signs `SHA256SUMS` with cosign keyless (`SHA256SUMS.bundle`) and Linux GPG
   hook (`SHA256SUMS.asc`, requires `LINUX_GPG_PRIVATE_KEY` and
   `LINUX_GPG_KEY_ID`), verifies the bundle with `--require-signed
   --require-blob-signature`, verifies the blob signature with `cosign
   verify-blob` against the workflow identity, writes release notes and creates
   a non-draft GitHub release attaching the bundle files.

## 5. Blockers that must be resolved first

### 5.1 GHCR ownership resolution runbook

The workflows, Compose, Kustomize and Helm target
`ghcr.io/umba-consulting-engineers/umba-code` and
`ghcr.io/umba-consulting-engineers/umba-gateway`. The private repository
currently lives at `ivonexauce/UMBA-CODE`; `GITHUB_TOKEN` can only push packages
to the repository owner namespace, and `umba-consulting-engineers` returns 404
for the authenticated user (`gh api user/orgs` is empty). This is an owner/admin
action, not something a workflow can fix:

1. Confirm the GitHub organisation `umba-consulting-engineers` exists (create it
   under UMBA's control if needed) and that the owner account has permission to
   create repositories and packages in it.
2. Transfer or re-create the private repository under the organisation (or, if
   the registry namespace must change, update `IMAGE`/`GATEWAY_IMAGE` in
   `umba-release.yml`, `umba-deploy.yml`, Compose/Kustomize/Helm manifests and
   release/docs references together; the preflight checks `REGISTRY_OWNER`).
3. Grant package write to the repository's Actions workflow (`packages: write`
   is already set in the image/manifest jobs) and ensure the organisation allows
   GitHub Actions to create/publish packages and OIDC keyless signing (for
   cosign). If organisation policy requires restricted package creation, add the
   repository as an allowed publisher in package settings.
4. Enable "Allow GitHub Actions to create and approve pull requests" only if
   needed for other workflows; release publishing does not require it.
5. Verify with a dry run (`publish=false`) that preflight reports
   `ownerMatches=true` and (once environments exist) `environmentVerified=true`;
   the first publish must still be separately authorised.
6. Never fall back to pushing images to the personal `ivonexauce` namespace
   unless the owner explicitly changes the registry contract and all manifests.

### 5.2 Protected GitHub Environments

Create these environments with required reviewers (and ideally
`prevent_self_review` and deployment branch restrictions to `umba-rebrand` and
release tags):

| Environment | Used by |
| --- | --- |
| `release` | `UMBA release` publish job, image signing verification |
| `staging` | `UMBA deploy` staging |
| `production` | `UMBA deploy` production |
| `web-production` | `UMBA web deploy` deploy job |

`script/release/check-environment.ts` calls
`GET /repos/{owner}/{repo}/environments/{name}` and requires a
`required_reviewers` protection rule with at least one reviewer; any error or
missing rule fails closed. Note: while the repository is private on a plan that
does not include environment protection, the API may return 403 ("Upgrade to
GitHub Pro or make this repository public"). The release remains blocked in
that case; do not remove the check.

Configure `RELEASE_PREFLIGHT_TOKEN` (repo or `release` environment secret) as a
token that can read environment protection if the default `GITHUB_TOKEN`
cannot. Also configure repository secrets listed in §6.

### 5.3 Signing credentials (repository/environment secrets)

| Secret | Required for | Format / notes |
| --- | --- | --- |
| `APPLE_SIGNING_CERTIFICATE` | macOS sign | base64 of Developer ID Application `.p12` |
| `APPLE_SIGNING_CERTIFICATE_PASSWORD` | macOS sign | `.p12` password |
| `APPLE_NOTARY_KEY_ID` | macOS notarise | App Store Connect API key id |
| `APPLE_NOTARY_ISSUER_ID` | macOS notarise | API issuer UUID |
| `APPLE_NOTARY_KEY` | macOS notarise | base64 of `AuthKey_<id>.p8` |
| `WINDOWS_SIGNING_CERTIFICATE` | Windows sign | base64 of Authenticode `.pfx` |
| `WINDOWS_SIGNING_CERTIFICATE_PASSWORD` | Windows sign | `.pfx` password |
| `LINUX_GPG_PRIVATE_KEY` | checksum signing | base64 armored private key |
| `LINUX_GPG_KEY_ID` | checksum signing | key id/fingerprint |
| `UMBA_EVAL_API_KEY` | live evals | approved provider key (never printed) |
| `UMBA_EVAL_MODEL` | live evals | approved model name |
| `UMBA_EVAL_BASE_URL` | live evals (optional) | OpenAI-compatible base URL |

Signing hooks deliberately skip with an explicit message when
`UMBA_REQUIRE_SIGNING` is not `true` (dry-run/default), but fail closed on
publish. Local fail-closed behaviour is tested by
`bash script/release/test-signing-hooks.sh` (Windows hook verified only when
`pwsh` is available).

### 5.4 Authorisation

No tag, release, package publication or deployment may be created without
explicit owner approval (see [RELEASE_GOVERNANCE.md](RELEASE_GOVERNANCE.md)).
Current blockers: registry ownership, environments, signing credentials,
provider keys, cluster/DNS/hosting secrets and owner approval. Until resolved,
only dry runs are permitted.

## 6. Release checklist

1. `UMBA verify` green on the exact commit (`Lint/typecheck/audit`, `Application
   tests`, `Gateway PostgreSQL integration`, `Container images and Compose`,
   `Kubernetes deployment (kind)`, `Compose/Kubernetes/Helm manifests`,
   `Secret and vulnerability scan`).
2. `UMBA release` dry-run green on the same commit; inspect the `release-bundle`
   artifact (`release-manifest.json`, `SHA256SUMS`, `DRY-RUN.txt`, archive
   contents). Record run ID in the assessment.
3. Confirm §5.1 ownership, §5.2 environments and §5.3 secrets are ready; dry-run
   preflight should show no blockers.
4. Obtain explicit owner authorisation for the tag and gateway version.
5. Dispatch publish with the exact tag, `publish=true`, `confirm=PUBLISH <tag>`
   and approve the `release` environment deployment.
6. Verify the published release:
   - `cosign verify --certificate-identity-regexp
     'https://github.com/<owner>/<repo>/.github/workflows/umba-release.yml@'
     --certificate-oidc-issuer https://token.actions.githubusercontent.com
     ghcr.io/umba-consulting-engineers/umba-code:<tag>` (and gateway);
   - `cosign verify-blob --bundle SHA256SUMS.bundle … SHA256SUMS`;
   - `gpg --verify SHA256SUMS.asc SHA256SUMS` when GPG key is published;
   - `sha256sum -c SHA256SUMS` (or `shasum -a 256 -c` on macOS);
   - macOS `codesign --verify --strict --verbose=2` and
     `xcrun stapler validate`/Gatekeeper check on a downloaded build; Windows
     `Get-AuthenticodeSignature` shows `Valid` and timestamped; Linux executable
     bit preserved after tar extraction.
   - From a clean environment with Docker + cosign:
     `bun script/release/verify-published.ts --manifest release-manifest.json`
     (refuses dry-run manifests, checks GHCR manifest digests match per-arch
     digests, verifies cosign signatures for both images, pulls both images and
     runs the Compose production-overlay smoke with auth/gateway checks).
7. Only after asset URLs and checksums are verified, update
   `apps/website/src/downloads.json` with real HTTPS URLs, sizes, checksums and
   signatures and change statuses from planned/preview to available. Keep
   `available: false` until then.
8. Deploy to staging via `UMBA deploy` (protected `staging` environment,
   `KUBE_CONFIG_STAGING`), smoke-test, then promote the same immutable tags to
   production (protected `production` environment, `KUBE_CONFIG_PRODUCTION`).
   Production deployment requires its own authorisation.
9. Update [PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md)
   with run IDs, digests, verification outputs and any residual risks.

## 7. Rollback and incident handling

- `UMBA deploy` rolls both `umba-code` and `umba-gateway` Deployments back to
  their previous ReplicaSets on failure. Database migrations are not
  automatically reversed: restore the pre-deployment backup or apply a reviewed
  down migration before retrying. See [DEPLOYMENT.md](DEPLOYMENT.md) and
  [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).
- Published tags/images/archives are immutable: never move a tag or overwrite an
  asset. Withdraw a bad release via an owner-approved advisory/new patch version
  and follow [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §4.2.
- Static web releases keep prior `/srv/umba/releases/<sha>/` directories and
  can be rolled back by repointing symlinks or redeploying a previous commit;
  `/srv/umba/downloads` is never modified by web deploys.
- Credential exposure triggers immediate rotation per
  [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §4.3; signing keys are provisioned
  only as protected GitHub secrets and are never written to the repository.
- On a degraded/untrusted runner or workflow, disable the workflow, rotate
  environment secrets, review recent runs and re-verify before resuming.
