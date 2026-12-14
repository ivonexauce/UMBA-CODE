# @umba/web-console

Read-only web console preview for a local or self-hosted UMBA CODE engine. It is
a static site; it holds no server credentials and runs no code from the engine.

```sh
bun test
bun run build.ts --check
bun run build.ts
bun run build.ts --serve   # http://127.0.0.1:4322
```

## What it does

- Connects to `opencode serve` with HTTP Basic auth (`opencode:<password>`).
- Shows `/api/info`, the session list and plain text message parts.
- Renders all engine data with `textContent`; tool output and reasoning parts are
  deliberately not displayed.
- Keeps the password in `sessionStorage` for this tab only, and clears it on
  disconnect. It is never written to `localStorage`.
- Rejects credentials embedded in URLs and non-HTTP schemes.

It does **not** send prompts, approve permissions or deploy anything. Those
actions belong to the desktop/TUI and the approval-gated DevOps CLI.

## Connecting to a local engine from the hosted console

A page served over HTTPS can call `http://127.0.0.1:4096` in current browsers
because loopback is a trustworthy origin, but the engine must allow the console
origin:

```sh
opencode serve --hostname 127.0.0.1 --cors https://app.code.umbaconsulting.com
```

or add the origin to the `cors` array in the server config. Without it the
browser blocks the response. Never expose the engine on `0.0.0.0` without TLS,
a strong password and a firewall.

## PWA and mobile

The build ships a web manifest and maskable icons, so the console can be
installed as a PWA. `apps/mobile` wraps the same build in Capacitor; see its
README for the honest status of native shells.

## CSP

`connect-src` allows same-origin, any HTTPS host, and loopback HTTP. Arbitrary
plain-HTTP hosts are refused by the browser. If you narrow this further, remote
self-hosted engines stop working; if you widen it to `http:`, a compromised page
could leak the password in clear text.
