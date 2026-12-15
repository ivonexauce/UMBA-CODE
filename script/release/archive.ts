import { deflateRawSync } from "node:zlib"

/**
 * Deterministic archive writers for UMBA CODE release artifacts.
 *
 * The formats are intentionally minimal: POSIX ustar inside a gzip stream with a
 * fixed header (mtime 0, OS Unix) and ZIP with fixed DOS timestamps. Given the
 * same entries in any order, the output bytes are identical on every platform.
 * No host paths, usernames or filesystem timestamps are recorded.
 */

export type ArchiveEntry = {
  /** Relative POSIX path inside the archive, without leading slash or `..`. */
  path: string
  data?: Uint8Array | string
  /** Unix permission bits. Defaults to 0o755 for directories, 0o644 for files. */
  mode?: number
  directory?: boolean
}

const encoder = new TextEncoder()

function bytes(value: string | Uint8Array | undefined): Uint8Array {
  if (value === undefined) return new Uint8Array()
  return typeof value === "string" ? encoder.encode(value) : value
}

function normalizePath(path: string): string {
  const cleaned = path.replaceAll("\\", "/").replace(/^\/+/, "").replace(/\/+$/, "")
  if (!cleaned) throw new Error("Archive entry path must not be empty")
  if (cleaned.split("/").some((part) => part === "." || part === ".." || part === "")) {
    throw new Error(`Unsafe archive entry path: ${path}`)
  }
  return cleaned
}

export function normalizeEntries(entries: ArchiveEntry[]): Required<ArchiveEntry>[] {
  const seen = new Map<string, Required<ArchiveEntry>>()
  for (const entry of entries) {
    const path = normalizePath(entry.path)
    const directory = entry.directory ?? entry.path.endsWith("/")
    const data = bytes(entry.data)
    if (directory && data.length > 0) throw new Error(`Directory entry has data: ${path}`)
    const mode = entry.mode ?? (directory ? 0o755 : 0o644)
    if (seen.has(path)) throw new Error(`Duplicate archive entry: ${path}`)
    seen.set(path, { path, data, directory, mode })
  }
  // Every file needs its parent directories in tar archives; ZIP handles implicit
  // directories, but explicit entries keep both archive formats consistent.
  for (const entry of [...seen.values()]) {
    const parts = entry.path.split("/")
    for (let index = 1; index < parts.length; index++) {
      const dir = parts.slice(0, index).join("/")
      if (!seen.has(dir)) seen.set(dir, { path: dir, data: new Uint8Array(), directory: true, mode: 0o755 })
    }
  }
  return [...seen.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

function writeOctal(buffer: Buffer, offset: number, length: number, value: number): void {
  const text = value.toString(8).padStart(length - 1, "0")
  if (text.length > length - 1) throw new Error(`Value ${value} does not fit in ${length - 1} octal digits`)
  buffer.write(text, offset, length - 1, "ascii")
  buffer[offset + length - 1] = 0
}

function tarHeader(entry: Required<ArchiveEntry>): Buffer {
  const header = Buffer.alloc(512, 0)
  const name = entry.directory ? `${entry.path}/` : entry.path
  if (encoder.encode(name).length > 100) throw new Error(`Tar path exceeds 100 bytes: ${name}`)
  header.write(name, 0, 100, "utf8")
  writeOctal(header, 100, 8, entry.mode & 0o7777)
  writeOctal(header, 108, 8, 0)
  writeOctal(header, 116, 8, 0)
  writeOctal(header, 124, 12, entry.data.length)
  writeOctal(header, 136, 12, 0)
  header.fill(0x20, 148, 156)
  header[156] = entry.directory ? 0x35 : 0x30
  header.write("ustar\0", 257, 6, "ascii")
  header.write("00", 263, 2, "ascii")
  header.write("root", 265, 4, "ascii")
  header.write("root", 297, 4, "ascii")
  writeOctal(header, 329, 8, 0)
  writeOctal(header, 337, 8, 0)
  let sum = 0
  for (const byte of header) sum += byte
  const checksum = sum.toString(8).padStart(6, "0")
  header.write(checksum, 148, 6, "ascii")
  header[154] = 0
  header[155] = 0x20
  return header
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

function gzipDeterministic(data: Uint8Array): Buffer {
  const compressed = deflateRawSync(data, { level: 9 })
  const header = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0x03])
  const trailer = Buffer.alloc(8)
  trailer.writeUInt32LE(crc32(data), 0)
  trailer.writeUInt32LE(data.length >>> 0, 4)
  return Buffer.concat([header, compressed, trailer])
}

export function createTarGz(entries: ArchiveEntry[]): Buffer {
  const normalized = normalizeEntries(entries)
  const chunks: Buffer[] = []
  for (const entry of normalized) {
    chunks.push(tarHeader(entry))
    if (!entry.directory && entry.data.length > 0) {
      chunks.push(Buffer.from(entry.data))
      const padding = (512 - (entry.data.length % 512)) % 512
      if (padding > 0) chunks.push(Buffer.alloc(padding, 0))
    }
  }
  chunks.push(Buffer.alloc(1024, 0))
  return gzipDeterministic(Buffer.concat(chunks))
}

export function createZip(entries: ArchiveEntry[]): Buffer {
  const normalized = normalizeEntries(entries)
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  const DOS_TIME = 0
  const DOS_DATE = 0x0021 // 1980-01-01
  let offset = 0
  for (const entry of normalized) {
    const name = encoder.encode(entry.directory ? `${entry.path}/` : entry.path)
    const raw = entry.directory ? new Uint8Array() : entry.data
    const method = entry.directory || raw.length === 0 ? 0 : 8
    const compressed = method === 8 ? deflateRawSync(raw, { level: 9 }) : raw
    const checksum = crc32(raw)
    const flags = 0x0800 // UTF-8 names
    const external = entry.directory ? ((0o040000 | (entry.mode & 0o7777)) << 16) | 0x10 : (0o100000 | (entry.mode & 0o7777)) << 16

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, Buffer.from(name), Buffer.from(compressed))

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x031e, 4) // made by UNIX, 3.0
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(DOS_TIME, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(external >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, Buffer.from(name))

    offset += local.length + name.length + compressed.length
  }
  const centralSize = centrals.reduce((sum, chunk) => sum + chunk.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(normalized.length, 8)
  end.writeUInt16LE(normalized.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...locals, ...centrals, end])
}
