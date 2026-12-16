# UMBA CODE — Controlled Private Pilot Operations Log

**Plan baseline:** Branch `umba-rebrand`, commit `efdb9bf318` (Phase 7 documentation on top of `212f38fb4b`). Last hosted-verified code baseline: commit `212f38fb4b`, hosted verify run `49615764844` (7/7 success). Owner must select the pilot commit before P0; no implicit selection is made here.  
**Status:** Template prepared. **No pilot activated; no log entries.**  
**Classification:** Internal. Records timestamps, commands, evidence hashes and decisions. Never paste secrets, customer data or live credentials into this log.

---

## 1. Pilot metadata (to be completed at activation)

| Field | Value |
|---|---|
| Pilot commit | `efdb9bf318` (to be verified at activation) |
| Pilot branch | `umba-rebrand` |
| Authorized by | _(owner name)_ |
| Authorization date | _(date)_ |
| Evaluator(s) | _(names)_ |
| Host | macOS ARM64 |
| Bun version | 1.4.5 |
| Node version | v26.8.1 |
| Pilot start date | _(date)_ |
| Pilot exit date | _(date, set at activation)_ |
| Log keeper | _(evaluator name)_ |

---

## 2. Phase execution log (P0–P10)

### P0 — Owner authorization

| Step | Detail | Result | Evidence |
|---|---|---|---|
| P0.1 | Owner reviews `PRIVATE_PILOT_PLAN.md` | _(pending)_ | Authorization record |
| P0.2 | Owner grants evaluator access to private `umba-rebrand` | _(pending)_ | Access grant record |
| P0.3 | Pilot exit date set | _(pending)_ | Date in pilot plan |

### P1 — Commit verification

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P1.1 | `git rev-parse HEAD` | `efdb9bf318cc7239defe731b1932bd6e1407f75f` | _(pending)_ | _(pending)_ | `git log -1 --format=%H` |
| P1.2 | `git branch --show-current` | `umba-rebrand` | _(pending)_ | _(pending)_ | Branch output |

### P2 — Dependency installation and CLI build

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P2.1 | `export PATH="$HOME/.bun/bin:$PATH"` | Bun 1.4.5 on PATH | _(pending)_ | _(pending)_ | `bun --version` |
| P2.2 | `bun install --frozen-lockfile` | Exit 0 | _(pending)_ | _(pending)_ | Install output |
| P2.3 | `cd packages/cli && bun run script/build.ts --single --skip-web-ui --outdir=/tmp/umba-pilot-bin` | Standalone `bin/opencode` produced | _(pending)_ | _(pending)_ | `ls -lh /tmp/umba-pilot-bin/dist/cli-darwin-arm64/bin/opencode` |

### P3 — CLI installation and version

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P3.1 | `mkdir -p "$HOME/.local/bin" && cp /tmp/umba-pilot-bin/dist/cli-darwin-arm64/bin/opencode "$HOME/.local/bin/opencode" && chmod +x "$HOME/.local/bin/opencode"` | Binary on PATH | _(pending)_ | _(pending)_ | `which opencode` |
| P3.2 | `opencode --version` | Exit 0; version string | _(pending)_ | _(pending)_ | Version output |
| P3.3 | `opencode --help` | Exit 0; help text | _(pending)_ | _(pending)_ | Help output |

### P4 — Engine authentication

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P4.1 | `OPENCODE_PASSWORD="pilot-password" opencode serve --hostname 127.0.0.1 --port 4096 &` | Server starts | _(pending)_ | _(pending)_ | Server log |
| P4.2 | `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:4096/api/info` | `401` | _(pending)_ | _(pending)_ | HTTP status |
| P4.3 | `curl -s -u "opencode:pilot-password" -o /dev/null -w "%{http_code}" http://127.0.0.1:4096/api/info` | `200` | _(pending)_ | _(pending)_ | HTTP status |
| P4.4 | `kill %1; wait` | Process exits 0 | _(pending)_ | _(pending)_ | Exit code |

### P5 — Gateway startup

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P5.1 | `cd services/gateway && UMBA_GATEWAY_DATA_DIR=.data UMBA_GATEWAY_ADMIN_EMAIL=owner@example.com UMBA_GATEWAY_ADMIN_PASSWORD="pilot-gateway-password" bun run src/cli.ts &` | Gateway starts | _(pending)_ | _(pending)_ | Gateway JSON log |
| P5.2 | `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8090/healthz` | `200` | _(pending)_ | _(pending)_ | HTTP status |

### P6 — Gateway workspace and proxy

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P6.1 | Sign in as owner; obtain cookie + CSRF | Session cookie + CSRF token | _(pending)_ | _(pending)_ | Login response |
| P6.2 | Create workspace with `engineUrl=http://127.0.0.1:4096` | `201`; workspace returned | _(pending)_ | _(pending)_ | Workspace creation response |
| P6.3 | `GET /api/gateway/workspaces/<id>/engine/info` via gateway | `200`; engine version; no credentials | _(pending)_ | _(pending)_ | Proxy response |
| P6.4 | `GET /api/gateway/workspaces/<id>/engine/config` via gateway | `404` `endpoint_not_allowed` | _(pending)_ | _(pending)_ | Error response |

### P7 — Chrome extension (unpacked preview)

| Step | Action | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P7.1 | Build extension ZIP | Deterministic ZIP produced | _(pending)_ | _(pending)_ | ZIP file + checksum |
| P7.2 | Load unpacked in Chrome 116+ dedicated profile | Extension loads; icon visible | _(pending)_ | _(pending)_ | Chrome `extensions` page |
| P7.3 | Generate pairing token; connect bridge | Pairing token; bridge connected | _(pending)_ | _(pending)_ | Extension UI + bridge log |
| P7.4 | Revoke pairing token | Bridge disconnected; new pairing required | _(pending)_ | _(pending)_ | Revocation confirmation |

### P8 — SQLite backup and restore

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P8.1 | `sqlite3 /path/to/opencode.db ".backup '/tmp/pilot-backup.db'"` | Snapshot file created | _(pending)_ | _(pending)_ | `ls -lh /tmp/pilot-backup.db` |
| P8.2 | `sqlite3 /tmp/pilot-backup.db "PRAGMA integrity_check;"` | `ok` | _(pending)_ | _(pending)_ | Integrity output |
| P8.3 | Stop engine; copy snapshot to data volume; restart | Engine serves prior data | _(pending)_ | _(pending)_ | Engine log + data query |

### P9 — Shutdown

| Step | Command | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P9.1 | `SIGTERM` engine process | Exit 0 | _(pending)_ | _(pending)_ | Process exit code |
| P9.2 | `SIGTERM` gateway process | Exit 0 | _(pending)_ | _(pending)_ | Process exit code |
| P9.3 | Restart both; verify data intact | Both serve; data consistent | _(pending)_ | _(pending)_ | Health checks |

### P10 — Log completion

| Step | Action | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| P10.1 | Record all results above | Log complete | _(pending)_ | _(pending)_ | This document updated |
| P10.2 | Record any defects and remediation | Defects listed | _(pending)_ | _(pending)_ | Defect entries |

---

## 3. Defect and issue log

| ID | Phase | Description | Severity | Status | Resolution |
|---|---|---|---|---|---|
| _(none yet)_ | — | — | — | — | — |

---

## 4. Evidence hashes (to be completed at pilot exit)

| Artifact | SHA-256 | How obtained |
|---|---|---|
| Pilot commit | `efdb9bf318cc7239defe731b1932bd6e1407f75f` | `git rev-parse HEAD` |
| CLI binary | _(pending)_ | `sha256sum dist/cli-darwin-arm64/bin/opencode` |
| Extension ZIP | _(pending)_ | `sha256sum umba-code-browser-*.zip` |
| Gateway config | _(pending)_ | `sha256sum services/gateway/src/*.ts` |

---

## 5. Pilot exit decision

| Decision | Criteria met | Owner sign-off | Date |
|---|---|---|---|
| Pilot successful | All P0–P10 steps evidenced; no unresolved SEV1/SEV2 defects | _(owner signature)_ | _(date)_ |
| Pilot unsuccessful | Any step failed or unresolved defect | _(owner signature)_ | _(date)_ |

**Do not mark the pilot successful unless every evidenced step above is complete.**
