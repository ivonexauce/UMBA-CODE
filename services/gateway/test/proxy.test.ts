import { describe, expect, test } from "bun:test"
import { isIP } from "node:net"
import { proxyEngine } from "../src/proxy"
import { api, bodyOf, OWNER_EMAIL, OWNER_PASSWORD, startFakeEngine, startGateway, type LoginResult, type TestGateway } from "./helpers"

async function createWorkspace(
  env: TestGateway,
  session: LoginResult,
  engineUrl: string,
  name = "Workspace",
  enginePassword = "engine-password-123",
): Promise<Record<string, any>> {
  const response = await api(env.gateway, "/api/gateway/workspaces", {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { name, engineUrl, enginePassword },
  })
  expect(response.status).toBe(201)
  return (await bodyOf(response)).workspace as Record<string, any>
}

async function addMember(
  env: TestGateway,
  session: LoginResult,
  workspaceId: string,
  email: string,
  role: string,
): Promise<Response> {
  return api(env.gateway, `/api/gateway/workspaces/${workspaceId}/members`, {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { email, role },
  })
}

describe("workspace isolation and roles", () => {
  test("keeps workspaces and sessions scoped to members", async () => {
    const engineA = startFakeEngine()
    const engineB = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      await env.addUser("alice@example.com", "member")
      await env.addUser("bob@example.com", "viewer")
      const alice = await env.login("alice@example.com")
      const bob = await env.login("bob@example.com")
      const workspaceA = await createWorkspace(env, owner, engineA.url, "Alpha")
      const workspaceB = await createWorkspace(env, owner, engineB.url, "Beta")
      expect((await addMember(env, owner, workspaceA.id, "alice@example.com", "member")).status).toBe(201)
      expect((await addMember(env, owner, workspaceB.id, "bob@example.com", "viewer")).status).toBe(201)

      const infoA = await api(env.gateway, `/api/gateway/workspaces/${workspaceA.id}/engine/info`, { cookie: alice.cookie })
      expect(infoA.status).toBe(200)
      expect((await bodyOf(infoA)).version).toBe("2.5.1-test")

      const crossWorkspace = await api(env.gateway, `/api/gateway/workspaces/${workspaceB.id}/engine/info`, {
        cookie: alice.cookie,
      })
      expect(crossWorkspace.status).toBe(404)
      expect((await bodyOf(crossWorkspace)).error.code).toBe("not_found")
      expect(engineB.calls).toHaveLength(0)

      const viewerWrite = await api(env.gateway, `/api/gateway/workspaces/${workspaceB.id}/engine/session/ses_1/prompt`, {
        method: "POST",
        cookie: bob.cookie,
        csrf: bob.csrf,
        body: { text: "hello" },
      })
      expect(viewerWrite.status).toBe(403)
      expect((await bodyOf(viewerWrite)).error.code).toBe("forbidden")

      const memberWrite = await api(env.gateway, `/api/gateway/workspaces/${workspaceA.id}/engine/session/ses_1/prompt`, {
        method: "POST",
        cookie: alice.cookie,
        csrf: alice.csrf,
        body: { text: "hello" },
      })
      expect(memberWrite.status).toBe(200)

      const aliceWorkspaces = await api(env.gateway, "/api/gateway/workspaces", { cookie: alice.cookie })
      expect((await bodyOf(aliceWorkspaces)).workspaces.map((workspace: any) => workspace.name)).toEqual(["Alpha"])
      const ownerWorkspaces = await api(env.gateway, "/api/gateway/workspaces", { cookie: owner.cookie })
      expect((await bodyOf(ownerWorkspaces)).workspaces).toHaveLength(2)

      const detail = await api(env.gateway, `/api/gateway/workspaces/${workspaceA.id}`, { cookie: alice.cookie })
      const detailBody = await bodyOf(detail)
      expect(detailBody.workspace.engineUrl).toBeUndefined()
      expect(detailBody.members).toBeUndefined()

      const ownerDetail = await api(env.gateway, `/api/gateway/workspaces/${workspaceA.id}`, { cookie: owner.cookie })
      expect((await bodyOf(ownerDetail)).workspace.engineUrl).toBe(engineA.url)

      const memberAddsMember = await addMember(env, alice, workspaceA.id, "bob@example.com", "viewer")
      expect(memberAddsMember.status).toBe(403)
      expect((await addMember(env, owner, workspaceA.id, "bob@example.com", "viewer")).status).toBe(201)

      const members = await api(env.gateway, `/api/gateway/workspaces/${workspaceA.id}/members`, { cookie: alice.cookie })
      expect(members.status).toBe(403)
      expect(engineA.calls.length).toBeGreaterThan(0)
    } finally {
      await env.close()
      engineA.close()
      engineB.close()
    }
  })

  test("rejects unsafe or malformed engine URLs", async () => {
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      for (const engineUrl of [
        "http://169.254.169.254",
        "http://[fe80::1]",
        "ftp://example.com",
        "https://user:pass@example.com",
        "http://example.com/path?x=1",
      ]) {
        const response = await api(env.gateway, "/api/gateway/workspaces", {
          method: "POST",
          cookie: owner.cookie,
          csrf: owner.csrf,
          body: { name: "Unsafe", engineUrl, enginePassword: "engine-password-123" },
        })
        expect(response.status).toBe(400)
      }
    } finally {
      await env.close()
    }
  })
})

describe("private-range and SSRF protection", () => {
  test("rejects workspace creation with private IPv4 engine URL when allowPrivateRanges is false", async () => {
    const env = await startGateway({ config: { allowPrivateRanges: false } })
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      for (const engineUrl of ["http://10.0.0.1", "http://172.16.0.1", "http://192.168.1.1"]) {
        const response = await api(env.gateway, "/api/gateway/workspaces", {
          method: "POST",
          cookie: owner.cookie,
          csrf: owner.csrf,
          body: { name: "Private", engineUrl, enginePassword: "engine-password-123" },
        })
        expect(response.status).toBe(400)
      }
    } finally {
      await env.close()
    }
  })

  test("allows workspace creation with private IPv4 engine URL by default", async () => {
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const response = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: owner.cookie,
        csrf: owner.csrf,
        body: { name: "Private", engineUrl: "http://10.0.0.1", enginePassword: "engine-password-123" },
      })
      expect(response.status).toBe(201)
    } finally {
      await env.close()
    }
  })

  test("rejects metadata host engine URLs", async () => {
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const response = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: owner.cookie,
        csrf: owner.csrf,
        body: {
          name: "Metadata",
          engineUrl: "http://169.254.169.254",
          enginePassword: "engine-password-123",
        },
      })
      expect(response.status).toBe(400)
    } finally {
      await env.close()
    }
  })
})

describe("hostname destination pinning", () => {
  test("connects to a hostname engine with a validated pinned address", async () => {
    const engine = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const workspace = await createWorkspace(env, owner, engine.url.replace("127.0.0.1", "localhost"))
      const info = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/info`, { cookie: owner.cookie })
      expect(info.status).toBe(200)
      expect((await bodyOf(info)).version).toBe("2.5.1-test")
      expect(engine.calls[0]?.host).toBe(`localhost:${new URL(engine.url).port}`)
    } finally {
      await env.close()
      engine.close()
    }
  })

  test("rewrites hostname targets to a validated IP and preserves Host and TLS server name", async () => {
    let captured: { url: string; init: RequestInit & { tls?: { serverName: string } } } | undefined
    const result = await proxyEngine({
      engineUrl: "https://localhost:4096",
      enginePassword: "engine-password-123",
      method: "GET",
      segments: ["info"],
      query: "",
      sse: false,
      timeoutMs: 5_000,
      allowLoopback: true,
      allowPrivateRanges: true,
      clientSignal: new AbortController().signal,
      requestId: "pin-test",
      fetchImpl: async (input, init) => {
        captured = { url: String(input), init: init as RequestInit & { tls?: { serverName: string } } }
        return Response.json({ ok: true })
      },
    })
    expect(result.upstreamStatus).toBe(200)
    if (!captured) throw new Error("The proxy did not call fetch.")
    const pinned = new URL(captured.url)
    expect(isIP(pinned.hostname.replace(/^\[|\]$/g, ""))).not.toBe(0)
    expect(new Headers(captured.init.headers).get("host")).toBe("localhost:4096")
    expect(captured.init.tls?.serverName).toBe("localhost")
  })

  test("validates IPv6 literal engines without bracketed DNS lookups", async () => {
    const result = await proxyEngine({
      engineUrl: "http://[::1]:4096",
      enginePassword: "engine-password-123",
      method: "GET",
      segments: ["info"],
      query: "",
      sse: false,
      timeoutMs: 5_000,
      allowLoopback: true,
      allowPrivateRanges: true,
      clientSignal: new AbortController().signal,
      requestId: "ipv6-test",
      fetchImpl: async () => Response.json({ ok: true }),
    })
    expect(result.upstreamStatus).toBe(200)
  })
})

describe("curated engine proxy", () => {
  test("forwards only allowed routes with gateway credentials and no client secrets", async () => {
    const engine = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD, "bearer")
      const workspace = await createWorkspace(env, await env.login(OWNER_EMAIL, OWNER_PASSWORD), engine.url)
      const info = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/info`, { bearer: owner.token })
      expect(info.status).toBe(200)
      expect(engine.calls[0]?.authorization).toBe(`Basic ${Buffer.from("opencode:engine-password-123").toString("base64")}`)
      expect(engine.calls[0]?.cookie).toBeNull()

      const before = engine.calls.length
      const denied = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/config`, { bearer: owner.token })
      expect(denied.status).toBe(404)
      expect((await bodyOf(denied)).error.code).toBe("endpoint_not_allowed")
      expect(engine.calls.length).toBe(before)

      const traversal = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session/..%2Fconfig`, {
        bearer: owner.token,
      })
      expect(traversal.status).toBe(404)

      const sessions = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session`, { bearer: owner.token })
      expect(sessions.status).toBe(200)
      expect((await bodyOf(sessions)).data[0].id).toBe("ses_1")

      const message = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session/ses_1/message`, {
        bearer: owner.token,
      })
      expect(message.status).toBe(200)
      expect((await bodyOf(message)).data[0].parts[0].text).toBe("hello")
    } finally {
      await env.close()
      engine.close()
    }
  })

  test("maps upstream failures without leaking internals", async () => {
    const engine = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const workspace = await createWorkspace(env, owner, engine.url)
      const failed = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session/ses_500/message`, {
        cookie: owner.cookie,
      })
      expect(failed.status).toBe(502)
      const failedBody = await bodyOf(failed)
      expect(failedBody.error.code).toBe("workspace_error")
      expect(JSON.stringify(failedBody)).not.toContain("stack trace secret")

      const redirect = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session/ses_redirect/message`, {
        cookie: owner.cookie,
      })
      expect(redirect.status).toBe(502)

      const rejected = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/session/missing/message`, {
        cookie: owner.cookie,
      })
      expect(rejected.status).toBe(404)
    } finally {
      await env.close()
      engine.close()
    }
  })

  test("returns workspace_offline when the engine is down", async () => {
    const engine = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const workspace = await createWorkspace(env, owner, engine.url)
      engine.close()
      const response = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/info`, { cookie: owner.cookie })
      expect(response.status).toBe(503)
      expect((await bodyOf(response)).error.code).toBe("workspace_offline")
    } finally {
      await env.close()
    }
  })

  test("streams engine events and audits the proxy without secrets", async () => {
    const engine = startFakeEngine()
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const workspace = await createWorkspace(env, owner, engine.url)
      const events = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/engine/event`, { cookie: owner.cookie })
      expect(events.status).toBe(200)
      expect(events.headers.get("content-type")).toContain("text/event-stream")
      expect(await events.text()).toContain("session.updated")

      const audit = await api(env.gateway, "/api/gateway/audit", { cookie: owner.cookie })
      expect(audit.status).toBe(200)
      const entries = (await bodyOf(audit)).events as any[]
      expect(entries.some((entry) => entry.action === "engine_proxy" && entry.detail?.status === 200)).toBe(true)
      expect(JSON.stringify(entries)).not.toContain("engine-password-123")
      expect(JSON.stringify(entries)).not.toContain("umba_gateway_session")

      const raw = await env.gateway.store.database.query<{ credentials: string }>("SELECT credentials FROM workspaces")
      expect(raw[0]?.credentials.startsWith("v1.")).toBe(true)
      expect(raw[0]?.credentials).not.toContain("engine-password-123")
    } finally {
      await env.close()
      engine.close()
    }
  })
})
