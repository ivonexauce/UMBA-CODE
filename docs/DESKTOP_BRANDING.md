# Desktop branding

**Status:** In progress; source implementation verified only as a macOS arm64
debug build on 14 December 2026 (not hosted CI, not signed, not distributed).
The shell is UMBA-branded; the new-session wordmark and its Easter egg still use
the upstream OpenCode glyphs. No installer or production release exists.

## What is branded

| Surface | Value |
| --- | --- |
| Product / window title | `UMBA CODE`, `UMBA CODE Beta`, `UMBA CODE Dev` by channel |
| Settings window title | `Settings · UMBA CODE` |
| Publisher (installer / PE metadata) | `UMBA Consulting Engineers` |
| Homepage | `https://code.umbaconsulting.com` |
| About page | UMBA description, tagline, site, pixel wordmark `UMBACODE`, copyright and trademark lines that retain upstream attribution |
| Help / documentation links | `https://docs.code.umbaconsulting.com`; feedback opens `https://umbaconsulting.com` |
| Connect screen | UMBA CODE lockup with the tagline instead of the upstream wordmark |
| Splash | Upstream stroke animation plus the UMBA CODE lockup and tagline |
| App, installer, PWA icons | Generated from `branding/assets/mark.svg` and synced by `branding/scripts/sync.mjs` |
| Default theme | `packages/desktop/apps/desktop/assets/theme.json` uses UMBA navy, ivory and gold tokens |
| Updates | Disabled at compile time until UMBA signing and feed infrastructure exist |

The icon sync is reproducible:

```sh
cd branding
npm run build
npm run sync
npm run check
```

`npm run check` also verifies the PWA icons, extension icons, shared identity artwork, UI favicons,
mobile launcher assets, the GitHub social card and the README banners. See
[Brand assets](BRANDING.md).

## Identifiers deliberately left alone

Changing these would break compatibility with the upstream engine, existing
configuration, databases, deep links, release tooling or signing:

- `opencode` binary and CLI package names
- `@opencode/*` package names and API headers
- `opencode` config directories and database names
- `opencode://` URL scheme
- Windows executable names `opencode-desktop.exe` / `opencode-desktop.dll`
- bundle IDs and Windows AppUserModelIDs
- upstream GitHub links used for provenance and contributor credits

## Update policy

`features/updater/src/lib.rs` sets `UPDATES_ENABLED = false`. Every update entry
point is gated:

- `start_if_packaged` returns before starting the service
- `poll_owed` returns before attaching
- `shared_enabled` is false, so menus and plugin commands hide update actions
- `is_suppressed` is true, so the UI reports the updater as off

A UMBA build must never accept the upstream `opencode.ai/update` feed or upstream
macOS team / Windows publisher identities. Re-enabling updates requires all of:

1. A UMBA update service with HTTPS and a signed manifest.
2. UMBA macOS Developer ID and notarisation credentials.
3. UMBA Windows Authenticode publisher identity.
4. Ed25519 manifest verification keys compiled into the client.
5. Staged, signed releases and a tested rollback path.

## Theme maintenance

`apps/desktop/assets/theme.json` started as the generated upstream token file.
UMBA additions are the `umba-navy-*`, `umba-gold-*` and `umba-ivory-*` palette
entries and remapped dark/light semantic tokens. Regenerating that file from
upstream will drop the UMBA tokens; re-apply the mapping or move the overrides
into a dedicated theme before regeneration.

## Remaining work

- New-session wordmark and the pin-board Easter egg (`features/egg`) are still
  OpenCode glyphs. Changing them needs a dedicated UMBA glyph grid, lodger hole
  and collision layout, not a string replacement.
- The About page still lists upstream writers and illustrators as attribution.
  That is intentional under the MIT licence.
- macOS arm64 debug build verified locally (`cargo check -p opencode-desktop`
  and `cargo build -p opencode-desktop`, 14 December 2026; `--help` executed).
  Windows/Linux builds, installer signing, notarisation/Authenticode, visual
  smoke tests of all branded surfaces, hosted CI and release distribution are
  not verified.
