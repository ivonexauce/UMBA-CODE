# Security Policy — UMBA CODE

UMBA CODE is a fork of the MIT-licensed OpenCode project, maintained by UMBA
Consulting Engineers. This policy covers the UMBA CODE repository at
[`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE). It does not
speak for the upstream OpenCode project.

## Reporting a vulnerability

**Do not open a public issue containing vulnerability details, exploit steps,
credentials, customer data, or private infrastructure information.**

UMBA CODE is a public source repository. Private vulnerability reporting is
**not yet enabled** on the repository (it is tracked as a Phase 22 owner
action). Until it is enabled:

1. Use the contact form at [umbaconsulting.com](https://umbaconsulting.com) and
   ask for a private security channel. State only that you have a security
   report and the affected area; do not include the details in the first
   message.
2. A maintainer will arrange a private channel and acknowledgement.
3. If GitHub private vulnerability reporting has been enabled by the time you
   read this, use the repository's **Security → Report a vulnerability** tab
   instead.

Please include:

- the affected commit, version, package, or deployment mode;
- a concise impact statement and the prerequisites;
- reproduction steps or a proof of concept that uses **test data only**;
- whether the issue is already public or known upstream.

Do not test against production infrastructure, do not access data that is not
yours, and do not include live credentials in a report. If a real credential is
exposed, revoke it with the provider first and tell us the provider and
revocation status without sending the value.

We aim to acknowledge reports within three business days and to provide an
initial triage decision within ten business days. This is a best-effort
pre-release project, not a commercial SLA.

## Supported versions

UMBA CODE is **pre-release**. Only the current `umba-rebrand` branch is
supported for security fixes. There are no published releases, signed
binaries, container images, or hosted production services. Older commits and
third-party forks are not supported.

## Threat model

The engine is inherited from OpenCode and retains its design assumptions:

- **No sandbox.** The permission system is a user-awareness and approval
  feature, not a security boundary. Run untrusted workloads in a container or
  VM.
- **Server mode is opt-in.** Set `OPENCODE_PASSWORD` / `OPENCODE_SERVER_PASSWORD`
  when exposing the server. An unauthenticated server on a reachable interface
  is the operator's responsibility.
- **Provider data handling** is governed by the configured model provider, not
  by UMBA CODE.
- **MCP servers, plugins, and user configuration** are outside the trust
  boundary. Installing or enabling one is equivalent to running code with the
  user's privileges.
- **Deployment manifests** in this repository are templates. Production
  hardening, network policy, secret management, backups, and monitoring remain
  the operator's responsibility.

## Out of scope

| Category | Rationale |
| --- | --- |
| Server access after the operator enables server mode | Expected behaviour of the feature |
| Sandbox escapes | The permission system is not a sandbox |
| Malicious provider, MCP server, plugin, or config supplied by the user | User-controlled trust boundary |
| Findings that require a compromised host, root, or physical access | Outside the application threat model |
| Automated reports without a reproducible impact | Not actionable; may be closed |
| Upstream OpenCode vulnerabilities that do not affect UMBA CODE changes | Report upstream (see below) |

## Upstream OpenCode

If a vulnerability is in unmodified upstream OpenCode code, please also report
it to the upstream project through
[anomalyco/opencode security advisories](https://github.com/anomalyco/opencode/security/advisories/new).
The upstream policy and contact (`security@anoma.ly`) apply to upstream only.
Do not use the upstream address for UMBA CODE-specific reports.

## Repository security controls

The current control state, open owner actions, dependency and container
findings, and historical-credential disposition are recorded in:

- [Phase 22 public security closure report](docs/PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md)
- [Phase 22 GitHub governance report](docs/PHASE22_GITHUB_GOVERNANCE_REPORT.md)
- [Public repository security audit](docs/PUBLIC_REPOSITORY_SECURITY_AUDIT.md)
- [Security vulnerability register](docs/SECURITY_VULNERABILITY_REGISTER.md)

## Licence and attribution

UMBA CODE is distributed under the MIT License. Upstream OpenCode copyright and
licence text are retained in [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). The
UMBA name and marks are not licensed under MIT. See
[`docs/ATTRIBUTION.md`](docs/ATTRIBUTION.md) where present and the licensing
section of [`README.md`](README.md).
