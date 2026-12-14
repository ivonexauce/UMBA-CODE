import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

const SCRYPT_N = 16_384
const SCRYPT_R = 8
const SCRYPT_P = 1
const KEY_BYTES = 32

function derive(password: string, salt: Buffer, options: { N: number; r: number; p: number; maxmem: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_BYTES, options, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url")
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("base64url")
}

export function safeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || password.length > 512) throw new Error("Password must contain 12 to 512 characters.")
  const salt = randomBytes(16)
  const derived = await derive(password, salt, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (password.length > 512) return false
  const parts = stored.split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") return false
  const n = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (n !== SCRYPT_N || r !== SCRYPT_R || p !== SCRYPT_P) return false
  let salt: Buffer
  let expected: Buffer
  try {
    salt = Buffer.from(parts[4], "base64url")
    expected = Buffer.from(parts[5], "base64url")
  } catch {
    return false
  }
  if (salt.length !== 16 || expected.length !== KEY_BYTES) return false
  const derived = await derive(password, salt, { N: n, r, p, maxmem: 64 * 1024 * 1024 })
  return timingSafeEqual(derived, expected)
}

/** AES-256-GCM. The key id is prepended so keys can be rotated later. */
export function encryptSecret(key: Buffer, plaintext: string, keyId = "v1"): string {
  if (key.length !== KEY_BYTES) throw new Error("Encryption key must be 32 bytes.")
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(keyId)) throw new Error("Invalid encryption key id.")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.from(`umba-gateway:${keyId}`))
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  return [keyId, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".")
}

export function decryptSecret(key: Buffer, payload: string, expectedKeyId = "v1"): string {
  const parts = payload.split(".")
  if (parts.length !== 4 || parts[0] !== expectedKeyId) throw new Error("Unsupported encrypted value.")
  const iv = Buffer.from(parts[1], "base64url")
  const tag = Buffer.from(parts[2], "base64url")
  const ciphertext = Buffer.from(parts[3], "base64url")
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Malformed encrypted value.")
  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAAD(Buffer.from(`umba-gateway:${expectedKeyId}`))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
}

export async function loadMasterKey(dataDir: string, configured?: Buffer): Promise<Buffer> {
  if (configured) {
    if (configured.length !== KEY_BYTES) throw new Error("Encryption key must be 32 bytes.")
    return configured
  }
  const path = join(dataDir, "gateway.key")
  try {
    const existing = await readFile(path)
    if (existing.length < KEY_BYTES) throw new Error(`Gateway key at ${path} is truncated.`)
    return existing.subarray(0, KEY_BYTES)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ENOENT") throw error
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const key = randomBytes(KEY_BYTES)
    await writeFile(path, key, { mode: 0o600, flag: "wx" }).catch(async (writeError) => {
      if ((writeError as NodeJS.ErrnoException).code !== "EEXIST") throw writeError
      const existing = await readFile(path)
      if (existing.length < KEY_BYTES) throw new Error(`Gateway key at ${path} is truncated.`)
      key.set(existing.subarray(0, KEY_BYTES))
    })
    await chmod(path, 0o600)
    return key
  }
}
