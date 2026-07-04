/**
 * Unit-level tool handler tests (docs/roadmap/p1-bugzar-mcp.md Phase 3 DoD).
 * Calls handlers directly (no transport) against the real fixture shared with
 * report-data.test.ts — the SAME captured sdk buildHtml output, not a
 * hand-written lookalike.
 */

import { fileURLToPath } from 'node:url';
import { formatSessionForAI } from '@bugzar/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReportStore } from '../reports';
import { createToolDefinitions, type ToolDefinition } from '../tool-definitions';

const FIXTURE_PATH = fileURLToPath(
  new URL('../../../shared/src/__fixtures__/report-gzip.html', import.meta.url),
);

const textOf = (result: Awaited<ReturnType<ToolDefinition['handler']>>): string => {
  const first = result.content[0];
  if (!first || first.type !== 'text') throw new Error('expected a text content item');
  return first.text;
};

const jsonOf = (result: Awaited<ReturnType<ToolDefinition['handler']>>): unknown =>
  JSON.parse(textOf(result));

describe('mcp tool handlers', () => {
  let tools: Record<string, ToolDefinition>;
  let handle: string;

  beforeEach(async () => {
    const store = new ReportStore();
    tools = Object.fromEntries(createToolDefinitions(store).map((t) => [t.name, t]));
    const opened = jsonOf(
      await (tools.open_report as ToolDefinition).handler({ path: FIXTURE_PATH }),
    ) as { handle: string };
    handle = opened.handle;
  });

  it('exposes exactly the 7 documented tools', () => {
    expect(Object.keys(tools).sort()).toEqual(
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

  it('open_report returns a diagnostic summary from the real fixture', async () => {
    const summary = jsonOf(
      await (tools.open_report as ToolDefinition).handler({ path: FIXTURE_PATH }),
    ) as { url: string; severity: string; errorCount: number; failedCount: number };
    expect(summary.url).toBe('https://app.example.com/checkout');
    expect(summary.severity).toBe('error');
    expect(summary.errorCount).toBe(1);
    expect(summary.failedCount).toBe(1);
  });

  it('open_report rejects a non-report file (never crashes)', async () => {
    const result = await (tools.open_report as ToolDefinition).handler({
      path: fileURLToPath(new URL('./tool-definitions.test.ts', import.meta.url)),
    });
    expect(result.isError).toBe(true);
  });

  it('get_repro_steps returns at least one numbered step for the fixture', async () => {
    const result = await (tools.get_repro_steps as ToolDefinition).handler({ handle });
    const out = textOf(result);
    expect(out).toContain('1. Click');
    expect(out).toMatch(/Observed:/);
  });

  it('get_console_errors lists the captured error with top stack frames', async () => {
    const errors = jsonOf(
      await (tools.get_console_errors as ToolDefinition).handler({ handle }),
    ) as Array<{ message: string; stack: string[] }>;
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('Cannot read properties of undefined');
    expect(errors[0]?.stack?.length).toBeGreaterThan(0);
  });

  it('get_console_errors respects the limit argument', async () => {
    const errors = jsonOf(
      await (tools.get_console_errors as ToolDefinition).handler({ handle, limit: 0 }),
    ) as unknown[];
    expect(errors).toHaveLength(0);
  });

  it('get_failed_requests lists the failing checkout request', async () => {
    const failed = jsonOf(
      await (tools.get_failed_requests as ToolDefinition).handler({ handle }),
    ) as Array<{ headline: string; status: number; index: number }>;
    expect(failed).toHaveLength(1);
    expect(failed[0]?.status).toBe(500);
    expect(failed[0]?.headline).toContain('/api/checkout');
  });

  it('get_network_request returns the full (already-redacted) request detail', async () => {
    const failed = jsonOf(
      await (tools.get_failed_requests as ToolDefinition).handler({ handle }),
    ) as Array<{ index: number }>;
    const detail = jsonOf(
      await (tools.get_network_request as ToolDefinition).handler({
        handle,
        index: failed[0]?.index,
      }),
    ) as { requestHeaders: Record<string, string>; requestBody: string };
    expect(detail.requestHeaders.authorization).toBe('Bearer [REDACTED]');
    expect(detail.requestBody).toContain('cartId');
  });

  it('get_network_request errors clearly on an out-of-range index', async () => {
    const result = await (tools.get_network_request as ToolDefinition).handler({
      handle,
      index: 999,
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no network entry/i);
  });

  it('get_system_info surfaces the env line and vitals', async () => {
    const info = jsonOf(await (tools.get_system_info as ToolDefinition).handler({ handle })) as {
      env: string;
      vitals: { lcp: number };
    };
    expect(info.env).toContain('macOS');
    expect(info.vitals.lcp).toBe(1200);
  });

  it("get_ai_context matches the SAME output as viewer's formatSessionForAI wiring", async () => {
    const store = new ReportStore();
    const tools2 = Object.fromEntries(createToolDefinitions(store).map((t) => [t.name, t]));
    const opened = jsonOf(
      await (tools2.open_report as ToolDefinition).handler({ path: FIXTURE_PATH }),
    ) as { handle: string };
    const fromTool = textOf(
      await (tools2.get_ai_context as ToolDefinition).handler({ handle: opened.handle }),
    );

    // Reconstruct the exact viewer wiring (SessionView.tsx) independently and
    // compare — the tool must produce byte-identical output, not "similar".
    const { extractReportData } = await import('@bugzar/shared');
    const { extractReproSteps, reproStepText } = await import('@bugzar/shared');
    const html = await (await import('node:fs/promises')).readFile(FIXTURE_PATH, 'utf-8');
    const data = (await extractReportData(html)) as Parameters<typeof formatSessionForAI>[0];
    const steps = reproStepText(extractReproSteps(data));
    const direct = formatSessionForAI(data, steps.length ? { reproSteps: steps } : {});

    expect(fromTool).toBe(direct);
  });

  it('unknown handle produces a clear tool error, not a crash', async () => {
    const result = await (tools.get_repro_steps as ToolDefinition).handler({
      handle: 'nonexistent',
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no open report/i);
  });
});
