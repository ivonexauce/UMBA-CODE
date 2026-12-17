# Contributing to UMBA CODE

UMBA CODE is a public, pre-release fork of the MIT-licensed OpenCode project,
maintained by UMBA Consulting Engineers. Contributions are welcome, but this is
not the upstream OpenCode repository: please do not open UMBA CODE pull requests
against `anomalyco/opencode`, and do not present UMBA branding as an official
OpenCode release.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md) and to
license your contribution under the MIT License.

## Where contributions are most useful

- Bug fixes with a reproducible test case
- Tests, documentation, accessibility, and developer-experience improvements
- Security hardening that preserves the documented threat model
- Provider, LSP, formatter, and environment fixes that do not change product
  direction
- Deployment-manifest fixes that keep the existing security posture

Large features and UI changes need design review before implementation. Open a
feature request and wait for a maintainer decision; unsolicited large PRs may be
closed.

## Branch and pull-request workflow

1. Branch from the current `umba-rebrand` branch.
2. Keep the change focused. Do not mix formatting, dependency updates, and
   behaviour changes in one PR.
3. Open the PR against **`ivonexauce/UMBA-CODE:umba-rebrand`**.
4. Use a conventional title: `type(scope): summary`, where `type` is one of
   `feat`, `fix`, `docs`, `chore`, `refactor`, or `test`.
5. Complete the pull-request template, including the security and licence
   checklist.
6. Wait for all `UMBA verify` jobs to pass and for maintainer review. Do not
   merge on a red or pending run.

Branch protection and required reviews are being enabled as a Phase 22 owner
action. Until they are enforced by GitHub, maintainers must apply the same rules
manually: no direct pushes to `umba-rebrand`, no force-push, and no merge
without green checks.

### Required checks

Every PR must pass all jobs in the `UMBA verify` workflow:

| Job | What it proves |
| --- | --- |
| Compose, Kubernetes and Helm manifests | Manifests render and validate |
| Lint, typecheck and dependency audit | Workspace lint/typecheck, licence inventory, action pinning, workflow syntax, CRITICAL dependency gate |
| Application tests | Package, app, gateway, extension, eval-harness, and documentation tests |
| Core package tests | Full `packages/core` suite with Node on `PATH` and a 30s timeout |
| Gateway PostgreSQL integration | PostgreSQL adapter integration |
| Container images and Compose | Images build, run read-only, fail closed without credentials, and pass the CRITICAL image gate |
| Kubernetes deployment (kind) | Manifests deploy and become ready in a real kind cluster |
| Secret and vulnerability scan | Gitleaks plus filesystem CRITICAL gate and HIGH report |

The workflow definitions are the source of truth. A check is required only when
the branch-protection/ruleset configuration says so; the list above is the
intended set for the Phase 22 owner action.

## Local development

UMBA CODE requires the Bun version in the `packageManager` field of
[`package.json`](package.json) (currently Bun 1.4.5) or newer, plus Node.js on
`PATH` for the core/MCP/PTY tests.

```bash
bun install
bun run check                 # lint + typecheck
bun run licenses:check        # licence inventory/SBOM freshness
bun script/check-actions-pinned.ts
```

Run tests from the affected package rather than the repository root:

```bash
(cd packages/core && bun test --timeout 30000)   # Node must be on PATH
(cd services/gateway && bun test)
```

`cd packages/core && bun run test` uses the project’s isolated test runner, which
also enforces a 30-second timeout and a clean HOME. Either form is acceptable
locally; hosted CI runs the direct `bun test --timeout 30000` command.

Follow package-specific instructions in nearby `AGENTS.md` files. The desktop
package has no automated test suite by policy; use its guardrails script and
manual app verification. After changing the public Protocol or Server `HttpApi`,
regenerate the client from `packages/client`; never edit generated client files
directly.

## Dependency and container changes

- Update `bun.lock` with `bun install`; do not hand-edit it.
- Regenerate `licenses/inventory.json`, `licenses/sbom.cdx.json`, and
  `THIRD_PARTY_NOTICES.md` with `bun run licenses:inventory`, then verify with
  `bun run licenses:check`.
- Do not raise or bypass an audit/scan gate to make a PR green. If a finding is
  a false positive, document the advisory ID, resolved version, and why the
  range does not apply.
- Container base-image changes must keep digest pinning and be rescanned by the
  hosted image job.

## Security and secrets

- Never commit credentials, private keys, customer data, or live tokens.
- Use the placeholder-only `.env.example`; do not add a real `.env`.
- Report vulnerabilities through the private route in [SECURITY.md](SECURITY.md),
  not through a public issue.
- If you discover a historical credential in the repository, do not test it or
  copy it into an issue/PR. Notify a maintainer and the provider.

## Upstream synchronization

Inherited upstream code and workflows are governed by the
[upstream synchronization policy](docs/UPSTREAM_SYNC_POLICY.md). In short:
`origin` is upstream and is never pushed to; `umba` is the only push target;
upstream workflows must remain gated to `anomalyco/opencode` unless the owner
explicitly adopts them; branding, notices, and the MIT licence must survive
every merge.

## Pull-request expectations

- Explain the problem, the fix, and how you verified it.
- Include a regression test for behaviour changes.
- For UI changes, include before/after screenshots or a recording.
- Keep AI-assisted descriptions short and factual. You are responsible for
  understanding and testing the change.
- Do not include unrelated generated files or dependency churn.

## Issues

Use the bug-report or feature-request template. Blank issues are disabled.
Support and how-to questions should use [SUPPORT.md](SUPPORT.md). Security
reports must not be filed as issues.

## Licence and attribution

UMBA CODE is MIT licensed. The upstream OpenCode copyright and licence text are
retained in [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). UMBA additions are
Copyright (c) 2026 UMBA Consulting Engineers. “UMBA”, “UMBA CODE”, and the UMBA
lion mark are trademarks of UMBA Consulting Engineers and are not licensed under
MIT. “OpenCode” remains the upstream project name and does not imply upstream
endorsement.
