// Real-binary stdio smoke test (docs/roadmap/p1-bugzar-mcp.md DoD). Spawns the
// ACTUAL built dist/cli.js as a child process over a real StdioClientTransport
// -- not the in-process InMemoryTransport the unit/integration tests use --
// the same way Claude Code or any other MCP client would connect. Run after
// building: `pnpm --filter @bugzar/mcp build && pnpm --filter @bugzar/mcp smoke`.

import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const FIXTURE = fileURLToPath(
  new URL('../../shared/src/__fixtures__/report-gzip.html', import.meta.url),
);

const transport = new StdioClientTransport({ command: 'node', args: [CLI] });
const client = new Client({ name: 'smoke-client', version: '0.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
const names = tools.map((t) => t.name).sort();
console.log('tools:', names.join(', '));
if (names.length !== 7) throw new Error(`expected 7 tools, got ${names.length}`);

const opened = await client.callTool({ name: 'open_report', arguments: { path: FIXTURE } });
const openedText = opened.content[0]?.text;
if (typeof openedText !== 'string') throw new Error('open_report did not return text content');
console.log('open_report:', openedText);
const { handle } = JSON.parse(openedText);

const steps = await client.callTool({ name: 'get_repro_steps', arguments: { handle } });
console.log('get_repro_steps:\n', steps.content[0]?.text);

const ai = await client.callTool({ name: 'get_ai_context', arguments: { handle } });
const aiText = ai.content[0]?.text;
if (typeof aiText !== 'string' || !aiText.startsWith('# Bug report')) {
  throw new Error('get_ai_context did not return the expected curated markdown');
}
console.log('get_ai_context (first 200 chars):', aiText.slice(0, 200));

await client.close();
console.log('SMOKE OK');
