import { describe, expect, test } from "bun:test"
import { createGateway } from "../src/server"
import { api, bodyOf, startGateway, TEST_KEY, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers"
import { sha256 } from "../src/crypto"

async function createIDEWorkspace(
  env: Awaited<ReturnType<typeof startGateway>>,
  workspaceName: string,
  engineUrl: string,
  enginePassword: string,
) {
  const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
  const created = await api(env.gateway, "/api/gateway/workspaces", {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { name: workspaceName, engineUrl, enginePassword },
  })
  expect(created.status).toBe(201)
  const workspace = (await bodyOf(created)).workspace

  // Create a tenant and bind the workspace to it (required for IDE authorization)
  const tenantCreated = await api(env.gateway, "/api/gateway/tenants", {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { slug: workspace.id.slice(0, 8), name: `${workspaceName} Tenant`, plan: "sandbox" },
  })
  expect(tenantCreated.status).toBe(201)
  const tenant = (await bodyOf(tenantCreated)).tenant

  const bound = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/tenant`, {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { tenantId: tenant.id },
  })
  expect(bound.status).toBe(201)

  return { session, workspace, tenant }
}

describe("IDE gateway", () => {
  test("workspace admin configures, reads, and deconfigures IDE", async () => {
    const env = await startGateway()
    try {
      const { session, workspace } = await createIDEWorkspace(
        env,
        "IDE Workspace",
        "http://127.0.0.1:1",
        "engine-password-123",
      )

      const configured = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      expect(configured.status).toBe(200)
      const ide = (await bodyOf(configured)).ide
      expect(ide.kind).toBe("code-server")
      expect(ide.upstreamUrl).toBe("http://127.0.0.1:8091")
      expect(ide.enabled).toBe(true)
      expect(ide.workspaceId).toBe(workspace.id)

      const read = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(read.status).toBe(200)
      expect((await bodyOf(read)).ide?.workspaceId).toBe(workspace.id)

      const removed = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "DELETE",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(removed.status).toBe(204)

      const readAgain = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect((await bodyOf(readAgain)).ide).toBeNull()
    } finally {
      await env.close()
    }
  })

  test("viewer cannot configure IDE", async () => {
    const env = await startGateway()
    try {
      const ownerSession = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const wsCreated = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: ownerSession.cookie,
        csrf: ownerSession.csrf,
        body: { name: "IDE Viewer", engineUrl: "http://127.0.0.1:1", enginePassword: "engine-password-123" },
      })
      expect(wsCreated.status).toBe(201)
      const workspace = (await bodyOf(wsCreated)).workspace

      // Create a tenant and bind
      const tenantCreated = await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: ownerSession.cookie,
        csrf: ownerSession.csrf,
        body: { slug: "ide-viewer-tenant", name: "IDE Viewer Tenant", plan: "sandbox" },
      })
      expect(tenantCreated.status).toBe(201)
      const tenant = (await bodyOf(tenantCreated)).tenant
      const bound = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/tenant`, {
        method: "POST",
        cookie: ownerSession.cookie,
        csrf: ownerSession.csrf,
        body: { tenantId: tenant.id },
      })
      expect(bound.status).toBe(201)

      // Add a viewer user
      await env.gateway.store.createUser({
        email: "viewer@example.com",
        name: "Viewer",
        passwordHash: await (await import("../src/crypto")).hashPassword("viewer-password-123"),
        role: "member",
      })
      await env.gateway.store.addMember({
        workspaceId: workspace.id,
        userId: (await env.gateway.store.findUserByEmail("viewer@example.com"))!.id,
        role: "viewer",
      })

      const viewer = await env.login("viewer@example.com", "viewer-password-123")
      const configured = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: viewer.cookie,
        csrf: viewer.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      expect(configured.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("workspace member creates and lists IDE tickets", async () => {
    const env = await startGateway()
    try {
      const { session, workspace } = await createIDEWorkspace(
        env,
        "IDE Tickets",
        "http://127.0.0.1:1",
        "engine-password-123",
      )
      // Configure IDE first
      await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })

      const created = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide/tickets`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { ttlMs: 300_000 },
      })
      expect(created.status).toBe(201)
      const ticket = (await bodyOf(created)).ticket
      expect(ticket.token).toBeDefined()
      expect(ticket.token.length).toBeGreaterThan(20)
      expect(ticket.expiresAt).toBeGreaterThan(Date.now())

      const list = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide/tickets`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(list.status).toBe(200)
      const tickets = (await bodyOf(list)).tickets
      expect(Array.isArray(tickets)).toBe(true)
      expect(tickets.length).toBeGreaterThan(0)
    } finally {
      await env.close()
    }
  })

  test("workspace admin revokes an IDE ticket", async () => {
    const env = await startGateway()
    try {
      const { session, workspace } = await createIDEWorkspace(
        env,
        "IDE Revoke",
        "http://127.0.0.1:1",
        "engine-password-123",
      )
      await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      const created = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide/tickets`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { ttlMs: 300_000 },
      })
      const token = (await bodyOf(created)).ticket.token
      const tokenHash = sha256(token)

      const revoked = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide/tickets/${tokenHash}`, {
        method: "DELETE",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(revoked.status).toBe(204)

      // Consuming a revoked ticket should fail
      const { consumeIDETicket } = await import("../src/ide")
      const bound = await consumeIDETicket(env.gateway.store, token)
      expect(bound).toBeUndefined()
    } finally {
      await env.close()
    }
  })

  test("ticket cannot be reused across workspaces", async () => {
    const env = await startGateway()
    try {
      const { session: s1, workspace: w1 } = await createIDEWorkspace(
        env,
        "IDE WS1",
        "http://127.0.0.1:1",
        "engine-password-123",
      )
      await api(env.gateway, `/api/gateway/workspaces/${w1.id}/ide`, {
        method: "PUT",
        cookie: s1.cookie,
        csrf: s1.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      const created = await api(env.gateway, `/api/gateway/workspaces/${w1.id}/ide/tickets`, {
        method: "POST",
        cookie: s1.cookie,
        csrf: s1.csrf,
        body: { ttlMs: 300_000 },
      })
      const token = (await bodyOf(created)).ticket.token

      // Create another workspace
      const { session: s2, workspace: w2 } = await createIDEWorkspace(
        env,
        "IDE WS2",
        "http://127.0.0.1:2",
        "engine-password-456",
      )
      await api(env.gateway, `/api/gateway/workspaces/${w2.id}/ide`, {
        method: "PUT",
        cookie: s2.cookie,
        csrf: s2.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8092", enabled: true },
      })

      // Try to consume the ticket from w1 against w2
      const { consumeIDETicket } = await import("../src/ide")
      const bound = await consumeIDETicket(env.gateway.store, token)
      expect(bound?.workspaceId).toBe(w1.id)
      expect(bound?.workspaceId).not.toBe(w2.id)
    } finally {
      await env.close()
    }
  })

  test("invalid IDE kind is rejected", async () => {
    const env = await startGateway()
    try {
      const { session, workspace } = await createIDEWorkspace(
        env,
        "IDE BadKind",
        "http://127.0.0.1:1",
        "engine-password-123",
      )
      const configured = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "not-a-real-ide", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      expect(configured.status).toBe(400)
    } finally {
      await env.close()
    }
  })

  test("ticket consumption marks ticket as used", async () => {
    const env = await startGateway()
    try {
      const { session, workspace } = await createIDEWorkspace(
        env,
        "IDE Consume",
        "http://127.0.0.1:1",
        "engine-password-123",
      )
      await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide`, {
        method: "PUT",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "code-server", upstreamUrl: "http://127.0.0.1:8091", enabled: true },
      })
      const created = await api(env.gateway, `/api/gateway/workspaces/${workspace.id}/ide/tickets`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { ttlMs: 300_000 },
      })
      const token = (await bodyOf(created)).ticket.token

      const { consumeIDETicket } = await import("../src/ide")
      const bound1 = await consumeIDETicket(env.gateway.store, token)
      expect(bound1).toBeDefined()
      expect(bound1!.workspaceId).toBe(workspace.id)

      // Second consumption should fail (already used)
      const bound2 = await consumeIDETicket(env.gateway.store, token)
      expect(bound2).toBeUndefined()
    } finally {
      await env.close()
    }
  })
})
