import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hashPassword, randomToken, sha256 } from "../src/crypto"
import { openDatabase } from "../src/db"
import { GatewayStore } from "../src/store"
import { testConfig, TEST_KEY } from "./helpers"

async function newStore(): Promise<{ store: GatewayStore; close: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "umba-gateway-store-"))
  const db = await openDatabase(testConfig(dir))
  return {
    store: new GatewayStore(db),
    close: async () => {
      await db.close()
      await rm(dir, { recursive: true, force: true })
    },
  }
}

describe("user and session store", () => {
  test("creates users, enforces unique emails and joins live sessions to the current role", async () => {
    const { store, close } = await newStore()
    try {
      const user = await store.createUser({
        email: "a@example.com",
        name: "A",
        passwordHash: await hashPassword("password-123456"),
        role: "member",
      })
      expect(user.role).toBe("member")
      await expect(
        store.createUser({ email: "a@example.com", name: "A2", passwordHash: "x", role: "viewer" }),
      ).rejects.toThrow("already exists")

      const token = randomToken()
      const csrf = randomToken()
      await store.createAuthSession({
        tokenHash: sha256(token),
        csrfHash: sha256(csrf),
        userId: user.id,
        expiresAt: Date.now() + 60_000,
        ip: "127.0.0.1",
        userAgent: "test",
      })
      const session = await store.findAuthSession(sha256(token))
      expect(session?.user.email).toBe("a@example.com")
      expect(session?.user.role).toBe("member")

      await store.updateUser(user.id, { role: "admin" })
      expect((await store.findAuthSession(sha256(token)))?.user.role).toBe("admin")

      await store.revokeAuthSession(sha256(token))
      expect(await store.findAuthSession(sha256(token))).toBeUndefined()
    } finally {
      await close()
    }
  })

  test("expires and revokes sessions", async () => {
    const { store, close } = await newStore()
    try {
      const user = await store.createUser({
        email: "b@example.com",
        name: "B",
        passwordHash: await hashPassword("password-123456"),
        role: "viewer",
      })
      const future = randomToken()
      const past = randomToken()
      await store.createAuthSession({
        tokenHash: sha256(future),
        csrfHash: sha256("csrf"),
        userId: user.id,
        expiresAt: Date.now() + 60_000,
        ip: "",
        userAgent: "",
      })
      await store.createAuthSession({
        tokenHash: sha256(past),
        csrfHash: sha256("csrf"),
        userId: user.id,
        expiresAt: Date.now() - 1,
        ip: "",
        userAgent: "",
      })
      expect(await store.findAuthSession(sha256(future))).toBeDefined()
      expect(await store.findAuthSession(sha256(past))).toBeUndefined()
      await store.revokeUserSessions(user.id)
      expect(await store.findAuthSession(sha256(future))).toBeUndefined()
    } finally {
      await close()
    }
  })
})

describe("workspace membership store", () => {
  test("scopes listings and upserts a member role", async () => {
    const { store, close } = await newStore()
    try {
      const owner = await store.createUser({
        email: "owner@example.com",
        name: "Owner",
        passwordHash: await hashPassword("password-123456"),
        role: "owner",
      })
      const member = await store.createUser({
        email: "member@example.com",
        name: "Member",
        passwordHash: await hashPassword("password-123456"),
        role: "member",
      })
      const workspace = await store.createWorkspace({
        name: "Workspace",
        engineUrl: "http://127.0.0.1:4096",
        credentials: "v1.encrypted",
        createdBy: owner.id,
      })
      await store.addMember({ workspaceId: workspace.id, userId: member.id, role: "viewer" })
      expect((await store.findMembership(workspace.id, member.id))?.role).toBe("viewer")
      expect(await store.listWorkspacesForUser(member.id)).toHaveLength(1)
      expect(await store.listWorkspacesForUser(owner.id)).toHaveLength(0)
      expect(await store.countWorkspaceAdmins(workspace.id)).toBe(0)
      await store.addMember({ workspaceId: workspace.id, userId: owner.id, role: "admin" })
      expect(await store.countWorkspaceAdmins(workspace.id)).toBe(1)
      expect((await store.listMembers(workspace.id)).map((entry) => entry.user.email).sort()).toEqual([
        "member@example.com",
        "owner@example.com",
      ])
      await store.removeMember(workspace.id, member.id)
      expect(await store.findMembership(workspace.id, member.id)).toBeUndefined()
    } finally {
      await close()
    }
  })

  test("stores audit details as JSON and filters by workspace", async () => {
    const { store, close } = await newStore()
    try {
      await store.appendAudit({ action: "login", outcome: "success", detail: { mode: "cookie" }, ip: "127.0.0.1" })
      await store.appendAudit({ action: "engine_proxy", outcome: "success", workspaceId: "ws_1", detail: { status: 200 } })
      const all = await store.listAudit()
      expect(all).toHaveLength(2)
      expect(all[0]?.detail).toEqual({ status: 200 })
      const scoped = await store.listAudit({ workspaceId: "ws_1" })
      expect(scoped).toHaveLength(1)
      expect(scoped[0]?.action).toBe("engine_proxy")
    } finally {
      await close()
    }
  })
})

describe("database adapters", () => {
  test("sqlite persists across reopen", async () => {
    const dir = await mkdtemp(join(tmpdir(), "umba-gateway-persist-"))
    try {
      const config = testConfig(dir)
      const first = await openDatabase(config)
      const store = new GatewayStore(first)
      const user = await store.createUser({
        email: "persist@example.com",
        name: "Persist",
        passwordHash: await hashPassword("password-123456"),
        role: "member",
      })
      await first.close()
      const second = await openDatabase(config)
      const reopened = await new GatewayStore(second).findUserByEmail("persist@example.com")
      expect(reopened?.id).toBe(user.id)
      await second.close()
      expect(TEST_KEY.length).toBe(32)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
