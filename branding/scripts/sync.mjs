#!/usr/bin/env node
// Synchronises every downstream copy of the UMBA CODE brand from branding/.
//
//   node scripts/sync.mjs           rewrite copies
//   node scripts/sync.mjs --check   verify copies without writing (CI)
//
// Raster targets are compared by decoded pixels so a different libvips encoder
// on another platform does not produce a false failure. Direct copies (SVG,
// ICO, ICNS) and generated text are compared byte for byte.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const check = process.argv.includes("--check")
const here = dirname(fileURLToPath(import.meta.url))
const branding = resolve(here, "..")
const repo = resolve(branding, "..")
const assets = join(branding, "assets")
const generated = join(branding, "generated")
const icons = join(generated, "icons")
const favicons = join(generated, "favicon")

const desktop = join(repo, "packages/desktop/apps/desktop/assets")
const pwa = join(repo, "packages/desktop/apps/web/pwa")
const extension = join(repo, "extensions/chrome/icons")
const identity = join(repo, "packages/identity")
const uiFavicons = join(repo, "packages/ui/src/assets/favicon")
const mobile = join(repo, "apps/mobile/resources")

const NAVY = "#14243A"
const LIGHT_SURFACE = "#f7f5f0"
const DARK_SURFACE = "#101318"

const failures = []
const synced = []
const relative = (path) => path.slice(repo.length + 1)

async function write(target, data) {
  const actual = check ? await readFile(target).catch(() => null) : null
  if (!check) {
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
  } else if (!actual) {
    failures.push(`missing ${relative(target)}`)
  } else if (!actual.equals(data)) {
    failures.push(`stale ${relative(target)}`)
  }
  synced.push(relative(target))
}

async function writePng(target, buffer) {
  if (!check) return write(target, buffer)
  const actual = await readFile(target).catch(() => null)
  if (!actual) {
    failures.push(`missing ${relative(target)}`)
    synced.push(relative(target))
    return
  }
  const [expected, found] = await Promise.all([decode(buffer), decode(actual)])
  if (expected.info.width !== found.info.width || expected.info.height !== found.info.height || !expected.data.equals(found.data)) {
    failures.push(`stale ${relative(target)}`)
  }
  synced.push(relative(target))
}

async function decode(buffer) {
  return sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
}

async function png(source, size, target, options = {}) {
  await writePng(target, await sharp(source).resize(size, size, { fit: "cover" }).png(options).toBuffer())
}

async function copy(source, target) {
  await write(target, await readFile(source))
}

async function text(target, value) {
  await write(target, Buffer.from(value))
}

async function maskable(source, size, target) {
  const inner = Math.round(size * 0.8)
  const icon = await sharp(source).resize(inner, inner, { fit: "cover" }).png().toBuffer()
  const offset = Math.round((size - inner) / 2)
  const buffer = await sharp({ create: { width: size, height: size, channels: 4, background: NAVY } })
    .composite([{ input: icon, left: offset, top: offset }])
    .png()
    .toBuffer()
  await writePng(target, buffer)
}

// ---- Desktop app, installer and native icon sets ----
const linuxSizes = [16, 22, 24, 32, 48, 64, 128, 256]
for (const variant of ["icon-prod", "icon-dev"]) {
  const root = join(desktop, variant)
  await copy(join(icons, "icon.icns"), join(root, "icon.icns"))
  await copy(join(icons, "icon.ico"), join(root, "icon.ico"))
  await png(join(icons, "icon-1024.png"), 512, join(root, "icon.png"))
  await png(join(icons, "icon-1024.png"), 512, join(root, "art-512.png"))
  await png(join(icons, "icon-1024.png"), 1024, join(root, "icon-1024.png"))
  await png(join(icons, "icon-1024.png"), 32, join(root, "32x32.png"))
  await png(join(icons, "icon-1024.png"), 64, join(root, "64x64.png"))
  await png(join(icons, "icon-1024.png"), 128, join(root, "128x128.png"))
  await png(join(icons, "icon-1024.png"), 256, join(root, "128x128@2x.png"))
  for (const size of linuxSizes) await png(join(icons, "icon-1024.png"), size, join(root, "linux", `${size}.png`))
}

const iconComposer = join(desktop, "icon-prod", "icon.icon")
await png(join(icons, "icon-1024.png"), 1024, join(iconComposer, "Assets", "icon.png"))
await text(
  join(iconComposer, "icon.json"),
  `${JSON.stringify(
    {
      groups: [
        {
          name: "UMBA CODE",
          layers: [{ name: "UMBA CODE", "image-name": "icon.png", glass: false }],
          shadow: { kind: "none", opacity: 0 },
          translucency: { enabled: false, value: 0.5 },
        },
      ],
      "supported-platforms": { squares: ["macOS"] },
    },
    null,
    2,
  )}\n`,
)

await copy(join(icons, "icon.icns"), join(desktop, "icon.icns"))
await copy(join(icons, "icon.ico"), join(desktop, "icon.ico"))
await png(join(icons, "icon-1024.png"), 1024, join(desktop, "icon", "icon-1024.png"))
await png(join(icons, "icon-1024.png"), 512, join(desktop, "icon", "art-512.png"))
for (const size of linuxSizes) await png(join(icons, "icon-1024.png"), size, join(desktop, "icon", "linux", `${size}.png`))

// ---- Desktop web app (PWA) ----
await png(join(icons, "icon-1024.png"), 32, join(pwa, "icons", "favicon-32.png"))
await png(join(icons, "icon-1024.png"), 96, join(pwa, "icons", "favicon-96.png"))
await png(join(icons, "icon-1024.png"), 180, join(pwa, "icons", "apple-touch-icon.png"))
await png(join(icons, "icon-1024.png"), 192, join(pwa, "icons", "icon-192.png"))
await png(join(icons, "icon-1024.png"), 512, join(pwa, "icons", "icon-512.png"))
await maskable(join(icons, "icon-1024.png"), 192, join(pwa, "icons", "maskable-192.png"))
await maskable(join(icons, "icon-1024.png"), 512, join(pwa, "icons", "maskable-512.png"))

await text(
  join(pwa, "manifest.webmanifest"),
  `${JSON.stringify(
    {
      id: "./",
      name: "UMBA CODE",
      short_name: "UMBA CODE",
      description: "UMBA CODE — Your AI Engineering Workforce",
      start_url: "./",
      scope: "./",
      display: "standalone",
      display_override: ["standalone", "minimal-ui"],
      orientation: "any",
      background_color: LIGHT_SURFACE,
      theme_color: LIGHT_SURFACE,
      user_preferences: {
        color_scheme_dark: { background_color: DARK_SURFACE, theme_color: DARK_SURFACE },
      },
      shortcuts: [{ name: "New session", short_name: "New", url: "./" }],
      icons: [
        { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: "icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      ],
    },
    null,
    2,
  )}\n`,
)

const index = join(pwa, "..", "index.html")
const html = (await readFile(index, "utf8"))
  .replace(/<title>.*?<\/title>/, "<title>UMBA CODE</title>")
  .replace(/<meta name="apple-mobile-web-app-title" content=".*?">/, '<meta name="apple-mobile-web-app-title" content="UMBA CODE">')
  .replace(/(media="\(prefers-color-scheme: light\)" content=").*?(">)/, `$1${LIGHT_SURFACE}$2`)
  .replace(/(media="\(prefers-color-scheme: dark\)" content=").*?(">)/, `$1${DARK_SURFACE}$2`)
for (const marker of ["<title>UMBA CODE</title>", 'content="UMBA CODE"', `content="${LIGHT_SURFACE}"`, `content="${DARK_SURFACE}"`]) {
  if (!html.includes(marker)) failures.push(`${relative(index)} is missing ${marker}`)
}
await text(index, html)

// ---- Chrome extension ----
for (const size of [16, 32, 48, 64, 128, 256]) {
  await copy(join(icons, `icon-${size}.png`), join(extension, `icon-${size}.png`))
}

// ---- Shared identity artwork ----
await copy(join(assets, "mark.svg"), join(identity, "mark.svg"))
await copy(join(assets, "mark-light.svg"), join(identity, "mark-light.svg"))
await png(join(icons, "icon-1024.png"), 96, join(identity, "mark-96x96.png"))
await png(join(icons, "icon-1024.png"), 192, join(identity, "mark-192x192.png"))
await png(join(icons, "icon-1024.png"), 512, join(identity, "mark-512x512.png"))
await copy(join(icons, "icon-light-512.png"), join(identity, "mark-512x512-light.png"))

// ---- UI favicon and web app manifest ----
await copy(join(assets, "favicon.svg"), join(uiFavicons, "favicon.svg"))
await copy(join(assets, "favicon.svg"), join(uiFavicons, "favicon-v3.svg"))
await copy(join(icons, "icon.ico"), join(uiFavicons, "favicon.ico"))
await copy(join(icons, "icon.ico"), join(uiFavicons, "favicon-v3.ico"))
await png(join(icons, "icon-1024.png"), 96, join(uiFavicons, "favicon-96x96.png"))
await png(join(icons, "icon-1024.png"), 96, join(uiFavicons, "favicon-96x96-v3.png"))
await copy(join(favicons, "apple-touch-icon.png"), join(uiFavicons, "apple-touch-icon.png"))
await copy(join(favicons, "apple-touch-icon.png"), join(uiFavicons, "apple-touch-icon-v3.png"))
await maskable(join(icons, "icon-1024.png"), 192, join(uiFavicons, "web-app-manifest-192x192.png"))
await maskable(join(icons, "icon-1024.png"), 512, join(uiFavicons, "web-app-manifest-512x512.png"))
await text(
  join(uiFavicons, "site.webmanifest"),
  `${JSON.stringify(
    {
      name: "UMBA CODE",
      short_name: "UMBA CODE",
      id: "/",
      start_url: "/",
      scope: "/",
      icons: [
        { src: "/web-app-manifest-192x192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: "/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
      theme_color: NAVY,
      background_color: DARK_SURFACE,
      display: "standalone",
    },
    null,
    2,
  )}\n`,
)

// ---- Mobile launcher and splash ----
await png(join(icons, "icon-1024.png"), 1024, join(mobile, "icon.png"), { compressionLevel: 9 })
const splashIcon = await sharp(join(icons, "icon-1024.png")).resize(512, 512).png().toBuffer()
await writePng(
  join(mobile, "splash.png"),
  await sharp({ create: { width: 2732, height: 2732, channels: 4, background: NAVY } })
    .composite([{ input: splashIcon, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer(),
)

// ---- GitHub repository artwork ----
await copy(join(generated, "og.png"), join(repo, ".github/assets/social-preview.png"))

// ---- Translated README heroes ----
const hero = `<p align="center">\n  <img src="branding/generated/og.png" alt="UMBA CODE — Your AI Engineering Workforce" width="640" />\n</p>`
const notice =
  "> **Upstream translation.** This file is retained from the OpenCode repository. Its text may describe upstream OpenCode rather than UMBA CODE; see [README.md](README.md) for current UMBA CODE documentation."
for (const name of (await readmeNames())) {
  const target = join(repo, name)
  const source = await readFile(target, "utf8")
  const withHero = source.replace(/<p align="center">[\s\S]*?logo-ornate[\s\S]*?<\/p>/, hero)
  const withNotice = withHero.includes(notice) ? withHero : withHero.replace(hero, `${hero}\n\n${notice}\n`)
  const updated = withNotice.replace(`${notice}\n<p`, `${notice}\n\n<p`)
  if (source.includes("logo-ornate") && withHero === source) failures.push(`could not replace the upstream hero in ${name}`)
  await text(target, updated)
}

async function readmeNames() {
  const entries = await readdir(repo)
  return entries.filter((name) => /^README\..+\.md$/.test(name)).sort()
}

if (failures.length) {
  console.error(`Brand copies out of sync (${failures.length}):\n${failures.map((line) => `  ${line}`).join("\n")}`)
  console.error("Run `npm run sync` in branding/ and commit the result.")
  process.exit(1)
}

console.log(check ? `verified ${synced.length} brand copies` : `synced ${synced.length} brand copies`)
