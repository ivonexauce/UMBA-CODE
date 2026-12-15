# Repository brand assets

The canonical UMBA CODE artwork lives in [`branding/assets`](../../branding/assets); raster copies are
generated into [`branding/generated`](../../branding/generated). Do not add or restore OpenCode artwork
here.

- `social-preview.png` is the 1200×630 GitHub social card, copied from `branding/generated/og.png` by
  `branding/scripts/sync.mjs`.
- GitHub has no public API for uploading the repository social preview. Upload `social-preview.png` in
  **Settings → Social preview** after it changes.
- The README banner already points at `branding/generated/og.png`, so the repository home page and the
  social card stay visually consistent.
