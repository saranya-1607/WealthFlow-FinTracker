import type { AddressInfo } from "node:net";
import jwt from "jsonwebtoken";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startSseTransport } from "../../transport/sse";
import type { SseTransportHandle } from "../../transport/sse";

function createTestServer(userId: string): McpServer {
  const server = new McpServer({ name: "sse-isolation-test", version: "1.0.0" });
  server.tool(
    "list_goals",
    "Return test data scoped to the authenticated user",
    {},
    async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify([{ name: `${userId}-only goal` }]),
        },
      ],
    })
  );
  return server;
}

describe("SSE transport session isolation", () => {
  let transport: SseTransportHandle;
  const clients: Client[] = [];
  const openConnections: Array<() => Promise<void>> = [];

  beforeAll(async () => {
    transport = await startSseTransport(createTestServer, 0);
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
    await Promise.all(openConnections.splice(0).map((disconnect) => disconnect()));
  });

  afterAll(async () => {
    await transport.close();
  });

  function baseUrl(): string {
    const address = transport.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  function tokenFor(userId: string): string {
    return jwt.sign({ userId }, process.env.JWT_SECRET!, { expiresIn: "1h" });
  }

  async function connectClient(userId: string): Promise<Client> {
    const client = new Client({ name: "sse-isolation-test", version: "1.0.0" }, { capabilities: {} });
    const clientTransport = new SSEClientTransport(new URL(`${baseUrl()}/sse`), {
      requestInit: { headers: { Authorization: `Bearer ${tokenFor(userId)}` } },
    });
    await client.connect(clientTransport);
    clients.push(client);
    return client;
  }

  async function openRawSession(
    userId: string
  ): Promise<{ sessionId: string; disconnect: () => Promise<void> }> {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl()}/sse`, {
      headers: { Authorization: `Bearer ${tokenFor(userId)}` },
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    openConnections.push(async () => {
      controller.abort();
      await reader.cancel().catch(() => undefined);
    });

    const decoder = new TextDecoder();
    let data = "";
    while (!data.includes("event: endpoint")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("SSE endpoint event was not received");
      data += decoder.decode(value, { stream: true });
    }

    const endpoint = data.match(/event: endpoint\s+data: .*sessionId=([^\r\n&]+)/);
    if (!endpoint) throw new Error("SSE endpoint did not include a session ID");
    const sessionId = decodeURIComponent(endpoint[1]);
    return {
      sessionId,
      disconnect: async () => {
        controller.abort();
        await reader.cancel().catch(() => undefined);
      },
    };
  }

  async function postToSession(sessionId: string, authorization?: string): Promise<Response> {
    return fetch(`${baseUrl()}/messages?sessionId=${encodeURIComponent(sessionId)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
  }

  it("isolates concurrent users during tool discovery and execution", async () => {
    const userA = "user-a";
    const userB = "user-b";

    const [clientA, clientB] = await Promise.all([connectClient(userA), connectClient(userB)]);
    const [toolsA, toolsB] = await Promise.all([clientA.listTools(), clientB.listTools()]);
    expect(toolsA.tools.some((tool) => tool.name === "list_goals")).toBe(true);
    expect(toolsB.tools.some((tool) => tool.name === "list_goals")).toBe(true);

    const [resultA, resultB] = await Promise.all([
      clientA.callTool({ name: "list_goals", arguments: {} }),
      clientB.callTool({ name: "list_goals", arguments: {} }),
    ]);
    const goalsA = JSON.parse((resultA.content[0] as { text: string }).text) as Array<{
      name: string;
    }>;
    const goalsB = JSON.parse((resultB.content[0] as { text: string }).text) as Array<{
      name: string;
    }>;
    expect(goalsA.map((goal) => goal.name)).toEqual(["user-a-only goal"]);
    expect(goalsB.map((goal) => goal.name)).toEqual(["user-b-only goal"]);
  });

  it("rejects missing and invalid authentication on SSE and messages", async () => {
    const missingSse = await fetch(`${baseUrl()}/sse`);
    const invalidSse = await fetch(`${baseUrl()}/sse`, {
      headers: { Authorization: "Bearer invalid-token" },
    });
    expect(missingSse.status).toBe(401);
    expect(invalidSse.status).toBe(401);

    const userId = "authenticated-user";
    const session = await openRawSession(userId);
    expect((await postToSession(session.sessionId)).status).toBe(401);
    expect((await postToSession(session.sessionId, "Bearer invalid-token")).status).toBe(401);
  });

  it("rejects a valid user's POST to another user's session", async () => {
    const userA = "user-a";
    const userB = "user-b";
    const sessionB = await openRawSession(userB);

    const response = await postToSession(sessionB.sessionId, `Bearer ${tokenFor(userA)}`);
    expect(response.status).toBe(403);
  });

  it("removes sessions when their SSE connection is disconnected", async () => {
    const userId = "disconnected-user";
    const session = await openRawSession(userId);
    await session.disconnect();

    let response: Response | undefined;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      response = await postToSession(session.sessionId, `Bearer ${tokenFor(userId)}`);
      if (response.status === 404) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    expect(response?.status).toBe(404);
  });
});
