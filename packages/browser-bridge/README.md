# @umba/browser-bridge

The local browser bridge connects UMBA CODE agents to the user's real Chrome
through the UMBA Chrome extension. It is the only component that decides what a
browser tool may do. The extension is a transport and a second line of defence,
not the authority.

```text
agent / MCP server  ──ws /agent──▶  bridge (loopback only)  ──ws /extension──▶  MV3 extension
                                          │
                                          ├─ pairing token + pinned extension ID
                                          ├─ site allowlist
                                          ├─ per-session tab grants (read | interact)
                                          ├─ handoff state for login/2FA/CAPTCHA/payments
                                          └─ JSONL audit log + private captures
```

## Run it

```sh
# from this directory
~/.bun/bin/bun run src/cli.ts start

# or, after installing the workspace
umba-browser start
umba-browser pair
umba-browser status
umba-browser allow example.com
umba-browser logs --limit 50
umba-browser doctor
```

Defaults:

| Item | Value |
| --- | --- |
| Bind address | `127.0.0.1:4517` (loopback only) |
| Config | `~/.umba-code/browser-bridge.json` (mode `0600`) |
| Audit log | `~/.umba-code/browser-bridge.audit.jsonl` |
| Captures | `~/.umba-code/captures/` (mode `0700`) |

Set `UMBA_HOME` to isolate a development or test instance. The test suite sets
it to a temporary directory; the CLI uses `~/.umba-code` unless you override it.

## Security model

- **Loopback only.** Requests from non-loopback interfaces are rejected; there
  is no LAN or tunnel mode.
- **Pairing token.** A 32+ byte random token is required by both the extension
  and agent endpoints. The first extension ID that pairs is pinned; a different
  ID is refused until the configuration is reset.
- **Explicit tab grants.** A session can only act on a tab the user lent it.
  Grants are per session and per tab, with `read` or `interact` mode. The bridge
  re-resolves and re-checks every tool call instead of trusting extension state.
- **Site allowlist.** URLs are parsed, normalised and checked against the
  configured domain allowlist on lending and on every resolution. Non-HTTP(S)
  schemes are refused.
- **Handoffs.** Login, 2FA/passkey, CAPTCHA and payment steps pause automation
  and ask the user to complete the step in the tab. Sensitive fields are never
  filled by the agent.
- **Redaction.** URLs and audit records redact query values and known sensitive
  keys. Page content is wrapped as untrusted data for the model.
- **No cookie API.** The bridge never requests cookies, page storage, headers or
  request bodies.

## Tests

```sh
~/.bun/bin/bun test
```

`test/security.test.ts` covers pairing, origin checks, token handling and
redaction; `test/policy.test.ts` covers URL/scheme/domain rules;
`test/bridge.test.ts` covers grants, allowlist enforcement on every resolution,
handoffs, audit and the control API against a real in-process bridge.

There is also a real-Chrome end-to-end script in `extensions/chrome/scripts/`.
It is not part of `bun test` because it needs a Chrome binary and launches a
throwaway profile.

## Licence

MIT. See the repository `NOTICE` and `docs/LICENSING.md`.
