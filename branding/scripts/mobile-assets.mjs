/**
 * Generate mobile launcher assets from the canonical UMBA mark.
 *
 * Deterministic: every run rewrites the same PNGs from the tracked 1024px icon.
 * Run with `node branding/scripts/mobile-assets.mjs` after changing the mark.
 */
import { mkdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const source = join(root, "generated/icons/icon-1024.png")
const output = join(root, "..", "apps/mobile/resources")

await mkdir(output, { recursive: true })

await sharp(source).resize(1024, 1024).png({ compressionLevel: 9 }).toFile(join(output, "icon.png"))

const icon = await sharp(source).resize(512, 512).png().toBuffer()
await sharp({
  create: { width: 2732, height: 2732, channels: 4, background: { r: 20, g: 36, b: 58, alpha: 1 } },
})
  .composite([{ input: icon, gravity: "center" }])
  .png({ compressionLevel: 9 })
  .toFile(join(output, "splash.png"))

console.log("wrote apps/mobile/resources/icon.png and splash.png")
