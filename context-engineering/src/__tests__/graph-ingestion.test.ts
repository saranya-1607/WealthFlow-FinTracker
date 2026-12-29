import { createServer, type Server } from "node:http";
import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphBuilder } from "../graph/builder";
import { KnowledgeBase } from "../knowledge-base/knowledge-base";
import { KnowledgeGraph } from "../graph/knowledge-graph";

const mocks = vi.hoisted(() => ({
  construct: vi.fn(),
  ingest: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock("../ingestion/pipeline", () => ({
  IngestionPipeline: class {
    constructor(mongoUri: string) {
      mocks.construct(mongoUri);
    }

    ingest(userId: string) {
      return mocks.ingest(userId);
    }

    disconnect() {
      return mocks.disconnect();
    }
  },
}));

import { createApp } from "../index";

const jwtSecret = process.env.JWT_SECRET!;

function issueToken(userId: string): string {
  return jwt.sign({ userId }, jwtSecret, { expiresIn: "15m" });
}

function makeGraphResult(userId: string) {
  const graph = new KnowledgeGraph();
  new GraphBuilder(graph, userId).buildFromData({
    accounts: [
      {
        _id: `account-${userId}`,
        name: `Account for ${userId}`,
        type: "checking",
        balance: 100,
        currency: "USD",
        userId,
      },
    ],
    transactions: [],
    budgets: [],
    goals: [],
    categories: [],
    recurring: [],
  });

  return { graph, knowledgeBase: new KnowledgeBase() };
}

describe("authenticated graph ingestion", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not bind to a TCP port");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("rejects missing, invalid, and malformed-user authentication", async () => {
    const noToken = await fetch(`${baseUrl}/api/v1/graph/data`);
    const badToken = await fetch(`${baseUrl}/api/v1/graph/data`, {
      headers: { Authorization: "Bearer not-a-valid-token" },
    });
    const malformedUser = await fetch(`${baseUrl}/api/v1/graph/data`, {
      headers: { Authorization: `Bearer ${issueToken("demo-user")}` },
    });

    expect(noToken.status).toBe(401);
    expect(badToken.status).toBe(401);
    expect(malformedUser.status).toBe(401);
  });

  it("uses the JWT user ID and keeps concurrent users' graphs isolated", async () => {
    const userA = "64a1b2c3d4e5f67890123456";
    const userB = "64a1b2c3d4e5f67890123457";
    mocks.ingest.mockImplementation(
      (userId: string) =>
        new Promise((resolve) => {
          setTimeout(() => resolve(makeGraphResult(userId)), userId === userA ? 20 : 5);
        })
    );

    const [ingestA, ingestB] = await Promise.all([
      fetch(`${baseUrl}/api/v1/graph/ingest`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${issueToken(userA)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: userB }),
      }),
      fetch(`${baseUrl}/api/v1/graph/ingest`, {
        method: "POST",
        headers: { Authorization: `Bearer ${issueToken(userB)}` },
      }),
    ]);

    expect(ingestA.status).toBe(200);
    expect(ingestB.status).toBe(200);
    expect(mocks.construct).toHaveBeenCalledWith(process.env.MONGODB_URI);
    expect(mocks.ingest).toHaveBeenNthCalledWith(1, userA);
    expect(mocks.ingest).toHaveBeenNthCalledWith(2, userB);
    expect(mocks.disconnect).not.toHaveBeenCalled();

    const graphA = await fetch(`${baseUrl}/api/v1/graph/data`, {
      headers: { Authorization: `Bearer ${issueToken(userA)}` },
    }).then((response) => response.json());
    const graphB = await fetch(`${baseUrl}/api/v1/graph/data`, {
      headers: { Authorization: `Bearer ${issueToken(userB)}` },
    }).then((response) => response.json());

    expect(graphA.data.nodes.some((node: { label: string }) => node.label.includes(userA))).toBe(
      true
    );
    expect(graphA.data.nodes.some((node: { label: string }) => node.label.includes(userB))).toBe(
      false
    );
    expect(graphB.data.nodes.some((node: { label: string }) => node.label.includes(userB))).toBe(
      true
    );
    expect(graphB.data.nodes.some((node: { label: string }) => node.label.includes(userA))).toBe(
      false
    );
  });

  it("keeps the previous graph when ingestion fails and does not expose the error", async () => {
    const userId = "64a1b2c3d4e5f67890123458";
    mocks.ingest
      .mockResolvedValueOnce(makeGraphResult(userId))
      .mockRejectedValueOnce(new Error("connection details must not be exposed"));

    const headers = { Authorization: `Bearer ${issueToken(userId)}` };
    const firstIngest = await fetch(`${baseUrl}/api/v1/graph/ingest`, {
      method: "POST",
      headers,
    });
    const failedIngest = await fetch(`${baseUrl}/api/v1/graph/ingest`, {
      method: "POST",
      headers,
    });
    const responseText = await failedIngest.text();
    const graph = await fetch(`${baseUrl}/api/v1/graph/data`, { headers }).then((response) =>
      response.json()
    );

    expect(firstIngest.status).toBe(200);
    expect(failedIngest.status).toBe(503);
    expect(responseText).not.toContain("connection details");
    expect(graph.data.nodes.some((node: { label: string }) => node.label.includes(userId))).toBe(
      true
    );
  });
});
