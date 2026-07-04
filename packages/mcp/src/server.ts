// Server assembly (docs/roadmap/p1-bugzar-mcp.md Phase 3). Separate from cli.ts
// so tests can create a server and connect it via an in-memory transport
// instead of stdio.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ReportStore } from './reports';
import { createToolDefinitions } from './tool-definitions';

export const SERVER_NAME = 'bugzar-mcp';
export const SERVER_VERSION = '0.1.0';

/** Build a fresh McpServer with its own ReportStore and all 7 tools registered. */
export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const store = new ReportStore();

  for (const tool of createToolDefinitions(store)) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema },
      tool.handler,
    );
  }

  return server;
}
