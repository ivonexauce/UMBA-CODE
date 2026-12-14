# @umba/mobile

Android and iOS shells for UMBA CODE. Both shells wrap the web console in
Capacitor; the console is the single source of truth, so mobile does not drift
from the web client.

## Honest status

This repository contains the shell **configuration, launcher assets and
preflight checks**. It does not contain generated `android/` or `ios/` projects,
a signed APK/AAB, an IPA or a TestFlight/store listing. Those require Android
Studio, Xcode and signing credentials that were not available in the build
environment. Nothing here should be read as a shipped mobile app.

What _is_ verified here:

- `capacitor.config.json` pins `com.umbaconsulting.umbacode`, HTTPS-only
  navigation, no mixed content and iOS app-bound domains.
- `bun run check` refuses to pass until the web console build exists and the
  1024×1024 icon and 2732×2732 splash are valid PNGs of the right size.
- `bun test` covers the validator with negative cases (cleartext, mixed content,
  smuggling schemes through `allowNavigation`, path traversal via `webDir`).

## Commands

```sh
bun run assets      # regenerate icon/splash from branding/generated
bun run build:web   # build apps/web-console/dist
bun run check       # preflight configuration and assets
bun test

bun run add:android # requires Android Studio + SDK
bun run add:ios     # requires Xcode
bun run sync
```

`bun run add:*` downloads the Capacitor CLI on demand; Capacitor is deliberately
not a dependency of the monorepo until the native projects are committed and
their versions pinned.

## Security notes

- The shell only loads bundled assets; remote navigation is limited to the
  hosts in `server.allowNavigation`.
- `allowMixedContent` is false. Plain HTTP is only permitted for explicit
  loopback engine URLs, never for remote hosts.
- The console keeps the server password in `sessionStorage` for the current tab
  and clears it on disconnect. It never writes it to `localStorage`. Mobile
  WebViews are single-origin, so this remains inside the app sandbox.
- Deep links, biometric unlock and certificate pinning are **not implemented**.
  Treat the current shell as a development preview.
