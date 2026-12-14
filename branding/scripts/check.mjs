#!/usr/bin/env node
// Verifies that generated brand assets exist and match the recorded hashes.
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const out = join(root, "generated")
const manifest = JSON.parse(await readFile(join(out, "manifest.json"), "utf8"))

const failures = []
for (const [file, expected] of Object.entries(manifest.files)) {
  const data = await readFile(join(out, file)).catch(() => null)
  if (!data) {
    failures.push(`missing ${file}`)
    continue
  }
  const actual = createHash("sha256").update(data).digest("hex")
  if (actual !== expected) failures.push(`hash mismatch ${file}`)
}

const mark = await sharp(join(out, "icons", "icon-1024.png")).metadata()
if (mark.width !== 1024 || mark.height !== 1024) failures.push("icon-1024.png is not 1024x1024")

if (failures.length) {
  console.error(failures.join("\n"))
  process.exit(1)
}
console.log(`verified ${Object.keys(manifest.files).length} brand assets`)
