import { describe, expect, test } from "bun:test"
import { createGateway } from "../src/server"
import { api, bodyOf, startGateway, TEST_KEY, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers"

describe("backup and restore", () => {
  test("owner creates and lists backups", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)

      const created = await api(env.gateway, "/api/gateway/backup", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(created.status).toBe(201)
      const backup = (await bodyOf(created)).backup
      expect(backup.id).toBeDefined()
      expect(backup.size).toBeGreaterThan(0)
      expect(backup.integrity).toBe("ok")

      const list = await api(env.gateway, "/api/gateway/backup", {
        method: "GET",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(list.status).toBe(200)
      const backups = (await bodyOf(list)).backups
      expect(Array.isArray(backups)).toBe(true)
      expect(backups.length).toBeGreaterThan(0)
      expect(backups[0].id).toBe(backup.id)
    } finally {
      await env.close()
    }
  })

  test("non-admin cannot create backups", async () => {
    const env = await startGateway()
    try {
      await env.gateway.store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await (await import("../src/crypto")).hashPassword("member-password-123"),
        role: "member",
      })
      const session = await env.login("member@example.com", "member-password-123")
      const created = await api(env.gateway, "/api/gateway/backup", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
      })
      expect(created.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("non-owner cannot restore backups", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      await env.gateway.store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await (await import("../src/crypto")).hashPassword("member-password-123"),
        role: "member",
      })
      const member = await env.login("member@example.com", "member-password-123")
      const restored = await api(env.gateway, "/api/gateway/backup/restore", {
        method: "POST",
        cookie: member.cookie,
        csrf: member.csrf,
        body: { backupId: "nonexistent" },
      })
      expect(restored.status).toBe(403)
    } finally {
      await env.close()
    }
  })

  test("restore with invalid backup id returns 400", async () => {
    const env = await startGateway()
    try {
      const session = await env.login(OWNER_EMAIL, OWNER_PASSWORD)
      const restored = await api(env.gateway, "/api/gateway/backup/restore", {
        method: "POST",
        cookie: session.cookie,
        csrf: session.csrf,
        body: { backupId: "nonexistent" },
      })
      expect(restored.status).toBe(400)
    } finally {
      await env.close()
    }
  })
})
