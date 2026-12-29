import express from "express";
import type { AddressInfo } from "node:net";
import type { Server as HttpServer } from "node:http";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { resolveUserId } from "../auth/token-resolver";
import { logger } from "../utils/logger";

interface SseSession {
  userId: string;
  server: McpServer;
  transport: SSEServerTransport;
}

export interface SseTransportHandle {
  address(): AddressInfo | string | null;
  close(): Promise<void>;
}

export async function startSseTransport(
  createServer: (userId: string) => McpServer,
  port: number
): Promise<SseTransportHandle> {
  const app = express();
  const sessions = new Map<string, SseSession>();

  app.use((_req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization"
    );
    res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (_req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", transport: "sse" });
  });

  const closeSession = async (sessionId: string, session: SseSession): Promise<void> => {
    if (sessions.get(sessionId) !== session) return;
    sessions.delete(sessionId);
    try {
      await session.server.close();
    } catch (error) {
      logger.error({ error }, "Failed to close MCP session");
    }
  };

  app.get("/sse", (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
    let userId: string;
    try {
      userId = resolveUserId("sse", token);
    } catch (error) {
      logger.error({ error }, "SSE authentication failed");
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    try {
      const server = createServer(userId);
      const transport = new SSEServerTransport("/messages", res);
      const session: SseSession = { userId, server, transport };
      sessions.set(transport.sessionId, session);

      transport.onclose = () => {
        void closeSession(transport.sessionId, session).catch((error) => {
          logger.error({ error }, "Failed to clean up disconnected MCP session");
        });
      };

      void server.connect(transport).catch((error) => {
        logger.error({ error }, "Failed to connect SSE transport");
        void closeSession(transport.sessionId, session);
        if (!res.headersSent) res.status(500).end("Failed to establish MCP session");
        else res.end();
      });
    } catch (error) {
      logger.error({ error }, "Failed to establish SSE connection");
      if (!res.headersSent) res.status(500).json({ error: "Failed to establish MCP session" });
    }
  });

  app.post("/messages", (req, res) => {
    const sessionId =
      typeof req.query.sessionId === "string" ? req.query.sessionId : undefined;
    if (!sessionId) {
      res.status(400).json({ error: "sessionId is required" });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session) {
      res.status(404).json({ error: "MCP session not found" });
      return;
    }

    try {
      const authHeader = req.headers.authorization;
      const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
      const userId = resolveUserId("sse", token);
      if (userId !== session.userId) {
        res.status(403).json({ error: "MCP session does not belong to authenticated user" });
        return;
      }
    } catch {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    void session.transport.handlePostMessage(req, res).catch((error) => {
      logger.error({ error }, "Failed to handle MCP message");
      if (!res.headersSent) res.status(500).end("Failed to handle MCP message");
    });
  });

  const httpServer: HttpServer = app.listen(port);
  await new Promise<void>((resolve, reject) => {
    httpServer.once("listening", resolve);
    httpServer.once("error", reject);
  });
  logger.info(`MCP SSE server listening on port ${port}`);

  return {
    address: () => httpServer.address(),
    close: async () => {
      await Promise.all(
        Array.from(sessions, ([sessionId, session]) => closeSession(sessionId, session))
      );
      await new Promise<void>((resolve, reject) => {
        httpServer.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    },
  };
}
