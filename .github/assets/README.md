# Repository brand assets

The canonical UMBA CODE artwork lives in [`branding/assets`](../../branding/assets); raster copies are
generated into [`branding/generated`](../../branding/generated). Do not add or restore OpenCode artwork
here.

- `logo-dark.svg` and `logo-light.svg` are the README banner lockups for GitHub dark and light themes,
  derived from `branding/assets/lockup.svg` (the light-theme copy changes only the “UMBA” text fill to
  navy so it remains readable on a white background). The README selects them with `<picture>` and
  `prefers-color-scheme`, matching the upstream repository's logo pattern.
- `social-preview.png` is the 1200×630 GitHub social card, copied from `branding/generated/og.png` by
  `branding/scripts/sync.mjs`.
- GitHub has no public API for uploading the repository social preview. Upload `social-preview.png` in
  **Settings → Social preview** after it changes.
- The README banner already points at `branding/generated/og.png`, so the repository home page and the
  social card stay visually consistent.
