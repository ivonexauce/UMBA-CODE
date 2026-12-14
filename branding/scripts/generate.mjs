#!/usr/bin/env node
// Generates every raster brand asset from the SVG sources. Run from branding/.
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const out = join(root, "generated")
const assets = join(root, "assets")

const mark = await readFile(join(assets, "mark.svg"))
const favicon = await readFile(join(assets, "favicon.svg"))
const lockup = await readFile(join(assets, "lockup.svg"))
const og = await readFile(join(assets, "og.svg"))

const iconSizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
const png = async (source, size, target) => {
  await mkdir(dirname(target), { recursive: true })
  await sharp(source, { density: 384 })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(target)
  return target
}

for (const size of iconSizes) await png(mark, size, join(out, "icons", `icon-${size}.png`))
for (const size of [16, 32, 48]) await png(favicon, size, join(out, "favicon", `favicon-${size}.png`))
await png(favicon, 180, join(out, "favicon", "apple-touch-icon.png"))
await png(favicon, 192, join(out, "favicon", "android-chrome-192.png"))
await png(favicon, 512, join(out, "favicon", "android-chrome-512.png"))

await sharp(lockup, { density: 384 }).resize({ width: 1120 }).png().toFile(join(out, "lockup.png"))
await sharp(lockup, { density: 384 }).resize({ width: 560 }).png().toFile(join(out, "lockup@1x.png"))
await sharp(og, { density: 192 }).resize(1200, 630).png().toFile(join(out, "og.png"))

// ICO: one PNG-compressed image per size (supported by Windows Vista and later).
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

// ICNS: PNG entries accepted by current macOS (icp4/icp5/icp6/ic07/ic08/ic09/ic10).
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
  "icons/icon.ico",
  "icons/icon.icns",
  "favicon/favicon-16.png",
  "favicon/favicon-32.png",
  "favicon/favicon-48.png",
  "favicon/apple-touch-icon.png",
  "favicon/android-chrome-192.png",
  "favicon/android-chrome-512.png",
  "lockup.png",
  "lockup@1x.png",
  "og.png",
]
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
