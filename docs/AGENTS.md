# UMBA CODE Workforce

UMBA CODE ships specialised agents as project configuration in
`.opencode/agent/`. They are available as selectable primary agents and as
delegated subagents. Each carries an explicit permission boundary; the prompt is
not the only control.

The agents inherit the model and provider configured for the workspace. No model
is pinned in these files, so a pilot can use its approved provider without
editing prompts.

| Agent | Use it for | Edits | Shell | Deploy |
| --- | --- | --- | --- | --- |
| `architect` | Plans, decomposition, risk and definition of done | deny | read-only allowlist, `ask` otherwise | no |
| `engineer` | Implements and runs the local test loop | allow | tests/builds allowed, destructive commands denied | no |
| `reviewer` | Reviews diffs for correctness, tests, security and licence risk | deny | read-only allowlist | no |
| `security` | Threat models and audits code, containers and CI | deny | read-only allowlist | no |
| `operator` | Reads runtime state and prepares deployment requests | deny | DevOps reads allowed; `docker`/`kubectl`/`helm` denied | request only |
| `docs` | Writes operator and developer documentation | `docs/**` only | read-only allowlist | no |

`translator` remains the upstream translation subagent and is unchanged.

## Invoking

- Select an agent in the TUI/desktop agent picker, or mention it with `@architect`.
- Delegate from a session: ask the primary agent to use `architect` or `reviewer`.
- `operator` can create a deployment request through the DevOps MCP server or
  `bun run src/cli.ts deploy <environment>` in `packages/devops`. Only an admin
  can `approve`, and only a human can type `APPROVE PRODUCTION`.

## DevOps MCP

Add the server to the workspace config so the operator can read state and create
requests without gaining apply rights:

```json
{
  "mcp": {
    "umba-devops": {
      "type": "local",
      "command": ["bun", "run", "/absolute/path/to/packages/devops/src/mcp.ts"],
      "enabled": true
    }
  }
}
```

The MCP surface deliberately has no `approve` or `apply` tool. See
`packages/devops/README.md` for commands, roles and audit behaviour.

## Verifying the definitions

Start a server in this repository and query the project location:

```sh
opencode serve --hostname 127.0.0.1 --port 4096
curl -u "opencode:$OPENCODE_PASSWORD" \
  'http://127.0.0.1:4096/api/agent?location%5Bdirectory%5D='"$PWD"
```

The response must list `architect`, `docs`, `engineer`, `operator`, `reviewer` and
`security` alongside the built-ins. A malformed permission block makes the agent
fail to load rather than silently defaulting to full access.

## Limits

- Permission patterns are defence in depth, not a sandbox. The server runs with
  the operating-system permissions of its user.
- Agents can read any file their tools can reach unless you narrow it further.
  Use a dedicated OS user, container or workspace for untrusted repositories.
- A subagent cannot grant itself approval. Production changes still require an
  admin in a terminal.
- Agent prompts are project configuration and travel with the repository. Review
  changes to `.opencode/agent/` like code.
