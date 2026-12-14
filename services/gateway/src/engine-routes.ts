export type RoutePermission = "read" | "write"

export type EngineRoute = {
  method: "GET" | "POST" | "PATCH"
  pattern: RegExp
  permission: RoutePermission
  sse?: boolean
}

const ID = "[A-Za-z0-9._:-]{1,200}"

/**
 * Curated engine API surface. Anything absent stays unreachable through the
 * gateway, even if the engine adds it later. This is ADR-005 in code.
 */
export const ENGINE_ROUTES: readonly EngineRoute[] = [
  { method: "GET", pattern: /^info$/, permission: "read" },
  { method: "GET", pattern: /^event$/, permission: "read", sse: true },

  { method: "GET", pattern: /^session$/, permission: "read" },
  { method: "POST", pattern: /^session$/, permission: "write" },
  { method: "GET", pattern: new RegExp(`^session/${ID}$`), permission: "read" },
  { method: "PATCH", pattern: new RegExp(`^session/${ID}$`), permission: "write" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/message$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/message/${ID}$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/diff$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/context$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/permission$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/permission/${ID}$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/form$`), permission: "read" },
  { method: "GET", pattern: new RegExp(`^session/${ID}/form/${ID}$`), permission: "read" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/prompt$`), permission: "write" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/interrupt$`), permission: "write" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/command$`), permission: "write" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/compact$`), permission: "write" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/fork$`), permission: "write" },
  { method: "POST", pattern: new RegExp(`^session/${ID}/form/${ID}/reply$`), permission: "write" },

  { method: "GET", pattern: /^agent$/, permission: "read" },
  { method: "GET", pattern: /^permission\/request$/, permission: "read" },
]

export function matchEngineRoute(method: string, segments: readonly string[]): EngineRoute | undefined {
  if (segments.length === 0) return undefined
  const path = segments.join("/")
  return ENGINE_ROUTES.find((route) => route.method === method && route.pattern.test(path))
}

export function normalizeEngineSegments(raw: string): string[] | undefined {
  const parts = raw.split("/").filter((part) => part !== "")
  if (parts.length === 0) return undefined
  const normalized: string[] = []
  for (const part of parts) {
    let decoded: string
    try {
      decoded = decodeURIComponent(part)
    } catch {
      return undefined
    }
    if (decoded === "" || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) return undefined
    if (decoded.length > 200) return undefined
    normalized.push(decoded)
  }
  return normalized
}

export function engineApiPath(segments: readonly string[]): string {
  return `/api/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`
}
