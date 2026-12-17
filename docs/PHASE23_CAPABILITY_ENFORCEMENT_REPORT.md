# Phase 23 — Capability Enforcement Report

**Date:** 17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)  
**Branch:** `umba-rebrand`  
**Baseline commit:** `9fd0a94c944a18e55bee3da8713185a622fe232c` (Phase 22 final; clean tree)  
**Production-readiness verdict:** **NO-GO** (unchanged from Phase 22)  
**Classification:** Internal engineering assessment; implementation evidence only, not production authorization.

---

## 1. Objective and acceptance criteria

Stage 1 of Phase 23 transforms the existing coarse role/capability foundation into a working, secure, auditable capability layer enforced at the real tool execution boundary:

1. Six granular capabilities replace the four coarse ones:
   `filesystem:read`, `filesystem:write`, `terminal:execute`, `network:access`,
   `project:manage`, `deployment:request`. Read and write are separate so a
   read-only reviewer cannot acquire write access.
2. Every role binding is bounded; no role holds `deployment:request` except
   operator, and even operator only prepares a request — never executes a
   deployment.
3. Every registered tool maps to exactly one capability; tools absent from the
   map are denied by default when a role is enforced.
4. Enforcement happens server-side at `Tool.executeTool`, covering direct,
   Code Mode, nested (`tool.call`), and durable calls through the same guard.
5. Agents without a declared role (legacy agents) are not enforced, preserving
   existing behaviour.
6. Denials and grants of privileged actions are recorded in a durable DB-backed
   audit trail (`audit` table, migration `add_audit_table`).
7. Structured authorization errors (`UnauthorizedCapabilityError`) distinguish
   `tool_not_mapped` from `capability_not_granted`.
8. No self-escalation: role bindings are immutable at boot and replaced only by
   configuration, never by an agent.

Acceptance:
- Checks at the runtime boundary (`assertCanUseTool` in `Tool.executeTool`).
- Separate read/write; no role unintentionally grants write to reviewer/
  architect/security.
- Deny-by-default for unmapped tools.
- Durable audit of permitted and denied privileged actions.

---

## 2. Changes

### 2.1 `packages/core/src/agent-role.ts`
- `Capability` is now the six granular capabilities (replaces `network`,
  `filesystem`, `subprocess`, `deploy`, `admin`).
- `DEFAULT_ROLE_BINDINGS` re-derived: architect/reviewer/security are read-only
  (`filesystem:read` + `network:access`); engineer gets read+write+execute;
  operator gets read+network+project+deployment:request; docs gets read+write.
- New `TOOL_CAPABILITIES` map: every registered tool → one capability; unknown
  tools return `undefined` (deny by default). `capabilityForTool(name)` resolves
  it.
- New structured error `UnauthorizedCapabilityError` with `agent`, `role`,
  `tool`, `capability`, and `reason` (`capability_not_granted` |
  `tool_not_mapped`).
- `Interface` adds `assertCanUseTool({ agent, role, tool })` returning the
  granted capability or failing with the structured error.
- `AuthorizationReason` schema for the two denial reasons.

### 2.2 `packages/schema/src/agent.ts`
- Added `Agent.Role` schema (literals: architect, engineer, reviewer, operator,
  security, docs).
- `Agent.Info` gains optional `role`. Legacy agents (no role) are not enforced.

### 2.3 `packages/schema/src/config/agent.ts`
- `ConfigAgent.Info` gains optional `role` (workforce agent frontmatter).

### 2.4 `packages/core/src/config/plugin/agent.ts`
- `role` is a native V2 key (kept out of the legacy decoder's rest bucket).
- Workforce agent frontmatter `role:` is decoded and propagated into
  `Agent.Info.role`. `.opencode/agent/{architect,docs,engineer,operator,reviewer,security}.md`
  annotated with `role:`.

### 2.5 `packages/core/src/tool.ts` (runtime boundary)
- `Tool.executeTool` now calls `authorize(tool, name, context)` before any
  execution. Because `executeTool` is the single entry for direct, Code Mode,
  nested `tool.call`, and durable calls, the guard covers all of them.
- `authorize` reads `AgentRole.Service` (optional) and `Agent.Service`
  (optional) via `serviceOption`. When either is absent, enforcement is skipped
  (backward compatible with existing tests and legacy agents).
- When the agent has a role, the tool's capability is resolved; an unmapped tool
  or a capability the role lacks produces a structured `Tool.Error` denial,
  recorded through the `tool.execute.after` hook and the durable audit service.
- Grants are also audited (`effect: "allow"`).

### 2.6 `packages/core/src/audit.ts` + `packages/core/src/audit/sql.ts`
- New durable append-only `Audit.Service` (`audit` table) recording
  `actorID`, `actorRole`, `action`, `target`, `effect` (allow/deny), `reason`,
  `metadata`, and timestamps. Migration `add_audit_table`.

### 2.7 Database
- Migration `20261217092257_add_audit_table`; `migration.gen.ts` and
  `schema.gen.ts` regenerated; `bun run script/migration.ts --check` clean.

### 2.8 Wiring
- `AgentRole.node` added to `packages/core/src/instance.ts` (location graph) and
  to `plugin/internal.ts` + `plugin/host.ts` built-in plugin requirements.
- `Audit.node` (global) added to `packages/server/src/routes.ts`
  `applicationServiceNodes` so the audit service is available in production.

### 2.9 Tests
- `packages/core/test/agent-role.test.ts` rewritten for the six capabilities and
  `assertCanUseTool` (grant/deny/tool-not-mapped/read-only roles).
- Existing tool tests (`tool-registry`, `tool-shell`, `tool-read`,
  `tool-write`) unchanged and passing: no `AgentRole` service in their graph
  means enforcement is skipped, preserving behaviour.

---

## 3. Verification

| Check | Result |
| --- | --- |
| `bun check` (core + server) | pass |
| `agent-role.test.ts` | 13/13 pass |
| `tool-registry.test.ts` | 58/58 pass |
| `tool-shell.test.ts` + `tool-read.test.ts` + `tool-write.test.ts` | 167/167 pass |
| `script/migration.ts --check` | clean (no pending migrations) |

No production model credentials are used anywhere in the enforcement path.

---

## 4. Reported vs experimental

All of Stage 1 is implemented and tested. It is **not** production authorization:
the host remains NO-GO pending the open owner actions (secret scanning, push
protection, Dependabot, branch rulesets, environment protection, credential
revocation) and the unsigned G6–G8/D1–D5 gates.
