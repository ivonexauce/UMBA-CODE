#!/usr/bin/env bun
/**
 * Clean-environment install, in-place upgrade and uninstall smoke test for a
 * packaged UMBA CODE CLI archive.
 *
 * Usage:
 *   bun script/release/smoke-cli.ts \
 *     --archive <path> --target <target> --version <version> --workdir <dir>
 *
 * The smoke test extracts the archive twice into the same prefix (upgrade path),
 * runs --version, --help, verifies the UMBA auto-update guard, starts headless
 * `serve`, checks 401/200 authentication and removes the install prefix.
 */
import { createHash, randomBytes } from "node:crypto"
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import path from "node:path"

function option(name: string): string {
  const index = process.argv.indexOf(`--${name}`)
  const value = index === -1 ? undefined : process.argv[index + 1]
  if (!value) throw new Error(`Missing --${name}`)
  return value
}

const archive = path.resolve(option("archive"))
const target = option("target")
const version = option("version")
const workdir = path.resolve(option("workdir"))
const windows = target.startsWith("windows-")
const binaryName = windows ? "opencode.exe" : "opencode"
const root = `umba-code-cli-${version}-${target}`
const prefix = path.join(workdir, "install")
const binary = path.join(prefix, root, "bin", binaryName)
const home = path.join(workdir, "home")
const tmp = path.join(workdir, "tmp")

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const systemPath = windows
    ? [path.dirname(binary), process.env.SystemRoot ? `${process.env.SystemRoot}\\System32` : "C:\\Windows\\System32", process.env.PATH ?? ""]
    : [path.dirname(binary), "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
  return {
    PATH: systemPath.join(windows ? ";" : ":"),
    HOME: home,
    USERPROFILE: home,
    SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
    WINDIR: process.env.WINDIR ?? "C:\\Windows",
    PATHEXT: process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD",
    XDG_DATA_HOME: path.join(home, "data"),
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_CACHE_HOME: path.join(home, "cache"),
    XDG_STATE_HOME: path.join(home, "state"),
    TMPDIR: tmp,
    TEMP: tmp,
    TMP: tmp,
    NO_COLOR: "1",
    ...extra,
  }
}

async function run(command: string[], extraEnv: Record<string, string> = {}) {
  const child = Bun.spawn(command, {
    cwd: workdir,
    env: cleanEnv(extraEnv),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}

function extract(destination: string): void {
  // Git Bash's GNU tar treats Windows drive paths such as D:\... as a remote
  // host unless forced local, so expand Windows ZIPs with PowerShell instead.
  const args = archive.endsWith(".zip")
    ? windows
      ? [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${destination.replace(/'/g, "''")}' -Force`,
        ]
      : ["unzip", "-q", "-o", archive, "-d", destination]
    : ["tar", "-xzf", archive, "-C", destination]
  const result = Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" })
  if (result.exitCode !== 0) {
    throw new Error(`Failed to extract archive with ${args.join(" ")}: ${result.stderr.toString()}`)
  }
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (!address || typeof address === "string") {
        server.close()
        reject(new Error("Could not allocate a loopback port"))
        return
      }
      const port = address.port
      server.close(() => resolve(port))
    })
  })
}

const results: string[] = []

try {
  await rm(workdir, { recursive: true, force: true })
  await mkdir(workdir, { recursive: true })
  await mkdir(home, { recursive: true })
  await mkdir(tmp, { recursive: true })
  await mkdir(prefix, { recursive: true })

  // Clean install.
  extract(prefix)
  const info = await stat(binary)
  if (!info.isFile() || info.size === 0) throw new Error(`Installed binary missing: ${binary}`)
  if (!windows && (info.mode & 0o111) === 0) throw new Error(`Installed binary is not executable: ${binary}`)
  results.push("extract/install")

  const versionResult = await run([binary, "--version"])
  if (versionResult.exitCode !== 0 || !`${versionResult.stdout}${versionResult.stderr}`.includes(version)) {
    throw new Error(`--version failed (exit ${versionResult.exitCode}): ${versionResult.stdout}${versionResult.stderr}`)
  }
  results.push(`version=${versionResult.stdout.trim()}`)

  const helpResult = await run([binary, "--help"])
  if (helpResult.exitCode !== 0 || !helpResult.stdout.includes("serve") || !helpResult.stdout.includes("opencode")) {
    throw new Error(`--help failed (exit ${helpResult.exitCode}): ${helpResult.stdout}${helpResult.stderr}`)
  }
  results.push("help")

  const upgradeGuard = await run([binary, "upgrade", "--method", "npm"])
  const guardOutput = `${upgradeGuard.stdout}${upgradeGuard.stderr}`
  if (upgradeGuard.exitCode === 0 || !guardOutput.includes("Auto-update is disabled in UMBA CODE builds")) {
    throw new Error(`UMBA auto-update guard did not block upgrade (exit ${upgradeGuard.exitCode}): ${guardOutput}`)
  }
  results.push("auto-update-guard")

  // Headless server with clean HOME, unauthenticated 401 and authenticated 200.
  const password = randomBytes(24).toString("base64")
  const port = await freePort()
  const server = Bun.spawn([binary, "serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: workdir,
    env: cleanEnv({ OPENCODE_PASSWORD: password }),
    stdout: "pipe",
    stderr: "pipe",
  })
  try {
    const url = `http://127.0.0.1:${port}/api/info`
    let ready = false
    const deadline = Date.now() + 45_000
    while (Date.now() < deadline) {
      if (server.exitCode !== null) break
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2_000) })
        if (response.status === 401 || response.status === 200) {
          ready = true
          break
        }
      } catch {
        // not listening yet
      }
      await Bun.sleep(250)
    }
    if (!ready) {
      server.kill()
      const [stdout, stderr] = await Promise.all([new Response(server.stdout).text(), new Response(server.stderr).text()])
      throw new Error(`serve did not become ready on 127.0.0.1:${port}\n${stdout}\n${stderr}`)
    }
    const unauth = await fetch(url)
    if (unauth.status !== 401) throw new Error(`Expected unauthenticated /api/info to return 401, received ${unauth.status}`)
    const auth = await fetch(url, {
      headers: { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}` },
    })
    if (auth.status !== 200) throw new Error(`Expected authenticated /api/info to return 200, received ${auth.status}`)
    const body = (await auth.json()) as { version?: string }
    if (body.version !== version) {
      throw new Error(`Authenticated /api/info version mismatch: expected ${version}, received ${body.version ?? "missing"}`)
    }
    results.push("serve-auth-401/200")
  } finally {
    server.kill()
    await Promise.race([server.exited, Bun.sleep(5_000)]).catch(() => undefined)
    if (server.exitCode === null) {
      server.kill("SIGKILL")
      await Promise.race([server.exited, Bun.sleep(2_000)]).catch(() => undefined)
    }
  }

  // Upgrade: extract the archive over the existing install and verify user data survives.
  const marker = path.join(home, "data", "preserved-marker.txt")
  await writeFile(marker, "keep")
  const before = createHash("sha256").update(await readFile(binary)).digest("hex")
  extract(prefix)
  const after = createHash("sha256").update(await readFile(binary)).digest("hex")
  if (before !== after) throw new Error("In-place upgrade did not produce the expected archive binary")
  if ((await readFile(marker, "utf8")) !== "keep") throw new Error("In-place upgrade removed user data")
  const upgraded = await run([binary, "--version"])
  if (upgraded.exitCode !== 0 || !`${upgraded.stdout}${upgraded.stderr}`.includes(version)) {
    throw new Error(`--version failed after upgrade: ${upgraded.stdout}${upgraded.stderr}`)
  }
  results.push("in-place-upgrade")

  // Uninstall: remove the install prefix and confirm the binary is gone.
  await rm(prefix, { recursive: true, force: true })
  const stillThere = await stat(binary).then(
    () => true,
    () => false,
  )
  if (stillThere) throw new Error("Uninstall left the binary in place")
  let uninstalledStillRan = false
  try {
    uninstalledStillRan = Bun.spawnSync([binary, "--version"], { stdout: "pipe", stderr: "pipe" }).exitCode === 0
  } catch {
    uninstalledStillRan = false
  }
  if (uninstalledStillRan) throw new Error("Uninstalled binary unexpectedly executed")
  results.push("uninstall")

  console.log(`CLI smoke passed (${target} ${version}): ${results.join(", ")}`)
} finally {
  await rm(workdir, { recursive: true, force: true })
}
