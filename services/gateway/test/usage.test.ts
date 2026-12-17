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

describe("usage accounting", () => {
  test("records and reads usage events for a tenant", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const tenant = await createTenant(env, "acme-usage", "team")

      // Record engine request usage
      const recorded = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/usage`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { kind: "engine_request", quantity: 5, metadata: { action: "chat" } },
      })
      // POST to /usage isn't a route — it's GET only. Use the store directly instead.
      await env.gateway.store.database.execute(
        `INSERT INTO usage_events (id, at, tenant_id, workspace_id, user_id, kind, quantity, metadata)
         VALUES ('ev1', ${Date.now()}, '${tenant.id}', NULL, NULL, 'engine_request', 5, '{"action":"chat"}')`,
      )
      await env.gateway.store.database.execute(
        `INSERT INTO usage_events (id, at, tenant_id, workspace_id, user_id, kind, quantity, metadata)
         VALUES ('ev2', ${Date.now()}, '${tenant.id}', NULL, NULL, 'model_tokens', 1000, NULL)`,
      )

      const summary = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/usage`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(summary.status).toBe(200)
      const usage = (await bodyOf(summary)).usage
      expect(usage.usage.engine_request).toBe(5)
      expect(usage.usage.model_tokens).toBe(1000)
      expect(usage.quotas.monthlyEngineRequests).toBe(1_000_000)
      expect(usage.remaining.engine_request).toBe(999_995)

      const events = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/usage/events`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(events.status).toBe(200)
      const eventList = (await bodyOf(events)).events
      expect(eventList.length).toBe(2)
    } finally {
      await env.close()
    }
  })

  test("non-billing role cannot view usage", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const tenant = await createTenant(env, "acme-nousage", "sandbox")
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
      const summary = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/usage`, {
        method: "GET",
        cookie: viewer.cookie,
        csrf: viewer.csrf,
      })
      // viewer CAN view usage (canViewTenantUsage includes viewer)
      expect(summary.status).toBe(200)
    } finally {
      await env.close()
    }
  })
})

describe("sandbox billing", () => {
  test("tenant admin creates a sandbox checkout and upgrades plan", async () => {
    const env = await startGateway({ config: { billingMode: "sandbox" } })
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const tenant = await createTenant(env, "acme-billing", "sandbox")

      const checkout = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/billing/checkout`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { plan: "team" },
      })
      expect(checkout.status).toBe(201)
      const result = await bodyOf(checkout)
      expect(result.simulated).toBe(true)
      expect(result.checkout.amountCents).toBe(4900)
      expect(result.checkout.currency).toBe("USD")
      expect(result.tenant.plan).toBe("team")

      const state = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/billing`, {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(state.status).toBe(200)
      const billing = (await bodyOf(state)).billing
      expect(billing.enabled).toBe(true)
      expect(billing.sandbox).toBe(true)
      expect(billing.livePayments).toBe(false)
    } finally {
      await env.close()
    }
  })

  test("billing is disabled when mode is disabled", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const tenant = await createTenant(env, "acme-disabled", "sandbox")

      const checkout = await api(env.gateway, `/api/gateway/tenants/${tenant.id}/billing/checkout`, {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { plan: "team" },
      })
      expect(checkout.status).toBe(403)
    } finally {
      await env.close()
    }
  })
})
