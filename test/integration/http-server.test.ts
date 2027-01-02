// MCP over HTTP with a real MCP client, on a simulated retailer.

import assert from "node:assert/strict";
import { once } from "node:events";
import { type IncomingHttpHeaders, type OutgoingHttpHeaders, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ShoppingService } from "../../src/application/shopping-service.ts";
import { StoreRegistry } from "../../src/application/store-registry.ts";
import { InMemoryStore } from "../../src/infrastructure/retailers/memory/in-memory-store.ts";
import { createMcpHttpServer } from "../../src/interface/http/server.ts";
import { SERVER_NAME } from "../../src/interface/mcp/server.ts";
import { CATALOGUE, SPAGHETTI } from "../support/catalogue.ts";

const INITIALIZE = JSON.stringify({
  id: 1,
  jsonrpc: "2.0",
  method: "initialize",
  params: { capabilities: {}, clientInfo: { name: "test", version: "0" }, protocolVersion: "2025-06-18" },
});

describe("MCP server (HTTP)", () => {
  let server: Server;
  let port: number;

  before(async () => {
    const service = new ShoppingService(new InMemoryStore(CATALOGUE), { sleep: async () => {} });
    const registry = new StoreRegistry([{ id: "superu", name: "Super U", service }]);
    server = createMcpHttpServer(registry, { allowedHosts: ["grocery.example"] });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    port = (server.address() as AddressInfo).port;
  });

  after(() => {
    server.close();
    server.closeAllConnections();
  });

  const connect = async () => {
    const client = new Client({ name: "test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)) as unknown as Transport,
    );
    return client;
  };

  /** Raw request: fetch forbids choosing the Host header. */
  const send = (method: string, path: string, headers: OutgoingHttpHeaders = {}, body = "") =>
    new Promise<{ headers: IncomingHttpHeaders; status: number | undefined }>((resolve, reject) => {
      const json = { accept: "application/json, text/event-stream", "content-type": "application/json" };
      const req = request({ headers: { ...json, ...headers }, host: "127.0.0.1", method, path, port }, (res) => {
        res.resume();
        res.on("end", () => resolve({ headers: res.headers, status: res.statusCode }));
      });
      req.on("error", reject);
      req.end(body);
    });

  it("serves the tools, the cart being shared between clients", async () => {
    const [first, second] = [await connect(), await connect()];
    assert.equal(first.getServerVersion()?.name, SERVER_NAME);
    assert.ok((await first.listTools()).tools.some((t) => t.name === "add_to_cart"));
    await first.callTool({ arguments: { product_id: SPAGHETTI.id, store: "superu" }, name: "add_to_cart" });
    const cart = await second.callTool({ arguments: { store: "superu" }, name: "get_cart" });
    assert.equal((cart.structuredContent as { lines: unknown[] }).lines.length, 1);
    await Promise.all([first.close(), second.close()]);
  });

  it("accepts the configured host names only, and never a web page", async () => {
    const status = async (headers: OutgoingHttpHeaders) => (await send("POST", "/mcp", headers, INITIALIZE)).status;
    assert.equal(await status({ host: `grocery.example:${port}` }), 200);
    assert.equal(await status({ host: "evil.example" }), 403);
    assert.equal(await status({ host: "not a host" }), 403);
    assert.equal(await status({ origin: "https://evil.example" }), 403);
  });

  it("health probe, unknown path, refused method, unreadable body", async () => {
    assert.equal((await send("GET", "/healthz", { host: "10.0.0.1" })).status, 200);
    assert.equal((await send("GET", "/")).status, 404);
    const get = await send("GET", "/mcp");
    assert.deepEqual([get.status, get.headers.allow], [405, "POST"]);
    assert.equal((await send("POST", "/mcp", {}, "{")).status, 400);
  });
});
