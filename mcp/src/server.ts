import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAllTools } from "./tools";
import { registerAllResources } from "./resources";

export function createMcpServer(userId: string): McpServer {
  const getUserId = (): string => userId;
  const server = new McpServer({
    name: "wealthwise-mcp",
    version: "1.0.0",
  });

  registerAllTools(server, getUserId);
  registerAllResources(server, getUserId);

  return server;
}
