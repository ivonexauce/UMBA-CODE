/**
 * Mobile shell preflight.
 *
 * The native projects cannot be generated in an environment without Android
 * Studio or Xcode. This check verifies everything that can be verified here:
 * the Capacitor configuration, the web console build it wraps, and the PNG
 * launcher assets Capacitor Assets will consume.
 *
 * Run: bun run scripts/check.ts
 */

import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"

export const APP_ID = "com.umbaconsulting.umbacode"
export const APP_NAME = "UMBA CODE"

export type CapacitorConfig = {
  appId?: unknown
  appName?: unknown
  webDir?: unknown
  server?: { androidScheme?: unknown; allowNavigation?: unknown }
  android?: { allowMixedContent?: unknown }
  ios?: { limitsNavigationsToAppBoundDomains?: unknown }
}

export class MobileCheckError extends Error {}

function fail(message: string): never {
  throw new MobileCheckError(message)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Pure validation, so the test suite can feed it broken configurations. */
export function validateConfig(input: unknown): string {
  if (!record(input)) fail("capacitor.config.json must be an object")
  const config = input as CapacitorConfig
  if (config.appId !== APP_ID) fail(`appId must be ${APP_ID}`)
  if (config.appName !== APP_NAME) fail(`appName must be ${APP_NAME}`)
  if (typeof config.webDir !== "string" || !config.webDir.trim()) fail("webDir must be a non-empty string")
  if (config.webDir.includes("..")) {
    // The wrapper deliberately points at ../web-console/dist; allow exactly that.
    if (config.webDir !== "../web-console/dist") fail("webDir may only be ../web-console/dist or inside this package")
  }
  if (!record(config.server)) fail("server settings are missing")
  if (config.server.androidScheme !== "https") fail("androidScheme must be https")
  if (config.server.allowNavigation !== undefined) {
    if (!Array.isArray(config.server.allowNavigation)) fail("allowNavigation must be an array")
    for (const host of config.server.allowNavigation) {
      if (typeof host !== "string" || host.includes("/") || host.includes(":")) {
        fail(`allowNavigation entry must be a bare host: ${String(host)}`)
      }
    }
  }
  if (!record(config.android)) fail("android settings are missing")
  if (config.android.allowMixedContent !== false) fail("allowMixedContent must be false")
  if (!record(config.ios)) fail("ios settings are missing")
  if (config.ios.limitsNavigationsToAppBoundDomains !== true) {
    fail("limitsNavigationsToAppBoundDomains must be true")
  }
  return config.webDir
}

export function pngSize(buffer: Uint8Array): { width: number; height: number } {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  if (buffer.length < 24) fail("not a PNG: file is too short")
  for (const [index, byte] of signature.entries()) {
    if (buffer[index] !== byte) fail("not a PNG: bad signature")
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    (info) => info.isFile(),
    () => false,
  )
}

export async function check(root = join(import.meta.dir, "..")) {
  let config: unknown
  try {
    config = JSON.parse(await readFile(join(root, "capacitor.config.json"), "utf8"))
  } catch (cause) {
    fail(`cannot read capacitor.config.json: ${(cause as Error).message}`)
  }
  const webDir = validateConfig(config)

  const consoleIndex = join(root, webDir, "index.html")
  const consoleApi = join(root, webDir, "api.js")
  if (!(await exists(consoleIndex))) fail(`web console build is missing: ${consoleIndex}`)
  if (!(await exists(consoleApi))) fail(`web console bundle is missing: ${consoleApi}`)

  const expected = [
    { file: "icon.png", width: 1024, height: 1024 },
    { file: "splash.png", width: 2732, height: 2732 },
  ]
  for (const asset of expected) {
    const path = join(root, "resources", asset.file)
    if (!(await exists(path))) fail(`launcher asset is missing: ${path}`)
    const size = pngSize(new Uint8Array(await readFile(path)))
    if (size.width !== asset.width || size.height !== asset.height) {
      fail(`${asset.file} must be ${asset.width}x${asset.height}, got ${size.width}x${size.height}`)
    }
  }

  return { appId: APP_ID, webDir, assets: expected.map((asset) => asset.file) }
}

if (import.meta.main) {
  check()
    .then((result) => console.log(`mobile shell preflight passed: ${result.appId} → ${result.webDir}`))
    .catch((cause) => {
      console.error(cause instanceof MobileCheckError ? `mobile: ${cause.message}` : (cause as Error).message)
      process.exit(1)
    })
}
