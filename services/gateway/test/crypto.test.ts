import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { decryptSecret, encryptSecret, hashPassword, loadMasterKey, safeEqualText, sha256, verifyPassword } from "../src/crypto"

describe("password hashing", () => {
  test("verifies the correct password and rejects another", async () => {
    const hash = await hashPassword("correct horse battery staple")
    expect(hash.startsWith("scrypt$")).toBe(true)
    expect(hash).not.toContain("correct horse")
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true)
    expect(await verifyPassword("correct horse battery stapl", hash)).toBe(false)
  })

  test("rejects malformed and unsupported hashes", async () => {
    expect(await verifyPassword("anything", "not-a-hash")).toBe(false)
    expect(await verifyPassword("anything", "scrypt$1$8$1$AAAA$AAAA")).toBe(false)
    expect(await verifyPassword("anything", "bcrypt$16384$8$1$AAAA$AAAA")).toBe(false)
  })
})

describe("credential encryption", () => {
  const key = Buffer.alloc(32, 3)

  test("round-trips and fails closed on tampering", () => {
    const payload = encryptSecret(key, "engine-password")
    expect(payload.startsWith("v1.")).toBe(true)
    expect(payload).not.toContain("engine-password")
    expect(decryptSecret(key, payload)).toBe("engine-password")
    const parts = payload.split(".")
    parts[3] = `${parts[3].slice(0, -2)}AA`
    expect(() => decryptSecret(key, parts.join("."))).toThrow()
  })

  test("rejects a different key", () => {
    const payload = encryptSecret(key, "engine-password")
    expect(() => decryptSecret(Buffer.alloc(32, 4), payload)).toThrow()
  })
})

describe("gateway key file", () => {
  test("creates a 0600 key and reuses it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "umba-gateway-key-"))
    try {
      const first = await loadMasterKey(dir)
      const second = await loadMasterKey(dir)
      expect(first.equals(second)).toBe(true)
      expect(first.length).toBe(32)
      const mode = (await stat(join(dir, "gateway.key"))).mode & 0o777
      expect(mode).toBe(0o600)
      expect((await readFile(join(dir, "gateway.key"))).length).toBe(32)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe("token helpers", () => {
  test("hashes deterministically and compares without leaking length", () => {
    expect(sha256("abc")).toBe(sha256("abc"))
    expect(sha256("abc")).not.toBe(sha256("abd"))
    expect(safeEqualText("same", "same")).toBe(true)
    expect(safeEqualText("same", "longer")).toBe(false)
  })
})
