# @umba/browser-mcp

A dependency-light MCP server (stdio JSON-RPC) that exposes the UMBA browser
bridge as agent tools. It does not automate Chrome itself; every call goes
through `@umba/browser-bridge`, which enforces pairing, grants and the site
allowlist.

## Configure an MCP client

```json
{
  "mcpServers": {
    "umba-browser": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/umba-code/packages/browser-mcp/src/index.ts"]
    }
  }
}
```

The server reads the bridge URL and token from
`~/.umba-code/browser-bridge.json`. Overrides:

| Variable | Meaning |
| --- | --- |
| `UMBA_BRIDGE_URL` | Full agent WebSocket URL, e.g. `ws://127.0.0.1:4517/agent` |
| `UMBA_BRIDGE_TOKEN` | Pairing token override |
| `UMBA_HOME` | Configuration directory (default `~/.umba-code`) |

Run `bun run src/index.ts --help` for the same list.

## Tools

The server exposes navigation, tab management, page reading, accessibility
snapshots, element interaction, waiting, screenshots, optional diagnostics,
approval requests and user handoffs. The authoritative list lives in
`packages/browser-bridge/src/protocol.ts` and is advertised through MCP
`tools/list`.

Every page-derived result is wrapped in an untrusted-content envelope before it
reaches the model. Screenshots are returned as MCP image content. Errors are
mapped to the bridge's stable codes (`POLICY_DENIED`, `TAB_NOT_GRANTED`,
`TAB_NOT_FOUND`, `HANDOFF_REQUIRED`, …).

## Security properties

- The bridge owns authorization. A compromised or buggy extension cannot expand
  what the agent may do.
- Writes require an `interact` grant; read-only grants can read and snapshot but
  cannot click, type or navigate.
- Sensitive fields and CAPTCHA/payment boundaries produce a handoff instead of
  an attempted fill.
- The MCP server does not read `~/.umba-code` beyond the bridge config and does
  not persist page content.

## Tests

```sh
~/.bun/bin/bun test
```

`test/server.test.ts` covers MCP framing, tool listing, untrusted wrapping and
error mapping. `test/bridge.test.ts` runs the real bridge with a fake extension
and exercises the MCP server end to end, including screenshots.

## Licence

MIT. See the repository `NOTICE` and `docs/LICENSING.md`.
