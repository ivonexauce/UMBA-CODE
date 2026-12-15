<p align="center">
  <img src="branding/generated/og.png" alt="UMBA CODE — Your AI Engineering Workforce" width="640" />
</p>

<p align="center">
  <strong>Your AI Engineering Workforce.</strong><br />
  A local-first AI engineering and DevOps platform by UMBA Consulting Engineers, built on the MIT-licensed
  OpenCode engine.
</p>

---

## Project status — 15 December 2026

UMBA CODE is **pre-release** and not yet a distributable production product:

- **Source available:** implementation lives on the `umba-rebrand` branch of the private repository
  `ivonexauce/UMBA-CODE`. Authorised access is required.
- **CLI:** available today by building from source with Bun 1.4.5. No signed binaries or package-manager
  releases are published.
- **Desktop / mobile:** desktop has a locally verified macOS arm64 debug build; Windows/Linux builds,
  installers, signing and notarisation are not done. Mobile exists as Capacitor shell configuration only.
- **Chrome extension:** preview only — build and load unpacked in Chrome 116+. Not on the Chrome Web Store.
- **Website / download centre:** static source in `apps/website`; the catalogue publishes **zero** available
  artefacts. The public hostnames (`code.umbaconsulting.com`, `app.code.umbaconsulting.com`,
  `docs.code.umbaconsulting.com`) did not resolve during the 15 December 2026 audit.
- **Hosted CI / production:** the verify, release and deploy workflows exist in `.github/workflows/`, but
  GitHub reported zero workflow runs for the repository at audit time. No release, container registry
  image or hosted service has been published or verified.

Read the full [Production Readiness Assessment](docs/PRODUCTION_READINESS_ASSESSMENT.md) for evidence,
risks and the NO-GO / conditional-pilot decision.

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

The standalone CLI build, clean-directory PATH install, authenticated headless server and manual uninstall
were verified locally on macOS arm64 on 15 December 2026. Linux and Windows CLI targets are defined in the
build script but were **not** executed in the audit environment.

## What UMBA CODE adds

| Area | Implementation | Status |
| --- | --- | --- |
| Brand identity and design system | `branding/` — lion mark, lockup, palette, icon generators, 48 generated assets | Verified locally |
| Six engineering agents | `.opencode/agent/` — architect, engineer, reviewer, security, operator, docs | Loaded and permissions verified; model-backed tasks pending provider keys |
| Browser automation | `extensions/chrome` (MV3), `packages/browser-bridge`, `packages/browser-mcp` | Locally tested; extension preview only |
| DevOps control plane | `packages/devops` — request/approval/apply separation, TTY phrase gate, audit log, MCP | 24 tests pass locally |
| Multi-user gateway | `services/gateway` — RBAC, workspace isolation, curated proxy, encrypted engine credentials, SQLite/PostgreSQL | 26 pass / 1 conditional skip; local checks; not deployed |
| Clients | `apps/website`, `apps/web-console`, `apps/mobile`, `packages/desktop` | Website and console verified locally; hosted domains not deployed; desktop macOS debug build only |
| Deployment | `deploy/{docker,compose,kubernetes,helm}` | Manifests render locally; local image/kind verification recorded; hosted deployment unverified |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the component map and trust boundaries.

## Documentation

- [Installation and administration](docs/INSTALLATION.md)
- [Production readiness assessment](docs/PRODUCTION_READINESS_ASSESSMENT.md)
- [Deployment guide](docs/DEPLOYMENT.md) — containers, Compose, Kubernetes, Helm, backups and rollback
- [Releasing](docs/RELEASING.md) — versioning, release, signing, deployment and rollback contract
- [Architecture](docs/ARCHITECTURE.md)
- [Agents](docs/AGENTS.md)
- [Browser security](docs/BROWSER_SECURITY.md)
- [Brand assets](docs/BRANDING.md)
- [Desktop branding](docs/DESKTOP_BRANDING.md)
- [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Licensing and notices](docs/LICENSING.md)
- [Rebranding audit](docs/REBRANDING_AUDIT.md)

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

The source repository is private at the time of writing. Authorised collaborators can use
[GitHub issues](https://github.com/ivonexauce/UMBA-CODE/issues) and private security advisories. For
commercial pilots, enterprise deployment or security contact, reach UMBA Consulting Engineers through
[umbaconsulting.com](https://umbaconsulting.com). Do not include provider keys, gateway secrets or customer
data in reports. There is no published SLA or hosted support service yet.
