import { describe, expect, test } from "bun:test"
import {
  detectCaptcha,
  domainMatches,
  isHostAllowed,
  isLoopbackHost,
  isUrlAllowed,
  isValidDomainPattern,
  mergeAllowedDomains,
  normalizeHost,
  parseWebUrl,
  sensitiveElementReason,
} from "../src/policy"

describe("domain policy", () => {
  test("normalizes hosts", () => {
    expect(normalizeHost("Example.COM.")).toBe("example.com")
    expect(normalizeHost("[::1]")).toBe("::1")
  })

  test("matches exact and wildcard domains only", () => {
    expect(domainMatches("app.example.com", "app.example.com")).toBe(true)
    expect(domainMatches("app.example.com", "*.example.com")).toBe(true)
    expect(domainMatches("example.com", "*.example.com")).toBe(false)
    expect(domainMatches("evil-example.com", "*.example.com")).toBe(false)
    expect(domainMatches("anything.test", "*")).toBe(true)
  })

  test("validates patterns and rejects URLs", () => {
    expect(isValidDomainPattern("example.com")).toBe(true)
    expect(isValidDomainPattern("*.example.com")).toBe(true)
    expect(isValidDomainPattern("localhost")).toBe(true)
    expect(isValidDomainPattern("https://example.com")).toBe(false)
    expect(isValidDomainPattern("example.com/path")).toBe(false)
    expect(isValidDomainPattern("")).toBe(false)
    expect(isValidDomainPattern("bad host.com")).toBe(false)
  })

  test("merges and sorts allowlists", () => {
    expect(mergeAllowedDomains(["b.com", "a.com"], ["c.com", "a.com", "bad host"])).toEqual([
      "a.com",
      "b.com",
      "c.com",
    ])
  })

  test("allows only http(s) URLs on allowlisted hosts", () => {
    expect(isUrlAllowed("https://docs.example.com/page", ["*.example.com"]).ok).toBe(true)
    expect(isUrlAllowed("http://localhost:3000", ["localhost"]).ok).toBe(true)
    expect(isUrlAllowed("https://other.com", ["*.example.com"]).ok).toBe(false)
    expect(isUrlAllowed("javascript:alert(1)", ["*"]).ok).toBe(false)
    expect(isUrlAllowed("file:///etc/passwd", ["*"]).ok).toBe(false)
    expect(isUrlAllowed("data:text/html,hello", ["*"]).ok).toBe(false)
    expect(isUrlAllowed("https://user:pass@example.com", ["example.com"]).ok).toBe(false)
  })

  test("reports the rejected host", () => {
    const result = isUrlAllowed("https://evil.test/x", ["example.com"])
    expect(result.ok).toBe(false)
    expect(result.host).toBe("evil.test")
    expect(result.reason).toContain("not on the bridge site allowlist")
  })

  test("rejects privileged schemes in parseWebUrl", () => {
    for (const url of ["chrome://settings", "chrome-extension://abc/page.html", "view-source:https://a.com", "ws://a.com"]) {
      expect(parseWebUrl(url).ok).toBe(false)
    }
    expect(parseWebUrl("https://example.com").ok).toBe(true)
  })

  test("detects loopback hosts but not deceptive domains", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true)
    expect(isLoopbackHost("localhost")).toBe(true)
    expect(isLoopbackHost("app.localhost")).toBe(true)
    expect(isLoopbackHost("localhost.evil.com")).toBe(false)
  })
})

describe("sensitive elements", () => {
  test("blocks password fields", () => {
    expect(sensitiveElementReason({ type: "password" })).toBe("password")
  })

  test("blocks one-time-code fields by autocomplete and name", () => {
    expect(sensitiveElementReason({ type: "text", autocomplete: "one-time-code" })).toBe("one-time-code")
    expect(sensitiveElementReason({ type: "text", name: "otp_code" })).toBe("one-time-code")
    expect(sensitiveElementReason({ type: "text", placeholder: "Verification code" })).toBe("one-time-code")
  })

  test("blocks payment fields", () => {
    expect(sensitiveElementReason({ type: "text", autocomplete: "cc-number" })).toBe("payment")
    expect(sensitiveElementReason({ type: "text", name: "card_number" })).toBe("payment")
    expect(sensitiveElementReason({ text: "Pay now" })).toBe("payment")
  })

  test("allows ordinary fields", () => {
    expect(sensitiveElementReason({ type: "text", name: "full_name" })).toBeUndefined()
    expect(sensitiveElementReason({ type: "search", placeholder: "Search docs" })).toBeUndefined()
    expect(sensitiveElementReason({ type: "submit", text: "Save draft" })).toBeUndefined()
  })
})

describe("captcha detection", () => {
  test("detects common challenge frames", () => {
    expect(detectCaptcha({ frameSources: ["https://www.google.com/recaptcha/api2/anchor"] })).toBe(true)
    expect(detectCaptcha({ frameSources: ["https://challenges.cloudflare.com/turnstile"] })).toBe(true)
    expect(detectCaptcha({ frameSources: ["https://hcaptcha.com"] })).toBe(true)
  })

  test("requires challenge text with a widget", () => {
    expect(detectCaptcha({ hasChallengeWidget: true, text: "Verify you are human" })).toBe(true)
    expect(detectCaptcha({ hasChallengeWidget: false, text: "Verify you are human" })).toBe(false)
    expect(detectCaptcha({ hasChallengeWidget: true, text: "Welcome" })).toBe(false)
  })
})
