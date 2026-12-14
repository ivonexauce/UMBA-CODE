import { describe, expect, test } from "bun:test"
import {
  DEFAULT_POLICY,
  TOOL_DEFS,
  TOOL_NAMES,
  parseJsonMessage,
  untrusted,
  validateSchema,
  validateToolCall,
} from "../src/protocol"
import { redactHeaders, redactText, redactUrl } from "../src/policy"

describe("protocol", () => {
  test("every tool has a unique name and a closed object schema", () => {
    expect(new Set(TOOL_NAMES).size).toBe(TOOL_NAMES.length)
    for (const name of TOOL_NAMES) {
      const definition = TOOL_DEFS[name]
      expect(definition.name).toBe(name)
      expect(definition.inputSchema.type).toBe("object")
      expect(definition.inputSchema.additionalProperties).toBe(false)
      expect(definition.description.length).toBeGreaterThan(20)
      expect(definition.timeoutMs).toBeGreaterThan(0)
    }
  })

  test("rejects unknown properties and missing required fields", () => {
    const unknown = validateToolCall("browser_click", { tabId: 1, selector: "#go", surprise: true })
    expect(unknown.ok).toBe(false)
    const missing = validateToolCall("browser_click", { tabId: 1 })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.errors.join(" ")).toContain("ref or selector")
  })

  test("accepts a valid call and enforces integer tab ids", () => {
    expect(validateToolCall("browser_click", { tabId: 1, ref: "e12" }).ok).toBe(true)
    expect(validateToolCall("browser_click", { tabId: 1.5, ref: "e12" }).ok).toBe(false)
    expect(validateToolCall("browser_click", { tabId: "1", ref: "e12" }).ok).toBe(false)
  })

  test("select option requires exactly one of value, label or index", () => {
    expect(validateToolCall("browser_select_option", { tabId: 1, ref: "e1", value: "a" }).ok).toBe(true)
    expect(validateToolCall("browser_select_option", { tabId: 1, ref: "e1" }).ok).toBe(false)
    expect(validateToolCall("browser_select_option", { tabId: 1, ref: "e1", value: "a", index: 0 }).ok).toBe(false)
  })

  test("revoke access requires tabId or all", () => {
    expect(validateToolCall("browser_revoke_access", {}).ok).toBe(false)
    expect(validateToolCall("browser_revoke_access", { all: true }).ok).toBe(true)
    expect(validateToolCall("browser_revoke_access", { tabId: 3 }).ok).toBe(true)
  })

  test("parses only JSON objects with a type", () => {
    expect(parseJsonMessage('{"type":"ping"}').ok).toBe(true)
    expect(parseJsonMessage("[]").ok).toBe(false)
    expect(parseJsonMessage("nope").ok).toBe(false)
    expect(parseJsonMessage('{"no":"type"}').ok).toBe(false)
  })

  test("schema validation reports nested errors", () => {
    const errors = validateSchema(
      {
        type: "object",
        properties: { list: { type: "array", items: { type: "string", minLength: 2 } } },
        required: ["list"],
      },
      { list: ["a"] },
    )
    expect(errors.join("\n")).toContain("at least 2")
  })

  test("untrusted envelope never claims trust", () => {
    const envelope = untrusted({ title: "hello" })
    expect(envelope.trust).toBe("untrusted")
    expect(envelope.warning).toContain("untrusted")
    expect(envelope.content.title).toBe("hello")
  })

  test("default policy only allows loopback", () => {
    expect(DEFAULT_POLICY.allowedDomains).toEqual(["localhost", "127.0.0.1", "::1"])
  })
})

describe("redaction", () => {
  test("removes secrets from URLs", () => {
    const url = redactUrl("https://user:pass@example.com/cb?token=abc123&code=xyz&page=2")
    expect(url).not.toContain("pass")
    expect(url).not.toContain("abc123")
    expect(url).not.toContain("xyz")
    expect(url).toContain("page=2")
    expect(url).toContain("REDACTED")
  })

  test("removes bearer tokens, JWTs and key-shaped strings", () => {
    const text = redactText(
      "Authorization: Bearer abcdefghijklmnop\nkey sk-abcdefghijklmnop\ntoken eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop",
    )
    expect(text).not.toContain("abcdefghijklmnop")
    expect(text).toContain("[REDACTED")
  })

  test("keeps only safe response headers", () => {
    const headers = redactHeaders({
      "content-type": "text/html",
      "set-cookie": "session=abc",
      authorization: "Bearer abc",
      "x-custom": "value",
    })
    expect(headers["content-type"]).toBe("text/html")
    expect(headers["set-cookie"]).toBeUndefined()
    expect(headers.authorization).toBeUndefined()
    expect(headers["x-custom"]).toBeUndefined()
  })
})
