# Licensing and Open-Source Compliance — UMBA CODE

**Document owner:** UMBA Consulting Engineers
**Upstream:** [`anomalyco/opencode`](https://github.com/anomalyco/opencode)
**Upstream commit inspected:** `e454d47935d3c641d99f97e70e3c74d54a9a204c` (2026-12-14, branch `dev`, engine version 2.5.1)
**Status:** Current as of the audit above. Re-verify before every public release.

---

## 1. Upstream licence

The upstream repository is licensed under the **MIT License**:

```
MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The unmodified upstream text is retained in [`LICENSE`](../LICENSE). Do not remove it.

## 2. What UMBA must do

MIT is permissive but conditional. Every distribution of UMBA CODE — source, binary, installer, container, or hosted copy that includes the software — must:

1. Include the upstream copyright notice and permission notice in the distribution.
2. Include the same notice for UMBA's own MIT-licensed additions.
3. Preserve third-party copyright notices and licence texts bundled with dependencies.
4. Not use the upstream authors' names or trademarks to endorse UMBA CODE.
5. Not claim ownership of upstream OpenCode intellectual property.

For desktop and mobile installers, include `LICENSE`, `NOTICE`, and `THIRD_PARTY_NOTICES.md` in the installed application bundle and expose them from the About/Legal screen. For web deployments, publish them at `/legal/license` and `/legal/third-party`.

For the Chrome extension, include the notices in the packaged `NOTICE` file and in the extension's About panel.

## 3. UMBA additions

Original UMBA CODE code, documentation, visual identity, and design system are:

```
Copyright (c) 2026 UMBA Consulting Engineers

Licensed under the MIT License. See LICENSE.
```

The UMBA name, the UMBA CODE name, the UMBA lion mark, and the UMBA wordmark are **trademarks of UMBA Consulting Engineers and are not licensed under MIT**. Forks may retain the MIT copyright notices but must remove UMBA branding and must not imply affiliation.

This keeps the combined work simple to redistribute: MIT in, MIT out, with trademarks reserved. Commercial licensing of UMBA services, hosted infrastructure, and support is separate from the source licence.

## 4. Trademark boundary

| Mark | Owner | UMBA use |
| --- | --- | --- |
| OpenCode / opencode.ai | Upstream project | Nominative reference only: "Built on the OpenCode engine". No logo use, no endorsement claim. |
| anomalyco | Upstream organisation | Reference in attribution and repository links only. |
| UMBA / UMBA CODE / UMBA Consulting Engineers | UMBA Consulting Engineers | Product identity, subject to UMBA brand guidelines. |
| Chrome, Google Chrome, Chrome Web Store | Google LLC | Descriptive use for compatibility and distribution. |
| Windows, macOS, Linux, Android, iOS, App Store, TestFlight | Their respective owners | Descriptive compatibility statements only. |

Never state or imply that UMBA CODE is an official OpenCode release, that the upstream authors endorse it, or that UMBA owns OpenCode.

## 5. Dependency and asset audit

The audit covers runtime code, build tooling, fonts, icons, sample media, and generated assets.

- **Engine dependencies** are declared in the root `package.json` `catalog`, package manifests, `Cargo.lock`, and `bun.lock`. Upstream already vendors licence information in `packages/desktop/vendor` and `packages/desktop/THIRD_PARTY_NOTICES.md`. Preserve both.
- **Fonts:** UMBA web surfaces use Inter, Inter Tight, and JetBrains Mono under the SIL Open Font License 1.1. The OFL text and copyright notices must ship with the WOFF2 files. If fonts are subset or renamed, follow the OFL reserved-font-name rules.
- **Icons:** UMBA product marks are original SVG artwork in `branding/assets`. No third-party icon set is copied into the brand package. Upstream interface icons remain under the upstream MIT licence.
- **Screenshots and media:** only capture UMBA-built surfaces with no customer data, third-party logos, or personal information. Keep a source file and capture date for every published image.
- **Generated artifacts:** record SHA-256 hashes in `branding/generated/manifest.json` and in release metadata. Every downstream copy (desktop, PWA, extension, identity, UI favicons, mobile, GitHub card, README banners) is verified by `branding/npm run check`; see [Brand assets](BRANDING.md).

**Implemented 15 December 2026:** `script/licenses.ts` inventories all supported
lockfile targets (linux/darwin/win32, x64/arm64, glibc/musl) from `bun.lock` and
installed package metadata. `bun run licenses:inventory` deterministically writes
the committed [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md),
[`licenses/inventory.json`](../licenses/inventory.json) (1,181 packages, 211
without a bundled licence file) and CycloneDX 1.5
[`licenses/sbom.cdx.json`](../licenses/sbom.cdx.json). `bun run licenses:check`
verifies the committed artefacts against the lockfile and locally installed
package metadata/text hashes and runs in hosted CI.

The upstream desktop notices at
[`packages/desktop/THIRD_PARTY_NOTICES.md`](../packages/desktop/THIRD_PARTY_NOTICES.md)
are preserved. The engine runtime image and CLI archives package `LICENSE`,
`NOTICE`, `THIRD_PARTY_NOTICES.md`, the licence inventory and CycloneDX SBOM.
Desktop/mobile installers, Chrome Web Store packaging and public legal pages
remain outstanding, and an independent legal review plus resolution of the 211
packages without bundled licence files remain release blockers before any public
download.

## 6. SBOM and release evidence

Every release must publish:

1. An SPDX or CycloneDX SBOM for each desktop, mobile, web, and extension artifact.
2. SHA-256 checksums for every downloadable file.
3. Platform signature evidence (Apple notarisation ticket, Authenticode signature, Android APK signature, extension CRX/signature).
4. A source archive or tagged commit corresponding exactly to the binaries.
5. The licence bundle described in section 2.

Unsigned or unverifiable artifacts must not appear in the download centre as stable downloads.

## 7. Modification record

Upstream modifications are tracked in [`docs/REBRANDING_AUDIT.md`](REBRANDING_AUDIT.md) and in git history. Rules:

- Keep upstream copyright headers in files that retain upstream code.
- Add `// UMBA CODE modification` (or the language equivalent) at each material behavioural change.
- Never delete an upstream licence header to hide provenance.
- Keep the upstream remote configured for diffing and security updates.

## 8. Redistribution scenarios

| Scenario | Obligation |
| --- | --- |
| Internal UMBA deployment | Keep notices in the repository and deployed legal pages. |
| Public binary download | Ship LICENSE, NOTICE, THIRD_PARTY_NOTICES, SBOM, checksums, signatures. |
| Chrome Web Store | Include licence bundle inside the extension package and link to the public licence page. |
| Mobile app stores | Include the licence bundle in-app and in the store listing's licence field. |
| Hosted web app | Publish legal pages and preserve source notices in the served build. |
| Fork by a third party | Keep MIT notices; remove UMBA marks; do not imply endorsement. |

## 9. Review gate

Before tagging a release, the release owner confirms:

- [ ] `LICENSE` still contains the upstream MIT notice.
- [ ] `NOTICE` records UMBA modifications and attribution.
- [ ] `THIRD_PARTY_NOTICES.md` is regenerated and committed.
- [ ] Brand assets are original or properly licensed; font licences are present.
- [ ] No secret, personal path, customer name, or unlicensed screenshot is included.
- [ ] Every published download has a checksum and a verified signature.
- [ ] The website download centre reads real release metadata, not placeholder files.
