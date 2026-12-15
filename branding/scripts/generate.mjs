#!/usr/bin/env node
// Generates every raster brand asset from the SVG sources. Run from branding/.
// Outputs include standard app/favicon sizes plus 8K masters (7680 px) for
// print and high-density displays, and shape variants (rounded-square, circle,
// wide, vertical, monochrome) so the mark fits every placement.
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const out = join(root, "generated")
const assets = join(root, "assets")

const mark = await readFile(join(assets, "mark.svg"))
const markLight = await readFile(join(assets, "mark-light.svg"))
const markCircle = await readFile(join(assets, "mark-circle.svg"))
const favicon = await readFile(join(assets, "favicon.svg"))
const lockup = await readFile(join(assets, "lockup.svg"))
const lockupVertical = await readFile(join(assets, "lockup-vertical.svg"))
const lockupMono = await readFile(join(assets, "lockup-mono.svg"))
const og = await readFile(join(assets, "og.svg"))

const png = async (source, size, target, options = {}) => {
  await mkdir(dirname(target), { recursive: true })
  let instance = sharp(source, { density: 384 })
  if (options.fit === "cover") {
    instance = instance.resize(size, size, { fit: "cover", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  } else {
    instance = instance.resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  }
  await instance.png({ compressionLevel: 9 }).toFile(target)
  return target
}

const pngResize = async (source, width, height, target) => {
  await mkdir(dirname(target), { recursive: true })
  await sharp(source, { density: 384 })
    .resize(width, height, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(target)
  return target
}

// ---- App icon sizes (rounded-square mark) ----
const iconSizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024, 4096, 7680]
for (const size of iconSizes) await png(mark, size, join(out, "icons", `icon-${size}.png`))

// ---- Light mark (ivory background for dark surfaces) ----
const lightSizes = [16, 32, 64, 128, 256, 512, 1024, 4096, 7680]
for (const size of lightSizes) await png(markLight, size, join(out, "icons", `icon-light-${size}.png`))

// ---- Circular mark (social / favicon without rounded corners) ----
const circleSizes = [16, 32, 64, 128, 256, 512, 1024, 4096, 7680]
for (const size of circleSizes) await png(markCircle, size, join(out, "icons", `circle-${size}.png`))

// ---- Favicons ----
for (const size of [16, 32, 48]) await png(favicon, size, join(out, "favicon", `favicon-${size}.png`))
await png(favicon, 180, join(out, "favicon", "apple-touch-icon.png"))
await png(favicon, 192, join(out, "favicon", "android-chrome-192.png"))
await png(favicon, 512, join(out, "favicon", "android-chrome-512.png"))

// ---- Maskable icons and mobile splash ----
// These composite a transparent icon over a background. Resizing and alpha
// compositing differ slightly between libvips builds, so generate them once
// here and let sync copy the bytes instead of re-encoding per platform.
const NAVY = { r: 0x14, g: 0x24, b: 0x3a, alpha: 1 }
const maskable = async (size, target) => {
  const inner = Math.round(size * 0.8)
  const icon = await sharp(join(out, "icons", "icon-1024.png"))
    .resize(inner, inner, { fit: "cover" })
    .png()
    .toBuffer()
  const offset = Math.round((size - inner) / 2)
  await mkdir(dirname(target), { recursive: true })
  await sharp({ create: { width: size, height: size, channels: 4, background: NAVY } })
    .composite([{ input: icon, left: offset, top: offset }])
    .png({ compressionLevel: 9 })
    .toFile(target)
}
await maskable(192, join(out, "pwa", "maskable-192.png"))
await maskable(512, join(out, "pwa", "maskable-512.png"))

const splashIcon = await sharp(join(out, "icons", "icon-1024.png")).resize(512, 512).png().toBuffer()
await mkdir(join(out, "mobile"), { recursive: true })
await sharp({ create: { width: 2732, height: 2732, channels: 4, background: NAVY } })
  .composite([{ input: splashIcon, gravity: "center" }])
  .png({ compressionLevel: 9 })
  .toFile(join(out, "mobile", "splash.png"))

// ---- Lockups (wide horizontal) ----
await sharp(lockup, { density: 384 }).resize({ width: 1120 }).png().toFile(join(out, "lockup.png"))
await sharp(lockup, { density: 384 }).resize({ width: 560 }).png().toFile(join(out, "lockup@1x.png"))
// 8K master: 7680 px wide
await sharp(lockup, { density: 384 }).resize({ width: 7680 }).png().toFile(join(out, "lockup-8k.png"))

// ---- Vertical lockup (stacked mark + text) ----
await sharp(lockupVertical, { density: 384 }).resize({ width: 1120 }).png().toFile(join(out, "lockup-vertical.png"))
await sharp(lockupVertical, { density: 384 }).resize({ width: 7680 }).png().toFile(join(out, "lockup-vertical-8k.png"))

// ---- Monochrome lockup ----
await sharp(lockupMono, { density: 384 }).resize({ width: 1120 }).png().toFile(join(out, "lockup-mono.png"))
await sharp(lockupMono, { density: 384 }).resize({ width: 7680 }).png().toFile(join(out, "lockup-mono-8k.png"))

// ---- OG / social preview ----
await sharp(og, { density: 192 }).resize(1200, 630).png().toFile(join(out, "og.png"))

// ---- ICO: one PNG-compressed image per size ----
const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const icoImages = await Promise.all(
  icoSizes.map(async (size) => ({ size, data: await readFile(join(out, "icons", `icon-${size}.png`)) })),
)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(icoImages.length, 4)
let offset = 6 + icoImages.length * 16
const entries = icoImages.map(({ size, data }) => {
  const entry = Buffer.alloc(16)
  entry.writeUInt8(size === 256 ? 0 : size, 0)
  entry.writeUInt8(size === 256 ? 0 : size, 1)
  entry.writeUInt8(0, 2)
  entry.writeUInt8(0, 3)
  entry.writeUInt16LE(1, 4)
  entry.writeUInt16LE(32, 6)
  entry.writeUInt32LE(data.length, 8)
  entry.writeUInt32LE(offset, 12)
  offset += data.length
  return entry
})
await writeFile(
  join(out, "icons", "icon.ico"),
  Buffer.concat([header, ...entries, ...icoImages.map(({ data }) => data)]),
)

// ---- ICNS: PNG entries accepted by current macOS ----
const icnsTypes = [
  ["icp4", 16],
  ["icp5", 32],
  ["icp6", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
]
const icnsChunks = await Promise.all(
  icnsTypes.map(async ([type, size]) => {
    const data = await readFile(join(out, "icons", `icon-${size}.png`))
    const chunk = Buffer.alloc(8 + data.length)
    chunk.write(type, 0, 4, "ascii")
    chunk.writeUInt32BE(chunk.length, 4)
    data.copy(chunk, 8)
    return chunk
  }),
)
const icnsBody = Buffer.concat(icnsChunks)
const icnsHeader = Buffer.alloc(8)
icnsHeader.write("icns", 0, 4, "ascii")
icnsHeader.writeUInt32BE(8 + icnsBody.length, 4)
await writeFile(join(out, "icons", "icon.icns"), Buffer.concat([icnsHeader, icnsBody]))

const generated = [
  ...iconSizes.map((size) => `icons/icon-${size}.png`),
  ...lightSizes.map((size) => `icons/icon-light-${size}.png`),
  ...circleSizes.map((size) => `icons/circle-${size}.png`),
  "icons/icon.ico",
  "icons/icon.icns",
  "favicon/favicon-16.png",
  "favicon/favicon-32.png",
  "favicon/favicon-48.png",
  "favicon/apple-touch-icon.png",
  "favicon/android-chrome-192.png",
  "favicon/android-chrome-512.png",
  "pwa/maskable-192.png",
  "pwa/maskable-512.png",
  "mobile/splash.png",
  "lockup.png",
  "lockup@1x.png",
  "lockup-8k.png",
  "lockup-vertical.png",
  "lockup-vertical-8k.png",
  "lockup-mono.png",
  "lockup-mono-8k.png",
  "og.png",
].filter((f) => f && !f.includes("placeholder"))

const manifest = {
  generatedBy: "branding/scripts/generate.mjs",
  source: "branding/assets",
  files: Object.fromEntries(
    await Promise.all(
      generated.map(async (file) => [
        file,
        createHash("sha256")
          .update(await readFile(join(out, file)))
          .digest("hex"),
      ]),
    ),
  ),
}
await writeFile(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`generated ${generated.length} assets in ${out}`)
