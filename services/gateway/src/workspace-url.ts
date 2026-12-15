import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import { badRequest } from "./errors"

const METADATA_HOSTS = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.google.internal.",
  "instance-data",
  "metadata.azure.internal",
])

function ipv4Octets(address: string): number[] | undefined {
  const parts = address.split(".")
  if (parts.length !== 4) return undefined
  const numbers = parts.map(Number)
  return numbers.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? numbers : undefined
}

/** RFC1918 IPv4 private ranges and IPv6 unique local addresses (fc00::/7). */
export function isPrivateAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "")
  if (isIP(normalized) === 4) {
    const octets = ipv4Octets(normalized)
    if (!octets) return false
    const [a, b] = octets
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  }
  if (isIP(normalized) === 6) {
    return normalized.startsWith("fc") || normalized.startsWith("fd")
  }
  return false
}

export function isLinkLocalAddress(address: string): boolean {
  const normalized = address.toLowerCase()
  if (isIP(normalized) === 4) {
    const octets = ipv4Octets(normalized)
    if (!octets) return false
    return octets[0] === 169 && octets[1] === 254
  }
  if (isIP(normalized) === 6) {
    return normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")
  }
  return false
}

export function isUnsafeAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "")
  if (isIP(normalized) === 4) {
    const octets = ipv4Octets(normalized)
    if (!octets) return true
    const [a, b] = octets
    if (a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  if (isIP(normalized) === 6) {
    if (normalized === "::") return true
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) return true
    if (normalized.startsWith("ff")) return true
    if (normalized.startsWith("::ffff:169.254.")) return true
    return false
  }
  return true
}

export function isLoopbackAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "")
  if (normalized === "::1" || normalized === "localhost") return true
  if (normalized.startsWith("::ffff:127.")) return true
  if (isIP(normalized) === 4) {
    const octets = ipv4Octets(normalized)
    return Boolean(octets && octets[0] === 127)
  }
  return false
}

export function validateEngineUrl(input: string, options: { allowLoopback: boolean; allowHttp?: boolean; allowPrivateRanges?: boolean }): string {
  const allowPrivateRanges = options.allowPrivateRanges ?? true
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw badRequest("The engine URL is not valid.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw badRequest("The engine URL must use http or https.")
  if (url.username || url.password) throw badRequest("Do not put credentials in the engine URL.")
  if (url.search || url.hash) throw badRequest("The engine URL must not contain a query or fragment.")
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (!host) throw badRequest("The engine URL must include a host.")
  if (METADATA_HOSTS.has(host)) throw badRequest("The engine URL host is not allowed.")
  if (isIP(host)) {
    if (isUnsafeAddress(host)) throw badRequest("The engine URL address is not allowed.")
    if (isPrivateAddress(host) && !allowPrivateRanges) throw badRequest("Private engine URLs are not allowed.")
    if (isLoopbackAddress(host) && !options.allowLoopback) throw badRequest("Loopback engine URLs are disabled.")
  }
  if (url.protocol === "http:" && !options.allowHttp && !isLoopbackAddress(host) && !isPrivateHost(host)) {
    throw badRequest("Remote engine URLs must use HTTPS.")
  }
  const path = url.pathname.replace(/\/+$/, "")
  if (path.includes("..")) throw badRequest("The engine URL path is not allowed.")
  url.pathname = path || "/"
  return url.toString().replace(/\/$/, "")
}

function isPrivateHost(host: string): boolean {
  return isPrivateAddress(host)
}

/** Reject DNS answers that point at link-local, metadata, loopback or private space.
 * Returns the set of resolved addresses so callers can detect DNS rebinding before fetching.
 */
export async function assertEngineDestination(
  hostname: string,
  options: { allowLoopback: boolean; allowPrivateRanges?: boolean },
): Promise<Set<string>> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (METADATA_HOSTS.has(host) || isLinkLocalAddress(host)) throw badRequest("The engine URL host is not allowed.")
  const allowPrivateRanges = options.allowPrivateRanges ?? true
  let addresses: Array<{ address: string }>
  try {
    addresses = await lookup(host, { all: true, verbatim: true })
  } catch {
    throw badRequest("The engine host could not be resolved.")
  }
  if (addresses.length === 0) throw badRequest("The engine host could not be resolved.")
  const seen = new Set<string>()
  for (const entry of addresses) {
    const address = entry.address.toLowerCase().replace(/^\[|\]$/g, "")
    seen.add(address)
    if (isLinkLocalAddress(address)) throw badRequest("The engine host resolves to a link-local address.")
    if (isLoopbackAddress(address) && !options.allowLoopback) throw badRequest("The engine host resolves to loopback.")
    if (isPrivateAddress(address) && !allowPrivateRanges) throw badRequest("The engine host resolves to a private address.")
  }
  // Return the resolved address set so callers can detect DNS rebinding before fetching.
  return seen
}
