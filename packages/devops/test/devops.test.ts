import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Devops } from "../src/index.ts"
import { fakeRunner } from "../src/runner.ts"
import { saveConfig, saveRequests, loadRequests, appendAudit, readAudit } from "../src/store.ts"
import { approveRequest, applyRequest, createBuildRequest, createEnvironmentRequest, rejectRequest } from "../src/requests.ts"
import { assertProductionConfirmation, assertTag, can, composeFiles, projectFile } from "../src/policy.ts"
import { redact, safeRelativePath, truncate } from "../src/util.ts"
import { DevopsMcp, DevopsMcpServer, TOOLS } from "../src/mcp.ts"
import { assertContext, assertKind, assertNamespace } from "../src/kubernetes.ts"
import type { Config } from "../src/types.ts"

let home: string
let project: string
let previousHome: string | undefined

beforeEach(async () => {
  previousHome = process.env.UMBA_HOME
  home = await mkdtemp(join(tmpdir(), "umba-devops-home-"))
  project = await mkdtemp(join(tmpdir(), "umba-devops-project-"))
  process.env.UMBA_HOME = home
  await mkdir(join(project, "deploy/docker"), { recursive: true })
  await writeFile(join(project, "deploy/docker/Dockerfile"), "FROM scratch\n")
  await mkdir(join(project, "deploy/compose"), { recursive: true })
  await writeFile(join(project, "deploy/compose/compose.yaml"), "services: {}\n")
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.UMBA_HOME
  else process.env.UMBA_HOME = previousHome
  await rm(home, { recursive: true, force: true })
  await rm(project, { recursive: true, force: true })
})

function config(role: Config["role"] = "admin", production = false): Config {
  return {
    version: 1,
    role,
    projectRoot: project,
    imageRepository: "ghcr.io/umba-consulting-engineers/umba-code",
    environments: {
      dev: {
        runtime: "compose",
        files: ["deploy/compose/compose.yaml"],
        composeProject: "umba-code",
        services: ["umba-code"],
      },
      production: {
        runtime: "kubernetes",
        production,
        context: "prod-cluster",
        namespace: "umba-code",
        manifest: "deploy/docker",
      },
    },
    allowedContexts: ["prod-cluster"],
  }
}

describe("util", () => {
  test("redacts credentials in output", () => {
    const output = redact(
      [
        "OPENAI_API_KEY=sk-abcdefghijklmnop",
        "authorization: Bearer abcdefghijklmnop",
        "AKIAABCDEFGHIJKLMNOP",
        "-----BEGIN RSA PRIVATE KEY-----",
        "secret body",
        "-----END RSA PRIVATE KEY-----",
      ].join("\n"),
    )
    expect(output).not.toContain("sk-abcdefghijklmnop")
    expect(output).not.toContain("abcdefghijklmnop")
    expect(output).not.toContain("AKIAABCDEFGHIJKLMNOP")
    expect(output).not.toContain("secret body")
    expect(output).toContain("[redacted private key]")
  })

  test("rejects traversal and absolute paths", () => {
    expect(safeRelativePath(project, "deploy/docker/Dockerfile")).toBe("deploy/docker/Dockerfile")
    expect(() => safeRelativePath(project, "../etc/passwd")).toThrow()
    expect(() => safeRelativePath(project, "/etc/passwd")).toThrow()
    expect(() => safeRelativePath(project, "deploy/../../etc")).toThrow()
  })

  test("validates image tags", () => {
    expect(assertTag(config(), "umba-code:dev")).toBe("umba-code:dev")
    expect(assertTag(config(), "ghcr.io/org/umba-code:v1.2.3-umba.1")).toBe("ghcr.io/org/umba-code:v1.2.3-umba.1")
    expect(assertTag(config(), "v1.2.3")).toBe("ghcr.io/umba-consulting-engineers/umba-code:v1.2.3")
    expect(() => assertTag(config(), "bad tag")).toThrow()
    expect(() => assertTag(config(), "-bad")).toThrow()
    expect(() => assertTag(config(), "a..b")).toThrow()
  })

  test("truncates long output", () => {
    const result = truncate("x".repeat(100), 10)
    expect(result.truncated).toBe(true)
    expect(result.text).toContain("truncated")
  })
})

describe("policy", () => {
  test("role ranking", () => {
    expect(can(config("viewer"), "read")).toBe(true)
    expect(can(config("viewer"), "deploy")).toBe(false)
    expect(can(config("operator"), "deploy")).toBe(true)
    expect(can(config("operator"), "approve")).toBe(false)
    expect(can(config("admin"), "approve")).toBe(true)
  })

  test("production confirmation is exact", () => {
    const env = { runtime: "kubernetes" as const, production: true }
    expect(() => assertProductionConfirmation(env, "")).toThrow()
    expect(() => assertProductionConfirmation(env, "approve production")).toThrow()
    expect(() => assertProductionConfirmation(env, "APPROVE PRODUCTION")).not.toThrow()
    expect(() => assertProductionConfirmation({ runtime: "compose" }, "")).not.toThrow()
  })

  test("compose files are confined to the project", () => {
    const files = composeFiles(config(), "dev")
    expect(files[0]).toStartWith(project)
    expect(projectFile(config(), "deploy/compose/compose.yaml")).toContain("compose.yaml")
    expect(() => projectFile(config(), "../outside")).toThrow()
  })

  test("kubernetes names and kinds are validated", () => {
    expect(assertKind("pods")).toBe("pods")
    expect(() => assertKind("secrets")).toThrow()
    expect(assertNamespace("umba-code")).toBe("umba-code")
    expect(() => assertNamespace("Bad_NS")).toThrow()
    expect(assertContext("kind-umba-code")).toBe("kind-umba-code")
    expect(() => assertContext("bad context")).toThrow()
  })
})

describe("request lifecycle", () => {
  test("build request needs file and stays pending", async () => {
    await saveConfig(config("operator"))
    const request = await createBuildRequest(config("operator"), { tag: "umba-code:test" })
    expect(request.status).toBe("pending")
    expect(request.plan).toContain("docker build")
    expect(request.plan).toContain("umba-code:test")
    expect((await loadRequests()).length).toBe(1)
  })

  test("viewer cannot request a deploy", async () => {
    await saveConfig(config("viewer"))
    await expect(createEnvironmentRequest(config("viewer"), "deploy", "dev")).rejects.toThrow(/cannot deploy/)
  })

  test("operator cannot approve its own request", async () => {
    await saveConfig(config("operator"))
    const request = await createEnvironmentRequest(config("operator"), "deploy", "dev")
    await expect(approveRequest(config("operator"), request.id)).rejects.toThrow(/cannot approve/)
  })

  test("admin approves and the fake runner executes once", async () => {
    await saveConfig(config("admin"))
    const request = await createEnvironmentRequest(config("admin"), "deploy", "dev")
    const approved = await approveRequest(config("admin"), request.id, { approver: "engineer" })
    expect(approved.status).toBe("approved")
    const runner = fakeRunner([{ stdout: "started" }])
    const finished = await applyRequest(config("admin"), request.id, runner)
    expect(finished.status).toBe("succeeded")
    expect(runner.calls.length).toBe(1)
    expect(runner.calls[0]!.args).toContain("up")
    expect(runner.calls[0]!.args).toContain("umba-code")
  })

  test("a failed command marks the request failed", async () => {
    await saveConfig(config("admin"))
    const request = await createEnvironmentRequest(config("admin"), "deploy", "dev")
    await approveRequest(config("admin"), request.id)
    const runner = fakeRunner([{ ok: false, code: 17, stderr: "boom" }])
    const finished = await applyRequest(config("admin"), request.id, runner)
    expect(finished.status).toBe("failed")
    expect(finished.exitCode).toBe(17)
  })

  test("production needs the exact phrase and admin apply rights", async () => {
    await saveConfig(config("admin", true))
    const request = await createEnvironmentRequest(config("admin", true), "deploy", "production")
    await expect(approveRequest(config("admin"), request.id, { confirmation: "yes" })).rejects.toThrow(
      /APPROVE PRODUCTION/,
    )
    const approved = await approveRequest(config("admin"), request.id, { confirmation: "APPROVE PRODUCTION" })
    expect(approved.status).toBe("approved")
    await approveRequest(config("admin"), request.id).catch(() => {})
    const runner = fakeRunner()
    const finished = await applyRequest(config("admin"), request.id, runner)
    expect(finished.status).toBe("succeeded")
    expect(runner.calls[0]!.args).toContain("apply")
    expect(runner.calls[0]!.args).toContain("-k")
  })

  test("rejection prevents apply", async () => {
    await saveConfig(config("admin"))
    const request = await createEnvironmentRequest(config("admin"), "deploy", "dev")
    const rejected = await rejectRequest(config("admin"), request.id, "not now")
    expect(rejected.status).toBe("rejected")
    await expect(applyRequest(config("admin"), request.id, fakeRunner())).rejects.toThrow(/rejected/)
  })

  test("second apply is refused and the audit log records attempts", async () => {
    await saveConfig(config("admin"))
    const request = await createEnvironmentRequest(config("admin"), "deploy", "dev")
    await approveRequest(config("admin"), request.id)
    await applyRequest(config("admin"), request.id, fakeRunner())
    await expect(applyRequest(config("admin"), request.id, fakeRunner())).rejects.toThrow(/succeeded/)
    const audit = await readAudit(50)
    expect(audit.some((entry) => entry.action === "request.apply.deploy" && entry.ok)).toBe(true)
  })

  test("audit append and read round-trip", async () => {
    await saveConfig(config("viewer"))
    await appendAudit({ action: "test", ok: true, detail: "unit" })
    const entries = await readAudit()
    expect(entries.at(-1)?.action).toBe("test")
  })
})

describe("Devops facade", () => {
  test("refuses environments it does not know", async () => {
    await saveConfig(config("admin"))
    const devops = new Devops(config("admin"), fakeRunner())
    expect(() => devops.compose("nope")).toThrow(/unknown environment/)
  })

  test("converts bare tags to repository tags", async () => {
    await saveConfig(config("operator"))
    const request = await createBuildRequest(config("operator"), { tag: "v1.0.0" })
    expect(request.plan).toContain("ghcr.io/umba-consulting-engineers/umba-code:v1.0.0")
  })
})

describe("MCP surface", () => {
  test("has no approve or apply tools", () => {
    const names = TOOLS.map((tool) => tool.name)
    expect(names.some((name) => /approve|apply/.test(name))).toBe(false)
    expect(names).toContain("devops_request_deploy")
    expect(names).toContain("kube_logs")
  })

  test("initialize and tools/list are valid JSON-RPC", async () => {
    const mcp = new DevopsMcp()
    const init = await mcp.handleMessage(
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    )
    expect(init[0]?.result).toMatchObject({ serverInfo: { name: "umba-devops" } })
    const list = await mcp.handleMessage(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }))
    const tools = (list[0]?.result as { tools: Array<{ name: string }> }).tools
    expect(tools.length).toBe(TOOLS.length)
  })

  test("request through MCP returns a pending request a human must approve", async () => {
    await saveConfig(config("operator"))
    const devops = new Devops(config("operator"), fakeRunner())
    const mcp = new DevopsMcp(new DevopsMcpServer(devops))
    const response = await mcp.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "devops_request_deploy", arguments: { environment: "dev" } },
      }),
    )
    const result = response[0]?.result as { content: Array<{ text: string }>; isError?: boolean }
    expect(result.isError).toBeUndefined()
    const payload = JSON.parse(result.content[0]!.text) as { status: string; next: string }
    expect(payload.status).toBe("pending")
    expect(payload.next).toContain("umba-devops approve")
  })

  test("requesting a production deploy never approves it", async () => {
    await saveConfig(config("operator", true))
    const devops = new Devops(config("operator", true), fakeRunner())
    const mcp = new DevopsMcp(new DevopsMcpServer(devops))
    const response = await mcp.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "devops_request_deploy", arguments: { environment: "production" } },
      }),
    )
    const payload = JSON.parse((response[0]?.result as { content: Array<{ text: string }> }).content[0]!.text) as {
      status: string
      production: boolean
    }
    expect(payload.status).toBe("pending")
    expect(payload.production).toBe(true)
    const stored = await loadRequests()
    expect(stored.some((request) => request.status === "approved")).toBe(false)
  })

  test("operator cannot read with a viewer-only misconfiguration", async () => {
    await saveConfig(config("viewer"))
    const devops = new Devops(config("viewer"), fakeRunner())
    const mcp = new DevopsMcp(new DevopsMcpServer(devops))
    const response = await mcp.handleMessage(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "devops_request_down", arguments: { environment: "dev" } },
      }),
    )
    const result = response[0]?.result as { isError?: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toContain("cannot down")
  })
})
