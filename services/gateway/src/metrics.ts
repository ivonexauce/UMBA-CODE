import type { GatewayStore } from "./store"
import { parseUsageMonth } from "./usage"

function escapeLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"')
}

export class GatewayMetrics {
  private readonly requests = new Map<string, number>()
  private readonly proxy = new Map<string, number>()

  observeRequest(method: string, status: number): void {
    const statusClass = `${Math.floor(status / 100)}xx`
    const key = `${method.toUpperCase()}\u0000${statusClass}`
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1)
  }

  observeProxy(outcome: string): void {
    this.proxy.set(outcome, (this.proxy.get(outcome) ?? 0) + 1)
  }

  renderCounter(name: string, help: string, samples: Array<{ labels: string; value: number }>): string[] {
    const lines = [`# HELP ${name} ${help}`, `# TYPE ${name} counter`]
    for (const sample of [...samples].sort((left, right) => left.labels.localeCompare(right.labels))) {
      lines.push(`${name}{${sample.labels}} ${sample.value}`)
    }
    return lines
  }
}

export async function collectMetrics(
  store: GatewayStore,
  metrics: GatewayMetrics,
  info: { version: string; database: string; startedAt: number },
  now = Date.now(),
): Promise<string> {
  const month = parseUsageMonth(undefined, now)
  const [users, tenants, workspaces, sessions, usageRows] = await Promise.all([
    store.database.query<{ count: number }>("SELECT COUNT(*) AS count FROM users"),
    store.database.query<{ count: number }>("SELECT COUNT(*) AS count FROM tenants"),
    store.database.query<{ count: number }>("SELECT COUNT(*) AS count FROM workspaces"),
    store.database.query<{ count: number }>(
      "SELECT COUNT(*) AS count FROM gateway_sessions WHERE revoked_at IS NULL AND expires_at > ?",
      [now],
    ),
    store.database.query<{ kind: string; total: number }>(
      "SELECT kind, COALESCE(SUM(quantity), 0) AS total FROM usage_events WHERE at >= ? AND at < ? GROUP BY kind",
      [month.start, month.end],
    ),
  ])
  const usage: Record<string, number> = { engine_request: 0, model_tokens: 0 }
  for (const row of usageRows) usage[row.kind] = Number(row.total)
  const lines = [
    "# HELP umba_gateway_up Whether the gateway is serving requests.",
    "# TYPE umba_gateway_up gauge",
    "umba_gateway_up 1",
    "# HELP umba_gateway_build_info Gateway build and database information.",
    "# TYPE umba_gateway_build_info gauge",
    `umba_gateway_build_info{version="${escapeLabel(info.version)}",database="${escapeLabel(info.database)}"} 1`,
    "# HELP umba_gateway_uptime_seconds Seconds since the gateway process started.",
    "# TYPE umba_gateway_uptime_seconds gauge",
    `umba_gateway_uptime_seconds ${Math.max(0, Math.floor((now - info.startedAt) / 1000))}`,
    "# HELP umba_gateway_users Total user accounts.",
    "# TYPE umba_gateway_users gauge",
    `umba_gateway_users ${Number(users[0]?.count ?? 0)}`,
    "# HELP umba_gateway_tenants Total tenants.",
    "# TYPE umba_gateway_tenants gauge",
    `umba_gateway_tenants ${Number(tenants[0]?.count ?? 0)}`,
    "# HELP umba_gateway_workspaces Total workspaces.",
    "# TYPE umba_gateway_workspaces gauge",
    `umba_gateway_workspaces ${Number(workspaces[0]?.count ?? 0)}`,
    "# HELP umba_gateway_active_sessions Active gateway sessions.",
    "# TYPE umba_gateway_active_sessions gauge",
    `umba_gateway_active_sessions ${Number(sessions[0]?.count ?? 0)}`,
    "# HELP umba_gateway_usage_engine_requests_month Engine requests recorded in the current UTC month.",
    "# TYPE umba_gateway_usage_engine_requests_month gauge",
    `umba_gateway_usage_engine_requests_month ${usage.engine_request ?? 0}`,
    "# HELP umba_gateway_usage_model_tokens_month Model tokens recorded in the current UTC month.",
    "# TYPE umba_gateway_usage_model_tokens_month gauge",
    `umba_gateway_usage_model_tokens_month ${usage.model_tokens ?? 0}`,
  ]
  const requestSamples = [...metrics["requests"].entries()].map(([key, value]) => {
    const [method, status] = key.split("\u0000")
    return { labels: `method="${escapeLabel(method ?? "GET")}",status="${escapeLabel(status ?? "2xx")}"`, value }
  })
  lines.push(
    ...metrics.renderCounter("umba_gateway_requests_total", "Gateway HTTP requests by method and status class.", requestSamples),
  )
  const proxySamples = [...metrics["proxy"].entries()].map(([outcome, value]) => ({
    labels: `outcome="${escapeLabel(outcome)}"`,
    value,
  }))
  lines.push(
    ...metrics.renderCounter("umba_gateway_engine_proxy_total", "Curated engine proxy requests by outcome.", proxySamples),
  )
  return `${lines.join("\n")}\n`
}
