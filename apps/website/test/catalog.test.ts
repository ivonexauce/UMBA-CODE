import { describe, expect, test } from "bun:test"
import { validateCatalogue, summary, CatalogueError } from "../catalog.ts"

const good = {
  version: 1,
  updatedAt: "2026-12-14",
  platforms: [
    {
      id: "macos",
      name: "macOS",
      detail: "Apple silicon",
      status: "available",
      artifacts: [
        {
          name: "UMBA-Code-1.0.0.dmg",
          url: "https://downloads.code.umbaconsulting.com/UMBA-Code-1.0.0.dmg",
          sha256: "a".repeat(64),
          size: 1024,
          version: "1.0.0",
          releasedAt: "2026-12-14",
          notarized: true,
        },
      ],
    },
    { id: "android", name: "Android", detail: "Android 12+", status: "planned", artifacts: [] },
  ],
}

describe("catalogue", () => {
  test("accepts a valid catalogue and counts statuses", () => {
    const catalogue = validateCatalogue(good)
    expect(catalogue.platforms.length).toBe(2)
    expect(summary(catalogue)).toEqual({ available: 1, preview: 0, planned: 1, unsupported: 0 })
  })

  test("available platform needs an artefact", () => {
    const broken = structuredClone(good)
    broken.platforms[0]!.artifacts = []
    expect(() => validateCatalogue(broken)).toThrow(/available but has no artifacts/)
  })

  test("rejects a missing checksum", () => {
    const broken = structuredClone(good) as any
    delete broken.platforms[0].artifacts[0].sha256
    expect(() => validateCatalogue(broken)).toThrow(/SHA-256/)
  })

  test("rejects insecure URLs", () => {
    const broken = structuredClone(good) as any
    broken.platforms[0].artifacts[0].url = "http://example.com/file.dmg"
    expect(() => validateCatalogue(broken)).toThrow(/https/)
  })

  test("rejects traversal in local download paths", () => {
    const broken = structuredClone(good) as any
    broken.platforms[0].artifacts[0].url = "/downloads/../../etc/passwd"
    expect(() => validateCatalogue(broken)).toThrow(/unsafe/)
  })

  test("rejects duplicate ids and urls", () => {
    const duplicate = structuredClone(good) as any
    duplicate.platforms[1].id = "macos"
    expect(() => validateCatalogue(duplicate)).toThrow(/duplicate platform/)

    const duplicateUrl = structuredClone(good) as any
    duplicateUrl.platforms.push({
      id: "windows",
      name: "Windows",
      detail: "Windows 11",
      status: "preview",
      artifacts: [{ ...duplicateUrl.platforms[0].artifacts[0], name: "copy.dmg" }],
    })
    expect(() => validateCatalogue(duplicateUrl)).toThrow(/duplicate artifact url/)
  })

  test("the shipped catalogue is valid and publishes no unsigned artefacts", async () => {
    const data = await Bun.file(new URL("../src/downloads.json", import.meta.url)).json()
    const catalogue = validateCatalogue(data)
    const available = catalogue.platforms.filter((platform) => platform.status === "available")
    expect(available.length).toBe(0)
    for (const platform of catalogue.platforms) {
      for (const artifact of platform.artifacts) expect(artifact.sha256).toHaveLength(64)
    }
  })

  test("bad dates are rejected", () => {
    const broken = structuredClone(good) as any
    broken.updatedAt = "14/12/2026"
    expect(() => validateCatalogue(broken)).toThrow(CatalogueError)
  })
})
