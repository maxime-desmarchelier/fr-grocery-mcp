#!/usr/bin/env node
// Entry point: wires the layers and serves MCP over stdio, or over HTTP with FR_GROCERY_HTTP_PORT.
// In stdio mode, stdout is reserved for the protocol; diagnostics go to stderr.

import { once } from "node:events";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildRegistry } from "./composition.ts";
import { loadConfig } from "./config.ts";
import { CdpBrowser } from "./infrastructure/browser/cdp-browser.ts";
import { createMcpHttpServer } from "./interface/http/server.ts";
import { createServer } from "./interface/mcp/server.ts";

const config = loadConfig();
const browser = new CdpBrowser({ port: config.chromePort, timeoutMs: config.timeoutMs });
const registry = buildRegistry(config, (origin, homePath) => browser.tab(origin, homePath));

/** Starts the configured transport; returns its description and how to close it. */
async function serve(): Promise<{ readonly close: () => Promise<void>; readonly name: string }> {
  if (!config.http) {
    const server = createServer(registry);
    await server.connect(new StdioServerTransport());
    return { close: () => server.close(), name: "stdio" };
  }
  const { allowedHosts, host, port } = config.http;
  const server = createMcpHttpServer(registry, { allowedHosts });
  server.listen(port, host);
  await once(server, "listening");
  const close = async () => {
    server.close();
    server.closeAllConnections();
  };
  return { close, name: `http://${host}:${port}` };
}

const transport = await serve();
const shutdown = async () => {
  browser.close();
  await transport.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.error(
  `fr-grocery-mcp ready on ${transport.name}: ${registry.ids.join(", ")} (Chrome on port ${config.chromePort})`,
);
