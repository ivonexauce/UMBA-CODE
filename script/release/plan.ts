#!/usr/bin/env bun
/**
 * Resolve and validate UMBA CODE release inputs. Dry-run is the default; a
 * publishing run requires an explicit tag, typed confirmation and signing.
 *
 * Usage:
 *   bun script/release/plan.ts --event-name workflow_dispatch \
 *     --input-tag v2.5.1-umba.1 --input-publish false --input-confirm "" \
 *     --input-require-signing false [--gateway-package services/gateway/package.json]
 *
 * When GITHUB_OUTPUT is set, key=value lines are appended for workflow steps.
 */
import { readFile } from "node:fs/promises"
import path from "node:path"

export const ENGINE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+-umba\.[0-9]+$/
export const GATEWAY_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+$/

export type PlanInput = {
  eventName: string
  inputTag?: string
  refName?: string
  inputPublish?: string
  inputConfirm?: string
  inputRequireSigning?: string
  inputGatewayTag?: string
  gatewayPackage: { version?: string }
}

export type ReleasePlan = {
  tag: string
  engineVersion: string
  gatewayTag: string
  gatewayVersion: string
  publish: boolean
  dryRun: boolean
  requireSigning: boolean
  confirm: string
}

export function resolvePlan(input: PlanInput): ReleasePlan {
  const dispatch = input.eventName === "workflow_dispatch"
  const rawTag = (dispatch ? input.inputTag : input.refName)?.trim() ?? ""
  if (!rawTag) throw new Error("A release tag must be supplied explicitly (for example v2.5.1-umba.1).")
  if (!ENGINE_TAG.test(rawTag)) {
    throw new Error(`Release tag must match v<major>.<minor>.<patch>-umba.<n>, received: ${rawTag}`)
  }
  const publishRequested = (input.inputPublish ?? "false").toLowerCase() === "true"
  if (!dispatch && publishRequested) {
    throw new Error("Tag pushes are always dry-run; publish through workflow_dispatch.")
  }
  const dispatchPublish = dispatch && publishRequested
  const gatewayVersion = (input.gatewayPackage.version ?? "").trim()
  const gatewayTag = `v${gatewayVersion}`
  if (!gatewayVersion || !GATEWAY_TAG.test(gatewayTag)) {
    throw new Error(`services/gateway/package.json has an invalid version: ${gatewayVersion || "(missing)"}`)
  }
  if (input.inputGatewayTag && input.inputGatewayTag.trim() !== gatewayTag) {
    throw new Error(
      `gateway_tag ${input.inputGatewayTag} does not match services/gateway/package.json (${gatewayTag}).`,
    )
  }
  const confirm = `PUBLISH ${rawTag}`
  if (dispatchPublish && (input.inputConfirm ?? "").trim() !== confirm) {
    throw new Error(`publishing requires confirm to be exactly "${confirm}".`)
  }
  const requireSigning =
    dispatchPublish || (input.inputRequireSigning ?? "false").toLowerCase() === "true"
  return {
    tag: rawTag,
    engineVersion: rawTag.slice(1),
    gatewayTag,
    gatewayVersion,
    publish: dispatchPublish,
    dryRun: !dispatchPublish,
    requireSigning,
    confirm,
  }
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

function input(name: string): string | undefined {
  return (
    option(`input-${name}`) ??
    option(name) ??
    process.env[`INPUT_${name.toUpperCase().replaceAll("-", "_")}`]
  )
}

if (import.meta.main) {
  const gatewayPath = path.resolve(option("gateway-package") ?? "services/gateway/package.json")
  const gatewayPackage = JSON.parse(await readFile(gatewayPath, "utf8")) as { version?: string }
  const plan = resolvePlan({
    eventName: option("event-name") ?? process.env.GITHUB_EVENT_NAME ?? "workflow_dispatch",
    inputTag: input("tag"),
    refName: option("ref-name") ?? process.env.GITHUB_REF_NAME,
    inputPublish: input("publish") ?? "false",
    inputConfirm: input("confirm"),
    inputRequireSigning: input("require-signing") ?? "false",
    inputGatewayTag: input("gateway-tag"),
    gatewayPackage,
  })
  const entries: Record<string, string> = {
    tag: plan.tag,
    engine_version: plan.engineVersion,
    gateway_tag: plan.gatewayTag,
    gateway_version: plan.gatewayVersion,
    publish: String(plan.publish),
    dry_run: String(plan.dryRun),
    require_signing: String(plan.requireSigning),
    expected_confirm: plan.confirm,
  }
  const output = process.env.GITHUB_OUTPUT
  const lines = Object.entries(entries).map(([key, value]) => `${key}=${value}`)
  if (output) await Bun.write(output, `${lines.join("\n")}\n`, { createPath: true })
  console.log(
    `release plan: tag=${plan.tag} gateway=${plan.gatewayTag} publish=${plan.publish} dry_run=${plan.dryRun} require_signing=${plan.requireSigning}`,
  )
}
