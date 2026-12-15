#!/usr/bin/env bun
/**
 * Probe the four UMBA CODE web hosts after deployment (or on demand) and
 * assert the expected health endpoint, security headers and TLS reachability.
 *
 * Usage:
 *   bun deploy/web/probe.ts [--host code.umbaconsulting.com --host ...] [--timeout 15]
 *
 * There is no dry-run success path: if the hosts do not resolve or do not
 * return the expected headers the probe exits nonzero. It is only run against
 * live hosts after an authorised DNS/deployment change.
 */
export const HOSTS = [
  "code.umbaconsulting.com",
  "app.code.umbaconsulting.com",
  "docs.code.umbaconsulting.com",
  "downloads.code.umbaconsulting.com",
] as const

export type ProbeResult = {
  host: string
  url: string
  status: number
  rootStatus: number
  headers: Record<string, string>
}

function header(headers: Headers, name: string): string {
  return headers.get(name) ?? ""
}

export async function probeHosts(
  fetchImpl: typeof fetch = fetch,
  hosts: readonly string[] = HOSTS,
  timeoutMs = 15_000,
): Promise<ProbeResult[]> {
  const results: ProbeResult[] = []
  for (const host of hosts) {
    const healthUrl = `https://${host}/healthz`
    const response = await fetchImpl(healthUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "umba-code-web-probe/1" },
    })
    const body = (await response.text()).trim()
    if (response.status !== 200) throw new Error(`${healthUrl} returned HTTP ${response.status}`)
    if (body !== "ok") throw new Error(`${healthUrl} returned unexpected body: ${JSON.stringify(body.slice(0, 80))}`)
    const hsts = header(response.headers, "strict-transport-security")
    if (!/max-age=\d{6,}/.test(hsts)) throw new Error(`${healthUrl} is missing HSTS header`)
    if (header(response.headers, "x-content-type-options").toLowerCase() !== "nosniff") {
      throw new Error(`${healthUrl} is missing X-Content-Type-Options: nosniff`)
    }
    if (header(response.headers, "x-frame-options").toUpperCase() !== "DENY") {
      throw new Error(`${healthUrl} is missing X-Frame-Options: DENY`)
    }
    if (!/frame-ancestors 'none'/.test(header(response.headers, "content-security-policy"))) {
      throw new Error(`${healthUrl} is missing Content-Security-Policy frame-ancestors 'none'`)
    }
    if (header(response.headers, "referrer-policy") !== "strict-origin-when-cross-origin") {
      throw new Error(`${healthUrl} is missing Referrer-Policy`)
    }
    if (!/camera=\(\)/.test(header(response.headers, "permissions-policy"))) {
      throw new Error(`${healthUrl} is missing Permissions-Policy`)
    }

    const rootUrl = `https://${host}/`
    const root = await fetchImpl(rootUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "umba-code-web-probe/1" },
    })
    await root.text()
    if (root.status !== 200) throw new Error(`${rootUrl} returned HTTP ${root.status}`)
    results.push({
      host,
      url: healthUrl,
      status: response.status,
      rootStatus: root.status,
      headers: {
        "strict-transport-security": hsts,
        "content-security-policy": header(response.headers, "content-security-policy"),
        "x-frame-options": header(response.headers, "x-frame-options"),
        "x-content-type-options": header(response.headers, "x-content-type-options"),
        "referrer-policy": header(response.headers, "referrer-policy"),
        "permissions-policy": header(response.headers, "permissions-policy"),
      },
    })
  }
  return results
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index === -1 ? undefined : process.argv[index + 1]
}

if (import.meta.main) {
  const hostValues: string[] = []
  for (let index = 2; index < process.argv.length; index++) {
    if (process.argv[index] === "--host") {
      const value = process.argv[index + 1]
      if (!value) throw new Error("Missing value for --host")
      hostValues.push(value)
      index++
    }
  }
  const timeout = Number(option("timeout") ?? 15000)
  const results = await probeHosts(fetch, hostValues.length > 0 ? hostValues : HOSTS, timeout)
  for (const result of results) {
    console.log(`ok ${result.host}: healthz=${result.status} root=${result.rootStatus}`)
  }
}
