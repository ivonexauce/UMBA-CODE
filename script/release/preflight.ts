#!/usr/bin/env bun
/**
 * Release preflight. Checks registry ownership, protected environment and
 * duplicate releases. Dry-run reports blockers as warnings and succeeds;
 * publish fails closed on any blocker.
 *
 * Usage:
 *   bun script/release/preflight.ts --repository owner/repo \
 *     [--publish] [--registry-owner umba-consulting-engineers] [--environment release] [--tag v2.5.1-umba.1]
 */
import { checkEnvironment } from "./check-environment.ts"

export type PreflightInput = {
  repository: string
  registryOwner: string
  publish: boolean
  environment: string
  tag?: string
  token: string
  apiUrl?: string
  fetchImpl?: typeof fetch
}

export type PreflightResult = {
  owner: string | null
  ownerMatches: boolean
  environmentVerified: boolean
  releaseExists: boolean
  blockers: string[]
  warnings: string[]
}

function apiBase(input: PreflightInput): string {
  return (input.apiUrl ?? process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/$/, "")
}

async function apiFetch(
  input: PreflightInput,
  pathname: string,
): Promise<{ status: number; json: unknown }> {
  const fetchImpl = input.fetchImpl ?? fetch
  const response = await fetchImpl(`${apiBase(input)}${pathname}`, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(input.token ? { Authorization: `Bearer ${input.token}` } : {}),
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "umba-code-release-preflight",
    },
  })
  const text = await response.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  return { status: response.status, json }
}

export async function runPreflight(input: PreflightInput): Promise<PreflightResult> {
  const blockers: string[] = []
  const warnings: string[] = []
  if (!input.repository || !input.repository.includes("/")) {
    throw new Error("--repository must be owner/repo")
  }
  if (!input.registryOwner) throw new Error("--registry-owner is required")

  let owner: string | null = null
  if (!input.token) {
    blockers.push("GH_TOKEN/GITHUB_TOKEN is required to inspect repository ownership and environment protection.")
  } else {
    const repo = await apiFetch(input, `/repos/${input.repository}`)
    if (repo.status !== 200) {
      blockers.push(`could not read repository ${input.repository} (HTTP ${repo.status}).`)
    } else {
      const login = (repo.json as { owner?: { login?: unknown } } | null)?.owner?.login
      owner = typeof login === "string" ? login : null
      if (!owner) blockers.push(`repository ${input.repository} has no readable owner.`)
    }
  }

  const ownerMatches = owner !== null && owner.toLowerCase() === input.registryOwner.toLowerCase()
  if (owner !== null && !ownerMatches) {
    blockers.push(
      `repository owner "${owner}" does not match registry namespace "${input.registryOwner}"; ` +
        "GITHUB_TOKEN cannot push packages to another owner.",
    )
  }

  let environmentVerified = false
  if (input.token) {
    try {
      await checkEnvironment({
        repository: input.repository,
        environment: input.environment,
        token: input.token,
        apiUrl: input.apiUrl,
        fetchImpl: input.fetchImpl,
      })
      environmentVerified = true
    } catch (error) {
      blockers.push(
        `protected environment "${input.environment}" is not ready: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  let releaseExists = false
  if (input.tag && input.token) {
    const release = await apiFetch(input, `/repos/${input.repository}/releases/tags/${encodeURIComponent(input.tag)}`)
    if (release.status === 200) {
      releaseExists = true
      blockers.push(`a GitHub release for tag ${input.tag} already exists; releases are immutable.`)
    } else if (release.status !== 404) {
      warnings.push(
        `could not check for an existing release for ${input.tag} (HTTP ${release.status}); dry-run only.`,
      )
    }
  }

  if (input.publish && blockers.length > 0) {
    throw new Error(`release publish preflight failed:\n  - ${blockers.join("\n  - ")}`)
  }
  if (!input.publish) warnings.push(...blockers)
  return { owner, ownerMatches, environmentVerified, releaseExists, blockers, warnings }
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  const value = process.argv[index + 1]
  if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for --${name}`)
  return value
}

if (import.meta.main) {
  const repository = option("repository") ?? process.env.GITHUB_REPOSITORY
  if (!repository) {
    console.error(
      "Usage: bun script/release/preflight.ts --repository owner/repo [--publish] [--tag <tag>] [--registry-owner <owner>] [--environment <name>]",
    )
    process.exit(2)
  }
  const publish = process.argv.includes("--publish")
  const result = await runPreflight({
    repository,
    registryOwner: option("registry-owner") ?? "umba-consulting-engineers",
    publish,
    environment: option("environment") ?? "release",
    tag: option("tag"),
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? "",
    apiUrl: option("api-url"),
  })
  console.log(
    `preflight: owner=${result.owner ?? "unknown"} ownerMatches=${result.ownerMatches} ` +
      `environmentVerified=${result.environmentVerified} publish=${publish}`,
  )
  for (const warning of result.warnings) console.log(`::warning::${warning}`)
  if (!publish && result.blockers.length > 0) {
    console.log("dry-run: publication is blocked until the warnings above are resolved; no tag, image or release will be published.")
  }
}
