/**
 * Download catalogue validation.
 *
 * A download link is only published when the catalogue carries a real version,
 * an HTTPS (or local /downloads/) URL, a byte size and a SHA-256 checksum. The
 * build fails otherwise: an unverifiable binary must never look downloadable.
 */

export type PlatformStatus = "available" | "preview" | "planned" | "unsupported"

export type Artifact = {
  name: string
  url: string
  sha256: string
  size: number
  version: string
  releasedAt: string
  signature?: string
  notarized?: boolean
}

export type Platform = {
  id: string
  name: string
  detail: string
  status: PlatformStatus
  artifacts: Artifact[]
  note?: string
  install?: string
}

export type Catalogue = {
  version: 1
  updatedAt: string
  platforms: Platform[]
}

const ID = /^[a-z][a-z0-9-]{1,40}$/
const SHA256 = /^[a-f0-9]{64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const STATUS: PlatformStatus[] = ["available", "preview", "planned", "unsupported"]

export class CatalogueError extends Error {}

function fail(message: string): never {
  throw new CatalogueError(message)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function safeUrl(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) fail("artifact url must be a string")
  if (value.startsWith("/downloads/")) {
    if (value.includes("..") || value.includes("\0")) fail(`unsafe download path: ${value}`)
    return value
  }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    fail(`artifact url must be absolute HTTPS or start with /downloads/: ${value}`)
  }
  if (parsed.protocol !== "https:") fail(`artifact url must use https: ${value}`)
  return value
}

export function validateCatalogue(input: unknown): Catalogue {
  if (!record(input)) fail("catalogue must be an object")
  if (input.version !== 1) fail("catalogue version must be 1")
  if (typeof input.updatedAt !== "string" || !DATE.test(input.updatedAt)) fail("updatedAt must be YYYY-MM-DD")
  if (!Array.isArray(input.platforms) || input.platforms.length === 0) fail("platforms must be a non-empty array")

  const ids = new Set<string>()
  const urls = new Set<string>()
  const platforms: Platform[] = []

  for (const [index, entry] of input.platforms.entries()) {
    if (!record(entry)) fail(`platforms[${index}] must be an object`)
    const { id, name, detail, status } = entry
    if (typeof id !== "string" || !ID.test(id)) fail(`platforms[${index}].id is invalid`)
    if (ids.has(id)) fail(`duplicate platform id: ${id}`)
    ids.add(id)
    if (typeof name !== "string" || !name.trim()) fail(`platform ${id} needs a name`)
    if (typeof detail !== "string" || !detail.trim()) fail(`platform ${id} needs detail`)
    if (typeof status !== "string" || !STATUS.includes(status as PlatformStatus)) fail(`platform ${id} has invalid status`)
    if (!Array.isArray(entry.artifacts)) fail(`platform ${id} artifacts must be an array`)

    const artifacts: Artifact[] = []
    for (const [position, raw] of entry.artifacts.entries()) {
      if (!record(raw)) fail(`platform ${id} artifact ${position} must be an object`)
      if (typeof raw.name !== "string" || !raw.name.trim()) fail(`platform ${id} artifact ${position} needs a name`)
      const url = safeUrl(raw.url)
      if (urls.has(url)) fail(`duplicate artifact url: ${url}`)
      urls.add(url)
      if (typeof raw.sha256 !== "string" || !SHA256.test(raw.sha256)) {
        fail(`artifact ${raw.name} needs a lowercase SHA-256 checksum`)
      }
      if (typeof raw.size !== "number" || !Number.isSafeInteger(raw.size) || raw.size <= 0) {
        fail(`artifact ${raw.name} needs a positive integer size`)
      }
      if (typeof raw.version !== "string" || !raw.version.trim()) fail(`artifact ${raw.name} needs a version`)
      if (typeof raw.releasedAt !== "string" || !DATE.test(raw.releasedAt)) {
        fail(`artifact ${raw.name} releasedAt must be YYYY-MM-DD`)
      }
      if (raw.signature !== undefined && (typeof raw.signature !== "string" || !raw.signature.trim())) {
        fail(`artifact ${raw.name} signature must be a non-empty string when present`)
      }
      if (raw.notarized !== undefined && typeof raw.notarized !== "boolean") {
        fail(`artifact ${raw.name} notarized must be a boolean`)
      }
      artifacts.push({
        name: raw.name,
        url,
        sha256: raw.sha256,
        size: raw.size,
        version: raw.version,
        releasedAt: raw.releasedAt,
        signature: raw.signature as string | undefined,
        notarized: raw.notarized as boolean | undefined,
      })
    }

    if (status === "available" && artifacts.length === 0) {
      fail(`platform ${id} is available but has no artifacts`)
    }
    if (entry.note !== undefined && typeof entry.note !== "string") fail(`platform ${id} note must be a string`)
    if (entry.install !== undefined && typeof entry.install !== "string") fail(`platform ${id} install must be a string`)

    platforms.push({
      id,
      name,
      detail,
      status: status as PlatformStatus,
      artifacts,
      note: entry.note as string | undefined,
      install: entry.install as string | undefined,
    })
  }

  return { version: 1, updatedAt: input.updatedAt, platforms }
}

export function summary(catalogue: Catalogue) {
  return catalogue.platforms.reduce(
    (counts, platform) => {
      counts[platform.status] += 1
      return counts
    },
    { available: 0, preview: 0, planned: 0, unsupported: 0 } as Record<PlatformStatus, number>,
  )
}
