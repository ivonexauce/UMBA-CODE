import { describe, expect, test } from "bun:test"
import { createGateway } from "../src/server"
import { api, bodyOf, startGateway, TEST_KEY, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers"

async function createTenant(env: Awaited<ReturnType<typeof startGateway>>, slug: string, plan = "sandbox") {
  const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
  const created = await api(env.gateway, "/api/gateway/tenants", {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { slug, name: slug, plan },
  })
  expect(created.status).toBe(201)
  return (await bodyOf(created)).tenant
}

async function addTenantMember(env: Awaited<ReturnType<typeof startGateway>>, tenantId: string, email: string, role = "admin") {
  const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
  await env.gateway.store.createUser({
    email,
    name: email.split("@")[0],
    passwordHash: await (await import("../src/crypto")).hashPassword("member-password-123"),
    role: "member",
  })
  const created = await api(env.gateway, `/api/gateway/tenants/${tenantId}/members`, {
    method: "POST",
    cookie: session.cookie,
    csrf: session.csrf,
    body: { email, role },
  })
  expect(created.status).toBe(201)
  return { session, tenantId }
}

describe("model providers", () => {
  test("tenant admin creates, lists, reads, updates, and deletes a model provider", async () => {
    const env = await startGateway()
    try {
      const tenant = await createTenant(env, "acme-models")
      await addTenantMember(env, tenant.id, "dev@example.com", "admin")

      const dev = await env.login("dev@example.com", "member-password-123")
      const created = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers`, {
        method: "POST",
        cookie: dev.cookie,
        csrf: dev.csrf,
        body: {
          name: "OpenAI Compatible",
          kind: "openai-compatible",
          baseUrl: "https://api.openai.com/v1",
          apiKey: "sk-test-key",
          models: ["gpt-4o", "gpt-4o-mini"],
          defaultModel: "gpt-4o",
          enabled: true,
        },
      })
      expect(created.status).toBe(201)
      const provider = (await bodyOf(created)).provider
      expect(provider.name).toBe("OpenAI Compatible")
      expect(provider.kind).toBe("openai-compatible")
      expect(provider.baseUrl).toBe("https://api.openai.com/v1")
      expect(provider.hasApiKey).toBe(true)
      expect(provider.models).toEqual(["gpt-4o", "gpt-4o-mini"])
      expect(provider.defaultModel).toBe("gpt-4o")
      expect(provider.enabled).toBe(true)

      const list = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers`, {
        method: "GET",
        cookie: dev.cookie,
        csrf: dev.csrf,
      })
      expect(list.status).toBe(200)
      const providers = (await bodyOf(list)).providers
      expect(providers.length).toBe(1)

      const updated = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers/${provider.id}`, {
        method: "PATCH",
        cookie: dev.cookie,
        csrf: dev.csrf,
        body: { enabled: false },
      })
      expect(updated.status).toBe(200)
      expect((await bodyOf(updated)).provider.enabled).toBe(false)

      const deleted = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers/${provider.id}`, {
        method: "DELETE",
        cookie: dev.cookie,
        csrf: dev.csrf,
      })
      expect(deleted.status).toBe(204)

      const list2 = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers`, {
        method: "GET",
        cookie: dev.cookie,
        csrf: dev.csrf,
      })
      expect((await bodyOf(list2)).providers.length).toBe(0)
    } finally {
      await env.close()
    }
  })

  test("viewer cannot create a model provider", async () => {
    const env = await startGateway()
    try {
      const tenant = await createTenant(env, "acme-viewer")
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      await env.gateway.store.createUser({
        email: "viewer@example.com",
        name: "Viewer",
        passwordHash: await (await import("../src/crypto")).hashPassword("member-password-123"),
        role: "member",
      })
      await env.gateway.store.database.execute(
        "INSERT INTO tenant_members (tenant_id, user_id, role, created_at, updated_at) VALUES (?, ?, 'viewer', 1, 1)",
        [tenant.id, (await env.gateway.store.findUserByEmail("viewer@example.com"))!.id],
      )
      const viewer = await env.login("viewer@example.com", "member-password-123")
      const created = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers`, {
        method: "POST",
        cookie: viewer.cookie,
        csrf: viewer.csrf,
        body: {
          name: "Test",
          kind: "custom",
          models: ["model-1"],
        },
      })
      expect(created.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("baseUrl is required for openai-compatible kind", async () => {
    const env = await startGateway()
    try {
      const tenant = await createTenant(env, "acme-nourl")
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const created = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/models/providers`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: {
          name: "No URL",
          kind: "openai-compatible",
          models: ["model-1"],
        },
      })
      expect(created.status).toBe(400)
    } finally {
      await env.close()
    }
  })
})
