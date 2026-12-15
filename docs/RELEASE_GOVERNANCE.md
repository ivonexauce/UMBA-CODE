# UMBA CODE — Release Governance

**Status:** governance policy and workflow gates are defined in source. No tag,
GitHub release, container image, signed installer or public deployment has been
published. Current verification evidence is recorded in
[PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).

This document defines who may approve what, which evidence is required before a
release or deployment, and how release decisions are recorded. It applies to
every UMBA CODE release train, container image, CLI archive, extension archive,
website/docs deployment and production change.

## 1. Authority and decision rights

| Decision | Who may approve | Current status |
| --- | --- | --- |
| Repository visibility change | Repository owner (explicit, separate written authorisation) | Private; no change authorised |
| Publish a Git tag / GitHub release | Repository owner + protected `release` environment reviewer(s) | Not authorised; environment not configured |
| Publish engine/gateway images to GHCR | Repository owner + protected `release` environment reviewer(s) | Blocked: repository owner `ivonexauce` does not own `ghcr.io/umba-consulting-engineers/*` |
| Sign with Apple / Windows / GPG keys | Owner of the signing identity | Credentials not provisioned |
| Deploy staging/production (`UMBA deploy`) | Protected `staging` / `production` environment reviewer(s) | Environments, kubeconfig secrets and cluster not configured |
| Deploy static web hosts (`UMBA web deploy`) | Protected `web-production` environment reviewer(s) + DNS/hosting owner | DNS not changed; secrets and environment not configured |
| Emergency rollback / release yank | Incident commander + repository owner (can be retrospective for active SEV1/SEV2 containment) | Runbook in [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) |
| Waive a gate | Never silently; a written, time-boxed exception approved by owner and recorded in the readiness assessment | No exceptions exist |

AI agents and automation must never approve their own release or deployment.
The workflow jobs that publish run only after an explicit `workflow_dispatch`
with the typed confirmation string and an environment protected by required
reviewers (`script/release/check-environment.ts` fails closed otherwise).

## 2. Versioning contract

| Artefact | Format | Source of truth | Example |
| --- | --- | --- | --- |
| Engine version / Git tag / GitHub release | `v<major>.<minor>.<patch>-umba.<n>` | `workflow_dispatch` input tag (tag pushes are dry-run only) | `v2.5.1-umba.1` |
| Engine container image | `ghcr.io/umba-consulting-engineers/umba-code:v<version>-umba.<n>` | Same tag as release | `ghcr.io/umba-consulting-engineers/umba-code:v2.5.1-umba.1` |
| Gateway container image | `ghcr.io/umba-consulting-engineers/umba-gateway:v<semver>` | `services/gateway/package.json` | `v0.1.0` |
| CLI archive | `umba-code-cli-<engine-semver>-umba.<n>-<os>-<arch>.<tar.gz|zip>` | `script/release/package-cli.ts` | `umba-code-cli-2.5.1-umba.1-linux-x64.tar.gz` |
| Chrome extension preview | `umba-code-browser-<semver>.zip` | `extensions/chrome/manifest.json`, packaged deterministically | `umba-code-browser-0.1.0.zip` |

Rules:

- Engine and gateway versions move independently. Gateway tag defaults to the
  current `services/gateway/package.json` version and must not be overridden to a
  different value; publishing the same gateway version again is refused by the
  existing-release check for tags and must not be forced.
- Tags, manifest digests and published release assets are immutable. Never
  delete and re-push a tag or overwrite a published archive.
- `latest` is moved only by an authorised publishing run and is never referenced
  by Compose, Kustomize or Helm; deployments pin immutable tags validated by
  `umba-deploy.yml` (`^v…-umba\.n$` for engine, `^v…$` for gateway).
- Technical identifiers (`opencode`, `@opencode/*`, config/API paths) stay
  unchanged for upstream compatibility; product identity is UMBA CODE.
- Desktop and mobile are omitted from every release bundle until signed
  pipelines exist. The Chrome extension archive is preview channel only.
- Auto-update is disabled in UMBA CLI builds (`packages/cli/src/version.ts`
  detects `-umba` versions and `updater.ts`/`upgrade.ts` refuse all update
  checks) until an approved UMBA feed and signing process exist.

## 3. Release channels

| Channel | Source | Signed | Availability today |
| --- | --- | --- | --- |
| Source (private branch `umba-rebrand`) | Git | Unsigned commits | Available to authorised collaborators only |
| CI dry-run artifact | `UMBA release` workflow artifact | Unsigned, labelled `DRY-RUN.txt` and `dryRun: true` in manifest | Not published; no channel URL |
| Stable release (GitHub release + GHCR images + CLI archives) | `UMBA release` publish path | cosign keyless images, macOS Developer ID + notarisation, Windows Authenticode, Linux GPG on checksum manifest | **Not yet available** — gated on owner authorisation, registry ownership, protected environment and signing credentials |
| Chrome extension preview | Source build / deterministic ZIP attached to a future release | Unsigned preview | Load unpacked in Chrome 116+ from source; not on Chrome Web Store |
| Public download centre | `downloads.code.umbaconsulting.com` | n/a | Not deployed (NXDOMAIN); catalogue currently 0 available / 1 preview / 6 planned |
| Website / docs / console | `code.`, `docs.code.`, `app.code.umbaconsulting.com` | n/a | Not deployed (NXDOMAIN); hosting configuration and dry-run workflow prepared only |

The public website catalogue (`apps/website/src/downloads.json`) must keep a
platform non-available until a real, tested, signed artifact exists at an HTTPS
URL with matching SHA-256 and byte size. A release tag alone does not make a
download available; verify the uploaded asset first.

## 4. Release approval gates

A publishing run requires all of the following evidence on the exact commit
being released:

1. **Verification is green:** the `UMBA verify` workflow passes on the release
   commit, including lint/typecheck, unit/integration tests, PostgreSQL
   integration, image build + Compose smoke + container scans, kind deployment,
   manifest validation, secret scan and filesystem scan. Failed runs are fixed,
   not ignored.
2. **Release dry-run is green:** `UMBA release` has been dispatched with
   `publish=false` (default) on the same commit (or on a commit with no
   code/workflow delta), producing the full bundle, checksums, manifest and
   verification pass without publishing.
3. **Preflight passes on publish:** `script/release/preflight.ts --publish`
   confirms the repository owner matches the registry namespace, the protected
   `release` environment exists with required reviewers, and no release for the
   tag already exists. Any blocker fails closed.
4. **Inputs are correct:** explicit tag matching `v<semver>-umba.<n>`,
   `publish=true`, typed confirmation `PUBLISH <tag>`, and automatic
   `require_signing=true`.
5. **Environment approval:** a reviewer on the protected `release` environment
   approves the `publish` job. Self-review should be prevented where the plan
   permits; if the repository plan does not support environment protection the
   release remains blocked.
6. **Registry ownership is resolved:** repository lives under the UMBA
   organisation (or an owner matching `REGISTRY_OWNER`) with package write
   permission for `umba-code` and `umba-gateway`.
7. **Signing is real:** macOS binaries signed with a Developer ID Application
   certificate and notarised (`APPLE_SIGNING_CERTIFICATE`,
   `APPLE_SIGNING_CERTIFICATE_PASSWORD`, `APPLE_NOTARY_KEY_ID`,
   `APPLE_NOTARY_ISSUER_ID`, `APPLE_NOTARY_KEY`); Windows binaries Authenticode
   signed and timestamped (`WINDOWS_SIGNING_CERTIFICATE`,
   `WINDOWS_SIGNING_CERTIFICATE_PASSWORD`); checksum manifest signed with
   cosign keyless OIDC and a Linux GPG hook (`LINUX_GPG_PRIVATE_KEY`,
   `LINUX_GPG_KEY_ID`). Signing hooks skip only when not required; on publish
   they fail closed on any missing secret or failed verification.
8. **Owner authorisation:** explicit written owner approval to publish the
   specific tag. Until then the dry-run remains the only permitted execution.

The publish job re-runs the preflight inside the protected environment, signs
the bundle and verifies it with `verify-artifacts.ts --forbid-dry-run
--require-signed --require-blob-signature` and `cosign verify-blob` before
creating the GitHub release.

### Dry-run versus publish

| Behaviour | Dry-run (`publish=false`, default; also all tag pushes) | Publish (`publish=true` + typed confirmation) |
| --- | --- | --- |
| Runs on | `workflow_dispatch` or push of a `v*` tag | `workflow_dispatch` only |
| Preflight blockers | Printed as warnings; job succeeds with blockers visible | Job fails |
| Images | Built and loaded locally on native runners; digest/id recorded in metadata, no push, no manifest, no signature | Pushed by digest per arch, multi-arch manifests created, cosign keyless signed |
| CLI archives | Built for all five targets; unsigned unless `require_signing=true` | Built, signed/notarised where applicable, verified; signing failures block |
| Extension | Deterministic preview ZIP | Deterministic preview ZIP (still preview channel) |
| Bundle | Manifest has `dryRun: true`, `DRY-RUN.txt` added, uploaded as workflow artifact only | Manifest has `dryRun: false` with published digests; GitHub release created |
| Signing policy | Optional (`require_signing` input exists for testing) | Implicitly required |
| GitHub release / tags | Never | Created with tag, notes and assets |
| Protected environment | Not required | `release`, rechecked before publish |
| `latest` tag | Never moved | Moved with the versioned manifest |

## 5. Signing and secret ownership

| Identity | Used for | Storage rule | Current status |
| --- | --- | --- | --- |
| GitHub Actions OIDC / cosign keyless | Image signatures, `SHA256SUMS.bundle` blob signature | No long-lived key | Workflow wired; never executed on publish |
| Apple Developer ID Application + App Store Connect API key | macOS CLI codesign + notarisation | GitHub Environment secrets; imported into ephemeral keychain; deleted on exit | **BLOCKED** — no certificate or notary key |
| Windows Authenticode certificate | Windows CLI signing | GitHub Environment secret; decoded to temp PFX; deleted on exit | **BLOCKED** — no certificate |
| Linux GPG key | Detached `SHA256SUMS.asc` | GitHub Environment secret; imported into temp `GNUPGHOME`; deleted on exit | **BLOCKED** — no key |
| Chrome Web Store developer account | Extension distribution | Not in repository | **BLOCKED** — preview only |
| `RELEASE_PREFLIGHT_TOKEN` (optional) | Read environment protection when default `GITHUB_TOKEN` lacks permission | Environment/repository secret; fallback `GITHUB_TOKEN` | Not configured; publish fails closed without environment access |
| `UMBA_EVAL_API_KEY`, `UMBA_EVAL_MODEL`, `UMBA_EVAL_BASE_URL` | Live model-backed policy eval | Repository secret/var; never printed; reports contain only hashes | Not configured; evals status BLOCKED |

Secrets must never be committed, echoed in logs, written into artifacts or
reports, or passed to untrusted pull requests. Workflows use least privilege
(`contents: read` by default; `packages: write`/`id-token: write` only in image
and publish jobs). Workflow actions are pinned by commit SHA and container
actions by digest; `script/check-actions-pinned.ts` and actionlint run in CI.

## 6. Deployment and web release gates

- `UMBA deploy` is manual-only, validates immutable tags, requires the typed
  confirmation `DEPLOY`, writes a kubeconfig only from environment secrets,
  renders and server-dry-runs the overlay, applies, waits for both engine and
  gateway rollouts and rolls both back on failure. It requires protected
  `staging`/`production` environments and `KUBE_CONFIG_STAGING` /
  `KUBE_CONFIG_PRODUCTION`. None are configured; no production deployment is
  authorised.
- `UMBA web deploy` is manual-only, dry-run by default. A real deploy requires
  `deploy=true`, typed confirmation `DEPLOY`, `web-production` environment
  approval, SSH host/key/known-hosts secrets and a post-deploy probe of all four
  hosts. DNS changes remain a separate owner-authorised step.
- Database migrations are not automatically reversed by `rollout undo`; back up
  before every upgrade and follow [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md)
  for rollback and restore.

## 7. Evidence retention and audit

- Every dry-run and publish run keeps its workflow run ID, commit SHA and
  result in the readiness assessment. Failed runs are retained and linked, not
  hidden.
- Dry-run release bundles are workflow artifacts retained 14 days; published
  assets are retained on the GitHub release. The release manifest records commit,
  repository, tags, artifact sizes/SHA-256, signature status, image digests and
  omitted platforms.
- `SHA256SUMS` covers every bundle file except itself and signatures;
  `verify-artifacts.ts` rejects missing, extra, tampered, unsigned-on-publish or
  dry-run-on-publish bundles.
- Registry images carry OCI revision/version labels, provenance attestations
  and SBOM attestations on publish.
- No release, exception or waiver is valid without a recorded owner decision.

## 8. Current governance blockers

| Blocker | Required resolution |
| --- | --- |
| Repository owner `ivonexauce` ≠ registry namespace `umba-consulting-engineers` | Transfer/fork into the UMBA organisation or create the organisation-owned repository and grant package write; preflight enforces this |
| No protected GitHub Environments | Create `release`, `staging`, `production`, `web-production` with required reviewers (repository plan currently rejects protection API; owner action needed) |
| No signing credentials | Provision Apple Developer ID/notary key, Windows Authenticode certificate, Linux GPG key, Chrome Web Store account |
| No approved publication | Owner must explicitly authorise a specific tag and image publication after gates pass |
| No DNS/hosting authorisation or host secrets | Owner authorisation, DNS records for four subdomains, host bootstrap per `deploy/web/README.md` |
| Branch unprotected, commits unsigned | Repository admin enables branch protection/ruleset and commit signing; historical commits remain unsigned |
| Model-backed evals blocked | Provide approved provider credentials and data-handling decision |

Until these are resolved, UMBA CODE remains **NO-GO for public production
launch** and **CONDITIONAL GO for a controlled source-based private pilot**
under the conditions in
[PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).

## Phase 5 prepared documents (decision-ready, not executed)

| Document | Purpose |
|---|---|
| [GITHUB_GOVERNANCE.md](GITHUB_GOVERNANCE.md) | GitHub plan requirements, branch protection, environment reviewers, org ownership, commands and safe execution procedure |
| [ORG_MIGRATION.md](ORG_MIGRATION.md) | `umba-consulting-engineers` org migration plan: ownership, teams, GHCR, secrets, rollback |
| [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) | Controlled release checklist: versioning, signing, publishing, security approval, deployment authorization |
| [OWNER_DECISION_REGISTER.md](OWNER_DECISION_REGISTER.md) | Every external dependency: owner, cost, authorization required, current state |
| [OPERATIONS.md](OPERATIONS.md) | Infrastructure handover: Compose, Kubernetes, Helm, PostgreSQL backup, storage, secrets, monitoring, TLS/DNS, DR, rollback |
| [SECURITY_VULNERABILITY_REGISTER.md](SECURITY_VULNERABILITY_REGISTER.md) | Vulnerability register: 41 dependency HIGH, 118 container HIGH, severity/exploitability, remediation, risk acceptance |
