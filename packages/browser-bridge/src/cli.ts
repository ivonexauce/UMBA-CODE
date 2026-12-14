#!/usr/bin/env bun
/**
 * UMBA CODE browser bridge CLI.
 *
 * Usage:
 *   umba-browser start [--port 4517] [--host 127.0.0.1]
 *   umba-browser pair [--json]
 *   umba-browser status [--json]
 *   umba-browser stop
 *   umba-browser rotate
 *   umba-browser config [--show-token]
 *   umba-browser allow <domain>
 *   umba-browser deny <domain>
 *   umba-browser logs [--limit 50]
 *   umba-browser doctor
 */

import { stat } from "node:fs/promises"
import { Bridge, BRIDGE_VERSION } from "./bridge"
import { DEFAULT_HOST, DEFAULT_PORT, PROTOCOL_VERSION } from "./protocol"
import {
  addAllowedDomain,
  auditPath,
  capturesDir,
  configPath,
  loadConfig,
  readConfigForDisplay,
  removeAllowedDomain,
  rotateToken,
  umbaHome,
} from "./store"

const args = process.argv.slice(2)
const command = args[0] ?? "help"
const flags = parseFlags(args.slice(1))

function parseFlags(input: string[]): Map<string, string | true> {
  const result = new Map<string, string | true>()
  for (let index = 0; index < input.length; index += 1) {
    const entry = input[index]!
    if (!entry.startsWith("--")) {
      result.set(entry, true)
      continue
    }
    const [name, inline] = entry.slice(2).split("=", 2)
    if (inline !== undefined) {
      result.set(name, inline)
      continue
    }
    const next = input[index + 1]
    if (next && !next.startsWith("--")) {
      result.set(name, next)
      index += 1
    } else {
      result.set(name, true)
    }
  }
  return result
}

function flag(name: string): string | undefined {
  const value = flags.get(name)
  return typeof value === "string" ? value : undefined
}

function has(name: string): boolean {
  return flags.has(name)
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function fail(message: string): never {
  process.stderr.write(`umba-browser: ${message}\n`)
  process.exit(1)
}

async function control(action: Record<string, unknown>): Promise<unknown> {
  const config = await loadConfig()
  if (!config) fail("bridge is not configured. Run `umba-browser start` first.")
  const port = Number(flag("port") ?? config.port)
  const url = `http://${config.host}:${port}/control`
  let response: Response
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.token}` },
      body: JSON.stringify(action),
    })
  } catch {
    fail(`the bridge is not running on ${config.host}:${port}. Start it with \`umba-browser start\`.`)
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) fail(String(body.error ?? `bridge returned HTTP ${response.status}`))
  return body
}

async function commandStart(): Promise<void> {
  const config = await loadConfig()
  if (!config) fail("could not create bridge configuration")
  const port = flag("port") ? Number(flag("port")) : config.port
  const host = flag("host") ?? config.host
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail("port must be an integer between 1 and 65535")
  if (host !== DEFAULT_HOST && host !== "localhost" && host !== "::1") {
    fail(`refusing to bind ${host}. The UMBA browser bridge only listens on loopback.`)
  }
  config.port = port
  config.host = host

  const bridge = new Bridge({ config })
  let started: { host: string; port: number }
  try {
    started = bridge.start()
  } catch (error) {
    fail(
      `could not listen on ${host}:${port}: ${error instanceof Error ? error.message : String(error)}. ` +
        `Another bridge may be running. Check \`umba-browser status\` or choose --port.`,
    )
  }

  process.stdout.write(
    [
      `UMBA CODE browser bridge ${BRIDGE_VERSION} listening on ws://${started.host}:${started.port}`,
      `protocol v${PROTOCOL_VERSION} · config ${configPath()}`,
      `extension endpoint: ws://${started.host}:${started.port}/extension`,
      `agent endpoint:     ws://${started.host}:${started.port}/agent`,
      `next: load the UMBA extension, then run \`umba-browser pair\` to copy the pairing token.`,
      `press Ctrl+C to stop.`,
    ].join("\n") + "\n",
  )

  const shutdown = (signal: string) => {
    process.stderr.write(`\numba-browser: received ${signal}, stopping\n`)
    bridge.stop()
    process.exit(0)
  }
  process.on("SIGINT", () => shutdown("SIGINT"))
  process.on("SIGTERM", () => shutdown("SIGTERM"))
}

async function commandPair(): Promise<void> {
  const config = await loadConfig()
  if (!config) fail("bridge is not configured")
  const payload = {
    bridge: `ws://${config.host}:${config.port}`,
    extensionEndpoint: `ws://${config.host}:${config.port}/extension`,
    agentEndpoint: `ws://${config.host}:${config.port}/agent`,
    token: config.token,
    protocolVersion: PROTOCOL_VERSION,
    note: "Paste this token into the UMBA CODE Browser extension options. Treat it like a password. Rotate it with `umba-browser rotate`.",
  }
  if (has("json")) {
    printJson(payload)
    return
  }
  process.stdout.write(
    [
      "UMBA CODE browser bridge pairing",
      "",
      `Bridge:      ${payload.bridge}`,
      `Extension:   ${payload.extensionEndpoint}`,
      `Token:       ${payload.token}`,
      `Protocol:    v${PROTOCOL_VERSION}`,
      "",
      "Open the UMBA CODE Browser extension → Options, paste the bridge URL and token, then Save.",
      "The token is stored with 0600 permissions in " + configPath() + ".",
      "Rotate it with `umba-browser rotate` if it was exposed.",
      "",
    ].join("\n"),
  )
}

async function commandStatus(): Promise<void> {
  const status = await control({ action: "status" })
  if (has("json")) {
    printJson(status)
    return
  }
  const record = status as {
    bridge: { version: string; host: string; port: number; uptimeSeconds: number }
    extensionConnected: boolean
    pinnedExtensionId: string | null
    profiles: Array<{ name: string; extensionVersion: string; tabs: number }>
    sessions: Array<{ id: string; clientName: string; tabs: number }>
    policy: { allowedDomains: string[] }
  }
  process.stdout.write(
    [
      `UMBA CODE browser bridge ${record.bridge.version}`,
      `Address:    ws://${record.bridge.host}:${record.bridge.port}`,
      `Uptime:     ${record.bridge.uptimeSeconds}s`,
      `Extension:  ${record.extensionConnected ? "connected" : "not connected"}`,
      `Pinned ID:  ${record.pinnedExtensionId ?? "not pinned yet"}`,
      `Profiles:   ${record.profiles.length ? record.profiles.map((profile) => `${profile.name} (v${profile.extensionVersion}, ${profile.tabs} tabs)`).join(", ") : "none"}`,
      `Sessions:   ${record.sessions.length ? record.sessions.map((session) => `${session.clientName} [${session.id.slice(0, 8)}]`).join(", ") : "none"}`,
      `Allowlist:  ${record.policy.allowedDomains.join(", ")}`,
      "",
    ].join("\n"),
  )
}

async function commandConfig(): Promise<void> {
  const info = await readConfigForDisplay()
  if (!info.config) fail("bridge is not configured. Run `umba-browser start` first.")
  const redacted = {
    ...info.config,
    token: has("show-token") ? info.config.token : `${info.config.token.slice(0, 6)}…${info.config.token.slice(-4)}`,
  }
  printJson({
    configPath: info.configPath,
    auditPath: info.auditPath,
    home: info.home,
    captures: capturesDir(),
    config: redacted,
  })
}

async function commandLogs(): Promise<void> {
  const limit = Number(flag("limit") ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) fail("--limit must be between 1 and 1000")
  const file = Bun.file(auditPath())
  if (!(await file.exists())) {
    process.stdout.write("No audit events yet.\n")
    return
  }
  const text = await file.text()
  const lines = text.trim().split("\n").filter(Boolean).slice(-limit)
  for (const line of lines) {
    try {
      const event = JSON.parse(line) as Record<string, unknown>
      const at = String(event.at ?? "")
      const name = String(event.event ?? "event")
      const extras = ["tool", "tabId", "profile", "sessionId", "outcome"]
        .filter((key) => event[key] !== undefined)
        .map((key) => `${key}=${String(event[key])}`)
        .join(" ")
      process.stdout.write(`${at} ${name}${extras ? ` ${extras}` : ""}\n`)
    } catch {
      process.stdout.write(`${line}\n`)
    }
  }
}

async function commandDoctor(): Promise<void> {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = []
  const config = await loadConfig().catch((error: unknown) => {
    checks.push({ name: "config readable", ok: false, detail: error instanceof Error ? error.message : String(error) })
    return null
  })
  if (config) {
    checks.push({ name: "config readable", ok: true, detail: configPath() })
    checks.push({
      name: "token strength",
      ok: config.token.length >= 32,
      detail: `${config.token.length} characters`,
    })
    checks.push({
      name: "loopback bind",
      ok: config.host === "127.0.0.1" || config.host === "localhost" || config.host === "::1",
      detail: config.host,
    })
    checks.push({
      name: "allowlist configured",
      ok: config.allowedDomains.length > 0,
      detail: config.allowedDomains.join(", ") || "empty",
    })
    const mode = await stat(configPath()).then((info) => (info.mode & 0o777).toString(8)).catch(() => "unknown")
    checks.push({ name: "config permissions", ok: mode === "600", detail: mode })
  }
  const homeMode = await stat(umbaHome()).then((info) => (info.mode & 0o777).toString(8)).catch(() => "missing")
  checks.push({ name: "home directory", ok: homeMode === "700" || homeMode === "missing", detail: `${umbaHome()} (${homeMode})` })

  try {
    const response = await fetch(`http://${config?.host ?? DEFAULT_HOST}:${config?.port ?? DEFAULT_PORT}/health`)
    const health = (await response.json()) as { extensionConnected?: boolean }
    checks.push({ name: "bridge reachable", ok: response.ok, detail: `HTTP ${response.status}` })
    checks.push({
      name: "extension connected",
      ok: health.extensionConnected === true,
      detail: health.extensionConnected ? "yes" : "load the extension and pair it",
    })
  } catch {
    checks.push({ name: "bridge reachable", ok: false, detail: "not running; start `umba-browser start`" })
  }

  for (const check of checks) process.stdout.write(`${check.ok ? "ok  " : "warn"} ${check.name}: ${check.detail}\n`)
  process.exitCode = checks.every((check) => check.ok) ? 0 : 1
}

async function main(): Promise<void> {
  switch (command) {
    case "start":
      return commandStart()
    case "pair":
      return commandPair()
    case "status":
      return commandStatus()
    case "config":
      return commandConfig()
    case "logs":
      return commandLogs()
    case "doctor":
      return commandDoctor()
    case "stop": {
      await control({ action: "stop" })
      process.stdout.write("Bridge stopping.\n")
      return
    }
    case "rotate": {
      const result = (await control({ action: "rotate" })) as { token?: string }
      process.stdout.write(`New pairing token: ${result.token ?? "(hidden)"}\nRe-pair the extension now.\n`)
      return
    }
    case "allow": {
      const domain = args.slice(1).find((entry) => !entry.startsWith("--"))
      if (!domain) fail("usage: umba-browser allow <domain>")
      await addAllowedDomain(domain)
      const config = await loadConfig()
      process.stdout.write(`Allowed ${domain}. Current allowlist: ${config?.allowedDomains.join(", ")}\n`)
      return
    }
    case "deny": {
      const domain = args.slice(1).find((entry) => !entry.startsWith("--"))
      if (!domain) fail("usage: umba-browser deny <domain>")
      await removeAllowedDomain(domain)
      const config = await loadConfig()
      process.stdout.write(`Removed ${domain}. Current allowlist: ${config?.allowedDomains.join(", ") || "(empty)"}\n`)
      return
    }
    case "rotate-token": {
      await rotateToken()
      process.stdout.write("Token rotated on disk. Restart the bridge so the running daemon picks it up.\n")
      return
    }
    case "version":
      process.stdout.write(`${BRIDGE_VERSION}\n`)
      return
    case "help":
    case "--help":
    case "-h":
    default:
      process.stdout.write(
        [
          "UMBA CODE browser bridge",
          "",
          "  start [--port] [--host]   start the local bridge (loopback only)",
          "  pair [--json]             show bridge URL and pairing token",
          "  status [--json]           show connected profiles, sessions and policy",
          "  config [--show-token]     show configuration paths and settings",
          "  allow <domain>            add a domain to the site allowlist",
          "  deny <domain>             remove a domain from the site allowlist",
          "  logs [--limit N]          show recent audit events",
          "  rotate                    rotate the pairing token and disconnect extensions",
          "  stop                      stop a running bridge",
          "  doctor                    check configuration and connectivity",
          "  version                   print the bridge version",
          "",
        ].join("\n"),
      )
      if (command !== "help" && command !== "--help" && command !== "-h" && command !== undefined) {
        process.exitCode = 2
      }
  }
}

await main()
