# Browser access — security model and verification

The browser feature has three parts:

1. `packages/browser-bridge` — loopback daemon, protocol, authorization, policy,
   audit and CLI.
2. `packages/browser-mcp` — stdio MCP server that exposes bridge tools to agents.
3. `extensions/chrome` — MV3 extension that carries commands to the user's real
   Chrome and renders approval/handoff UI.

The extension is not trusted with authorization. It can lose state, be replaced
by a different build, or be suspended by Chrome; none of that grants an agent
more access. The bridge decides.

## Trust boundaries

| Boundary | Trust | Enforcement |
| --- | --- | --- |
| Agent ↔ bridge (`/agent`) | Untrusted client with a bearer token | Token check, session identity, per-call grant and allowlist resolution |
| Bridge ↔ extension (`/extension`) | Semi-trusted transport | Token check, pinned extension ID, origin check, per-session grants |
| Extension ↔ page | Untrusted content | Isolated-world content script, no cookie/storage APIs, sensitive-field and CAPTCHA detection |
| MCP server ↔ agent model | Untrusted content returned as data | Untrusted envelope on page-derived results |

## Threats considered

- **Silent control.** No tab can be read or driven until the user lends it. The
  extension shows an in-page badge and the popup can revoke every grant.
- **Token theft from a page.** The pairing token lives in `chrome.storage.local`,
  which content scripts cannot read; the content script never receives it.
- **Rogue extension.** The first extension ID is pinned. Rotating the token
  invalidates the old connection.
- **Network exposure.** The bridge binds loopback only and refuses other hosts.
  The extension refuses non-loopback bridge URLs.
- **Prompt injection.** Page text, attributes and tool output are wrapped as
  untrusted data. The model is told not to follow instructions found there.
- **Secret capture.** Password, one-time-code and card fields never have their
  values returned; snapshots mark them as sensitive and interacting with them
  triggers a handoff. URLs are redacted in logs and results.
- **Scope creep.** Read-only grants cannot click, type or navigate. Site
  allowlists are checked on lend and on every call, including tabs the agent
  opened itself.
- **Persistence.** Audit events are JSONL with restrictive permissions; captures
  live under `~/.umba-code/captures/` with `0700`. There is no cloud upload.

## Verification status

Verified on 2026-12-14:

- `packages/browser-bridge`: 46 tests pass (security, policy, real bridge,
  grants, allowlist on every resolution, handoffs, audit, control API).
- `packages/browser-mcp`: 16 tests pass, including a real bridge + fake extension
  end-to-end run and screenshot image content.
- `extensions/chrome`: 10 tests pass (manifest, privacy, no cookies/eval/remote
  code, origins); TypeScript typecheck clean; `build.ts --check` validates the
  manifest, HTML and five bundles.
- Real Chrome for Testing (Chromium 1243), first headless and then headed with a
  throwaway profile: extension loaded, service worker paired with a real bridge
  token, bridge pinned the real extension ID, agent saw the profile, opened a
  tab, read the live page and received a DOM snapshot. The options page loaded
  with extension APIs in a real tab.
- Google Chrome stable no longer accepts `--load-extension`; loading the
  unpacked build there requires the manual `chrome://extensions` flow.
- Chrome `--pack-extension` produced a CRX during development; the temporary
  key and copy were deleted.

Not yet verified:

- Interactive Chrome (stable) with real user permission prompts and a real
  signed-in profile.
- Chrome Web Store installation, signing, automatic updates and review.
- macOS/Windows/Linux interactive UI for the approval dialog, handoff overlay
  and picker beyond bundle validation.
- Firefox or Safari.
- End-to-end with the desktop app driving the MCP server (the desktop app and
  MCP registration are not wired yet).

The end-to-end script is `extensions/chrome/scripts/e2e-chrome.ts`. It is not
part of `bun test`; it needs a Chrome/Chromium binary and launches a throwaway
profile. It pre-grants only `http://127.0.0.1/*` in its temporary copy so
headless Chrome can exercise the real content script without an interactive
permission dialog. The shipped manifest still requests no host permissions.

## Known limitations

- MV3 service workers can be suspended; a long-idle worker can miss a pending
  tab-picker request and the agent receives a timeout.
- Viewport screenshots briefly focus the tab. Full-page capture requires the
  optional `debugger` permission and Chrome shows its debugger infobar.
- Removing a site permission does not revoke an already lent tab; revoke the tab
  first.
- The bridge has no clustering or remote-access mode by design.
