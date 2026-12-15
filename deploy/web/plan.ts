#!/usr/bin/env bun
/**
 * Validate inputs for the UMBA CODE web deployment workflow. Dry-run is the
 * default; an actual deployment requires workflow_dispatch, deploy=true and the
 * typed confirmation "DEPLOY".
 */
export type WebDeployPlan = {
  deploy: boolean
  dryRun: boolean
  confirm: string
}

export function resolveWebDeployPlan(input: {
  eventName: string
  inputDeploy?: string
  inputConfirm?: string
}): WebDeployPlan {
  if (input.eventName !== "workflow_dispatch") {
    throw new Error("Web deployments must be dispatched explicitly with workflow_dispatch.")
  }
  const deploy = (input.inputDeploy ?? "false").toLowerCase() === "true"
  if (deploy && (input.inputConfirm ?? "").trim() !== "DEPLOY") {
    throw new Error('deploy=true requires confirm to be exactly "DEPLOY".')
  }
  return { deploy, dryRun: !deploy, confirm: "DEPLOY" }
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

if (import.meta.main) {
  const plan = resolveWebDeployPlan({
    eventName: process.env.GITHUB_EVENT_NAME ?? "workflow_dispatch",
    inputDeploy: option("input-deploy") ?? process.env.INPUT_DEPLOY ?? "false",
    inputConfirm: option("input-confirm") ?? process.env.INPUT_CONFIRM ?? "",
  })
  const output = process.env.GITHUB_OUTPUT
  if (output) {
    await Bun.write(output, `deploy=${plan.deploy}\ndry_run=${plan.dryRun}\n`, { createPath: true })
  }
  console.log(`web deploy plan: deploy=${plan.deploy} dry_run=${plan.dryRun}`)
}
