# UMBA CODE Gateway

Multi-user workspace gateway for UMBA CODE. It is the only service that talks to
workspace engines on behalf of remote clients: the web console, mobile app and
desktop app authenticate to the gateway, and the gateway proxies a curated
engine API with RBAC, workspace isolation and an audit trail.

The gateway is dependency-free Bun/TypeScript (`bun:sqlite`, `Bun.SQL`); it has
no build step and no runtime packages.

**Status (15 December 2026):** source verified locally and in hosted CI (26
tests pass with 1 conditional PostgreSQL skip locally; PostgreSQL integration,
image build/Compose smoke, Trivy image scan and kind deployment are wired into
`UMBA verify`). No gateway image is published (GHCR ownership unresolved), no
signed release exists, and no hosted gateway is deployed. See
`docs/PRODUCTION_READINESS_ASSESSMENT.md`.

## Responsibilities

- **Identity** — scrypt password hashes, HttpOnly session cookies with CSRF
  protection, or bearer tokens for native clients.
- **Workspaces** — registry of engine URLs with AES-256-GCM encrypted engine
  passwords. Clients never receive engine credentials.
- **Multi-tenancy** — tenants with plans (`sandbox`/`team`/`enterprise`), quotas,
  and tenant-scoped memberships. Workspaces can be bound to a tenant; cross-tenant
  access is denied by default.
- **RBAC** — global roles `owner`, `admin`, `member`, `viewer`; workspace roles
  `admin`, `member`, `viewer`; tenant roles `owner`, `admin`, `member`, `billing`, `viewer`.
  Workspace membership is explicit; the global owner has implicit access to every workspace.
- **SSO / OIDC** — discover OIDC providers, start authorization flows, verify ID token
  signatures (RS/ES algorithms), auto-provision or link accounts, and bind sessions.
- **Session revocation** — list active sessions, revoke individual sessions or all
  sessions for a user (admin+).
- **Model registry** — tenant-scoped, provider-independent model providers with
  AES-256-GCM encrypted API keys. Workspaces can be routed to a specific provider/model.
- **Curated proxy** — an allowlist of engine endpoints (`src/engine-routes.ts`)
  over HTTP with SSE passthrough. Arbitrary URLs, redirects, terminals, model
  credentials and the browser bridge are not proxied. Engine requests increment
  tenant usage counters.
- **Usage accounting** — monthly engine request and model token counters per tenant
  with quota enforcement at 429.
- **Commercial foundations (sandbox only)** — simulated plan checkouts with no
  external payment provider. Live billing is refused by config validation.
- **Metrics** — Prometheus-format exposition at `/metrics` (optional bearer token).
- **Backup/restore** — SQLite `VACUUM INTO` backups with integrity verification
  and restore (owner only).
- **Audit** — append-only events for sign-in, user/workspace/tenant administration,
  SSO, model provider, usage, billing, backup and every proxied request, without
  secrets or request bodies.
- **Storage** — SQLite (single replica, local and small teams) or PostgreSQL
  (enterprise, multi-replica).

## Run locally

```sh
cd services/gateway
UMBA_GATEWAY_DATA_DIR=.data \
UMBA_GATEWAY_ADMIN_EMAIL=owner@example.com \
UMBA_GATEWAY_ADMIN_PASSWORD='a-long-local-password' \
bun run src/cli.ts
```

The first start creates the owner and prints a JSON log line. Sign in:

```sh
curl -s -c cookies.txt -X POST http://127.0.0.1:8090/api/gateway/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"owner@example.com","password":"a-long-local-password"}'
```

Then add a workspace pointing at a running `opencode serve` instance:

```sh
CSRF=$(awk '$6 == "umba_gateway_csrf" { print $7 }' cookies.txt)
curl -s -b cookies.txt -X POST http://127.0.0.1:8090/api/gateway/workspaces \
  -H 'content-type: application/json' -H "x-umba-csrf: $CSRF" \
  -d '{"name":"Local","engineUrl":"http://127.0.0.1:4096","enginePassword":"engine-password"}'
```

Proxy calls use the workspace ID returned above:

```sh
curl -s -b cookies.txt http://127.0.0.1:8090/api/gateway/workspaces/<id>/engine/session
```

If the gateway has no users and no admin credentials, it **fails closed**. Set
`UMBA_GATEWAY_BOOTSTRAP_TOKEN` and `POST /api/gateway/auth/bootstrap` instead of
`UMBA_GATEWAY_ADMIN_*` to create the first owner interactively.

## Configuration

Every secret can be supplied directly or as a file via `<NAME>_FILE` (Docker and
Kubernetes secrets). Setting both is an error.

| Variable | Default | Purpose |
| --- | --- | --- |
| `UMBA_GATEWAY_HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` in containers. |
| `UMBA_GATEWAY_PORT` | `8090` | HTTP port. |
| `UMBA_GATEWAY_PUBLIC_ORIGIN` | unset | Canonical HTTPS origin; enables CORS/HSTS and secure cookies. |
| `UMBA_GATEWAY_ALLOWED_ORIGINS` | unset | Extra comma-separated CORS origins. |
| `UMBA_GATEWAY_DATA_DIR` | `~/.umba/gateway` | SQLite file and generated encryption key. |
| `UMBA_GATEWAY_DATABASE` | `sqlite` | `sqlite` or `postgres`. |
| `UMBA_GATEWAY_DATABASE_URL` | unset | `postgres://` URL; required for `postgres`. |
| `UMBA_GATEWAY_ADMIN_EMAIL` | unset | First-run owner email. |
| `UMBA_GATEWAY_ADMIN_PASSWORD` | unset | First-run owner password, minimum 12 characters. |
| `UMBA_GATEWAY_ADMIN_NAME` | `Owner` | First-run owner display name. |
| `UMBA_GATEWAY_BOOTSTRAP_TOKEN` | unset | Alternative first-owner token, minimum 24 characters. |
| `UMBA_GATEWAY_ENCRYPTION_KEY` | generated | Base64 32-byte key for engine credentials; persist it with the database. |
| `UMBA_GATEWAY_ALLOW_LOOPBACK_ENGINES` | `1` | Permit `127.0.0.1`/`localhost` engine URLs (local mode). Disable in hosted mode. |
| `UMBA_GATEWAY_ALLOW_INSECURE_ENGINES` | `0` | Permit `http://` engine URLs. Enable only on private container networks. |
| `UMBA_GATEWAY_COOKIE_SECURE` | derived | Force `Secure` cookies; defaults on when the public origin is HTTPS. |
| `UMBA_GATEWAY_SESSION_TTL_SECONDS` | `28800` | Session lifetime. |
| `UMBA_GATEWAY_MAX_BODY_BYTES` | `1048576` | Request body limit. |
| `UMBA_GATEWAY_PROXY_TIMEOUT_MS` | `120000` | Upstream engine timeout. |
| `UMBA_GATEWAY_TRUST_PROXY` | `0` | Use `X-Forwarded-For` for audit IPs (only behind a trusted proxy). |
| `UMBA_GATEWAY_DEFAULT_ENGINE_URL` | unset | Provision a default workspace on first owner creation. |
| `UMBA_GATEWAY_DEFAULT_ENGINE_PASSWORD` | unset | Password for that workspace. |
| `UMBA_GATEWAY_DEFAULT_WORKSPACE_NAME` | `Default workspace` | Name for that workspace. |
| `UMBA_GATEWAY_BILLING_MODE` | `disabled` | `disabled` or `sandbox`. `sandbox` enables simulated checkouts only; live payments are refused. |
| `UMBA_GATEWAY_METRICS_TOKEN` | unset | Bearer token required to scrape `/metrics`. Metrics disabled when unset. |
| `UMBA_GATEWAY_IDE_ENABLED` | `0` | Enable the isolated IDE gateway for code-server/Remix upstreams. |
| `UMBA_GATEWAY_IDE_HOST` | `127.0.0.1` | IDE gateway bind host. |
| `UMBA_GATEWAY_IDE_PORT` | `8091` | IDE gateway bind port. |
| `UMBA_GATEWAY_IDE_DOMAIN` | `localhost` | Base domain for workspace subdomains (no scheme, path or port). |
| `UMBA_GATEWAY_IDE_PUBLIC_ORIGIN` | unset | Public HTTPS origin for the IDE gateway when behind TLS ingress. |

`UMBA_GATEWAY_ENCRYPTION_KEY_FILE` and the other `*_FILE` variants hold the
secret in a file instead of the environment.

## HTTP API

All JSON errors use `{ "error": { "code", "message", "requestId" } }`.

| Method | Path | Role |
| --- | --- | --- |
| GET | `/healthz`, `/readyz` | public |
| GET | `/metrics` | public (or bearer token when `UMBA_GATEWAY_METRICS_TOKEN` is set) |
| POST | `/api/gateway/auth/login` | public, rate limited |
| POST | `/api/gateway/auth/bootstrap` | public, token + rate limited, first owner only |
| POST | `/api/gateway/auth/logout` | session |
| GET | `/api/gateway/sso/login?provider=:id&redirectUri=:url&returnTo=:path` | public, rate limited |
| GET | `/api/gateway/sso/callback?provider=:id&code=:code&state=:state&redirectUri=:url` | public |
| GET | `/api/gateway/me` | session |
| GET/POST | `/api/gateway/users` | admin+ (create owner: owner only) |
| GET/PATCH | `/api/gateway/users/:id` | admin+ (owner boundary enforced) |
| DELETE | `/api/gateway/users/:id/sessions` | admin+ (revoke all sessions for a user) |
| GET | `/api/gateway/sessions` | session (list own sessions) |
| DELETE | `/api/gateway/sessions/:token` | session (revoke own session; admin+ can revoke any) |
| GET/POST | `/api/gateway/tenants` | list: any authenticated; create: admin+ |
| GET/PATCH | `/api/gateway/tenants/:id` | tenant member (read); tenant admin+ (patch) |
| GET/POST | `/api/gateway/tenants/:id/members` | tenant admin+ |
| GET/PATCH/DELETE | `/api/gateway/tenants/:id/members/:userId` | tenant admin+ |
| GET/POST | `/api/gateway/tenants/:id/models/providers` | list: tenant member; create: tenant admin+ |
| GET/PATCH/DELETE | `/api/gateway/tenants/:id/models/providers/:providerId` | tenant admin+ |
| GET | `/api/gateway/tenants/:id/usage` | tenant member+ |
| GET | `/api/gateway/tenants/:id/usage/events` | tenant member+ |
| GET | `/api/gateway/tenants/:id/billing` | tenant admin/billing+ |
| POST | `/api/gateway/tenants/:id/billing/checkout` | tenant admin/billing+ (sandbox only) |
| GET/POST | `/api/gateway/backup` | admin+ |
| POST | `/api/gateway/backup/restore` | owner only |
| GET/POST | `/api/gateway/workspaces` | list: member; create: admin+ |
| GET/PATCH | `/api/gateway/workspaces/:id` | workspace member; patch: workspace admin |
| GET/POST | `/api/gateway/workspaces/:id/members` | workspace admin |
| DELETE | `/api/gateway/workspaces/:id/members/:userId` | workspace admin |
| GET/POST/DELETE | `/api/gateway/workspaces/:id/tenant` | workspace admin |
| GET/PUT/DELETE | `/api/gateway/workspaces/:id/model-route` | workspace member (read); workspace member+ (write) |
| GET | `/api/gateway/audit` | global admin; workspace filter requires workspace admin |
| any | `/api/gateway/workspaces/:id/engine/*` | workspace member, allowlisted route |

Cookie-authenticated mutations require `x-umba-csrf` matching the readable
`umba_gateway_csrf` cookie. Bearer-authenticated requests skip CSRF. Foreign
`Origin` headers are rejected for mutations. Non-members receive `404` so
workspace existence is not disclosed.

### Proxy allowlist

The allowlist lives in `src/engine-routes.ts`: `/api/info`, `/api/agent`,
`/api/app`, `/api/config`, `/api/file`, `/api/find`, `/api/formatter`, `/api/lsp`,
`/api/mcp`, `/api/path`, `/api/permission`, `/api/project`, `/api/provider`,
`/api/question`, `/api/session` (including messages, prompts, commands,
summaries, reverts, permissions and questions), `/api/skill`, `/api/tool` and
`/api/event` (SSE). Anything else returns `404 endpoint_not_allowed` without
contacting the engine.

Engine responses of `4xx`/`5xx` are mapped to `502 workspace_error` with the
upstream status only; redirects and upstream bodies are never forwarded on
failure. Connection refusal maps to `503 workspace_offline`, timeouts to
`504 workspace_timeout`.

## Deployment

- **Local profile** — SQLite, loopback engine, single replica:
  `docker compose -f deploy/compose/compose.yaml -f deploy/compose/compose.gateway.yaml up -d`.
- **Enterprise profile** — PostgreSQL, external secrets, multiple gateway
  replicas. Kubernetes overlays under `deploy/kubernetes/overlays/` and the Helm
  chart wire the same environment variables.
- SQLite is single-writer: run exactly one gateway replica with SQLite. HPA and
  multi-replica deployments require the PostgreSQL database.

## Tests

```sh
cd services/gateway
bun test
```

The PostgreSQL adapter test is conditional; point it at a disposable database:

```sh
docker run -d --rm --name umba-gateway-pgtest \
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=umba_test \
  -p 127.0.0.1::5432 postgres:17.6
UMBA_TEST_POSTGRES_URL=postgres://postgres:test@127.0.0.1:<port>/umba_test bun test
```

Tests use real HTTP servers and real SQLite/PostgreSQL; only the upstream engine
is a local fake.

## Current limits

- No password reset, email verification or SAML federation (OIDC is implemented).
- Sessions are opaque random tokens stored as SHA-256 hashes, not JWT; the
  gateway must see every request.
- The audit log is append-only in the database; export/retention policies are
  operational work.
- The gateway proxies the engine API; it does not yet serve the web console
  bundle itself.
- Billing is sandbox-only: checkouts are simulated locally and never contact a
  payment provider. Live payments are refused by config validation.
- Backups require SQLite; PostgreSQL restores are not yet supported through the
  API.
- No hosted gateway is deployed; GHCR image state is unverified.
