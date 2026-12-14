import { Database as SqliteDatabase } from "bun:sqlite"
import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import type { Database, SqlValue } from "./types"

export class SqliteAdapter implements Database {
  readonly dialect = "sqlite" as const
  private readonly db: SqliteDatabase

  constructor(path: string) {
    if (path !== ":memory:") void mkdir(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new SqliteDatabase(path, { create: true })
    this.db.exec("PRAGMA journal_mode = WAL")
    this.db.exec("PRAGMA foreign_keys = ON")
    this.db.exec("PRAGMA busy_timeout = 5000")
    this.db.exec("PRAGMA synchronous = NORMAL")
  }

  async query<T = Record<string, unknown>>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.db.query(sql).all(...params) as T[]
  }

  async execute(sql: string, params: readonly SqlValue[] = []): Promise<void> {
    if (params.length === 0) {
      this.db.exec(sql)
      return
    }
    this.db.query(sql).run(...params)
  }

  async close(): Promise<void> {
    this.db.close()
  }
}
