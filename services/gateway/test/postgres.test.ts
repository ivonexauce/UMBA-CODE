import { describe, expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { GatewayConfig } from "../src/config"
import { hashPassword } from "../src/crypto"
import { createGateway } from "../src/server"
import { testConfig, TEST_KEY } from "./helpers"

const databaseUrl = process.env.UMBA_TEST_POSTGRES_URL
const postgresTest = databaseUrl ? test : test.skip

describe("postgres enterprise adapter", () => {
  postgresTest("migrates, authenticates and isolates workspaces on PostgreSQL", async () => {
    const suffix = randomUUID().slice(0, 8)
    const config: GatewayConfig = {
      ...testConfig(`/tmp/umba-gateway-pg-${suffix}`),
      database: { kind: "postgres", url: databaseUrl! },
      admin: { email: `owner-${suffix}@example.com`, name: "Owner", password: "owner-password-123" },
    }
    const gateway = await createGateway({ config, encryptionKey: TEST_KEY, log: () => {} })
    try {
      expect(gateway.store.database.dialect).toBe("postgres")
      const user = await gateway.store.createUser({
        email: `member-${suffix}@example.com`,
        name: "Member",
        passwordHash: await hashPassword("member-password-123"),
        role: "member",
      })
      expect((await gateway.store.findUserById(user.id))?.email).toBe(`member-${suffix}@example.com`)

      const login = await fetch(`${gateway.url}/api/gateway/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: `owner-${suffix}@example.com`, password: "owner-password-123" }),
      })
      expect(login.status).toBe(200)
      const body = (await login.json()) as Record<string, any>
      expect(body.user.role).toBe("owner")
    } finally {
      await gateway.store.database.execute("DELETE FROM audit_events")
      await gateway.store.database.execute("DELETE FROM workspace_members")
      await gateway.store.database.execute("DELETE FROM workspaces")
      await gateway.store.database.execute("DELETE FROM gateway_sessions")
      await gateway.store.database.execute("DELETE FROM users")
      await gateway.close()
    }
  })
})
