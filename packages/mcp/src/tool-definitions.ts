// The 7 MCP tools (docs/roadmap/p1-bugzar-mcp.md Phase 3). Every tool reuses
// @bugzar/shared's existing derivation/curation logic — none of this
// reimplements diagnostics, repro-step extraction, or Copy for AI curation.
// Handlers are plain async functions (store, args) => MCP content, so they're
// testable directly without a live transport.

import {
  deriveDiagnostics,
  envLine,
  extractReproSteps,
  formatSessionForAI,
  isFailedRequest,
  type NetworkEntryPayload,
  type ReportData,
  reproStepText,
  requestHeadline,
} from '@bugzar/shared';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ReportStore } from './reports';

export type ToolContent = CallToolResult;

const text = (s: string): ToolContent => ({ content: [{ type: 'text', text: s }] });
const json = (v: unknown): ToolContent => text(JSON.stringify(v, null, 2));

const handleSchema = { handle: z.string().describe('Report handle returned by open_report') };
const limitSchema = {
  limit: z.number().int().positive().optional().describe('Max items to return (default 20)'),
};

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, z.ZodTypeAny>;
  handler: (args: Record<string, unknown>) => Promise<ToolContent>;
}

/**
 * Catches a thrown error and turns it into an `isError` tool result. The MCP
 * server dispatch layer does this too, but handlers are also called directly
 * in tests (bypassing the transport) — this makes error behavior identical
 * either way, rather than depending on which caller happens to catch it.
 */
function safe(
  handler: (args: Record<string, unknown>) => Promise<ToolContent>,
): (args: Record<string, unknown>) => Promise<ToolContent> {
  return async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      return { ...text(err instanceof Error ? err.message : String(err)), isError: true };
    }
  };
}

/** Build the tool set against a given store (one per server/test instance). */
export function createToolDefinitions(store: ReportStore): ToolDefinition[] {
  const getData = (handle: string): ReportData => store.get(handle) as ReportData;

  const definitions: ToolDefinition[] = [
    {
      name: 'open_report',
      description:
        'Open a Bugzar report — a local self-contained HTML file by default (path), or a URL (explicit opt-in only, no automatic network access). Returns a handle plus a diagnostic summary (headline, error/failed counts, URL, duration).',
      inputSchema: {
        path: z.string().optional().describe('Local file path to a Bugzar report HTML file'),
        url: z
          .string()
          .optional()
          .describe(
            'URL to fetch the report from (explicit opt-in — network access only happens if you pass this)',
          ),
      },
      handler: async (args) => {
        const path = args.path as string | undefined;
        const url = args.url as string | undefined;
        const { handle, data } = await store.open({
          ...(path !== undefined ? { path } : {}),
          ...(url !== undefined ? { url } : {}),
        });
        const d = deriveDiagnostics(data);
        return json({
          handle,
          url: d.url,
          durationMs: d.durationMs,
          severity: d.severity,
          headline: d.headline,
          errorCount: d.errorCount,
          failedCount: d.failedCount,
        });
      },
    },
    {
      name: 'get_repro_steps',
      description:
        'Get the automatically synthesized reproduction steps for an open report — the same deterministic steps shown in the Steps panel, ending on the observed failure.',
      inputSchema: { ...handleSchema },
      handler: async (args) => {
        const data = getData(args.handle as string);
        const steps = extractReproSteps(data);
        if (!steps.length) return text('No reproduction steps were captured for this report.');
        return text(
          reproStepText(steps)
            .map((s, i) => `${i + 1}. ${s}`)
            .join('\n'),
        );
      },
    },
    {
      name: 'get_console_errors',
      description:
        'List captured console errors (message + top stack frames), most recent capped by `limit` (default 20).',
      inputSchema: { ...handleSchema, ...limitSchema },
      handler: async (args) => {
        const data = getData(args.handle as string);
        const limit = (args.limit as number | undefined) ?? 20;
        const errors = data.console.filter((c) => c.level === 'error').slice(0, limit);
        return json(
          errors.map((e) => ({
            tFromStart: e.tFromStart,
            message: e.args.join(' ').split('\n')[0],
            stack: e.stack?.split('\n').slice(0, 4),
          })),
        );
      },
    },
    {
      name: 'get_failed_requests',
      description:
        'List failed network requests (status >= 400 or transport error), most recent capped by `limit` (default 20).',
      inputSchema: { ...handleSchema, ...limitSchema },
      handler: async (args) => {
        const data = getData(args.handle as string);
        const limit = (args.limit as number | undefined) ?? 20;
        const failed = data.network.filter(isFailedRequest).slice(0, limit);
        return json(
          failed.map((n: NetworkEntryPayload, i: number) => ({
            index: data.network.indexOf(n),
            tFromStart: n.tFromStart,
            headline: requestHeadline(n),
            method: n.method,
            url: n.url,
            status: n.status,
            durationMs: n.durationMs,
          })),
        );
      },
    },
    {
      name: 'get_network_request',
      description:
        'Get full detail for one network request by its index in the report (use get_failed_requests to find an index) — including request/response headers and bodies (already redacted at capture time).',
      inputSchema: {
        ...handleSchema,
        index: z.number().int().nonnegative().describe("Index into the report's network entries"),
      },
      handler: async (args) => {
        const data = getData(args.handle as string);
        const index = args.index as number;
        const entry = data.network[index];
        if (!entry) {
          throw new Error(`No network entry at index ${index} (have ${data.network.length}).`);
        }
        return json(entry);
      },
    },
    {
      name: 'get_system_info',
      description:
        'Get captured system info (browser/OS/viewport/connection) and Web Vitals for an open report.',
      inputSchema: { ...handleSchema },
      handler: async (args) => {
        const data = getData(args.handle as string);
        return json({
          env: envLine(data.system, data.meta),
          system: data.system,
          vitals: data.vitals,
        });
      },
    },
    {
      name: 'get_ai_context',
      description:
        'Get the curated, symptom-first Markdown debug context for an open report — the SAME output the report\'s "Copy for AI" button produces: failing request (payload+response), errors+stack, reproduction steps, and observed where-to-look pointers.',
      inputSchema: { ...handleSchema },
      handler: async (args) => {
        const data = getData(args.handle as string);
        const reproSteps = reproStepText(extractReproSteps(data));
        return text(formatSessionForAI(data, reproSteps.length ? { reproSteps } : {}));
      },
    },
  ];

  return definitions.map((d) => ({ ...d, handler: safe(d.handler) }));
}
