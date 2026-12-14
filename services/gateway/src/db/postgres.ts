import { SQL } from "bun"
import type { Database, SqlValue } from "./types"

function positional(sql: string): string {
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}

export class PostgresAdapter implements Database {
  readonly dialect = "postgres" as const
  private readonly sql: SQL

  constructor(url: string) {
    this.sql = new SQL(url, { max: 10, idleTimeout: 30 })
  }

  async query<T = Record<string, unknown>>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    const rows = await this.sql.unsafe(positional(sql), params as SqlValue[])
    return Array.from(rows) as T[]
  }

  async execute(sql: string, params: readonly SqlValue[] = []): Promise<void> {
    await this.sql.unsafe(positional(sql), params as SqlValue[])
  }

  async close(): Promise<void> {
    await this.sql.close()
  }
}
