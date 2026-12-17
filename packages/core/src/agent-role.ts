export * as AgentRole from "./agent-role.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { State } from "./state.js"

/**
 * UMBA engineering roles. Every workforce agent declares exactly one role; the
 * role binding is the sole source of its capabilities. Roles cannot escalate
 * themselves: only the immutable bindings below (replaced at boot, never by an
 * agent) decide what a role may do.
 */
export const Role = Schema.Literals(["architect", "engineer", "reviewer", "operator", "security", "docs"])
export type Role = typeof Role.Type

/**
 * The six runtime-enforced capabilities. Read and write are deliberately
 * separate so a read-only reviewer cannot acquire write access by accident.
 * `deployment:request` authorizes preparation of a deployment request, never
 * execution of a deployment.
 */
export const Capability = Schema.Literals([
  "filesystem:read",
  "filesystem:write",
  "terminal:execute",
  "network:access",
  "project:manage",
  "deployment:request",
])
export type Capability = typeof Capability.Type

/** Immutable role-to-capability binding. */
export const RoleBinding = Schema.Struct({
  role: Role,
  capabilities: Schema.Array(Capability),
  description: Schema.String,
})
export type RoleBinding = typeof RoleBinding.Type

/** Delegation state machine states. */
export const DelegationState = Schema.Literals([
  "planned",
  "implemented",
  "reviewed",
  "approved",
  "rejected",
  "revision_required",
  "deployed",
  "failed",
  "cancelled",
])
export type DelegationState = typeof DelegationState.Type

/** Delegation audit event. */
export const DelegationEvent = Schema.Struct({
  id: Schema.String,
  delegatorId: Schema.String,
  delegateeId: Schema.String,
  taskId: Schema.String,
  fromState: Schema.Union([DelegationState, Schema.Null]),
  toState: DelegationState,
  reason: Schema.Union([Schema.String, Schema.Null]),
  timestamp: Schema.Number,
})
export type DelegationEvent = typeof DelegationEvent.Type

/** Review decision. */
export const ReviewDecision = Schema.Literals(["pending", "approved", "rejected", "revision_required"])
export type ReviewDecision = typeof ReviewDecision.Type

/** Review audit event. */
export const ReviewEvent = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  reviewerId: Schema.String,
  decision: ReviewDecision,
  reason: Schema.Union([Schema.String, Schema.Null]),
  evidence: Schema.Union([Schema.Array(Schema.String), Schema.Null]),
  timestamp: Schema.Number,
})
export type ReviewEvent = typeof ReviewEvent.Type

/**
 * Default bindings. No role includes `deployment:request` except the operator,
 * and even that only prepares a request. Reviewer, architect and security are
 * read-only by construction: none of them has `filesystem:write` or
 * `terminal:execute`.
 */
export const DEFAULT_ROLE_BINDINGS: readonly RoleBinding[] = [
  {
    role: "architect",
    capabilities: ["filesystem:read", "network:access"],
    description: "Plans and decomposes work. Reads code and fetches references; cannot write or execute.",
  },
  {
    role: "engineer",
    capabilities: ["filesystem:read", "filesystem:write", "terminal:execute"],
    description: "Implements work and runs the local test loop; cannot deploy or administer.",
  },
  {
    role: "reviewer",
    capabilities: ["filesystem:read", "network:access"],
    description: "Independently reviews implementation, tests and evidence; cannot write or execute.",
  },
  {
    role: "operator",
    capabilities: ["filesystem:read", "network:access", "project:manage", "deployment:request"],
    description: "Prepares deployment requests and reads runtime state; cannot write files or execute commands.",
  },
  {
    role: "security",
    capabilities: ["filesystem:read", "network:access"],
    description: "Independently audits security evidence; cannot write or execute.",
  },
  {
    role: "docs",
    capabilities: ["filesystem:read", "filesystem:write"],
    description: "Writes and reviews documentation; cannot execute commands or request deployment.",
  },
] as const

/**
 * Every registered tool maps to exactly one capability. A tool absent from this
 * map is denied when a role is enforced (deny by default). Keys are effective
 * tool names (`namespace_name`, with dots normalized to underscores), which is
 * the same identity the registry uses.
 */
export const TOOL_CAPABILITIES: Readonly<Record<string, Capability>> = {
  read: "filesystem:read",
  glob: "filesystem:read",
  grep: "filesystem:read",
  cd: "filesystem:read",
  classify: "filesystem:read",
  opencode_artifact_read: "filesystem:read",
  opencode_list_mcp_resources: "filesystem:read",
  opencode_read_mcp_resource: "filesystem:read",
  opencode_list_mcp_events: "filesystem:read",
  opencode_session_read: "filesystem:read",
  opencode_session_search: "filesystem:read",
  opencode_session_models: "filesystem:read",
  machine_list: "filesystem:read",

  write: "filesystem:write",
  edit: "filesystem:write",
  patch: "filesystem:write",
  opencode_artifact_create: "filesystem:write",
  opencode_artifact_update: "filesystem:write",
  opencode_artifact_delete: "filesystem:write",

  shell: "terminal:execute",
  execute: "terminal:execute",

  webfetch: "network:access",
  websearch: "network:access",
  generate_image: "network:access",
  generate_video: "network:access",

  subagent: "project:manage",
  automation_create: "project:manage",
  automation_update: "project:manage",
  automation_list: "project:manage",
  automation_pause: "project:manage",
  automation_resume: "project:manage",
  automation_delete: "project:manage",
  opencode_session_create: "project:manage",
  opencode_session_prompt: "project:manage",
  opencode_session_rename: "project:manage",
  opencode_session_move: "project:manage",
  opencode_session_interrupt: "project:manage",
  opencode_session_worktree_create: "project:manage",
  opencode_session_worktree_list: "project:manage",
  opencode_session_worktree_remove: "project:manage",
  machine_copy: "project:manage",
  machine_move: "project:manage",
  machine_forward: "project:manage",
  machine_unforward: "project:manage",
  todowrite: "project:manage",
  question: "project:manage",
  skill: "project:manage",
  cancel: "project:manage",
  wait: "project:manage",
  request_secret: "project:manage",
} as const

/** Resolve the capability a tool requires. Unknown tools return undefined and are denied. */
export const capabilityForTool = (name: string): Capability | undefined => TOOL_CAPABILITIES[name]

/** Reason an authorization check failed. */
export const AuthorizationReason = Schema.Literals([
  "capability_not_granted",
  "tool_not_mapped",
])
export type AuthorizationReason = typeof AuthorizationReason.Type

/** Structured, machine-readable failure returned at the tool execution boundary. */
export class UnauthorizedCapabilityError extends Schema.TaggedError<UnauthorizedCapabilityError>()(
  "AgentRole.UnauthorizedCapabilityError",
  {
    agent: Schema.String,
    role: Role,
    tool: Schema.String,
    capability: Schema.Union([Capability, Schema.Null]),
    reason: AuthorizationReason,
  },
) {}

type RoleState = {
  readonly bindings: Map<Role, RoleBinding>
}

export interface Interface {
  readonly getBinding: (role: Role) => Effect.Effect<RoleBinding | undefined>
  readonly canUse: (role: Role, capability: Capability) => Effect.Effect<boolean>
  readonly canUseAll: (role: Role, capabilities: readonly Capability[]) => Effect.Effect<boolean>
  readonly assertCanUse: (role: Role, capability: Capability) => Effect.Effect<void, UnauthorizedCapabilityError>
  readonly assertCanUseAll: (
    role: Role,
    capabilities: readonly Capability[],
  ) => Effect.Effect<void, UnauthorizedCapabilityError>
  /** Deny-by-default tool check used by the real execution boundary. */
  readonly assertCanUseTool: (input: {
    readonly agent: string
    readonly role: Role
    readonly tool: string
  }) => Effect.Effect<Capability, UnauthorizedCapabilityError>
}

/** Agent role service. Provides role-to-tool binding lookup and capability enforcement. */
export class Service extends Context.Service<Service, Interface>()("@opencode/AgentRole") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bindings = new Map<Role, RoleBinding>()
    for (const binding of DEFAULT_ROLE_BINDINGS) bindings.set(binding.role, binding)

    const state = State.create<RoleState, {
      readonly bind: (binding: RoleBinding) => void
      readonly unbind: (role: Role) => void
    }>({
      name: "agent-role",
      initial: () => ({ bindings }),
      editor: (editor) => ({
        bind: (binding) => {
          editor.bindings.set(binding.role, binding)
        },
        unbind: (role) => {
          editor.bindings.delete(role)
        },
      }),
    })

    const getBinding = (role: Role): Effect.Effect<RoleBinding | undefined> =>
      Effect.succeed(state.get().bindings.get(role))

    const authorized = (role: Role, capability: Capability) =>
      (state.get().bindings.get(role)?.capabilities ?? []).includes(capability)

    const canUse = (role: Role, capability: Capability): Effect.Effect<boolean> =>
      Effect.succeed(authorized(role, capability))

    const canUseAll = (role: Role, capabilities: readonly Capability[]): Effect.Effect<boolean> =>
      Effect.succeed(capabilities.every((capability) => authorized(role, capability)))

    const assertCanUse = (role: Role, capability: Capability): Effect.Effect<void, UnauthorizedCapabilityError> =>
      authorized(role, capability)
        ? Effect.void
        : Effect.fail(
            new UnauthorizedCapabilityError({
              agent: role,
              role,
              tool: "*",
              capability,
              reason: "capability_not_granted",
            }),
          )

    const assertCanUseAll = (
      role: Role,
      capabilities: readonly Capability[],
    ): Effect.Effect<void, UnauthorizedCapabilityError> =>
      capabilities.every((capability) => authorized(role, capability))
        ? Effect.void
        : Effect.fail(
            new UnauthorizedCapabilityError({
              agent: role,
              role,
              tool: "*",
              capability: capabilities.find((item) => !authorized(role, item)) ?? null,
              reason: "capability_not_granted",
            }),
          )

    const assertCanUseTool = (input: {
      readonly agent: string
      readonly role: Role
      readonly tool: string
    }): Effect.Effect<Capability, UnauthorizedCapabilityError> => {
      const capability = capabilityForTool(input.tool)
      if (capability === undefined)
        return Effect.fail(
          new UnauthorizedCapabilityError({
            agent: input.agent,
            role: input.role,
            tool: input.tool,
            capability: null,
            reason: "tool_not_mapped",
          }),
        )
      return authorized(input.role, capability)
        ? Effect.succeed(capability)
        : Effect.fail(
            new UnauthorizedCapabilityError({
              agent: input.agent,
              role: input.role,
              tool: input.tool,
              capability,
              reason: "capability_not_granted",
            }),
          )
    }

    return Service.of({ getBinding, canUse, canUseAll, assertCanUse, assertCanUseAll, assertCanUseTool })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [],
})
