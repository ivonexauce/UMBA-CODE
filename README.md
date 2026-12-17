<p align="center">
  <img src="branding/generated/og.png" alt="UMBA CODE — Your AI Engineering Workforce" width="640" />
</p>

<p align="center">
  <strong>Your AI Engineering Workforce.</strong><br />
  A local-first AI engineering and DevOps platform by UMBA Consulting Engineers, built on the MIT-licensed
  OpenCode engine.
</p>

---

## Project status — 17 December 2026

UMBA CODE is **pre-release** and not yet a distributable production product:

- **Source available:** the implementation is public on the `umba-rebrand` branch of
  [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) under the MIT License. Public source
  availability is not production authorization and does not imply a support contract.
- **CLI:** available today by building from source with Bun 1.4.5. The release workflow builds native
  archives for linux-x64, linux-arm64, darwin-arm64, darwin-x64 and windows-x64 in a non-publishing dry
  run; no signed binary, package-manager release or update feed is published. Auto-update is disabled in
  UMBA builds.
- **Desktop / mobile:** desktop has a locally verified macOS arm64 debug build; Windows/Linux builds,
  installers, signing and notarisation are not done. Mobile exists as Capacitor shell configuration only.
- **Chrome extension:** preview only — build and load unpacked in Chrome 116+. Not on the Chrome Web Store.
- **Website / download centre:** static source in `apps/website` and a generated docs site in `apps/docs`;
  the catalogue publishes **zero** available artefacts (1 preview, 6 planned). Hosting configuration and a
  dry-run deployment workflow exist in `deploy/web/`, but the public hostnames
  (`code.umbaconsulting.com`, `app.code.umbaconsulting.com`, `docs.code.umbaconsulting.com`,
  `downloads.code.umbaconsulting.com`) do not resolve and no site has been deployed.
- **Hosted CI:** `UMBA verify` passed **8/8** jobs on `a1d47ad592` (run `50004742755`) on standard
  public `ubuntu-24.04` runners. This includes the Phase 22 **Core package tests** job (`packages/core`:
  9,051 tests, 8,716 pass, 335 skip, 0 fail, 207.41 s; Node on `PATH`, pinned ripgrep 16.0.0, 30 s
  timeout) alongside the seven existing jobs (CRITICAL dependency gate, application tests, PostgreSQL
  integration, image builds/scans, kind deployment, manifests, secret scan). The public-repository
  billing block is resolved for standard runners; no billing, payment, or spending-limit setting was
  changed. `UMBA web deploy` (dry run) and `UMBA evals` (deterministic self-test; live model mode
  **BLOCKED** without provider credentials) have also run in hosted CI; the release dry-run builds the
  full candidate bundle without publishing. Local verification: `bun run check` passed 40/40 tasks and
  `bun run licenses:check` verified 1,149 packages; the local full core run was 9,007 pass / 37 skip /
  5 load-induced timeouts, all five passing on isolated rerun.
- **Production:** no release, tag, container registry image, signed installer or hosted service exists.
  Publishing is blocked on GHCR ownership (`umba-consulting-engineers` org is not accessible from the
  current repository owner), protected GitHub Environments, signing credentials and explicit owner
  authorisation.

Read the full [Production Readiness Assessment](docs/FINAL_PRODUCTION_READINESS_ASSESSMENT.md), the
[Phase 22 public security closure report](docs/PHASE22_PUBLIC_SECURITY_CLOSURE_REPORT.md), and the
[Phase 22 hosted CI integrity report](docs/PHASE22_HOSTED_CI_INTEGRITY_REPORT.md) for evidence, risks and
the separate public-source, local-test, hosted-CI, controlled-pilot and production verdicts. Security reports follow [SECURITY.md](SECURITY.md); contribution
rules are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Installation

The recommended UMBA CLI path is the TypeScript CLI in `packages/cli`, built from source:

```sh
git clone https://github.com/ivonexauce/UMBA-CODE.git
cd UMBA-CODE
git checkout umba-rebrand
bun install --frozen-lockfile
bun run --cwd packages/cli src/index.ts --version

cd packages/cli
bun run script/build.ts --single --skip-web-ui --skip-install --outdir=dist
mkdir -p "$HOME/.local/bin"
cp dist/cli-darwin-arm64/bin/opencode "$HOME/.local/bin/opencode"
chmod +x "$HOME/.local/bin/opencode"
export PATH="$HOME/.local/bin:$PATH"
opencode --version
```

- **Do not** run `curl -fsSL https://opencode.ai/v2/install | bash`, `npm i -g @opencode/cli`, the root
  `./install` script or upstream Homebrew/AUR/Nix packages for UMBA CODE: those install **upstream OpenCode**,
  not this fork.
- `packages/cli-rs` builds `opencode-native`, which does not ship yet and is not the UMBA CLI.
- The binary and technical identifiers remain `opencode` for compatibility with the upstream engine.

Full instructions, including macOS/Linux/Windows notes, provider login, clean-environment verification,
upgrade and uninstall: **[docs/INSTALLATION.md](docs/INSTALLATION.md)**.

### Verify the engine locally

```sh
export OPENCODE_PASSWORD='choose-a-long-password'
opencode serve --hostname 127.0.0.1 --port 4096
curl -s -u "opencode:$OPENCODE_PASSWORD" http://127.0.0.1:4096/api/info
```

The standalone CLI build, clean-directory PATH install, authenticated headless server, in-place upgrade,
auto-update guard and manual uninstall were verified locally on macOS arm64 and wired into the hosted
release dry-run matrix for all five CLI targets. No archive from a dry run is a published download.

## What UMBA CODE adds

| Area | Implementation | Status |
| --- | --- | --- |
| Brand identity and design system | `branding/` — lion mark, lockup, palette, icon generators, 48 generated assets | Verified locally |
| Six engineering agents | `.opencode/agent/` — architect, engineer, reviewer, security, operator, docs | Loaded and permissions verified; model-backed tasks pending provider keys |
| Browser automation | `extensions/chrome` (MV3), `packages/browser-bridge`, `packages/browser-mcp` | Tested locally and in hosted CI; extension preview only |
| DevOps control plane | `packages/devops` — request/approval/apply separation, TTY phrase gate, audit log, MCP | 24 tests pass locally and in hosted CI |
| Agent policy evaluations | `evals/` — deterministic boundary probes for all six agents plus live-provider mode | Self-tests pass locally and in hosted CI; live model evaluation BLOCKED (no provider credentials) |
| Multi-user gateway | `services/gateway` — RBAC, workspace isolation, curated proxy, encrypted engine credentials, SQLite/PostgreSQL | 53 pass / 1 skip / 0 fail (206 expects) after Phase 13 hardening; hosted tests, PostgreSQL integration, image scans, Compose and kind pass on last verified commit; not deployed; image unpublished |
| Clients | `apps/website`, `apps/docs`, `apps/web-console`, `apps/mobile`, `packages/desktop` | Website, docs and console build and test in hosted CI; hosted domains not deployed; desktop macOS debug build only |
| Deployment & release | `deploy/{docker,compose,kubernetes,helm}`, `script/release/`, `deploy/web/` | Hosted kind/Compose verification passes; dry-run release builds images and five CLI archives; publishing and deployment are blocked, not executed |
| Licensing | `script/licenses.ts`, `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json`, `licenses/sbom.cdx.json` | 1,138-package inventory and CycloneDX 1.5 SBOM checked locally and in hosted CI; 194 packages lack a bundled licence file and need legal review |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the component map and trust boundaries.

## Documentation

- [Installation and administration](docs/INSTALLATION.md)
- [Production readiness assessment](docs/PRODUCTION_READINESS_ASSESSMENT.md)
- [Deployment guide](docs/DEPLOYMENT.md) — containers, Compose, Kubernetes, Helm, backups and rollback
- [Releasing](docs/RELEASING.md) — versioning, dry-run/publish, signing, deployment and rollback contract
- [Release governance](docs/RELEASE_GOVERNANCE.md) — authority, channels, approval gates and blockers
- [Security verification plan](docs/SECURITY_VERIFICATION_PLAN.md) — threat model, controls, evidence and external review scope
- [Incident response and rollback](docs/INCIDENT_RESPONSE.md) — severity levels, playbooks and credential rotation
- [Architecture](docs/ARCHITECTURE.md)
- [Agents](docs/AGENTS.md)
- [Browser security](docs/BROWSER_SECURITY.md)
- [Brand assets](docs/BRANDING.md)
- [Desktop branding](docs/DESKTOP_BRANDING.md)
- [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Licensing and notices](docs/LICENSING.md)
- [Rebranding audit](docs/REBRANDING_AUDIT.md)
- [Phase 18 owner authorization](docs/PHASE18_OWNER_AUTHORIZATION_REPORT.md)
- [Phase 18 pilot gate report](docs/PHASE18_PILOT_GATE_REPORT.md)

## Licensing and attribution

UMBA CODE is a fork of [OpenCode](https://github.com/anomalyco/opencode), used under the MIT License.

- Upstream engine: Copyright (c) 2025 opencode, MIT License. The unmodified upstream text is in
  [LICENSE](LICENSE).
- UMBA additions: Copyright (c) 2026 UMBA Consulting Engineers, MIT License unless a file says otherwise.
- “UMBA”, “UMBA CODE”, the UMBA lion mark and the UMBA wordmark are trademarks of UMBA Consulting
  Engineers and are not licensed under the MIT License.
- UMBA CODE is **not** an official OpenCode release and is not endorsed by the upstream authors.

See [NOTICE](NOTICE) and [docs/LICENSING.md](docs/LICENSING.md). Upstream translation README files
(`README.*.md`) are retained from the upstream repository; their body text remains upstream engine
documentation and may be out of date. Their repository banner and upstream-translation notice are
maintained by `branding/scripts/sync.mjs`; see [README.md](README.md) for UMBA product documentation.

## Security and support

The source repository is public at
[`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE). Use
[GitHub issues](https://github.com/ivonexauce/UMBA-CODE/issues) for bugs and usage questions. Do **not**
file security vulnerabilities publicly: follow [SECURITY.md](SECURITY.md) for the private reporting route.
For commercial pilots, enterprise deployment or security contact, reach UMBA Consulting Engineers through
[umbaconsulting.com](https://umbaconsulting.com). Do not include provider keys, gateway secrets or customer
data in reports. There is no published SLA or hosted support service yet.
