# Releasing UMBA CODE

**Status:** release automation exists but has never published a tag, image or GitHub release.
Publication is blocked on registry ownership, deployment credentials and explicit owner authorisation.
Treat this document as the intended contract, not evidence of a shipped release. Current evidence is
tracked in [PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).

## Version scheme

| Artefact | Format | Example |
| --- | --- | --- |
| Engine image | `v<upstream version>-umba.<n>` | `v2.5.1-umba.1` |
| Gateway image | `v<semver>` from `services/gateway/package.json` | `v0.1.0` |
| Git tag / GitHub release | `v<upstream version>-umba.<n>` | `v2.5.1-umba.1` |

Engine and gateway versions move independently. Manifests pin immutable tags; `latest` is published for
convenience but must never be referenced by a Kubernetes or Compose deployment. The deploy workflow
enforces `^v[0-9]+\.[0-9]+\.[0-9]+-umba\.[0-9]+$` for the engine and `^v[0-9]+\.[0-9]+\.[0-9]+$` for the
gateway.

## Workflows

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `UMBA verify` | push to `umba-rebrand`, pull request, dispatch | Lint/typecheck/audit, application tests, gateway PostgreSQL integration, engine and gateway image builds with Trivy, Compose smoke, manifest rendering, and a real kind deployment with PVC, authentication and proxy checks |
| `UMBA release` | `v*` tag or dispatch | Re-runs focused tests and manifest checks, builds and pushes a multi-arch engine image by digest, creates the multi-arch manifest, signs it with cosign keyless OIDC, and creates the GitHub release |
| `UMBA deploy` | dispatch only | Validates immutable tags, writes the environment kubeconfig, renders and server-validates the overlay, applies it, verifies engine and gateway rollouts, and rolls both back on failure |

`UMBA release` and `UMBA deploy` are manual or tag driven. Neither runs on ordinary pushes. Every
action is pinned by commit SHA and every referenced container by digest;
`bun script/check-actions-pinned.ts` enforces the pinning in `UMBA verify`.

## Prerequisites that are not satisfied yet

- **Registry:** manifests reference `ghcr.io/umba-consulting-engineers/umba-code` and
  `ghcr.io/umba-consulting-engineers/umba-gateway`. This repository currently lives under the
  `ivonexauce` account, and `GITHUB_TOKEN` cannot push packages to another owner. Publishing needs the
  repository under the UMBA organisation or a scoped package-write token.
- **Gateway publication:** `UMBA release` currently builds and signs the engine image only. The gateway
  image is built and smoke-tested in `UMBA verify`, but a gateway release job and tag still need to be
  added before `UMBA deploy` can pin a published gateway.
- **Deployment credentials:** `UMBA deploy` requires `KUBE_CONFIG_STAGING` and `KUBE_CONFIG_PRODUCTION`
  secrets and protected GitHub Environments with required reviewers. None are configured.
- **Authorisation:** no tag, release, package or deployment may be created without explicit owner
  approval. See [PRODUCTION_HARDENING_PLAN.md](PRODUCTION_HARDENING_PLAN.md) H5 and H6.
- **Signing identity:** cosign keyless signing uses the GitHub Actions OIDC identity, so no long-lived key
  is required for a GitHub-hosted release. The remaining blockers are publication authority and the first
  authorised run; no signed artefact exists yet.

## Release checklist

1. `UMBA verify` is green on the exact commit being released.
2. `bun run check` and `cd branding && npm run check` pass locally or in CI.
3. Engine and gateway versions are chosen and recorded in the release notes.
4. The release commit is tagged and pushed only after owner authorisation.
5. `UMBA release` completes; inspect the manifest with
   `docker buildx imagetools inspect <image>:<tag>` and verify the cosign signature.
6. Deploy to staging through `UMBA deploy`, smoke-test, then promote the same immutable tags to
   production.
7. Record the run IDs and verification evidence in
   [PRODUCTION_READINESS_ASSESSMENT.md](PRODUCTION_READINESS_ASSESSMENT.md).

## Rollback

`UMBA deploy` rolls the engine and gateway Deployments back to their previous ReplicaSets when a rollout
fails. Database migrations are not automatically reversed: restore the pre-deployment backup (the base
includes the backup CronJob) or apply a reviewed down migration before retrying. See
[DEPLOYMENT.md](DEPLOYMENT.md) for backup and recovery commands.
