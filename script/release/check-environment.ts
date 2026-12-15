#!/usr/bin/env bun
/**
 * Protected release gate: verify that the GitHub Environment used for
 * publication exists and requires reviewer approval before any job that uses it
 * can run. Fails closed on any API or configuration error.
 *
 * Usage:
 *   bun script/release/check-environment.ts --repository owner/repo --environment release
 */
export type EnvironmentResult = {
  name: string
  reviewers: number
  preventSelfReview: boolean
}

export async function checkEnvironment(input: {
  repository: string
  environment: string
  token: string
  apiUrl?: string
  fetchImpl?: typeof fetch
}): Promise<EnvironmentResult> {
  const apiUrl = (input.apiUrl ?? process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/, "")
  if (!input.token) throw new Error("GITHUB_TOKEN/ GH_TOKEN is required to inspect environment protection")
  const fetchImpl = input.fetchImpl ?? fetch
  const response = await fetchImpl(
    `${apiUrl}/repos/${input.repository}/environments/${encodeURIComponent(input.environment)}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${input.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "umba-code-release-gate",
      },
    },
  )
  if (!response.ok) {
    throw new Error(
      `GitHub environment "${input.environment}" could not be inspected (HTTP ${response.status}); ` +
        "create the environment with required reviewers before publishing.",
    )
  }
  const data = (await response.json()) as {
    name?: string
    protection_rules?: { type?: string; reviewers?: unknown[]; prevent_self_review?: boolean }[]
  }
  const rule = (data.protection_rules ?? []).find(
    (candidate) => candidate.type === "required_reviewers" && Array.isArray(candidate.reviewers) && candidate.reviewers.length > 0,
  )
  if (!rule) {
    throw new Error(
      `GitHub environment "${input.environment}" does not require reviewer approval; refusing to publish.`,
    )
  }
  return {
    name: data.name ?? input.environment,
    reviewers: rule.reviewers?.length ?? 0,
    preventSelfReview: Boolean(rule.prevent_self_review),
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const read = (name: string) => {
    const index = args.indexOf(`--${name}`)
    return index === -1 ? undefined : args[index + 1]
  }
  const repository = read("repository") ?? process.env.GITHUB_REPOSITORY
  const environment = read("environment")
  if (!repository || !environment) {
    console.error("Usage: bun script/release/check-environment.ts --repository owner/repo --environment <name>")
    process.exit(2)
  }
  const result = await checkEnvironment({
    repository,
    environment,
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? "",
    apiUrl: read("api-url"),
  })
  console.log(
    `protected environment verified: ${result.name} requires ${result.reviewers} reviewer(s)` +
      (result.preventSelfReview ? " with self-review prevented" : ""),
  )
}
