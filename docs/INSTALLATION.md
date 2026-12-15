# UMBA CODE — Installation and administration guide

**Status date:** 15 December 2026
**Audit basis:** macOS arm64 (Apple silicon), Bun 1.4.5, Node 26.8.1, Rust/Cargo 1.99.0.
**Scope:** how to install, verify, upgrade and remove UMBA CODE today, with the
verification status of each surface. Hosted CI and release dry runs exist, but
signed releases and hosted services do not; this guide describes the
source-build path that was actually executed.

---

## 1. Current availability and the recommended CLI path

**Recommended UMBA CLI installation path today:** build the TypeScript CLI in
`packages/cli` from this repository with Bun 1.4.5, then copy the resulting
standalone `opencode` binary into a directory on your `PATH`.

Do **not** use these to install UMBA CODE:

| Method | Why not |
| --- | --- |
| `packages/cli-rs` (`opencode-native`) | The upstream Rust CLI client. Its README states the binary does not ship yet; it is not the UMBA product CLI. |
| `curl -fsSL https://opencode.ai/v2/install \| bash` | Installs upstream OpenCode and points at upstream updates. |
| `npm i -g @opencode/cli`, Homebrew `anomalyco/tap/opencode-v2`, AUR, Nix, mise | Package-manager channels publish upstream OpenCode, not UMBA CODE. |
| `./install` at the repository root | Upstream OpenCode installer script; it installs upstream binaries from upstream feeds. |
| `opencode upgrade` / `opencode uninstall` | Upstream commands aimed at upstream install directories and feeds. Use the manual upgrade/uninstall steps below for UMBA source builds. |

The binary, package, config, API, database and `opencode://` identifiers remain
`opencode` for compatibility with the MIT-licensed upstream engine. Product
identity is UMBA CODE.

| Surface | Source exists | Locally verified (15 Dec 2026 audit) | Hosted CI | Production available |
| --- | --- | --- | --- | --- |
| CLI / engine (`packages/cli`) | Yes | Source run, standalone macOS arm64 build, clean-directory install, authenticated `serve`, auto-update guard, manual uninstall | `UMBA verify` application tests pass; release dry-run builds and smoke-tests five native CLI targets without publishing | No signed binaries or package channels published |
| Desktop (`packages/desktop`) | Yes | macOS arm64 debug build verified 14 Dec 2026 | Not executed (omitted from release bundle) | No installers, signing or notarisation |
| Chrome extension (`extensions/chrome`) | Yes | 11 tests, MV3 build check, real-Chrome flows, deterministic preview ZIP built | Tests/build + deterministic preview ZIP archive pass in hosted CI | Preview only: load unpacked; not on Chrome Web Store |
| Web console (`apps/web-console`) | Yes | 12 tests, build check, headless-Chrome flow | Tests and build pass in hosted CI | Not deployed; hostname does not resolve |
| Website (`apps/website`) | Yes | Tests, build check, headless-Chrome smoke | Tests and build pass in hosted CI; web-deploy dry run builds a 72-file bundle | Not deployed; `code.umbaconsulting.com` returns NXDOMAIN |
| Docs site (`apps/docs`) | Yes | 3 tests / 452 expects; build check (29 files, 15 documents) | Tests and build pass in hosted CI | Not deployed; `docs.code.umbaconsulting.com` returns NXDOMAIN |
| Gateway (`services/gateway`) | Yes | 26 tests pass, 1 conditional skip; disposable PostgreSQL check; local image | Hosted tests/typecheck, required PostgreSQL integration, image scan, Compose smoke and kind deployment pass | Not deployed; image unpublished |
| Mobile (`apps/mobile`) | Shell config only | 6 tests, preflight check | Preflight tests pass in hosted CI | Planned; no native projects or signed builds |

Repository access is private at the time of writing. Authorised access to
`https://github.com/ivonexauce/UMBA-CODE` (branch `umba-rebrand`) is required to
obtain the source.

---

## 2. Prerequisites

- **Git**.
- **Bun 1.4.5** (`BUN_VERSION` pinned in CI workflows). Other versions are not
  verified.
- An interactive terminal for provider login and the TUI.
- Several GB of free disk space for `node_modules`, build output and the
  standalone binary (the macOS arm64 standalone binary is 204 MB).
- A model provider API key or account you are authorised to use. No provider
  credentials are bundled.

| Platform | CLI build/run | Desktop | Notes |
| --- | --- | --- | --- |
| macOS 13+ arm64 | **Verified locally** from source; hosted release dry-run builds and smoke-tests the archive (unsigned) | Debug build verified locally; unsigned | Primary local audit platform |
| macOS x64 | Hosted release dry-run builds and smoke-tests the archive (unsigned) | Unverified | Use the same steps with `cli-darwin-x64` |
| Linux x64 / arm64 | Hosted release dry-run builds and smoke-tests both archives (unsigned) | Unverified | Container image is Debian-based; host CLI builds are not run on this macOS machine |
| Windows x64 | Hosted release dry-run builds the ZIP and smoke-tests `opencode.exe` (unsigned) | Unverified | Windows containers are unsupported |
| Windows arm64 | Build script target defined; not in release matrix | Unverified | Commands below are provided for future use and were not executed on Windows arm64 |

No platform has a published signed CLI archive, installer or package channel yet.
Published evidence is recorded in `docs/PRODUCTION_READINESS_ASSESSMENT.md`.

No Android SDK, Xcode or signing identity was available, so native mobile
builds cannot be produced in the audited environment.

---

## 3. Get the source and install dependencies

```sh
git clone https://github.com/ivonexauce/UMBA-CODE.git
cd UMBA-CODE
git checkout umba-rebrand
bun install --frozen-lockfile
bun run --cwd packages/cli src/index.ts --version
```

Observed result on the audit machine:

```text
opencode vlocal
```

If `bun install --frozen-lockfile` fails with a lockfile mismatch on an older
checkout, pull the latest `umba-rebrand` commit: the audit added the missing
`services/gateway` workspace entry to `bun.lock`. Do not delete the lockfile.

---

## 4. Build the standalone CLI

Build only the current platform and skip the upstream web bundle and installer
hook (both flags are part of the upstream build script):

```sh
cd packages/cli
bun run script/build.ts --single --skip-web-ui --skip-install --outdir=dist
```

On macOS arm64 this writes `dist/cli-darwin-arm64/bin/opencode` (a self-contained
Mach-O executable, 204 MB in the audit build). Other targets follow the
`dist/cli-<platform>-<arch>/bin/opencode[.exe]` pattern defined by the build
script. Linux and Windows archives are built and smoke-tested natively in the
hosted release dry run; only macOS arm64 was built on the local audit machine.

---

## 5. Install on your PATH

### macOS and Linux

```sh
mkdir -p "$HOME/.local/bin"
cp dist/cli-darwin-arm64/bin/opencode "$HOME/.local/bin/opencode"
chmod +x "$HOME/.local/bin/opencode"
export PATH="$HOME/.local/bin:$PATH"
opencode --version
```

Replace `darwin-arm64` with the directory produced for your target. Persist the
PATH entry by adding `export PATH="$HOME/.local/bin:$PATH"` to your shell
profile (`~/.zshrc` or `~/.bashrc`).

A built binary prints a version derived from git, for example:

```text
opencode v0.0.0-umba-rebrand-202612150216
```

If `command -v opencode` resolves to `~/.opencode/bin/opencode` or prints a
plain upstream version such as `1.19.3`, an upstream installation is earlier on
your `PATH`. Put `$HOME/.local/bin` before it or remove the upstream binary.

### Windows (PowerShell) — UNVERIFIED

The Windows build target exists in the script, but it was **not** executed in
the audit environment. The commands below show the intended steps for a future
Windows build; confirm the actual output directory after running the build.

```powershell
New-Item -ItemType Directory -Force "$HOME\bin" | Out-Null
Copy-Item dist\cli-windows-x64\bin\opencode.exe "$HOME\bin\opencode.exe"
$env:Path = "$HOME\bin;$env:Path"
opencode --version
```

To persist the PATH change, add `$HOME\bin` to the user `Path` environment
variable in System Settings or with
`[Environment]::SetEnvironmentVariable("Path", "$HOME\bin;" + [Environment]::GetEnvironmentVariable("Path", "User"), "User")`
and open a new terminal. Windows data paths follow the engine's home-directory
layout described in section 9; adjust for your shell and confirm before removing
anything.

---

## 6. First run, provider authentication and startup

### Connect a model provider

```sh
opencode auth login
opencode auth list
```

Follow the interactive prompt for your supported provider. Alternatively,
export provider variables supported by the engine in your shell (for example
`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`) or configure them in your shell
profile. Provider authentication was not exercised with a real key during the
audit; no key is included.

### Start the headless server (verified locally)

```sh
export OPENCODE_PASSWORD='choose-a-long-password'
opencode serve --hostname 127.0.0.1 --port 4096
```

In another terminal:

```sh
# Unauthenticated request is rejected
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4096/api/info
# → 401

# Authenticated request returns engine info
curl -s -u "opencode:$OPENCODE_PASSWORD" http://127.0.0.1:4096/api/info
```

Observed audit response included:

```json
{"version":"0.0.0-umba-rebrand-202612150216","hostname":"...","urls":["http://127.0.0.1:14097"],"paths":{"tmp":"..."},"capabilities":{"persistentPty":true}}
```

Set `OPENCODE_PASSWORD` before starting `serve`; without authentication the API
returns `401`. The server binds only to the hostname you pass; keep loopback for
local use.

### Run a task or open the TUI

```sh
# Interactive terminal UI in the current repository
opencode

# One-shot task selecting one of the six workforce agents
opencode run --agent architect "Plan the change and list verification steps"
opencode models
```

The six project agents are defined in `.opencode/agent/` (architect, engineer,
reviewer, security, operator, docs). Agent loading and permissions were verified
through the engine API; model-backed task execution was **not** verified in this
audit because no provider credentials were configured. The interactive TUI was
also not exercised in the clean environment; only version, help, `serve` and
the HTTP info endpoint were executed there.

---

## 7. Clean-environment verification record (audit)

The standalone macOS arm64 binary was copied to an empty directory and executed
with an empty `HOME` and a minimal `PATH` containing only that directory and
`/usr/bin:/bin`:

```sh
TMP="${TMPDIR:-/tmp}"
CLEAN="$TMP/umba-clean-env"
rm -rf "$CLEAN" && mkdir -p "$CLEAN/bin" "$CLEAN/home"
cp dist/cli-darwin-arm64/bin/opencode "$CLEAN/bin/opencode"
chmod +x "$CLEAN/bin/opencode"

env -i HOME="$CLEAN/home" PATH="$CLEAN/bin:/usr/bin:/bin" opencode --version
env -i HOME="$CLEAN/home" PATH="$CLEAN/bin:/usr/bin:/bin" opencode --help
```

| Check | Observed result |
| --- | --- |
| Binary type | Mach-O 64-bit executable arm64, 204 MB |
| SHA-256 of audit binary | `36a4deea2fa05559a0690c57a4ae45b104987cc609bab8e421aa50820c3f8bc2` (audit build only) |
| `opencode --version` (clean env) | `opencode v0.0.0-umba-rebrand-202612150216` |
| `opencode --help` (clean env) | Displays CLI description, usage, flags and subcommands |
| `opencode serve` with `OPENCODE_PASSWORD` | Listening on `127.0.0.1:14097` |
| Unauthenticated `GET /api/info` | HTTP `401` |
| Authenticated `GET /api/info` (`-u opencode:…`) | HTTP `200` with version and paths JSON |
| Stop server | SIGTERM, process stopped |
| Uninstall (`rm -rf "$CLEAN/bin"`) | `command -v opencode` returns nothing; not on PATH |

The build was produced on 15 December 2026 after `bun install --frozen-lockfile`.
Reproducibility across machines or rebuilds was not tested; verify the binary
you build yourself.

---

## 8. Upgrade

Stop running UMBA CODE processes before replacing the binary. Upgrade a source
installation by updating the branch, re-installing the frozen workspace
dependencies and rebuilding:

```sh
git fetch umba
git checkout umba-rebrand
git pull --ff-only
bun install --frozen-lockfile
cd packages/cli
bun run script/build.ts --single --skip-web-ui --skip-install --outdir=dist
cp dist/cli-darwin-arm64/bin/opencode "$HOME/.local/bin/opencode"
chmod +x "$HOME/.local/bin/opencode"
cd ../..
opencode --version
```

Adjust the target directory for non-macOS platforms. Signed updates and the
UMBA update feed do not exist; desktop auto-updates are disabled at compile
time. Upstream package managers and the upstream installer install upstream
OpenCode and must not be used to upgrade UMBA CODE.

---

## 9. Uninstall

```sh
# Remove the CLI binary installed by this guide
rm -f "$HOME/.local/bin/opencode"

# Confirm it is gone from PATH
command -v opencode || echo "opencode is not on PATH"
```

If you copied the binary elsewhere, remove that copy too. If an upstream
`opencode` binary was already installed separately, remove it from its own
location (for example `~/.opencode/bin/opencode`).

Optional data removal (back up anything you want to keep first):

```sh
# Browser bridge config, token and audit log (also used by DevOps control plane)
rm -rf "$HOME/.umba-code"

# Engine sessions, logs, repos, config, state and cache (XDG layout under home)
rm -rf "$HOME/.local/share/opencode" \
       "$HOME/.local/state/opencode" \
       "$HOME/.config/opencode" \
       "$HOME/.cache/opencode"
```

The engine resolves these directories from `os.homedir()` and `XDG_DATA_HOME`,
`XDG_STATE_HOME`, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` (defaulting to the paths
above) with `opencode` as the final directory name. If you set those variables,
remove the directories under the custom roots instead.

Chrome extension: remove it from `chrome://extensions` (and delete
`extensions/chrome` if you built it from a checkout). Desktop: no signed
installer exists; remove any locally built debug binary from the build output
directory. Gateway/Compose deployments: remove containers and volumes
explicitly (for example `docker compose ... down`; `down -v` destroys data).
The upstream `opencode uninstall` command was not relied on; the manual removal
above is what the audit verified in the clean environment.

---

## 10. Desktop from source

Requirements: Rust/Cargo toolchain and platform build dependencies for the
Tauri/Rune desktop workspace. From `packages/desktop`:

```sh
cd packages/desktop
cargo run -p opencode-desktop
```

A full macOS arm64 debug build was verified on 14 December 2026 and the binary
runs (`--help`). This is a development build only:

- No signed, notarised or Authenticode-signed installers exist.
- Windows and Linux builds have not been verified.
- Auto-update is disabled at compile time (`UPDATES_ENABLED = false`).
- The new-session wordmark and pin-board Easter egg still use upstream OpenCode
  glyphs; see `docs/DESKTOP_BRANDING.md`.

Do not distribute desktop builds from this source tree as production releases.

---

## 11. Chrome extension and local browser bridge (preview)

Build, validate and package:

```sh
cd extensions/chrome
bun test
bun run build.ts --check
bun run build.ts
bun run build.ts --zip
# → release/umba-code-browser-<version>.zip
```

The extension is Manifest V3 and requires Chrome 116 or later. Install path
verified in Chrome for Testing:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select `extensions/chrome`.
3. Build and start the local bridge in a terminal (foreground process):

   ```sh
   cd ../../packages/browser-bridge   # from extensions/chrome; or from repo root
   bun run src/cli.ts start
   ```

4. In a second terminal, print the pairing token and allowlist the site you
   intend to lend:

   ```sh
   cd packages/browser-bridge
   bun run src/cli.ts pair
   bun run src/cli.ts allow example.com
   ```

   If the workspace `umba-browser` bin is linked on your `PATH`, the same
   commands are available as `umba-browser start`, `umba-browser pair`,
   `umba-browser allow example.com`, `umba-browser rotate`, `umba-browser status`.

5. Open the extension **Options**, paste the bridge URL
   (`ws://127.0.0.1:4517/extension` by default) and pairing token, and save.
6. Open a session, open the extension popup, choose the agent session and lend
   the current tab (or use **Choose a different tab…**).

The bridge listens on loopback only, pins the first extension ID, requires the
token and enforces the site allowlist. The extension is **not** published on the
Chrome Web Store. Store publication requires a verified Chrome Web Store
developer account, listing and privacy disclosures, review, and a new ZIP built
from the release commit; none of that has been done. Loading unpacked into a
consumer's Chrome with developer mode is the only install path verified today.

---

## 12. Gateway and enterprise deployment (source only)

The gateway, Compose overlays, Kubernetes/Kustomize overlays and Helm chart are
documented in `docs/DEPLOYMENT.md`. Local quick check:

```sh
mkdir -p deploy/compose/secrets
openssl rand -base64 48 > deploy/compose/secrets/opencode_password.txt
openssl rand -base64 48 > deploy/compose/secrets/gateway_admin_password.txt
chmod 600 deploy/compose/secrets/opencode_password.txt deploy/compose/secrets/gateway_admin_password.txt

# The gateway image is not published; build it locally and point Compose at it.
docker build -f deploy/docker/gateway.Dockerfile -t umba-gateway:dev .
UMBA_GATEWAY_IMAGE=umba-gateway UMBA_TAG=dev \
  docker compose -f deploy/compose/compose.yaml \
  -f deploy/compose/compose.dev.yaml \
  -f deploy/compose/compose.gateway.yaml \
  -p umba-code up -d --build
```

The gateway fails closed if neither admin credentials nor a bootstrap token are
configured. SQLite mode is single-replica only; PostgreSQL enables multiple
replicas. See `docs/DEPLOYMENT.md` for the full procedure, backup/restore,
enterprise/production overlays and verification record. Hosted CI verifies the
gateway tests, required PostgreSQL integration, image scans, Compose smoke and
kind deployment; no hosted gateway or console is deployed, the public hostnames
do not resolve, and no image or release is published.

---

## 13. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Standalone CLI build fails with unresolved `@opencode/*` or other packages | Workspace dependencies are missing. Run `bun install --frozen-lockfile` from the repository root first. |
| `bun install --frozen-lockfile` reports lockfile changes | Checkout predates the `bun.lock` sync for `services/gateway`. Pull the latest `umba-rebrand` commit. |
| `opencode --version` prints `1.19.3` or another plain upstream version | An upstream binary earlier on `PATH` is being used. `command -v opencode`, reorder `PATH`, or copy the UMBA build into `$HOME/.local/bin/opencode`. |
| `serve` returns `401` for your curl | Set `OPENCODE_PASSWORD` and authenticate with `curl -u "opencode:$OPENCODE_PASSWORD"`. |
| Port already in use | Choose another port with `--port <n>` and update the URL you call. |
| `opencode auth login` cannot connect to a provider | Check the API key/account credentials and network access; no provider key is bundled. Interactive login requires a TTY. |
| Extension cannot pair with the bridge | Confirm the bridge is running on loopback (`bun run src/cli.ts status`), use the current token from `pair` (rotate with `rotate` if exposed), allowlist the site, and confirm Chrome 116+. |
| Chrome Web Store install cannot be found | Expected: the extension is not published. Load unpacked from `extensions/chrome`. |
| Desktop shows no updates | Expected: updates are disabled at compile time until UMBA signing and feed infrastructure exist. |
| `code.umbaconsulting.com` or `app.code.umbaconsulting.com` does not resolve | Expected as of 15 December 2026: no public website, console or gateway deployment exists; use the local static build or self-host. |

---

## 14. What is still required for a supported public install

- Hosted `UMBA verify` and release dry-run are passing; still required are
  protected GitHub Environments, branch protection, signed commits/tags and
  explicit owner authorisation plus GHCR ownership to publish.
- Code-signing identities and notarisation/Authenticode for CLI and desktop
  artefacts (the dry-run archives are unsigned), plus published release
  downloads with verifiable checksums/signatures and SBOMs.
- Chrome Web Store listing and review; DNS/TLS and deployment for website, docs,
  console and gateway (hosting configuration and dry-run workflow exist).
- Approved provider credentials for model-backed agent and prompt-injection
  tests (`UMBA evals` real mode is **BLOCKED**), triage of dependency/container
  HIGH advisories, resolution of the 211 packages without bundled licence files,
  and an independent security review.

See `docs/PRODUCTION_READINESS_ASSESSMENT.md` for the full assessment and
`docs/IMPLEMENTATION_ROADMAP.md` for current phase status.
