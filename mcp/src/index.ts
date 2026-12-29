import { validateEnv } from "./config/env";
import { connectDatabase, disconnectDatabase } from "./db/connection";
import { createMcpServer } from "./server";
import { startStdioTransport } from "./transport/stdio";
import { startSseTransport } from "./transport/sse";
import { resolveUserId } from "./auth/token-resolver";
import { logger } from "./utils/logger";

async function main(): Promise<void> {
  const env = validateEnv();

  await connectDatabase(env.MONGODB_URI);

  let closeTransport: () => Promise<void>;
  if (env.MCP_TRANSPORT === "stdio") {
    const userId = resolveUserId("stdio");
    const server = createMcpServer(userId);
    await startStdioTransport(server);
    closeTransport = () => server.close();
  } else {
    const transport = await startSseTransport(createMcpServer, env.MCP_PORT);
    closeTransport = () => transport.close();
  }

  const shutdown = async () => {
    logger.info("Shutting down MCP server...");
    await closeTransport();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error("MCP STARTUP ERROR:", error);
  process.exit(1);
});
