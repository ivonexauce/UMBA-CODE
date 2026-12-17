import { describe, expect, test } from "bun:test"
import {
  ApiError,
  authorization,
  gatewayLogin,
  gatewayMe,
  listMessages,
  listSessions,
  messageText,
  normalizeBaseUrl,
  redactInfo,
  serverInfo,
} from "../src/api.ts"

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })
}

const fetchInfo = (payload: unknown, status = 200) => (async () => json(payload, status)) as unknown as typeof fetch

describe("normalizeBaseUrl", () => {
  test("accepts loopback and https", () => {
    expect(normalizeBaseUrl("http://127.0.0.1:4096/")).toBe("http://127.0.0.1:4096")
    expect(normalizeBaseUrl("https://code.umbaconsulting.com")).toBe("https://code.umbaconsulting.com")
  })

  test("requires HTTPS outside loopback", () => {
    expect(() => normalizeBaseUrl("http://engine.example.com:4096")).toThrow(/HTTPS/)
    expect(normalizeBaseUrl("http://localhost:4096")).toBe("http://localhost:4096")
    expect(normalizeBaseUrl("https://engine.example.com")).toBe("https://engine.example.com")
  })

  test("rejects credentials, fragments and non-http schemes", () => {
    expect(() => normalizeBaseUrl("https://user:pass@host")).toThrow(/credentials/)
    expect(() => normalizeBaseUrl("https://host/#x")).toThrow(/fragment/)
    expect(() => normalizeBaseUrl("javascript:alert(1)")).toThrow(/not valid|http/)
    expect(() => normalizeBaseUrl("")).toThrow(/Enter/)
  })
})

describe("authorization", () => {
  test("builds Basic auth for the opencode user", () => {
    const header = authorization("s3cret")
    expect(header.startsWith("Basic ")).toBe(true)
    expect(atob(header.slice(6))).toBe("opencode:s3cret")
  })

  test("refuses an empty password", () => {
    expect(() => authorization("")).toThrow(ApiError)
  })
})

describe("gateway authentication", () => {
  test("uses an in-memory bearer token for gateway requests", async () => {
    const requests: Request[] = []
    const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      requests.push(request)
      if (request.url.endsWith("/auth/login")) {
        return json({ user: { id: "usr_1", email: "owner@example.com" }, token: "session-token", expiresAt: 1 })
      }
      return json({ user: { id: "usr_1", email: "owner@example.com" }, workspaces: [], expiresAt: 1 })
    }) as unknown as typeof fetch

    const auth = await gatewayLogin(fake, "http://127.0.0.1:8090", "owner@example.com", "password")
    await gatewayMe(fake, "http://127.0.0.1:8090", auth)

    expect(await requests[0]!.json()).toEqual({ email: "owner@example.com", password: "password", mode: "bearer" })
    expect(requests[1]!.headers.get("authorization")).toBe("Bearer session-token")
    expect(requests[1]!.headers.has("cookie")).toBe(false)
  })
})

describe("serverInfo", () => {
  test("parses the documented payload", async () => {
    const info = await serverInfo(fetchInfo({ version: "2.5.1", pid: 12, hostname: "studio", urls: ["http://127.0.0.1:4096"], paths: { tmp: "/tmp" }, capabilities: { persistentPty: true } }), "http://127.0.0.1:4096", "pw")
    expect(info.version).toBe("2.5.1")
    expect(info.capabilities?.persistentPty).toBe(true)
  })

  test("maps 401 to a clear message", async () => {
    await expect(serverInfo(fetchInfo({}, 401), "http://127.0.0.1:4096", "pw")).rejects.toThrow(/rejected the password/)
  })

  test("rejects a non-JSON success", async () => {
    const fake = (async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch
    await expect(serverInfo(fake, "http://127.0.0.1:4096", "pw")).rejects.toThrow(/Expected JSON/)
  })
})

describe("sessions", () => {
  test("normalises rows and drops malformed entries", async () => {
    const fake = fetchInfo({
      data: [
        { id: "ses_1", title: "Fix tests", time: { updated: 1000 }, directory: "/work" },
        { id: "", title: "" },
        { id: "ses_2" },
      ],
    })
    const rows = await listSessions(fake, "http://127.0.0.1:4096", "pw")
    expect(rows.map((row) => row.id)).toEqual(["ses_1", "ses_2"])
    expect(rows[1]!.title).toBe("Untitled session")
  })

  test("reads only text parts and ignores tool payloads", async () => {
    expect(
      messageText({
        parts: [
          { type: "text", text: "Plan" },
          { type: "tool", tool: "bash", state: { output: "secret" } },
          { type: "text", text: "Done" },
        ],
      }),
    ).toBe("Plan\n\nDone")
    expect(messageText({ parts: [{ type: "tool" }] })).toBe("")
    expect(messageText(null)).toBe("")
  })

  test("rejects traversal in session ids before building a URL", async () => {
    await expect(listMessages(fetchInfo({ data: [] }), "http://127.0.0.1:4096", "pw", "../info")).rejects.toThrow(/Invalid session id/)
  })
})

describe("redaction", () => {
  test("removes credential-looking keys", () => {
    const info = redactInfo({ version: "1", nested: { apiKey: "sk-live", password: "pw", safe: "ok" } })
    expect(info.nested.apiKey).toBe("[redacted]")
    expect(info.nested.password).toBe("[redacted]")
    expect(info.nested.safe).toBe("ok")
  })
})
