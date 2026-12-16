import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { GatewayConfig } from "../src/config"
import { hashPassword } from "../src/crypto"
import { createGateway, type Gateway } from "../src/server"
import type { Role, User } from "../src/store"

export const OWNER_EMAIL = "owner@example.com"
export const OWNER_PASSWORD = "owner-password-123"
export const USER_PASSWORD = "member-password-123"
export const TEST_KEY = Buffer.alloc(32, 7)

export function testConfig(dataDir: string, overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    dataDir,
    database: { kind: "sqlite", path: join(dataDir, "gateway.sqlite") },
    allowedOrigins: [],
    allowLoopbackEngines: true,
    allowInsecureEngines: false,
    allowPrivateRanges: true,
    cookieSecure: false,
    sessionTtlMs: 60 * 60 * 1000,
    maxBodyBytes: 1024 * 1024,
    proxyTimeoutMs: 5_000,
    trustProxy: false,
    admin: { email: OWNER_EMAIL, name: "Owner", password: OWNER_PASSWORD },
    ...overrides,
  }
}

export type TestGateway = {
  gateway: Gateway
  dataDir: string
  owner: User
  login: (email: string, password?: string, mode?: "cookie" | "bearer") => Promise<LoginResult>
  addUser: (email: string, role: Role, password?: string) => Promise<User>
  close: () => Promise<void>
}

export type LoginResult = {
  response: Response
  body: Record<string, any>
  cookie: string
  csrf: string
  token: string
}

export async function startGateway(
  options: { allowEmptyUsers?: boolean; bootstrapToken?: string; config?: Partial<GatewayConfig> } = {},
): Promise<TestGateway> {
  const dataDir = await mkdtemp(join(tmpdir(), "umba-gateway-"))
  const config = testConfig(dataDir, {
    ...(options.allowEmptyUsers ? { admin: undefined } : {}),
    ...(options.bootstrapToken ? { bootstrapToken: options.bootstrapToken } : {}),
    ...options.config,
  })
  const gateway = await createGateway({
    config,
    encryptionKey: TEST_KEY,
    log: () => {},
    allowEmptyUsers: options.allowEmptyUsers ?? false,
  })
  const owner = (await gateway.store.findUserByEmail(OWNER_EMAIL)) as User

  const login = async (email: string, password = USER_PASSWORD, mode: "cookie" | "bearer" = "cookie"): Promise<LoginResult> => {
    const response = await fetch(`${gateway.url}/api/gateway/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, mode }),
    })
    const body = (await response.json()) as Record<string, any>
    const cookie = response.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ")
    return { response, body, cookie, csrf: typeof body.csrfToken === "string" ? body.csrfToken : "", token: typeof body.token === "string" ? body.token : "" }
  }

  const addUser = async (email: string, role: Role, password = USER_PASSWORD): Promise<User> =>
    gateway.store.createUser({ email, name: email.split("@")[0], passwordHash: await hashPassword(password), role })

  return {
    gateway,
    dataDir,
    owner,
    login,
    addUser,
    close: async () => {
      await gateway.close()
      await rm(dataDir, { recursive: true, force: true })
    },
  }
}

export function authHeaders(auth: { cookie?: string; csrf?: string; bearer?: string }): Headers {
  const headers = new Headers()
  if (auth.cookie) headers.set("cookie", auth.cookie)
  if (auth.csrf) headers.set("x-umba-csrf", auth.csrf)
  if (auth.bearer) headers.set("authorization", `Bearer ${auth.bearer}`)
  return headers
}

export async function api(
  gateway: Gateway,
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; csrf?: string; bearer?: string; headers?: HeadersInit } = {},
): Promise<Response> {
  const headers = authHeaders({ cookie: options.cookie, csrf: options.csrf, bearer: options.bearer })
  for (const [name, value] of new Headers(options.headers)) headers.set(name, value)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set("content-type", "application/json")
    body = JSON.stringify(options.body)
  }
  return fetch(`${gateway.url}${path}`, { method: options.method ?? "GET", headers, body })
}

export async function bodyOf(response: Response): Promise<Record<string, any>> {
  return (await response.json()) as Record<string, any>
}

export type EngineCall = {
  method: string
  path: string
  host: string | null
  authorization: string | null
  cookie: string | null
  body: string
}

export type FakeEngine = {
  url: string
  calls: EngineCall[]
  close: () => void
}

export function startFakeEngine(): FakeEngine {
  const calls: EngineCall[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      const body = req.method === "GET" ? "" : await req.text()
      calls.push({
        method: req.method,
        path: url.pathname,
        host: req.headers.get("host"),
        authorization: req.headers.get("authorization"),
        cookie: req.headers.get("cookie"),
        body,
      })
      if (url.pathname === "/api/info") return Response.json({ version: "2.5.1-test", urls: ["http://127.0.0.1"] })
      if (url.pathname === "/api/session" && req.method === "GET") {
        return Response.json({ data: [{ id: "ses_1", title: "Isolated session" }] })
      }
      if (url.pathname === "/api/session" && req.method === "POST") {
        return Response.json({ data: { id: "ses_new", title: "New" } }, { status: 201 })
      }
      if (url.pathname === "/api/session/ses_1/message") {
        return Response.json({ data: [{ id: "msg_1", type: "user", parts: [{ type: "text", text: "hello" }] }] })
      }
      if (url.pathname === "/api/session/ses_500/message") {
        return Response.json({ error: { message: "stack trace secret" } }, { status: 500 })
      }
      if (url.pathname === "/api/session/ses_redirect/message") {
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })
      }
      if (url.pathname === "/api/session/ses_1/prompt") return Response.json({ data: { id: "inbox_1" } })
      if (url.pathname === "/api/event") {
        return new Response('data: {"type":"server.connected"}\n\ndata: {"type":"session.updated"}\n\n', {
          headers: { "content-type": "text/event-stream" },
        })
      }
      if (url.pathname === "/api/redirect") {
        return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })
      }
      if (url.pathname === "/api/boom") return Response.json({ error: { message: "stack trace secret" } }, { status: 500 })
      if (url.pathname === "/api/teapot") return Response.json({ error: { message: "short and stout" } }, { status: 418 })
      return Response.json({ error: { message: "not found" } }, { status: 404 })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, calls, close: () => server.stop(true) }
}
