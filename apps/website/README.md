# @umba/website

The UMBA CODE product site and download centre, intended for
`https://code.umbaconsulting.com`. Plain HTML, CSS and JavaScript with no runtime
framework and no third-party browser dependency.

**Status (15 December 2026):** source and local static build only. The site is
**not deployed**: `code.umbaconsulting.com` returned NXDOMAIN during the audit.
Hosting configuration and a dry-run deployment workflow exist in `deploy/web/`.
The source verify gate passed in hosted CI (run 49545996431 and later runs including 49557176535); no web deployment,
DNS record or TLS certificate has been verified.

```sh
bun run build.ts --check   # required sources and brand assets exist
bun run build.ts           # writes dist/
bun run build.ts --serve   # http://127.0.0.1:4321
bun test                   # catalogue + page/CSP/internal-link tests
```

## Pages (8)

| Source | Clean route | Purpose |
| --- | --- | --- |
| `src/index.html` | `/` | Product overview and honest availability notice |
| `src/docs.html` | `/docs` | Quick start, CLI build-from-source, agents, browser setup, upgrade/uninstall |
| `src/security.html` | `/security` | Trust boundaries, gateway controls, DevOps gates, known limitations |
| `src/enterprise.html` | `/enterprise` | Workspace gateway, RBAC, PostgreSQL, deployment profiles |
| `src/releases.html` | `/releases` | No published release; channel matrix and source milestones |
| `src/support.html` | `/support` | Documentation-first support, disclosure route, FAQ |
| `src/download.html` | `/download` | Catalogue rendered from `src/downloads.json` |
| `src/licensing.html` | `/licensing` | MIT licence, attribution and UMBA trademark boundary |

`build.ts --serve` rewrites the clean routes; on a static host without rewrites
use the `.html` paths (`/docs.html`, etc.). `sitemap.xml` lists all eight routes.

## Download contract

`src/downloads.json` is the only place a download is declared. The build
refuses to publish when:

- a platform is marked `available` without an artefact;
- an artefact lacks a 64-character lowercase SHA-256 checksum or byte size;
- a URL is not HTTPS (except `/downloads/` local paths, which are checked for
  traversal);
- dates are not `YYYY-MM-DD`, ids are duplicated, or URLs collide.

The shipped catalogue publishes **zero** artefacts: 0 available, 1 preview
(Chrome extension Manifest V3, Chrome 116+, built and loaded unpacked from
`extensions/chrome`, not on the Chrome Web Store) and 6 planned (macOS, Windows,
Linux, web console, Android, iOS). The CLI is built from source via
`docs/INSTALLATION.md`; there is no download button for it. Do not change a
status to `available` without a real file, checksum and signature.

## Hosting

`dist/` is a static tree; serve it with any web server. The pages carry a strict
CSP meta policy (`script-src 'self'`, no inline styles or scripts) plus a
`frame-ancestors 'none'` response header. `/download` and `/licensing` (and the
other pages) are real files, so a rewrite is convenient but not required.
Deploy behind TLS and keep `/downloads/` immutable: publish a new filename for
every build rather than replacing a file users may already be verifying.

The site build generates `sitemap.xml` and `build-info.json`; neither is a
release manifest.

## Tests and browser smoke

- `test/catalog.test.ts` — download catalogue schema, counts and artefact rules.
- `test/pages.test.ts` — all eight pages ship the strict CSP with no inline
  script/style/handlers, internal links resolve to shipped files, and required
  sections exist.

With both preview servers running (website on 4321, web console on 4322), the
smoke script drives real Chrome for Testing over CDP, asserts the rendered DOM
on all eight pages plus the web console, fails on page exceptions and console
errors, and writes screenshots to the temp directory:

```sh
UMBA_CHROME="/path/to/chrome" UMBA_SMOKE_DIR=/some/dir bun run scripts/smoke-web.ts
```

Set `UMBA_E2E_PASSWORD` to also log in to a running engine through the console.
The script never touches your Chrome profile. The 15 December 2026 audit run
covered all eight site pages plus the web-console login view at desktop width
and the home/docs pages at mobile width (11 screenshots, zero browser errors).
The optional `UMBA_E2E_PASSWORD` authenticated console check was not exercised
because no engine password was supplied.
