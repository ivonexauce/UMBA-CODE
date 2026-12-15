#!/usr/bin/env bun
// Enforces the supply-chain rule for UMBA workflows: every action is pinned to
// a full commit SHA and every container action is pinned to a SHA-256 digest.
// Upstream workflows are out of scope until they are registered for this repo.
import { readdir } from "node:fs/promises"
import path from "node:path"

const workflowDir = ".github/workflows"
const commit = /^[0-9a-f]{40}$/
const digest = /@sha256:[0-9a-f]{64}$/
const files = (await readdir(workflowDir)).filter((file) => /^umba-.*\.ya?ml$/.test(file)).sort()

if (files.length === 0) {
  console.error(`No UMBA workflows found in ${workflowDir}.`)
  process.exit(1)
}

let references = 0
const failures: string[] = []

for (const file of files) {
  const lines = (await Bun.file(path.join(workflowDir, file)).text()).split("\n")
  for (const [index, line] of lines.entries()) {
    const match = line.match(/^\s*(?:-\s*)?uses:\s*["']?([^"'\s]+)["']?\s*(?:#.*)?$/)
    if (!match) continue
    const reference = match[1]
    references++
    if (reference.startsWith("./")) continue
    if (reference.startsWith("docker://")) {
      if (!digest.test(reference)) {
        failures.push(`${file}:${index + 1}: container action must be pinned by digest (${reference})`)
      }
      continue
    }
    const at = reference.lastIndexOf("@")
    const pin = at === -1 ? "" : reference.slice(at + 1)
    if (!commit.test(pin)) {
      failures.push(`${file}:${index + 1}: action must be pinned to a full commit SHA (${reference})`)
    }
  }
}

if (failures.length > 0) {
  console.error("Unpinned workflow references:")
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}

console.log(`Action pinning check passed (${references} references in ${files.length} UMBA workflows).`)
