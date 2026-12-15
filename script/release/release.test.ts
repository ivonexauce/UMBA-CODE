import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createTarGz, createZip } from "./archive.ts"
import { checkEnvironment } from "./check-environment.ts"
import { assemble, TARGETS, type ImageMeta } from "./manifest.ts"
import { packageCli } from "./package-cli.ts"
import { packageExtension } from "./package-extension.ts"
import { resolvePlan } from "./plan.ts"
import { runPreflight } from "./preflight.ts"
import { verifyBundle } from "./verify-artifacts.ts"

const repo = path.resolve(import.meta.dir, "../..")
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex")

describe("deterministic archives", () => {
  test("tar.gz and zip outputs do not depend on entry order or timestamps", async () => {
    const a = { path: "root/bin/tool", data: "#!/bin/sh\necho ok\n", mode: 0o755 }
    const b = { path: "root/LICENSE", data: "MIT\n" }
    const c = { path: "root/", directory: true }
    const tar1 = createTarGz([a, b, c])
    const tar2 = createTarGz([c, b, a])
    expect(sha256(tar1)).toBe(sha256(tar2))
    const zip1 = createZip([a, b, c])
    const zip2 = createZip([c, b, a])
    expect(sha256(zip1)).toBe(sha256(zip2))
    expect(tar1.subarray(0, 2).toString("hex")).toBe("1f8b")
    expect(zip1.subarray(0, 4).toString("hex")).toBe("504b0304")
  })

  test("tar.gz extracts with those system tar and the executable bit survives", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-archive-"))
    try {
      const archive = path.join(work, "bundle.tar.gz")
      await writeFile(archive, createTarGz([{ path: "root/bin/tool", data: "ok", mode: 0o755 }]))
      const out = path.join(work, "out")
      await mkdir(out)
      const extract = Bun.spawnSync(["tar", "-xzf", archive, "-C", out])
      expect(extract.exitCode).toBe(0)
      expect(await readFile(path.join(out, "root/bin/tool"), "utf8")).toBe("ok")
      const listed = Bun.spawnSync(["tar", "-tvzf", archive])
      expect(listed.stdout.toString()).toContain("-rwxr-xr-x")
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })

  test("rejects traversal and duplicate entries", () => {
    expect(() => createZip([{ path: "../escape", data: "x" }])).toThrow(/Unsafe/)
    expect(() =>
      createZip([
        { path: "a.txt", data: "1" },
        { path: "a.txt", data: "2" },
      ]),
    ).toThrow(/Duplicate/)
  })
})

describe("CLI and extension packaging", () => {
  test("packages a deterministic CLI archive with licence, SBOM and metadata", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-package-"))
    try {
      const binDir = path.join(work, "bin")
      const out = path.join(work, "out")
      await mkdir(binDir)
      await writeFile(path.join(binDir, "opencode"), "#!/bin/sh\necho umba\n", { mode: 0o755 })
      const meta = await packageCli({
        target: "linux-x64",
        version: "2.5.1-umba.1",
        binary: path.join(binDir, "opencode"),
        outdir: out,
        repo,
        signed: true,
        notarized: false,
      })
      expect(meta.filename).toBe("umba-code-cli-2.5.1-umba.1-linux-x64.tar.gz")
      expect(meta.signed).toBe(true)
      expect(meta.contents).toContain("bin/opencode")
      expect(meta.contents).toContain("LICENSE")
      expect(meta.contents).toContain("NOTICE")
      expect(meta.contents).toContain("THIRD_PARTY_NOTICES.md")
      expect(meta.contents).toContain("licenses/inventory.json")
      expect(meta.contents).toContain("licenses/sbom.cdx.json")
      const archive = await readFile(path.join(out, meta.filename))
      expect(sha256(archive)).toBe(meta.sha256)
      const second = await packageCli({
        target: "linux-x64",
        version: "2.5.1-umba.1",
        binary: path.join(binDir, "opencode"),
        outdir: path.join(work, "out2"),
        repo,
        signed: true,
        notarized: false,
      })
      expect(second.sha256).toBe(meta.sha256)
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })

  test("windows CLI archive is a zip containing opencode.exe", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-package-win-"))
    try {
      const binDir = path.join(work, "bin")
      await mkdir(binDir)
      await writeFile(path.join(binDir, "opencode.exe"), "MZ binary")
      const meta = await packageCli({
        target: "windows-x64",
        version: "2.5.1-umba.1",
        binary: path.join(binDir, "opencode.exe"),
        outdir: path.join(work, "out"),
        repo,
      })
      expect(meta.filename.endsWith(".zip")).toBe(true)
      expect(meta.contents).toContain("bin/opencode.exe")
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })

  test("packages the extension reproducibly", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-ext-"))
    try {
      const ext = path.join(work, "chrome")
      await mkdir(path.join(ext, "dist"), { recursive: true })
      await mkdir(path.join(ext, "icons"), { recursive: true })
      await writeFile(path.join(ext, "manifest.json"), JSON.stringify({ version: "0.1.0" }))
      for (const file of ["popup.html", "options.html", "picker.html", "ui.css"]) {
        await writeFile(path.join(ext, file), file)
      }
      await writeFile(path.join(ext, "dist", "app.js"), "console.log('ok')")
      await writeFile(path.join(ext, "icons", "icon.png"), "png")
      const meta = await packageExtension({
        extensionRoot: ext,
        outdir: path.join(work, "out"),
        checkReproducible: true,
      })
      expect(meta.filename).toBe("umba-code-browser-0.1.0.zip")
      expect(meta.contents).toEqual(["dist/app.js", "icons/icon.png", "manifest.json", "options.html", "picker.html", "popup.html", "ui.css"])
      expect(meta.signed).toBe(false)
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })
})

describe("release plan", () => {
  const gatewayPackage = { version: "0.1.0" }

  test("defaults to dry-run and resolves versions", () => {
    const plan = resolvePlan({
      eventName: "workflow_dispatch",
      inputTag: "v2.5.1-umba.1",
      inputPublish: "false",
      gatewayPackage,
    })
    expect(plan).toMatchObject({
      tag: "v2.5.1-umba.1",
      engineVersion: "2.5.1-umba.1",
      gatewayTag: "v0.1.0",
      gatewayVersion: "0.1.0",
      publish: false,
      dryRun: true,
      requireSigning: false,
    })
  })

  test("publish requires typed confirmation and enables signing", () => {
    expect(() =>
      resolvePlan({
        eventName: "workflow_dispatch",
        inputTag: "v2.5.1-umba.1",
        inputPublish: "true",
        inputConfirm: "",
        gatewayPackage,
      }),
    ).toThrow(/PUBLISH v2.5.1-umba.1/)
    const plan = resolvePlan({
      eventName: "workflow_dispatch",
      inputTag: "v2.5.1-umba.1",
      inputPublish: "true",
      inputConfirm: "PUBLISH v2.5.1-umba.1",
      gatewayPackage,
    })
    expect(plan.publish).toBe(true)
    expect(plan.dryRun).toBe(false)
    expect(plan.requireSigning).toBe(true)
  })

  test("tag pushes never publish and tags/versions are validated", () => {
    expect(() =>
      resolvePlan({ eventName: "push", refName: "v2.5.1-umba.1", inputPublish: "true", gatewayPackage }),
    ).toThrow(/dry-run/)
    const plan = resolvePlan({ eventName: "push", refName: "v2.5.1-umba.1", gatewayPackage })
    expect(plan.dryRun).toBe(true)
    expect(() => resolvePlan({ eventName: "workflow_dispatch", inputTag: "", gatewayPackage })).toThrow(/explicitly/)
    expect(() => resolvePlan({ eventName: "workflow_dispatch", inputTag: "v2.5.1", gatewayPackage })).toThrow(/must match/)
    expect(() =>
      resolvePlan({
        eventName: "workflow_dispatch",
        inputTag: "v2.5.1-umba.1",
        inputGatewayTag: "v0.2.0",
        gatewayPackage,
      }),
    ).toThrow(/does not match/)
  })
})

describe("release bundle assembly and verification", () => {
  const version = "2.5.1-umba.1"
  async function makeBundle(work: string, options: { signed: boolean; publish: boolean }) {
    const input = path.join(work, "input")
    await mkdir(input)
    for (const target of TARGETS) {
      const binDir = path.join(work, `bin-${target}`)
      await mkdir(binDir, { recursive: true })
      const name = target === "windows-x64" ? "opencode.exe" : "opencode"
      await writeFile(path.join(binDir, name), `stub-${target}\n`, { mode: 0o755 })
      const meta = await packageCli({
        target,
        version,
        binary: path.join(binDir, name),
        outdir: input,
        repo,
        signed: options.signed,
      })
      await writeFile(path.join(input, `${meta.filename}.meta.json`), JSON.stringify(meta))
    }
    const extRoot = path.join(work, "ext")
    await mkdir(path.join(extRoot, "dist"), { recursive: true })
    await mkdir(path.join(extRoot, "icons"), { recursive: true })
    await writeFile(path.join(extRoot, "manifest.json"), JSON.stringify({ version: "0.1.0" }))
    for (const file of ["popup.html", "options.html", "picker.html", "ui.css"]) {
      await writeFile(path.join(extRoot, file), file)
    }
    await writeFile(path.join(extRoot, "dist", "app.js"), "ok")
    await writeFile(path.join(extRoot, "icons", "icon.png"), "png")
    const extMeta = await packageExtension({ extensionRoot: extRoot, outdir: input })
    await writeFile(path.join(input, `${extMeta.filename}.meta.json`), JSON.stringify(extMeta))
    const images: ImageMeta[] = []
    for (const image of ["engine", "gateway"] as const) {
      for (const arch of ["amd64", "arm64"]) {
        const meta: ImageMeta = {
          kind: "image",
          image,
          arch,
          repository: `ghcr.io/umba-consulting-engineers/${image === "engine" ? "umba-code" : "umba-gateway"}`,
          tag: image === "engine" ? "v2.5.1-umba.1" : "v0.1.0",
          digest: options.publish ? `sha256:${"a".repeat(64)}` : null,
          imageId: options.publish ? null : `sha256:${"b".repeat(64)}`,
          published: options.publish,
        }
        images.push(meta)
        await writeFile(path.join(input, `image-${image}-${arch}.json`), JSON.stringify(meta))
      }
    }
    const outdir = path.join(work, "bundle")
    process.env.SOURCE_DATE_EPOCH = "1767225600"
    const manifest = await assemble({
      input,
      outdir,
      engineTag: "v2.5.1-umba.1",
      engineVersion: version,
      gatewayTag: "v0.1.0",
      gatewayVersion: "0.1.0",
      commit: "26d2ef86d5a5fcaa69a0db246b6e792be41137e2",
      repository: "ivonexauce/UMBA-CODE",
      publish: options.publish,
    })
    return { outdir, manifest }
  }

  test("dry-run bundle verifies, tamper is detected and unsigned CLI blocks publish checks", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-bundle-"))
    try {
      const { outdir, manifest } = await makeBundle(work, { signed: false, publish: false })
      expect(manifest.dryRun).toBe(true)
      expect(manifest.images.every((image) => image.digest === null)).toBe(true)
      expect(manifest.artifacts.length).toBe(6)
      const verified = await verifyBundle(outdir, { tag: "v2.5.1-umba.1" })
      expect(verified.files).toContain("release-manifest.json")
      await expect(verifyBundle(outdir, { forbidDryRun: true })).rejects.toThrow(/dry-run/)
      await expect(verifyBundle(outdir, { requireSignedCli: true })).rejects.toThrow(/signed CLI/)
      const target = path.join(outdir, "umba-code-cli-2.5.1-umba.1-linux-x64.tar.gz")
      await writeFile(target, Buffer.concat([await readFile(target), Buffer.from("tampered")]))
      await expect(verifyBundle(outdir)).rejects.toThrow(/Checksum mismatch/)
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })

  test("signed publish bundle carries digests and passes publish verification", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-bundle-pub-"))
    try {
      const { outdir, manifest } = await makeBundle(work, { signed: true, publish: true })
      expect(manifest.dryRun).toBe(false)
      expect(manifest.images.every((image) => image.published && image.digest)).toBe(true)
      expect(manifest.unsignedArtifacts).toEqual(["umba-code-browser-0.1.0.zip"])
      await verifyBundle(outdir, {
        forbidDryRun: true,
        requireSignedCli: true,
        requireBlobSignature: false,
        commit: "26d2ef86d5a5fcaa69a0db246b6e792be41137e2",
      })
      await writeFile(path.join(outdir, "SHA256SUMS.bundle"), "{}")
      await verifyBundle(outdir, { requireBlobSignature: true })
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })

  test("verify-published refuses dry-run manifests before invoking docker", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-published-"))
    try {
      const manifest = path.join(work, "release-manifest.json")
      await writeFile(manifest, JSON.stringify({ dryRun: true, images: [] }))
      const child = Bun.spawn(["bun", path.join(import.meta.dir, "verify-published.ts"), "--manifest", manifest], {
        stdout: "pipe",
        stderr: "pipe",
      })
      const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
      expect(code).not.toBe(0)
      expect(stderr).toContain("dry-run manifest")
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })
})

describe("release preflight and environment gate", () => {
  const repoJson = { owner: { login: "umba-consulting-engineers" } }
  const protectedEnv = {
    name: "release",
    protection_rules: [{ type: "required_reviewers", reviewers: [{ id: 1 }], prevent_self_review: true }],
  }

  function fakeFetch(routes: Record<string, { status: number; body: unknown }>) {
    return (async (input: string | URL | Request) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
      const route = routes[url.pathname]
      if (!route) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 })
      return new Response(JSON.stringify(route.body), { status: route.status })
    }) as typeof fetch
  }

  test("requires a protected environment with reviewers", async () => {
    await expect(
      checkEnvironment({
        repository: "umba-consulting-engineers/umba-code",
        environment: "release",
        token: "test",
        fetchImpl: fakeFetch({ "/repos/umba-consulting-engineers/umba-code/environments/release": { status: 200, body: protectedEnv } }),
      }),
    ).resolves.toEqual({ name: "release", reviewers: 1, preventSelfReview: true })
    await expect(
      checkEnvironment({
        repository: "umba-consulting-engineers/umba-code",
        environment: "release",
        token: "test",
        fetchImpl: fakeFetch({
          "/repos/umba-consulting-engineers/umba-code/environments/release": {
            status: 200,
            body: { name: "release", protection_rules: [] },
          },
        }),
      }),
    ).rejects.toThrow(/does not require reviewer approval/)
  })

  test("publish fails closed on owner mismatch, missing environment or existing release", async () => {
    const fetchImpl = fakeFetch({
      "/repos/ivonexauce/UMBA-CODE": { status: 200, body: { owner: { login: "ivonexauce" } } },
      "/repos/ivonexauce/UMBA-CODE/environments/release": { status: 404, body: { message: "Not Found" } },
    })
    const dry = await runPreflight({
      repository: "ivonexauce/UMBA-CODE",
      registryOwner: "umba-consulting-engineers",
      publish: false,
      environment: "release",
      tag: "v2.5.1-umba.1",
      token: "test",
      fetchImpl,
    })
    expect(dry.ownerMatches).toBe(false)
    expect(dry.warnings.length).toBeGreaterThanOrEqual(2)
    await expect(
      runPreflight({
        repository: "ivonexauce/UMBA-CODE",
        registryOwner: "umba-consulting-engineers",
        publish: true,
        environment: "release",
        tag: "v2.5.1-umba.1",
        token: "test",
        fetchImpl,
      }),
    ).rejects.toThrow(/preflight failed/)

    await expect(
      runPreflight({
        repository: "umba-consulting-engineers/umba-code",
        registryOwner: "umba-consulting-engineers",
        publish: true,
        environment: "release",
        tag: "v2.5.1-umba.1",
        token: "test",
        fetchImpl: fakeFetch({
          "/repos/umba-consulting-engineers/umba-code": { status: 200, body: repoJson },
          "/repos/umba-consulting-engineers/umba-code/environments/release": { status: 200, body: protectedEnv },
          "/repos/umba-consulting-engineers/umba-code/releases/tags/v2.5.1-umba.1": {
            status: 200,
            body: { id: 1 },
          },
        }),
      }),
    ).rejects.toThrow(/already exists/)
  })

  test("publish passes when owner, environment and release slot are valid", async () => {
    const result = await runPreflight({
      repository: "umba-consulting-engineers/umba-code",
      registryOwner: "umba-consulting-engineers",
      publish: true,
      environment: "release",
      tag: "v2.5.1-umba.1",
      token: "test",
      fetchImpl: fakeFetch({
        "/repos/umba-consulting-engineers/umba-code": { status: 200, body: repoJson },
        "/repos/umba-consulting-engineers/umba-code/environments/release": { status: 200, body: protectedEnv },
        "/repos/umba-consulting-engineers/umba-code/releases/tags/v2.5.1-umba.1": { status: 404, body: {} },
      }),
    })
    expect(result).toMatchObject({
      owner: "umba-consulting-engineers",
      ownerMatches: true,
      environmentVerified: true,
      releaseExists: false,
      blockers: [],
    })
  })
})

describe("signing hook scripts", () => {
  test("fail closed without credentials and skip when not requested", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "umba-hooks-"))
    try {
      const binary = path.join(work, "opencode")
      await writeFile(binary, "#!/bin/sh\nexit 0\n", { mode: 0o755 })
      const skip = Bun.spawnSync(["bash", path.join(import.meta.dir, "sign-macos.sh"), binary], {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: work },
      })
      expect(skip.exitCode).toBe(0)
      expect(skip.stdout.toString()).toContain("signing skipped")
      const fail = Bun.spawnSync(["bash", path.join(import.meta.dir, "sign-macos.sh"), binary], {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: work, UMBA_REQUIRE_SIGNING: "true" },
      })
      expect(fail.exitCode).not.toBe(0)
      expect(fail.stderr.toString()).toContain("APPLE_SIGNING_CERTIFICATE")
      const linux = Bun.spawnSync(["bash", path.join(import.meta.dir, "sign-linux.sh"), binary], {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: work, UMBA_REQUIRE_SIGNING: "true" },
      })
      expect(linux.exitCode).not.toBe(0)
      expect(linux.stderr.toString()).toContain("LINUX_GPG_PRIVATE_KEY")
    } finally {
      await rm(work, { recursive: true, force: true })
    }
  })
})
