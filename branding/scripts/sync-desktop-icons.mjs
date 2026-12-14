import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const here = dirname(fileURLToPath(import.meta.url))
const branding = resolve(here, "..")
const repo = resolve(branding, "..")
const generated = join(branding, "generated", "icons")
const desktop = join(repo, "packages", "desktop", "apps", "desktop", "assets")
const pwa = join(repo, "packages", "desktop", "apps", "web", "pwa", "icons")

const source = join(generated, "icon-1024.png")
const navy = "#14243A"

async function png(size, path) {
  await mkdir(dirname(path), { recursive: true })
  await sharp(source).resize(size, size, { fit: "cover" }).png().toFile(path)
}

async function maskable(size, path) {
  const inner = Math.round(size * 0.8)
  const icon = await sharp(source).resize(inner, inner, { fit: "cover" }).png().toBuffer()
  const offset = Math.round((size - inner) / 2)
  await mkdir(dirname(path), { recursive: true })
  await sharp({ create: { width: size, height: size, channels: 4, background: navy } })
    .composite([{ input: icon, left: offset, top: offset }])
    .png()
    .toFile(path)
}

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true })
  await writeFile(to, await readFile(from))
}

const linuxSizes = [16, 22, 24, 32, 48, 64, 128, 256]
for (const variant of ["icon-prod", "icon-dev"]) {
  const root = join(desktop, variant)
  await copy(join(generated, "icon.icns"), join(root, "icon.icns"))
  await copy(join(generated, "icon.ico"), join(root, "icon.ico"))
  await png(512, join(root, "icon.png"))
  await png(512, join(root, "art-512.png"))
  await png(1024, join(root, "icon-1024.png"))
  await png(32, join(root, "32x32.png"))
  await png(64, join(root, "64x64.png"))
  await png(128, join(root, "128x128.png"))
  await png(256, join(root, "128x128@2x.png"))
  for (const size of linuxSizes) await png(size, join(root, "linux", `${size}.png`))
}

const prodIcon = join(desktop, "icon-prod", "icon.icon")
await png(1024, join(prodIcon, "Assets", "icon.png"))
const iconJson = JSON.parse(await readFile(join(prodIcon, "icon.json"), "utf8"))
for (const group of iconJson.groups ?? []) {
  if (group.name === "OpenCode") group.name = "UMBA CODE"
  for (const layer of group.layers ?? []) {
    if (layer.name === "OpenCode") layer.name = "UMBA CODE"
  }
}
await writeFile(join(prodIcon, "icon.json"), `${JSON.stringify(iconJson, null, 2)}\n`)

await copy(join(generated, "icon.icns"), join(desktop, "icon.icns"))
await copy(join(generated, "icon.ico"), join(desktop, "icon.ico"))
await png(1024, join(desktop, "icon", "icon-1024.png"))

await png(32, join(pwa, "favicon-32.png"))
await png(96, join(pwa, "favicon-96.png"))
await png(180, join(pwa, "apple-touch-icon.png"))
await png(192, join(pwa, "icon-192.png"))
await png(512, join(pwa, "icon-512.png"))
await maskable(192, join(pwa, "maskable-192.png"))
await maskable(512, join(pwa, "maskable-512.png"))

console.log("synced UMBA CODE icons into the desktop app, installer and PWA")
