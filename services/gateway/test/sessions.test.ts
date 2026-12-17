import { describe, expect, test } from "bun:test"
import { createGateway } from "../src/server"
import { api, bodyOf, startGateway, TEST_KEY, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers"

async function hashPassword(password: string): Promise<string> {
  const { hashPassword } = await import("../src/crypto")
  return hashPassword(password)
}

function extractToken(cookie: string): string {
  const match = cookie.match(/umba_gateway_session=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ""
}

describe("session listing and revocation", () => {
  test("lists own sessions and revokes one", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const sessions = await api(env.gateway, "/api/gateway/sessions", {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(sessions.status).toBe(200)
      const listed = (await bodyOf(sessions)).sessions
      expect(Array.isArray(listed)).toBe(true)
      expect(listed.length).toBeGreaterThan(0)

      const tokenHash = extractToken(session.cookie)
      const revoked = await api(env.gateway, `/api/gateway/sessions/${tokenHash}`, {
        method: "DELETE",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(revoked.status).toBe(204)
      expect((await api(env.gateway, "/api/gateway/me", { cookie: session.cookie })).status).toBe(401)
    } finally {
      await env.close()
    }
  })

  test("owner can revoke another user's session", async () => {
    const env = await startGateway()
    try {
      await env.gateway.store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await hashPassword("member-password-123"),
        role: "member",
      })
      const member = await env.login("member@example.com", "member-password-123")
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const memberToken = extractToken(member.cookie)
      const revoked = await api(env.gateway, `/api/gateway/sessions/${memberToken}`, {
        method: "DELETE",
        cookie: owner.cookie,
        csrf: owner.csrf,
      })
      expect(revoked.status).toBe(204)
      expect((await api(env.gateway, "/api/gateway/me", { cookie: member.cookie })).status).toBe(401)
    } finally {
      await env.close()
    }
  })

  test("non-admin cannot revoke another user's session", async () => {
    const env = await startGateway()
    try {
      await env.gateway.store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await hashPassword("member-password-123"),
        role: "member",
      })
      const member = await env.login("member@example.com", "member-password-123")
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const ownerUser = await env.gateway.store.findUserByEmail(OWNER_EMAIL)
      await env.gateway.store.updateUser(ownerUser!.id, { role: "member" })
      const memberToken = extractToken(member.cookie)
      const revoked = await api(env.gateway, `/api/gateway/sessions/${memberToken}`, {
        method: "DELETE",
        cookie: owner.cookie,
        csrf: owner.csrf,
      })
      expect(revoked.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("admin can revoke all sessions for a user", async () => {
    const env = await startGateway()
    try {
      await env.gateway.store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await hashPassword("member-password-123"),
        role: "member",
      })
      const memberUser = await env.gateway.store.findUserByEmail("member@example.com")
      const owner = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const revoked = await api(env.gateway, `/api/gateway/users/${memberUser!.id}/sessions`, {
        method: "DELETE",
        cookie: owner.cookie,
        csrf: owner.csrf,
      })
      expect(revoked.status).toBe(204)
    } finally {
      await env.close()
    }
  })
})
