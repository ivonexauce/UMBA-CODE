#!/usr/bin/env bun
import { loadConfig } from "./config"
import { createGateway } from "./server"

async function main(): Promise<void> {
  const config = loadConfig()
  const gateway = await createGateway({ config })
  console.log(
    JSON.stringify({
      level: "info",
      event: "gateway_started",
      url: gateway.url,
      database: gateway.store.database.dialect,
      version: "0.1.0",
    }),
  )
  let stopping = false
  const stop = async (signal: string): Promise<void> => {
    if (stopping) return
    stopping = true
    console.log(JSON.stringify({ level: "info", event: "gateway_stopping", signal }))
    await gateway.close()
    process.exit(0)
  }
  process.on("SIGTERM", () => void stop("SIGTERM"))
  process.on("SIGINT", () => void stop("SIGINT"))
}

main().catch((error) => {
  console.error(
    JSON.stringify({
      level: "error",
      event: "gateway_start_failed",
      message: error instanceof Error ? error.message : String(error),
    }),
  )
  process.exit(1)
})
