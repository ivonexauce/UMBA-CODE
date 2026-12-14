import { describe, expect, test } from "bun:test"
import { api, bodyOf, OWNER_EMAIL, OWNER_PASSWORD, startGateway, USER_PASSWORD } from "./helpers"

describe("gateway health and login", () => {
  test("serves an unauthenticated health check without leaking accounts", async () => {
    const env = await startGateway()
    try {
      const response = await fetch(`${env.gateway.url}/healthz`)
      expect(response.status).toBe(200)
      const body = await bodyOf(response)
      expect(body.status).toBe("ok")
      expect(body.database).toBe("sqlite")
      expect(body.users).toBeUndefined()
      expect(response.headers.get("x-content-type-options")).toBe("nosniff")
      expect(response.headers.get("content-security-policy")).toContain("default-src 'none'")
    } finally {
      await env.close()
    }
  })

  test("logs in with a cookie, exposes /me and rejects a wrong password", async () => {
    const env = await startGateway()
    try {
      const wrong = await env.login(OWNER_EMAIL, "wrong-password-123")
      expect(wrong.response.status).toBe(401)
      expect(wrong.body.error.code).toBe("unauthorized")

      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      expect(session.response.status).toBe(200)
      expect(session.body.user.email).toBe(OWNER_EMAIL)
      expect(session.csrf.length).toBeGreaterThan(20)
      const cookies = session.response.headers.getSetCookie()
      expect(cookies.some((cookie) => cookie.startsWith("umba_gateway_session=") && cookie.includes("HttpOnly"))).toBe(true)
      expect(cookies.some((cookie) => cookie.startsWith("umba_gateway_csrf=") && !cookie.includes("HttpOnly"))).toBe(true)

      const me = await api(env.gateway, "/api/gateway/me", { cookie: session.cookie })
      expect(me.status).toBe(200)
      const meBody = await bodyOf(me)
      expect(meBody.user.email).toBe(OWNER_EMAIL)
      expect(meBody.csrfToken).toBe(session.csrf)
      expect(meBody.workspaces).toEqual([])
    } finally {
      await env.close()
    }
  })

  test("supports bearer sessions for native clients and revokes on logout", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD, "bearer")
      expect(session.response.status).toBe(200)
      expect(session.token.length).toBeGreaterThan(40)
      expect(session.response.headers.getSetCookie()).toEqual([])

      const me = await api(env.gateway, "/api/gateway/me", { bearer: session.token })
      expect(me.status).toBe(200)

      const logout = await api(env.gateway, "/api/gateway/auth/logout", { method: "POST", bearer: session.token })
      expect(logout.status).toBe(204)
      expect((await api(env.gateway, "/api/gateway/me", { bearer: session.token })).status).toBe(401)
    } finally {
      await env.close()
    }
  })

  test("requires CSRF for cookie mutations and rejects a foreign origin", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const missing = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: session.cookie,
        body: { name: "W", engineUrl: "http://127.0.0.1:1", enginePassword: "engine-password" },
      })
      expect(missing.status).toBe(403)
      expect((await bodyOf(missing)).error.code).toBe("csrf_rejected")

      const crossOrigin = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        headers: { origin: "https://evil.example" },
        body: { name: "W", engineUrl: "http://127.0.0.1:1", enginePassword: "engine-password" },
      })
      expect(crossOrigin.status).toBe(403)
      expect((await bodyOf(crossOrigin)).error.code).toBe("origin_rejected")

      const ok = await api(env.gateway, "/api/gateway/workspaces", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { name: "W", engineUrl: "http://127.0.0.1:1", enginePassword: "engine-password" },
      })
      expect(ok.status).toBe(201)
    } finally {
      await env.close()
    }
  })

  test("clears cookies on logout and refuses the old session", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const logout = await api(env.gateway, "/api/gateway/auth/logout", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(logout.status).toBe(204)
      expect(logout.headers.getSetCookie().every((cookie) => cookie.includes("Max-Age=0"))).toBe(true)
      expect((await api(env.gateway, "/api/gateway/me", { cookie: session.cookie })).status).toBe(401)
    } finally {
      await env.close()
    }
  })

  test("rate limits repeated failed sign-ins", async () => {
    const env = await startGateway()
    try {
      await env.addUser("rate@example.com", "member", USER_PASSWORD)
      let lastStatus = 0
      for (let attempt = 0; attempt < 11; attempt++) {
        const response = await fetch(`${env.gateway.url}/api/gateway/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "rate@example.com", password: "definitely-wrong" }),
        })
        lastStatus = response.status
      }
      expect(lastStatus).toBe(429)
    } finally {
      await env.close()
    }
  })
})

describe("bootstrap", () => {
  test("provisions the configured default workspace once", async () => {
    const env = await startGateway({
      config: {
        defaultWorkspace: {
          name: "Local workspace",
          engineUrl: "http://127.0.0.1:4096",
          enginePassword: "engine-password-123",
        },
      },
    })
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const workspaces = await api(env.gateway, "/api/gateway/workspaces", { cookie: session.cookie })
      const body = await bodyOf(workspaces)
      expect(body.workspaces).toHaveLength(1)
      expect(body.workspaces[0].name).toBe("Local workspace")
      expect(body.workspaces[0].role).toBe("owner")
    } finally {
      await env.close()
    }
  })

  test("creates the first owner with the bootstrap token exactly once", async () => {
    const token = "bootstrap-token-that-is-long-enough"
    const env = await startGateway({ allowEmptyUsers: true, bootstrapToken: token })
    try {
      const denied = await api(env.gateway, "/api/gateway/auth/bootstrap", {
        method: "POST",
        body: { token: "wrong-token-but-long-enough", email: "first@example.com", name: "First", password: "first-password-123" },
      })
      expect(denied.status).toBe(403)

      const created = await api(env.gateway, "/api/gateway/auth/bootstrap", {
        method: "POST",
        body: { token, email: "first@example.com", name: "First", password: "first-password-123" },
      })
      expect(created.status).toBe(201)
      expect((await bodyOf(created)).user.role).toBe("owner")

      const second = await api(env.gateway, "/api/gateway/auth/bootstrap", {
        method: "POST",
        body: { token, email: "second@example.com", name: "Second", password: "second-password-123" },
      })
      expect(second.status).toBe(409)

      const session = await env.login("first@example.com", "first-password-123")
      expect(session.response.status).toBe(200)
    } finally {
      await env.close()
    }
  })
})

describe("user administration", () => {
  test("enforces owner and admin boundaries", async () => {
    const env = await startGateway()
    try {
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const adminUser = await env.addUser("admin@example.com", "admin")
      const memberUser = await env.addUser("member@example.com", "member")
      const admin = await env.login("admin@example.com")
      expect(admin.response.status).toBe(200)

      const membersList = await api(env.gateway, "/api/gateway/users", { cookie: admin.cookie })
      expect(membersList.status).toBe(200)
      expect((await bodyOf(membersList)).users).toHaveLength(3)

      const adminCreatesMember = await api(env.gateway, "/api/gateway/users", {
        method: "POST",
        cookie: admin.cookie,
        csrf: admin.csrf,
        body: { email: "new@example.com", name: "New", password: "new-password-123", role: "member" },
      })
      expect(adminCreatesMember.status).toBe(201)

      const adminCreatesOwner = await api(env.gateway, "/api/gateway/users", {
        method: "POST",
        cookie: admin.cookie,
        csrf: admin.csrf,
        body: { email: "owner2@example.com", name: "Owner 2", password: "owner2-password-123", role: "owner" },
      })
      expect(adminCreatesOwner.status).toBe(403)

      const ownerCreatesAdmin = await api(env.gateway, "/api/gateway/users", {
        method: "POST",
        cookie: owner.cookie,
        csrf: owner.csrf,
        body: { email: "admin2@example.com", name: "Admin 2", password: "admin2-password-123", role: "admin" },
      })
      expect(ownerCreatesAdmin.status).toBe(201)

      const adminDemotesOwner = await api(env.gateway, `/api/gateway/users/${env.owner.id}`, {
        method: "PATCH",
        cookie: admin.cookie,
        csrf: admin.csrf,
        body: { role: "member" },
      })
      expect(adminDemotesOwner.status).toBe(403)

      const lastOwner = await api(env.gateway, `/api/gateway/users/${env.owner.id}`, {
        method: "PATCH",
        cookie: owner.cookie,
        csrf: owner.csrf,
        body: { role: "admin" },
      })
      expect(lastOwner.status).toBe(409)

      const memberList = await api(env.gateway, "/api/gateway/users", { cookie: (await env.login("member@example.com")).cookie })
      expect(memberList.status).toBe(403)

      const disable = await api(env.gateway, `/api/gateway/users/${memberUser.id}`, {
        method: "PATCH",
        cookie: admin.cookie,
        csrf: admin.csrf,
        body: { disabled: true },
      })
      expect(disable.status).toBe(200)
      const memberSession = await env.login("member@example.com")
      expect(memberSession.response.status).toBe(401)

      expect(adminUser.id).toBeTruthy()
    } finally {
      await env.close()
    }
  })
})
