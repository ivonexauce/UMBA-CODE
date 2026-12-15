import { describe, expect, test } from "bun:test"
import {
  assertEngineDestination,
  isLinkLocalAddress,
  isLoopbackAddress,
  isPrivateAddress,
  isUnsafeAddress,
  validateEngineUrl,
} from "../src/workspace-url"

describe("isPrivateAddress", () => {
  test("rejects RFC1918 IPv4 private ranges", () => {
    expect(isPrivateAddress("10.0.0.1")).toBe(true)
    expect(isPrivateAddress("10.255.255.255")).toBe(true)
    expect(isPrivateAddress("172.16.0.1")).toBe(true)
    expect(isPrivateAddress("172.31.255.255")).toBe(true)
    expect(isPrivateAddress("192.168.0.1")).toBe(true)
    expect(isPrivateAddress("192.168.255.255")).toBe(true)
  })

  test("accepts public IPv4 addresses", () => {
    expect(isPrivateAddress("8.8.8.8")).toBe(false)
    expect(isPrivateAddress("1.1.1.1")).toBe(false)
    expect(isPrivateAddress("172.32.0.1")).toBe(false)
    expect(isPrivateAddress("192.169.0.1")).toBe(false)
  })

  test("rejects IPv6 unique local addresses", () => {
    expect(isPrivateAddress("fc00::1")).toBe(true)
    expect(isPrivateAddress("fd12:3456:789a::1")).toBe(true)
  })

  test("accepts non-private IPv6 addresses", () => {
    expect(isPrivateAddress("2001:db8::1")).toBe(false)
    expect(isPrivateAddress("::1")).toBe(false)
  })

  test("returns false for non-IP strings", () => {
    expect(isPrivateAddress("example.com")).toBe(false)
    expect(isPrivateAddress("localhost")).toBe(false)
  })
})

describe("isUnsafeAddress", () => {
  test("rejects link-local 169.254.x.x", () => {
    expect(isUnsafeAddress("169.254.169.254")).toBe(true)
  })

  test("rejects 100.64-127.x.x (CGNAT)", () => {
    expect(isUnsafeAddress("100.64.0.1")).toBe(true)
    expect(isUnsafeAddress("100.127.255.255")).toBe(true)
  })

  test("rejects multicast >= 224.x.x.x", () => {
    expect(isUnsafeAddress("224.0.0.1")).toBe(true)
    expect(isUnsafeAddress("239.255.255.255")).toBe(true)
  })

  test("rejects 0.x.x.x", () => {
    expect(isUnsafeAddress("0.0.0.0")).toBe(true)
  })

  test("accepts public addresses", () => {
    expect(isUnsafeAddress("8.8.8.8")).toBe(false)
    expect(isUnsafeAddress("10.0.0.1")).toBe(false)
  })
})

describe("isLoopbackAddress", () => {
  test("detects IPv4 loopback", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true)
    expect(isLoopbackAddress("127.255.255.255")).toBe(true)
  })

  test("detects IPv6 loopback", () => {
    expect(isLoopbackAddress("::1")).toBe(true)
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true)
  })

  test("accepts non-loopback", () => {
    expect(isLoopbackAddress("8.8.8.8")).toBe(false)
    expect(isLoopbackAddress("10.0.0.1")).toBe(false)
  })
})

describe("validateEngineUrl with allowPrivateRanges", () => {
  test("allows private IPs by default", () => {
    expect(() =>
      validateEngineUrl("http://10.0.0.1", { allowLoopback: false, allowHttp: true }),
    ).not.toThrow()
    expect(() =>
      validateEngineUrl("http://192.168.1.1", { allowLoopback: false, allowHttp: true }),
    ).not.toThrow()
  })

  test("rejects private IPs when allowPrivateRanges is false", () => {
    expect(() =>
      validateEngineUrl("http://10.0.0.1", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: false,
      }),
    ).toThrow("Private engine URLs are not allowed.")
    expect(() =>
      validateEngineUrl("http://172.16.0.1", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: false,
      }),
    ).toThrow("Private engine URLs are not allowed.")
    expect(() =>
      validateEngineUrl("http://192.168.1.1", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: false,
      }),
    ).toThrow("Private engine URLs are not allowed.")
  })

  test("still rejects metadata hosts", () => {
    expect(() =>
      validateEngineUrl("http://169.254.169.254", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: true,
      }),
    ).toThrow()
  })

  test("still rejects credentials in URL", () => {
    expect(() =>
      validateEngineUrl("http://user:pass@example.com", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: true,
      }),
    ).toThrow("Do not put credentials in the engine URL.")
  })

  test("still rejects query strings", () => {
    expect(() =>
      validateEngineUrl("http://example.com/path?x=1", {
        allowLoopback: false,
        allowHttp: true,
        allowPrivateRanges: true,
      }),
    ).toThrow("The engine URL must not contain a query or fragment.")
  })
})

describe("assertEngineDestination", () => {
  test("rejects private-resolved addresses when allowPrivateRanges is false", async () => {
    // 10.0.0.1 is a literal private IP; lookup should return it and reject
    await expect(
      assertEngineDestination("10.0.0.1", { allowLoopback: false, allowPrivateRanges: false }),
    ).rejects.toThrow("private address")
  })

  test("allows private-resolved addresses when allowPrivateRanges is true", async () => {
    await expect(
      assertEngineDestination("10.0.0.1", { allowLoopback: false, allowPrivateRanges: true }),
    ).resolves.toBeDefined()
  })

  test("rejects link-local resolved addresses", async () => {
    await expect(
      assertEngineDestination("169.254.169.254", {
        allowLoopback: false,
        allowPrivateRanges: true,
      }),
    ).rejects.toThrow("not allowed")
  })
})
