# @umba/devops

Local DevOps control plane for UMBA CODE. It wraps Docker, Docker Compose and
Kubernetes with a small, auditable policy layer used by both the operator CLI and
the agent-facing MCP server.

```sh
bun run src/cli.ts init --project "$PWD/../.." --role operator \
  --image-repository ghcr.io/umba-consulting-engineers/umba-code
bun run src/cli.ts status
```

Add environments to `~/.umba-code/devops.json` (mode `0600`):

```json
{
  "version": 1,
  "role": "operator",
  "projectRoot": "/absolute/path/to/umba-code",
  "imageRepository": "ghcr.io/umba-consulting-engineers/umba-code",
  "environments": {
    "dev": {
      "runtime": "compose",
      "files": ["deploy/compose/compose.yaml", "deploy/compose/compose.dev.yaml"],
      "composeProject": "umba-code",
      "services": ["umba-code"]
    },
    "staging": {
      "runtime": "kubernetes",
      "context": "kind-umba-code",
      "namespace": "umba-code-staging",
      "manifest": "deploy/kubernetes/overlays/staging"
    },
    "production": {
      "runtime": "kubernetes",
      "production": true,
      "context": "production-context",
      "namespace": "umba-code",
      "manifest": "deploy/kubernetes/overlays/production"
    }
  },
  "allowedContexts": ["kind-umba-code", "production-context"]
}
```

## Read commands

```sh
bun run src/cli.ts docker ps
bun run src/cli.ts docker logs <container> --tail 200
bun run src/cli.ts compose dev ps
bun run src/cli.ts compose dev logs umba-code
bun run src/cli.ts k8s staging get pods
bun run src/cli.ts k8s staging logs <pod>
bun run src/cli.ts k8s staging events
bun run src/cli.ts k8s staging describe deployment umba-code
bun run src/cli.ts k8s staging status
bun run src/cli.ts audit --limit 50
```

## Change flow

```sh
bun run src/cli.ts build --tag v2.5.1-umba.1
bun run src/cli.ts deploy staging
bun run src/cli.ts approve req_xxx      # admin, interactive terminal
bun run src/cli.ts apply req_xxx
bun run src/cli.ts rollback production --deployment umba-code
```

- Requests expire after one hour and are immutable once created.
- `operator` can request; `admin` must approve and apply.
- Production approval and application both require typing `APPROVE PRODUCTION`.
- Non-interactive stdin is refused for approvals and production applies.
- One lock file prevents concurrent applies.
- Every command writes JSONL audit data to `~/.umba-code/devops.audit.jsonl`.

## MCP

`bun run src/cli.ts mcp` serves newline-delimited JSON-RPC over stdio. The MCP
surface exposes read tools plus `devops_request_*`. It deliberately has no
approve or apply tool, so an agent cannot approve its own change.

Point an MCP client at:

```json
{
  "mcp": {
    "umba-devops": {
      "type": "local",
      "command": ["bun", "run", "/absolute/path/packages/devops/src/mcp.ts"],
      "enabled": true
    }
  }
}
```

## Tests

```sh
bun test
bun x tsc --noEmit -p tsconfig.json
```

The tests use fake runners and temporary `UMBA_HOME` directories; they never
touch Docker or a real cluster.
