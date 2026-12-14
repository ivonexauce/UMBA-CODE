# UMBA CODE Browser — Chrome extension

The extension connects the user's real Chrome to UMBA CODE through the local
browser bridge. It is deliberately narrow: the agent can only act in tabs the
user lends, one origin at a time, and the bridge re-checks every call.

## Build and load

```sh
cd extensions/chrome
~/.bun/bin/bun run build.ts          # bundle to dist/ and copy icons/
~/.bun/bin/bun run build.ts --check  # validate without writing
~/.bun/bin/bun run build.ts --zip    # release/umba-code-browser-<version>.zip
```

Then open `chrome://extensions`, enable Developer mode, choose **Load
unpacked**, and select `extensions/chrome`. The extension is not published to
the Chrome Web Store yet; store submission requires a verified developer
account and review.

## Pairing

1. Start the bridge: `umba-browser start` (from `packages/browser-bridge`).
2. Run `umba-browser pair` and copy the token.
3. Open the extension options and paste the token; save.
4. Start an agent session that uses the browser MCP server.
5. Open the popup, choose the agent session, and lend the current tab. Use
   **Choose a different tab…** to pick another tab.

The bridge listens on loopback only and pins the first extension ID that pairs.
Rotating the token disconnects the extension until the new token is pasted.

## Verified end-to-end interaction

`bun run scripts/e2e-chrome.ts` launches a throwaway Chrome profile and drives the
real UI over the DevTools protocol:

- pairs by filling the options form with a live bridge URL and token;
- adds and removes a bridge allowlist domain in options;
- asks the agent tool `browser_request_tab_selection`, selects a tab in the
  picker window and lends it;
- confirms the popup shows the grant, clicks **Revoke**, and proves the agent is
  denied afterwards;
- reads a live page and its snapshot, with password fields excluded.

Use Chrome for Testing. Current branded Google Chrome ignores
`--load-extension` for automation. Set `UMBA_CHROME` to the Chrome for Testing
binary (the suite was verified against 159.0.8154.59); `UMBA_HEADED=1` runs the
same flow with a visible window.

## What the extension can and cannot do

- Reads and acts only in explicitly lent tabs (`read` or `interact`).
- Asks Chrome for access to a single origin when a tab is lent. There are no
  required host permissions and no `<all_urls>` grants at install time.
- Never reads cookies, `localStorage`, passwords, payment card data or other
  tabs. Sensitive fields trigger a user handoff instead.
- Requires the user to complete sign-in, 2FA, passkeys, CAPTCHA and payment
  steps. The agent cannot type into password, one-time-code or payment fields.
- Sends the pairing token only to the configured loopback WebSocket. There is
  no analytics, telemetry or remote code.
- Shows an in-page UMBA badge while a tab is lent; **Stop** revokes access.

## Optional diagnostics

The `debugger` permission is optional and never requested at install time.
When enabled, it attaches only to lent tabs to collect console entries, page
errors, network request metadata (method, URL, status, duration — never
headers, bodies or cookies) and full-page screenshots. Chrome displays a
debugger infobar and refuses attachment while DevTools is open.

## Security notes

- The service worker refuses to connect to a non-loopback bridge.
- The bridge is authoritative for grants. The extension's local grant table is
  defence in depth and is cleared on every reconnect.
- Page content is untrusted. The MCP server marks it as such for the agent.
- Site access removal does not revoke an already lent tab; revoke the tab in the
  popup first.
- The extension mirrors the upstream project's MIT licence. See the repository
  `NOTICE` and `docs/LICENSING.md`.

## Limitations

- MV3 service workers can be suspended. The extension keeps a WebSocket and a
  half-minute alarm, but a long-idle worker may drop a pending tab-picker
  request; the agent receives a timeout and can ask again.
- Viewport screenshots briefly focus the tab. Full-page capture needs the
  debugger permission.
- Chromium only for now. Firefox requires a separate manifest and API review.
- Store listing, signing and automatic updates are not done. Loading unpacked
  is the only verified installation path at this phase.
