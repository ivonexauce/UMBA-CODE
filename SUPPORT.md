# Support — UMBA CODE

UMBA CODE is a **pre-release** public source project. Support is best-effort and
does not include a production SLA, hosted service, or guaranteed response time.

## Where to get help

| Need | Where |
| --- | --- |
| Bug in UMBA CODE | Open a [bug report](https://github.com/ivonexauce/UMBA-CODE/issues/new?template=bug-report.yml) |
| Feature or design proposal | Open a [feature request](https://github.com/ivonexauce/UMBA-CODE/issues/new?template=feature-request.yml) and wait for design review |
| Build, install, configuration, or usage question | Open a GitHub issue with the `question` label; include your OS, Bun/Node versions, commit, and the exact command |
| Security vulnerability | Follow [SECURITY.md](SECURITY.md); do **not** open a public issue |
| Commercial pilot or enterprise deployment | Contact UMBA Consulting Engineers via [umbaconsulting.com](https://umbaconsulting.com) |
| Upstream OpenCode behaviour | Use the upstream project; UMBA CODE does not control upstream releases |

## Before opening an issue

1. Read the [README](README.md), [installation documentation](docs/INSTALLATION.md),
   and the [troubleshooting notes](docs/TROUBLESHOOTING.md) where present.
2. Search existing issues, including closed ones.
3. Reproduce on the current `umba-rebrand` commit with a clean `bun install`.
4. Collect the failing command, full error text, and relevant versions. Remove
   secrets, tokens, customer data, and private repository paths.

## What is not supported

- Published binaries, packages, container images, or hosted deployments: none
  exist yet.
- Production operation, uptime, data recovery, or security certification.
- Forks and modified deployments maintained by third parties.
- Upstream OpenCode releases installed through upstream package managers.
- Requests to remove security gates or bypass review.

## Status and roadmap

Current evidence, known limitations, and production gates are recorded in the
[Phase 22 public security closure report](docs/PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md)
and the [production readiness assessment](docs/FINAL_PRODUCTION_READINESS_ASSESSMENT.md).
Public source availability is **not** production authorization.
