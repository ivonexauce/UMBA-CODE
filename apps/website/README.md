# @umba/website

The UMBA CODE marketing site and download centre, served at
`code.umbaconsulting.com`. Plain HTML, CSS and JavaScript with no runtime
framework and no third-party browser dependency.

```sh
bun run build.ts --check   # required sources and brand assets exist
bun run build.ts           # writes dist/
bun run build.ts --serve   # http://127.0.0.1:4321
bun test
```

## Download contract

`src/downloads.json` is the only place a download is declared. The build
refuses to publish when:

- a platform is marked `available` without an artefact;
- an artefact lacks a 64-character lowercase SHA-256 checksum or byte size;
- a URL is not HTTPS (except `/downloads/` local paths, which are checked for
  traversal);
- dates are not `YYYY-MM-DD`, ids are duplicated, or URLs collide.

The shipped catalogue publishes **no** signed artefacts. Desktop, mobile and
store builds are marked `planned` until signing infrastructure exists. Do not
change a status to `available` without a real file, checksum and signature.

## Hosting

`dist/` is a static tree; serve it with any web server. The pages carry a strict
CSP meta policy (`script-src 'self'`, no inline styles or scripts) plus a `frame-ancestors 'none'` response header. `/download`
and `/licensing` are real files (`download.html`, `licensing.html`), so a
rewrite is convenient but not required. Deploy behind TLS and keep
`/downloads/` immutable: publish a new filename for every build rather than
replacing a file users may already be verifying.

The site build generates `sitemap.xml` and `build-info.json`; neither is a
release manifest.

## Browser smoke test

With both preview servers running, this drives real Chrome for Testing over CDP,
asserts the rendered DOM, fails on page exceptions and console errors, and writes
screenshots to the temp directory:

```sh
bun run smoke
```

Set `UMBA_E2E_PASSWORD` to also log in to a running engine through the console.
The script never touches your Chrome profile.
