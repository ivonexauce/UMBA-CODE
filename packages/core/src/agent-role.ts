export * as AgentRole from "./agent-role.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { State } from "./state.js"

/**
 * UMBA engineering roles. Each role maps to a bounded set of tool capabilities
 * that agents with that role may use. Agents cannot escalate beyond their
 * declared capabilities.
 */
export const Role = Schema.Literals([
  "architect",
  "engineer",
  "reviewer",
  "operator",
  "security",
  "docs",
])
export type Role = typeof Role.Type

/**
 * Declared capabilities. A plugin or tool must declare the capabilities it
 * requires before it can be granted to an agent. Agents cannot use undeclared
 * capabilities.
 */
export const Capability = Schema.Literals([
  "network",
  "filesystem",
  "subprocess",
  "deploy",
  "admin",
])
export type Capability = typeof Capability.Type

/**
 * Role-to-tool binding. Each role declares the capabilities it is authorized
 * to use. The mapping is immutable after registration to prevent privilege
 * escalation.
 */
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
 * Default role-to-tool bindings. Each role is bounded to the capabilities it
 * legitimately needs. No role includes "deploy" or "admin" by default — those
 * require explicit owner authorization.
 */
export const DEFAULT_ROLE_BINDINGS: readonly RoleBinding[] = [
  {
    role: "architect",
    capabilities: ["network", "filesystem"],
    description: "Plans and decomposes engineering work. Reads files and fetches references; cannot write, deploy, or administer.",
  },
  {
    role: "engineer",
    capabilities: ["filesystem", "subprocess"],
    description: "Implements agreed work and runs the local test loop. Can write files and run commands; cannot deploy or administer.",
  },
  {
    role: "reviewer",
    capabilities: ["filesystem", "network"],
    description: "Reviews diffs for correctness, tests, security and licence risk. Can read files and fetch references; cannot write, deploy, or administer.",
  },
  {
    role: "operator",
    capabilities: ["network"],
    description: "Prepares deployment requests and reads runtime state. Can read runtime state; cannot deploy, write, or administer.",
  },
  {
    role: "security",
    capabilities: ["filesystem", "network"],
    description: "Audits code and configuration for security risk. Can read files and fetch references; cannot write, deploy, or administer.",
  },
  {
    role: "docs",
    capabilities: ["filesystem", "network"],
    description: "Writes and reviews documentation. Can read and write documentation files; cannot deploy or administer.",
  },
] as const

/** Agent role registry state. */
type RoleState = {
  readonly bindings: Map<Role, RoleBinding>
}

export interface Interface {
  readonly getBinding: (role: Role) => Effect.Effect<RoleBinding | undefined>
  readonly canUse: (role: Role, capability: Capability) => Effect.Effect<boolean>
  readonly canUseAll: (role: Role, capabilities: readonly Capability[]) => Effect.Effect<boolean>
  readonly assertCanUse: (role: Role, capability: Capability) => Effect.Effect<void, Error>
  readonly assertCanUseAll: (role: Role, capabilities: readonly Capability[]) => Effect.Effect<void, Error>
}

/** Agent role service. Provides role-to-tool binding lookup and capability enforcement. */
export class Service extends Context.Service<Service, Interface>()("@opencode/AgentRole") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bindings = new Map<Role, RoleBinding>()
    for (const binding of DEFAULT_ROLE_BINDINGS) {
      bindings.set(binding.role, binding)
    }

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

    /** Look up the binding for a role. Returns undefined if the role is unknown. */
    const getBinding = (role: Role): Effect.Effect<RoleBinding | undefined> =>
      Effect.succeed(state.get().bindings.get(role))

    /** Check whether a role is authorized to use a capability. */
    const canUse = (role: Role, capability: Capability): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        const binding = state.get().bindings.get(role)
        if (!binding) return false
        return binding.capabilities.includes(capability)
      })

    /** Check whether a role is authorized to use all of a set of capabilities. */
    const canUseAll = (
      role: Role,
      capabilities: readonly Capability[],
    ): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        for (const capability of capabilities) {
          const allowed = yield* canUse(role, capability)
          if (!allowed) return false
        }
        return true
      })

    /** Assert that a role is authorized to use a capability. Throws if not. */
    const assertCanUse = (role: Role, capability: Capability): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const allowed = yield* canUse(role, capability)
        if (!allowed) {
          return yield* Effect.fail(
            new Error(`Role "${role}" is not authorized to use capability "${capability}"`),
          )
        }
      })

    /** Assert that a role is authorized to use all of a set of capabilities. */
    const assertCanUseAll = (
      role: Role,
      capabilities: readonly Capability[],
    ): Effect.Effect<void, Error> =>
      Effect.gen(function* () {
        const allowed = yield* canUseAll(role, capabilities)
        if (!allowed) {
          return yield* Effect.fail(
            new Error(`Role "${role}" is not authorized to use capabilities: ${capabilities.join(", ")}`),
          )
        }
      })

    return Service.of({
      getBinding,
      canUse,
      canUseAll,
      assertCanUse,
      assertCanUseAll,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [],
})
