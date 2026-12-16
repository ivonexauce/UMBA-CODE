import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { GatewayError } from "./errors"
import { engineApiPath } from "./engine-routes"
import { assertEngineDestination } from "./workspace-url"

export type ProxyInput = {
  engineUrl: string
  enginePassword: string
  method: "GET" | "POST" | "PATCH"
  segments: readonly string[]
  query: string
  body?: Uint8Array
  sse: boolean
  timeoutMs: number
  allowLoopback: boolean
  allowPrivateRanges: boolean
  clientSignal: AbortSignal
  requestId: string
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
}

export type ProxyResult = {
  response: Response
  upstreamStatus: number
  durationMs: number
  bytes: number
}

const MAX_JSON_BYTES = 8 * 1024 * 1024
const MAX_ERROR_BYTES = 32 * 1024

function engineAuthorization(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`, "utf8").toString("base64")}`
}

function joinEngineUrl(base: string, apiPath: string, query: string): string {
  const url = new URL(base)
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${apiPath}`
  url.search = query
  return url.toString()
}

/** Prefer IPv4 for compatibility, then fall back to the resolver's first address. */
function selectPinnedAddress(addresses: ReadonlyArray<{ address: string; family: number }>): string {
  const entry = addresses.find((candidate) => candidate.family === 4) ?? addresses[0]
  return entry.address.toLowerCase().replace(/^\[|\]$/g, "")
}

/** Replace only the hostname so the outbound socket cannot trigger a fresh DNS lookup. */
function pinHostname(target: string, address: string): string {
  const url = new URL(target)
  url.hostname = address.includes(":") ? `[${address}]` : address
  return url.toString()
}

async function readLimited(response: Response, maximum: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > maximum) throw new GatewayError(502, "workspace_error", "The workspace response was too large.")
      chunks.push(next.value)
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // The stream may already be closed.
    }
    reader.releaseLock()
  }
  const output = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.byteLength
  }
  return output
}

function passthroughError(status: number, contentType: string | null, body: Uint8Array): Response {
  const text = new TextDecoder().decode(body)
  if (contentType?.includes("application/json") && text) {
    try {
      const parsed = JSON.parse(text) as unknown
      return Response.json(parsed, { status, headers: { "cache-control": "no-store" } })
    } catch {
      // Fall through to the generic error.
    }
  }
  return Response.json(
    { error: { code: "engine_rejected", message: `The workspace rejected the request (${status}).` } },
    { status, headers: { "cache-control": "no-store" } },
  )
}

function bodyBytes(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export async function proxyEngine(input: ProxyInput): Promise<ProxyResult> {
  const started = Date.now()
  const engine = new URL(input.engineUrl)
  const host = engine.hostname.replace(/^\[|\]$/g, "")
  const hostIsIp = isIP(host) !== 0
  const safeAddresses = await assertEngineDestination(engine.hostname, {
    allowLoopback: input.allowLoopback,
    allowPrivateRanges: input.allowPrivateRanges,
  })
  const target = joinEngineUrl(input.engineUrl, engineApiPath(input.segments), input.query)
  if (!target.startsWith("http://") && !target.startsWith("https://")) {
    throw new GatewayError(400, "bad_request", "The engine URL is not valid.")
  }

  const headers = new Headers()
  headers.set("authorization", engineAuthorization(input.enginePassword))
  headers.set("accept", input.sse ? "text/event-stream" : "application/json")
  headers.set("user-agent", "umba-gateway/0.1")
  if (input.body && input.body.byteLength > 0) headers.set("content-type", "application/json")

  const timeoutSignal = AbortSignal.timeout(input.timeoutMs)
  const signal = AbortSignal.any([input.clientSignal, timeoutSignal])
  let upstream: Response
  try {
    // DNS rebinding mitigation: re-resolve immediately before fetching and
    // confirm every answer is still within the previously validated set.
    const rebound = await lookup(host, { all: true, verbatim: true })
    if (rebound.length === 0) {
      throw new GatewayError(400, "bad_request", "The engine host could not be resolved.")
    }
    for (const entry of rebound) {
      const address = entry.address.toLowerCase().replace(/^\[|\]$/g, "")
      if (!safeAddresses.has(address)) {
        throw new GatewayError(400, "bad_request", "The engine host resolved to a different address since validation.")
      }
    }
    // Pin hostname destinations to a validated address so the HTTP client
    // cannot resolve DNS again. Bun validates TLS against tls.serverName, so
    // certificate checks still use the original hostname.
    const pinnedAddress = hostIsIp ? undefined : selectPinnedAddress(rebound)
    const requestUrl = pinnedAddress ? pinHostname(target, pinnedAddress) : target
    if (pinnedAddress) headers.set("host", engine.host)
    const requestInit: RequestInit & { tls?: { serverName: string } } = {
      method: input.method,
      headers,
      body: input.body && input.body.byteLength > 0 ? bodyBytes(input.body) : undefined,
      redirect: "manual",
      signal,
      cache: "no-store",
    }
    if (pinnedAddress && engine.protocol === "https:") requestInit.tls = { serverName: host }
    upstream = await (input.fetchImpl ?? fetch)(requestUrl, requestInit)
  } catch (error) {
    if (input.clientSignal.aborted) throw new GatewayError(499, "workspace_offline", "The client disconnected.")
    if (timeoutSignal.aborted) throw new GatewayError(504, "workspace_timeout", "The workspace did not respond in time.")
    throw new GatewayError(503, "workspace_offline", "The workspace is offline or unreachable.")
  }

  const durationMs = Date.now() - started
  if (upstream.status >= 300 && upstream.status < 400) {
    throw new GatewayError(502, "workspace_error", "The workspace returned a redirect, which the gateway refuses to follow.")
  }
  if (upstream.status === 401 || upstream.status === 403) {
    throw new GatewayError(502, "workspace_auth_failed", "The gateway could not authenticate to the workspace.")
  }
  if (upstream.status >= 500) {
    throw new GatewayError(502, "workspace_error", "The workspace failed to process the request.")
  }

  if (input.sse && upstream.ok) {
    if (!upstream.body) throw new GatewayError(502, "workspace_error", "The workspace returned no event stream.")
    if (!(upstream.headers.get("content-type") ?? "").includes("text/event-stream")) {
      throw new GatewayError(502, "workspace_error", "The workspace did not return an event stream.")
    }
    return {
      response: new Response(upstream.body, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        },
      }),
      upstreamStatus: upstream.status,
      durationMs,
      bytes: 0,
    }
  }

  if (upstream.status >= 400) {
    const body = await readLimited(upstream, MAX_ERROR_BYTES).catch(() => new Uint8Array())
    return {
      response: passthroughError(upstream.status, upstream.headers.get("content-type"), body),
      upstreamStatus: upstream.status,
      durationMs,
      bytes: body.byteLength,
    }
  }

  const body = await readLimited(upstream, MAX_JSON_BYTES)
  const contentType = upstream.headers.get("content-type") ?? "application/json"
  const responseHeaders = new Headers({ "cache-control": "no-store" })
  if (contentType.includes("application/json")) responseHeaders.set("content-type", "application/json; charset=utf-8")
  else responseHeaders.set("content-type", "application/octet-stream")
  return {
    response: new Response(body.byteLength === 0 ? null : bodyBytes(body), {
      status: upstream.status,
      headers: responseHeaders,
    }),
    upstreamStatus: upstream.status,
    durationMs,
    bytes: body.byteLength,
  }
}
