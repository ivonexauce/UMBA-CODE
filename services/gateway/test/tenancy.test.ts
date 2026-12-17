import { describe, expect, test } from "bun:test"
import { hashPassword } from "../src/crypto"
import { createGateway } from "../src/server"
import type { Role } from "../src/store"
import { api, bodyOf, startGateway, TEST_KEY, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers"

async function addMember(env: Awaited<ReturnType<typeof startGateway>>, email: string, role: Role = "member") {
  return env.gateway.store.createUser({
    email,
    name: email.split("@")[0],
    passwordHash: await hashPassword("member-password-123"),
    role,
  })
}

describe("tenant lifecycle", () => {
  test("owner creates a tenant, lists it, reads it, and updates its plan", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const created = await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { slug: "acme", name: "Acme Corp", plan: "team" },
      })
      expect(created.status).toBe(201)
      const tenant = (await bodyOf(created)).tenant
      expect(tenant.slug).toBe("acme")
      expect(tenant.name).toBe("Acme Corp")
      expect(tenant.plan).toBe("team")
      expect(tenant.status).toBe("active")
      expect(tenant.role).toBe("owner")

      const list = await api(env.gateway, "/api/gateway/tenants", {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(list.status).toBe(200)
      const bodies = (await bodyOf(list)).tenants
      expect(bodies.some((t: any) => t.id === tenant.id)).toBe(true)

      const updated = await api(env.gateway, `/api/gateway/tenants/${tenant.id}`, {
        method: "PATCH",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { plan: "enterprise", status: "suspended" },
      })
      expect(updated.status).toBe(200)
      const updatedTenant = (await bodyOf(updated)).tenant
      expect(updatedTenant.plan).toBe("enterprise")
      expect(updatedTenant.status).toBe("suspended")
    } finally {
      await env.close()
    }
  })

  test("non-admin cannot create a tenant", async () => {
    const env = await startGateway()
    try {
      await addMember(env, "member@example.com", "member")
      const session = await env.login("member@example.com", "member-password-123")
      const response = await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { slug: "acme", name: "Acme Corp", plan: "sandbox" },
      })
      expect(response.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("tenant member cannot update another tenant", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const created = await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { slug: "acme", name: "Acme Corp", plan: "sandbox" },
      })
      const tenant = (await bodyOf(created)).tenant
      await addMember(env, "member@example.com", "member")
      const memberSession = await env.login("member@example.com", "member-password-123")
      await env.gateway.store.database.execute(
        "INSERT INTO tenant_members (tenant_id, user_id, role, created_at, updated_at) VALUES (?, ?, 'member', 1, 1)",
        [tenant.id, (await env.gateway.store.findUserByEmail("member@example.com"))!.id],
      )
      const response = await api(env.gateway, `/api/gateway/tenants/${tenant.id}`, {
        method: "PATCH",
        cookie: memberSession.cookie,
        csrf: memberSession.csrf,
        body: { plan: "team" },
      })
      expect(response.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("tenant slug uniqueness is enforced", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { slug: "acme", name: "Acme Corp", plan: "sandbox" },
      })
      const duplicate = await api(env.gateway, "/api/gateway/tenants", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { slug: "acme", name: "Duplicate", plan: "sandbox" },
      })
      expect(duplicate.status).toBe(409)
    } finally {
      await env.close()
    }
  })
})
