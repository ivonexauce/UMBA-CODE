import type { CommandResult, CommandSpec, Runner } from "./types.ts"
import { redact, truncate } from "./util.ts"

const ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "TERM",
  "TMPDIR",
  "KUBECONFIG",
  "DOCKER_HOST",
  "DOCKER_CONFIG",
  "DOCKER_CONTEXT",
  "DOCKER_CERT_PATH",
  "DOCKER_TLS_VERIFY",
  "XDG_RUNTIME_DIR",
  "SSH_AUTH_SOCK",
]

function baseEnv(extra: Record<string, string> | undefined): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of ENV_ALLOWLIST) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  // Never inherit OPENCODE_*, provider API keys, cloud credentials or arbitrary
  // deployment secrets. Callers opt in explicitly via `extra`.
  for (const [key, value] of Object.entries(extra ?? {})) env[key] = value
  return env
}

/** Runs one executable without a shell, with a hard timeout and bounded output. */
export function systemRunner(defaultTimeoutMs = 30_000): Runner {
  return async (spec: CommandSpec): Promise<CommandResult> => {
    const started = performance.now()
    const proc = Bun.spawn([spec.bin, ...spec.args], {
      cwd: spec.cwd,
      env: baseEnv(spec.env),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    })
    const timeoutMs = spec.timeoutMs ?? defaultTimeoutMs
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill()
    }, timeoutMs)
    try {
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      const durationMs = Math.round(performance.now() - started)
      const out = truncate(redact(stdout))
      const err = truncate(redact(stderr))
      return {
        ok: code === 0 && !timedOut,
        code: timedOut ? null : code,
        stdout: out.text,
        stderr: err.text,
        durationMs,
        timedOut,
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Test runner: records argv and returns queued results, never executing anything. */
export function fakeRunner(results: Array<Partial<CommandResult>> = []): Runner & { calls: CommandSpec[] } {
  const calls: CommandSpec[] = []
  const queue = [...results]
  const runner = (async (spec: CommandSpec) => {
    calls.push(spec)
    const result = queue.shift() ?? {}
    return {
      ok: result.ok ?? true,
      code: result.code ?? 0,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      durationMs: result.durationMs ?? 1,
      timedOut: result.timedOut ?? false,
    }
  }) as Runner & { calls: CommandSpec[] }
  runner.calls = calls
  return runner
}
