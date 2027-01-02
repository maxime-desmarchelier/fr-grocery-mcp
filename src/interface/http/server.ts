// MCP over Streamable HTTP, for an agent that does not run on the same machine as Chrome.
// Stateless: one MCP server per request, all sharing the same retailers, hence the same Chrome queue.
// No authentication: whoever reaches the port uses the retailer sessions. Restrict access with the network.

import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { StoreRegistry } from "../../application/store-registry.ts";
import { createServer } from "../mcp/server.ts";

export const MCP_PATH = "/mcp";
export const HEALTH_PATH = "/healthz";

export interface HttpServerOptions {
  /** Host names (without port) accepted in the Host header, in addition to the loopback ones. */
  readonly allowedHosts?: readonly string[];
}

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

function reply(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ message }));
}

/** Host name of the Host header, without its port. */
function hostName(req: IncomingMessage): string | null {
  try {
    return new URL(`http://${req.headers.host}`).hostname;
  } catch {
    return null;
  }
}

async function handleMcp(registry: StoreRegistry, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const server = createServer(registry);
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  res.on("close", () => {
    server.close().catch((error: unknown) => console.error("MCP server close failed:", error));
  });
  // The SDK class declares its optional callbacks without `exactOptionalPropertyTypes` in mind.
  await server.connect(transport as Transport);
  await transport.handleRequest(req, res);
}

export function createMcpHttpServer(registry: StoreRegistry, options: HttpServerOptions = {}): Server {
  const hosts = new Set([...LOOPBACK, ...(options.allowedHosts ?? [])]);
  return createHttpServer((req, res) => {
    const path = req.url?.split("?")[0];
    // The process is up. Chrome and the sessions are checked by list_stores, not by a probe.
    if (path === HEALTH_PATH) return reply(res, 200, "ok");
    if (path !== MCP_PATH) return reply(res, 404, "Not found");
    // A web page must not drive the cart: DNS rebinding (Host) and cross-origin requests (Origin) are refused.
    const host = hostName(req);
    if (host === null || !hosts.has(host) || req.headers.origin !== undefined) return reply(res, 403, "Forbidden");
    if (req.method !== "POST") {
      res.setHeader("allow", "POST");
      return reply(res, 405, "Method not allowed");
    }
    handleMcp(registry, req, res).catch((error: unknown) => {
      console.error("MCP request failed:", error);
      if (res.headersSent) res.destroy();
      else reply(res, 500, "Internal error");
    });
  });
}
