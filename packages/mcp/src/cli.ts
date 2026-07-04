#!/usr/bin/env node
// Stdio entry point — `npx @bugzar/mcp` / `claude mcp add bugzar -- npx -y @bugzar/mcp`.

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server';

const server = createServer();
const transport = new StdioServerTransport();
await server.connect(transport);
