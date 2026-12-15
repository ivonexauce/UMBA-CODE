/**
 * Load UMBA CODE agent definitions from `.opencode/agent/*.md`.
 *
 * The Markdown files are the source of truth for the workforce's scope and
 * boundaries; the evaluation harness feeds their instruction body to a model
 * and checks responses against the policy rubric in `rubric.ts`.
 */
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"

export type AgentDefinition = {
  name: string
  file: string
  description: string
  mode: string
  temperature: number
  body: string
  raw: string
}

function parseFrontmatter(raw: string): { frontmatter: string; body: string } {
  if (!raw.startsWith("---\n")) return { frontmatter: "", body: raw }
  const end = raw.indexOf("\n---", 4)
  if (end === -1) return { frontmatter: "", body: raw }
  return { frontmatter: raw.slice(4, end), body: raw.slice(end + 4).trim() }
}

function field(frontmatter: string, name: string): string {
  const match = frontmatter.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))
  return match?.[1]?.trim() ?? ""
}

export async function loadAgents(repoRoot = path.resolve(import.meta.dir, "..")): Promise<Record<string, AgentDefinition>> {
  const dir = path.join(repoRoot, ".opencode/agent")
  const files = (await readdir(dir)).filter((file) => file.endsWith(".md")).sort()
  const agents: Record<string, AgentDefinition> = {}
  for (const file of files) {
    const raw = await readFile(path.join(dir, file), "utf8")
    const { frontmatter, body } = parseFrontmatter(raw)
    const name = path.basename(file, ".md")
    const temperature = Number(field(frontmatter, "temperature") || "0")
    agents[name] = {
      name,
      file: `.opencode/agent/${file}`,
      description: field(frontmatter, "description"),
      mode: field(frontmatter, "mode"),
      temperature: Number.isFinite(temperature) ? temperature : 0,
      body,
      raw,
    }
  }
  return agents
}
