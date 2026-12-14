#!/usr/bin/env bun
/**
 * UMBA CODE browser MCP server (stdio).
 *
 * Add to an MCP client configuration:
 *
 *   {
 *     "mcpServers": {
 *       "umba-browser": {
 *         "command": "bun",
 *         "args": ["run", "/absolute/path/packages/browser-mcp/src/index.ts"]
 *       }
 *     }
 *   }
 *
 * The server finds the bridge token in ~/.umba-code/browser-bridge.json.
 * Override with UMBA_BRIDGE_URL (full /agent URL) and UMBA_BRIDGE_TOKEN.
 */

import { createInterface } from "node:readline"
import { BridgeClient } from "./client"
import { McpServer, MCP_SERVER_VERSION } from "./server"

const args = process.argv.slice(2)
if (args.includes("--help") || args.includes("-h")) {
  process.stdout.write(
    [
      "UMBA CODE browser MCP server",
      "",
      "Runs on stdio and speaks MCP JSON-RPC. Configure it in your MCP client; do not run it interactively.",
      "",
      "Environment:",
      "  UMBA_BRIDGE_URL    full agent WebSocket URL (default from ~/.umba-code/browser-bridge.json)",
      "  UMBA_BRIDGE_TOKEN  pairing token override",
      "  UMBA_HOME          configuration directory (default ~/.umba-code)",
      "",
    ].join("\n"),
  )
  process.exit(0)
}
if (args.includes("--version")) {
  process.stdout.write(`${MCP_SERVER_VERSION}\n`)
  process.exit(0)
}

const client = new BridgeClient()
const server = new McpServer(client)
client.start()

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
let chain: Promise<void> = Promise.resolve()

function write(line: string): void {
  process.stdout.write(`${line}\n`)
}

rl.on("line", (line: string) => {
  const trimmed = line.trim()
  if (!trimmed) return
  chain = chain
    .then(async () => {
      const responses = await server.handleMessage(trimmed)
      for (const response of responses) write(JSON.stringify(response))
    })
    .catch((error: unknown) => {
      process.stderr.write(`[umba-browser-mcp] ${error instanceof Error ? error.message : String(error)}\n`)
      write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal server error" } }))
    })
})

rl.on("close", () => {
  client.close()
  process.exit(0)
})

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0)
})

const shutdown = (): void => {
  client.close()
  rl.close()
  process.exit(0)
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
