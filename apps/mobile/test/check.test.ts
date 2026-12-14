import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { APP_ID, MobileCheckError, check, pngSize, validateConfig } from "../scripts/check.ts"

const good = {
  appId: APP_ID,
  appName: "UMBA CODE",
  webDir: "../web-console/dist",
  server: { androidScheme: "https", allowNavigation: ["code.umbaconsulting.com", "app.code.umbaconsulting.com"] },
  android: { allowMixedContent: false },
  ios: { limitsNavigationsToAppBoundDomains: true },
}

describe("mobile preflight", () => {
  test("accepts the shipped configuration", () => {
    expect(validateConfig(good)).toBe("../web-console/dist")
  })

  test("rejects cleartext and mixed content", () => {
    const cleartext = structuredClone(good) as any
    cleartext.server.androidScheme = "http"
    expect(() => validateConfig(cleartext)).toThrow(/https/)

    const mixed = structuredClone(good) as any
    mixed.android.allowMixedContent = true
    expect(() => validateConfig(mixed)).toThrow(/allowMixedContent/)
  })

  test("rejects navigation entries that smuggle schemes or paths", () => {
    const bad = structuredClone(good) as any
    bad.server.allowNavigation = ["https://evil.example/path"]
    expect(() => validateConfig(bad)).toThrow(MobileCheckError)
  })

  test("rejects a webDir outside the console build", () => {
    const bad = structuredClone(good) as any
    bad.webDir = "../../etc"
    expect(() => validateConfig(bad)).toThrow(/webDir/)
  })

  test("reads PNG dimensions", async () => {
    const icon = new Uint8Array(await Bun.file(new URL("../resources/icon.png", import.meta.url)).arrayBuffer())
    expect(pngSize(icon)).toEqual({ width: 1024, height: 1024 })
    expect(() => pngSize(new Uint8Array(4))).toThrow(/PNG/)
  })

  const consoleBuilt = existsSync(join(import.meta.dir, "../../web-console/dist/index.html"))
  test.skipIf(!consoleBuilt)("the live shell passes once the web console is built", async () => {
    const result = await check()
    expect(result.appId).toBe(APP_ID)
  })
})
