// Shared HTTP assertions for the Compose and kind deployment smoke tests.
// These are real requests against a running engine and gateway, not mocks.

export async function waitForReady(url: string, timeoutMs: number, init?: RequestInit): Promise<Response> {
  const deadline = Date.now() + timeoutMs
  let last = "no response"
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, init)
      if (response.status < 500) return response
      last = `status ${response.status}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await Bun.sleep(1500)
  }
  throw new Error(`Timed out waiting for ${url} (${last}).`)
}

export async function checkEngine(baseUrl: string, password: string): Promise<void> {
  const unauthorized = await fetch(`${baseUrl}/api/info`)
  if (unauthorized.status !== 401) {
    throw new Error(`Engine must reject unauthenticated /api/info with 401, received ${unauthorized.status}.`)
  }
  const authorized = await fetch(`${baseUrl}/api/info`, {
    headers: { authorization: `Basic ${btoa(`opencode:${password}`)}` },
  })
  if (!authorized.ok) {
    throw new Error(`Engine authenticated /api/info failed with ${authorized.status}: ${await authorized.text()}`)
  }
  const body = (await authorized.json()) as Record<string, unknown>
  if (typeof body !== "object" || body === null) throw new Error("Engine /api/info did not return a JSON object.")
}

export type GatewaySmokeResult = { workspaceId: string; database: string }

export async function checkGateway(baseUrl: string, email: string, password: string): Promise<GatewaySmokeResult> {
  const health = await waitForReady(`${baseUrl}/healthz`, 120_000)
  if (!health.ok) throw new Error(`Gateway /healthz failed with ${health.status}: ${await health.text()}`)
  const healthBody = (await health.json()) as Record<string, unknown>
  if (healthBody.status !== "ok") throw new Error(`Gateway /healthz reported ${JSON.stringify(healthBody)}.`)

  const login = await fetch(`${baseUrl}/api/gateway/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`Gateway login failed with ${login.status}: ${await login.text()}`)
  const loginBody = (await login.json()) as { user?: { role?: string } }
  if (loginBody.user?.role !== "owner") throw new Error("Gateway login did not return the owner role.")

  const cookies = login.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .filter(Boolean)
  if (cookies.length === 0) throw new Error("Gateway login did not set a session cookie.")
  const cookie = cookies.join("; ")

  const workspaces = await fetch(`${baseUrl}/api/gateway/workspaces`, { headers: { cookie } })
  if (!workspaces.ok) throw new Error(`Gateway workspace list failed with ${workspaces.status}: ${await workspaces.text()}`)
  const workspaceBody = (await workspaces.json()) as { workspaces?: Array<{ id?: string }> }
  const workspaceId = workspaceBody.workspaces?.find((workspace) => workspace.id)?.id
  if (!workspaceId) throw new Error("Gateway has no accessible workspace after startup.")

  const proxied = await fetch(`${baseUrl}/api/gateway/workspaces/${workspaceId}/engine/info`, { headers: { cookie } })
  if (!proxied.ok) throw new Error(`Gateway engine proxy failed with ${proxied.status}: ${await proxied.text()}`)
  const info = (await proxied.json()) as unknown
  if (typeof info !== "object" || info === null) throw new Error("Gateway engine proxy did not return a JSON object.")

  return { workspaceId, database: String(healthBody.database ?? "unknown") }
}
