import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import type { GatewayConfig } from "../config"
import { PostgresAdapter } from "./postgres"
import { SqliteAdapter } from "./sqlite"
import { migrate, type Database } from "./types"

export async function openDatabase(config: GatewayConfig): Promise<Database> {
  if (config.database.kind === "postgres") {
    const db = new PostgresAdapter(config.database.url)
    await migrate(db)
    return db
  }
  if (config.database.path !== ":memory:") await mkdir(dirname(config.database.path), { recursive: true, mode: 0o700 })
  const db = new SqliteAdapter(config.database.path)
  await migrate(db)
  return db
}

export type { Database } from "./types"
export { migrate } from "./types"
