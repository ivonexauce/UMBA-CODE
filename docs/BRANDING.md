# Brand assets

**Status:** canonical sources, generated masters and every tracked downstream copy verified locally on
15 December 2026. `branding/npm run check` enforces the copies; `UMBA verify` runs it in CI.

## Source of truth

| Layer | Path | Producer |
| --- | --- | --- |
| SVG sources | `branding/assets/` | Hand-authored: lion mark, light mark, circle, mono, favicon, lockups, OG source |
| Raster masters | `branding/generated/` | `branding/scripts/generate.mjs` (45 files and `manifest.json`) |
| Downstream copies | Desktop, PWA, extension, identity, UI favicons, mobile, GitHub card, translated README heroes | `branding/scripts/sync.mjs` |

`branding/scripts/check.mjs` verifies every generated file against `branding/generated/manifest.json`.
`branding/scripts/sync.mjs --check` recomputes every downstream copy and fails on a missing or stale file.
Decoded pixels are compared for raster outputs, so a different libvips encoder does not cause a false
failure.

## Commands

```sh
cd branding
npm ci
npm run build   # regenerate branding/generated from branding/assets
npm run sync    # write every downstream copy
npm run check   # verify generated masters and downstream copies
```

A brand change is complete only when `npm run check` passes and the regenerated files are committed.

## Surfaces

| Surface | Path |
| --- | --- |
| Desktop app, installer, Icon Composer, Windows/macOS/Linux icons | `packages/desktop/apps/desktop/assets/{icon,icon-prod,icon-dev,icon.icns,icon.ico}` |
| Desktop web app (PWA) icons and manifest | `packages/desktop/apps/web/pwa/` |
| Desktop web document title and browser theme colour | `packages/desktop/apps/web/index.html` |
| Chrome extension icons | `extensions/chrome/icons/` |
| Shared identity artwork | `packages/identity/` |
| UI favicons and web app manifest | `packages/ui/src/assets/favicon/` |
| Mobile launcher and splash | `apps/mobile/resources/` |
| Website | Copied from `branding/` by `apps/website/build.ts` |
| Web console | Copied from `branding/` by `apps/web-console/build.ts` |
| GitHub social card | `.github/assets/social-preview.png` |
| README and translated README banners | `README.md`, `README.*.md` |

The website and web console copy the current brand at build time; their `dist/` directories are ignored
and must not be edited.

## GitHub

- Repository description, homepage and topics are set on `ivonexauce/UMBA-CODE`.
- `README.md` uses `branding/generated/og.png` as its banner.
- Translated upstream READMEs use the same banner and carry an upstream-translation notice.
- `.github/ISSUE_TEMPLATE/config.yml` points to UMBA Consulting Engineers and this repository's
  documentation instead of the upstream Discord.
- GitHub has no public API for the repository social preview. Upload `.github/assets/social-preview.png`
  in **Settings → Social preview** whenever `branding/generated/og.png` changes.

## Known residual upstream artwork

These are deliberate or pending decisions, not missed copies:

- `services/site` is the retained upstream OpenCode marketing and documentation site. It still contains
  upstream OpenCode logos and wordmarks and is not part of the UMBA distribution. Remove it or rebuild it
  as a UMBA site before publishing anything from it.
- `packages/ui/src/typography/wordmark` draws the upstream OpenCode wordmark and is currently used only by
  `services/site`.
- `packages/desktop/features/egg` draws the upstream new-session pin-board wordmark. Replacing it needs a
  dedicated UMBA glyph grid and collision layout; see `docs/DESKTOP_BRANDING.md`.
- Upstream identifiers remain intentionally: `opencode` binary and package names, `@opencode/*` packages,
  config and database names, the `opencode://` URL scheme, and Windows executable names.

Never add legacy OpenCode artwork to `branding/`, `.github/assets/`, or a downstream surface. Add any new
consumer to `branding/scripts/sync.mjs` in the same change.
