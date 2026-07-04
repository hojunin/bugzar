/**
 * Full-transport integration test (docs/roadmap/p1-bugzar-mcp.md Phase 3 DoD):
 * a real Client <-> Server pair over InMemoryTransport, not direct handler
 * calls — proves the server actually advertises and dispatches the 7 tools
 * the way a real MCP client would see them.
 */

import { fileURLToPath } from 'node:url';
import { formatSessionForAI } from '@bugzar/shared';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '../server';

const FIXTURE_PATH = fileURLToPath(
  new URL('../../../shared/src/__fixtures__/report-gzip.html', import.meta.url),
);

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string => {
  const content = result.content as Array<{ type: string; text?: string }>;
  const first = content[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('expected a text content item');
  }
  return first.text;
};

describe('bugzar-mcp server (real transport)', () => {
  let client: Client;

  beforeEach(async () => {
    const server = createServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'test-client', version: '0.0.0' });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  });

  afterEach(async () => {
    await client.close();
  });

  it('advertises exactly the 7 documented tools via tools/list', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'open_report',
        'get_repro_steps',
        'get_console_errors',
        'get_failed_requests',
        'get_network_request',
        'get_system_info',
        'get_ai_context',
      ].sort(),
    );
  });

  it('open_report -> get_repro_steps returns at least one step over the real transport', async () => {
    const opened = await client.callTool({
      name: 'open_report',
      arguments: { path: FIXTURE_PATH },
    });
    const { handle } = JSON.parse(textOf(opened)) as { handle: string };

    const steps = await client.callTool({ name: 'get_repro_steps', arguments: { handle } });
    expect(textOf(steps)).toMatch(/^1\. Click/);
  });

  it('get_ai_context over the real transport matches formatSessionForAI directly', async () => {
    const opened = await client.callTool({
      name: 'open_report',
      arguments: { path: FIXTURE_PATH },
    });
    const { handle } = JSON.parse(textOf(opened)) as { handle: string };

    const aiContext = await client.callTool({ name: 'get_ai_context', arguments: { handle } });

    const { extractReportData, extractReproSteps, reproStepText } = await import('@bugzar/shared');
    const html = await (await import('node:fs/promises')).readFile(FIXTURE_PATH, 'utf-8');
    const data = (await extractReportData(html)) as Parameters<typeof formatSessionForAI>[0];
    const steps = reproStepText(extractReproSteps(data));
    const direct = formatSessionForAI(data, steps.length ? { reproSteps: steps } : {});

    expect(textOf(aiContext)).toBe(direct);
  });

  it('an unknown tool name comes back as a tool error, not a thrown protocol exception', async () => {
    const result = await client.callTool({ name: 'not_a_real_tool', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/not found/i);
  });

  it('a thrown handler error round-trips as an MCP tool error, not a connection drop', async () => {
    const result = await client.callTool({
      name: 'get_repro_steps',
      arguments: { handle: 'nonexistent' },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no open report/i);

    // The connection is still alive after an error result.
    const { tools } = await client.listTools();
    expect(tools.length).toBe(7);
  });
});
