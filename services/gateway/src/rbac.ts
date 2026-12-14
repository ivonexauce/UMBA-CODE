import type { Membership, Role, User, Workspace, WorkspaceAccess } from "./store"

const RANK: Record<Role, number> = { viewer: 1, member: 2, admin: 3, owner: 4 }

export function atLeast(role: Role, minimum: Role): boolean {
  return RANK[role] >= RANK[minimum]
}

export function canReadWorkspace(role: Role): boolean {
  return atLeast(role, "viewer")
}

export function canWriteWorkspace(role: Role): boolean {
  return atLeast(role, "member")
}

export function canAdminWorkspace(role: Role): boolean {
  return atLeast(role, "admin")
}

export function canManageUsers(actor: User): boolean {
  return atLeast(actor.role, "admin")
}

export function canViewAudit(actor: User): boolean {
  return atLeast(actor.role, "admin")
}

export function canCreateUser(actor: User, role: Role): boolean {
  if (actor.role === "owner") return true
  if (actor.role === "admin") return role === "member" || role === "viewer"
  return false
}

export function canModifyUser(actor: User, target: User, patch: { role?: Role; disabled?: boolean }): boolean {
  if (actor.id === target.id) {
    if (patch.disabled === true) return false
    if (patch.role !== undefined && patch.role !== actor.role) return actor.role === "owner"
    return true
  }
  if (target.role === "owner") return actor.role === "owner"
  if (actor.role === "owner") return true
  if (actor.role !== "admin") return false
  if (patch.role !== undefined && (patch.role === "owner" || patch.role === "admin")) return false
  return target.role === "member" || target.role === "viewer"
}

export function resolveWorkspaceAccess(
  user: User,
  workspace: Workspace,
  membership: Membership | undefined,
): WorkspaceAccess | undefined {
  if (user.role === "owner") return { workspace, role: "owner", membership: membership ?? null }
  if (!membership) return undefined
  return { workspace, role: membership.role, membership }
}

export function canGrantWorkspaceRole(actorRole: Role, role: Role): boolean {
  if (!canAdminWorkspace(actorRole)) return false
  return RANK[role] <= RANK[actorRole]
}
