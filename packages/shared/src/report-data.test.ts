/**
 * P1 — extractReportData contract (docs/roadmap/p1-bugzar-mcp.md Phase 1).
 *
 * Round-trip fixtures (`__fixtures__/report-{gzip,identity}.html`) are captured
 * output of the REAL sdk `exportReportHtml` (see
 * scripts/gen-p1-fixtures.mjs-equivalent generation, run against the built
 * dist/export.js) — not a hand-written lookalike — so a format change in
 * export.ts's `buildHtml` breaks these tests too. The identity fixture was
 * captured by hiding `globalThis.CompressionStream` for one real call, forcing
 * buildHtml's own fallback branch rather than reimplementing it.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractReportData } from './report-data';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url)), 'utf-8');

describe('extractReportData — non-report inputs return null (never throw)', () => {
  it('returns null for HTML without a bugzar-data block', async () => {
    await expect(extractReportData('<!doctype html><p>hello</p>')).resolves.toBeNull();
  });

  it('returns null for an empty string', async () => {
    await expect(extractReportData('')).resolves.toBeNull();
  });
});

describe('extractReportData — behavioral contract (P1 implement pass)', () => {
  it('round-trips a gzip-encoded report built by sdk buildHtml (default path)', async () => {
    const data = await extractReportData(fixture('report-gzip.html'));
    expect(data).not.toBeNull();
  });

  it('round-trips an identity-encoded report (no CompressionStream fallback)', async () => {
    const data = await extractReportData(fixture('report-identity.html'));
    expect(data).not.toBeNull();
  });

  it('extracted data carries meta/console/network/events fields of the original bundle', async () => {
    const data = (await extractReportData(fixture('report-gzip.html'))) as Record<string, unknown>;
    expect(data.meta).toMatchObject({ url: 'https://app.example.com/checkout', durationMs: 3000 });
    expect(data.console).toHaveLength(1);
    expect((data.console as Array<{ level: string }>)[0]?.level).toBe('error');
    expect(data.network).toHaveLength(1);
    expect((data.network as Array<{ status: number }>)[0]?.status).toBe(500);
    expect(Array.isArray(data.events)).toBe(true);
    expect((data.events as unknown[]).length).toBeGreaterThan(0);
  });

  it('gzip and identity fixtures (same source bundle) extract to equivalent data', async () => {
    const gz = await extractReportData(fixture('report-gzip.html'));
    const id = await extractReportData(fixture('report-identity.html'));
    expect(gz).toEqual(id);
  });

  it('returns null for a bugzar-data block with corrupt base64', async () => {
    const html = fixture('report-gzip.html').replace(
      /(id="bugzar-data"[^>]*>)[^<]*/,
      '$1not-valid-base64!!!',
    );
    await expect(extractReportData(html)).resolves.toBeNull();
  });

  it('truncated gzip payload resolves to null WITHOUT an orphaned unhandled rejection', async () => {
    // A real gzip stream cut mid-way — DecompressionStream rejects on both the
    // write/close side and the read side. Both must be observed (see gunzip's
    // Promise.all) or Node's unhandledRejection kills a long-lived host process
    // (e.g. @bugzar/mcp's stdio server) even though this function itself
    // resolves correctly.
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    void writer.write(new TextEncoder().encode(JSON.stringify({ meta: 'x'.repeat(500) })));
    void writer.close();
    const full = new Uint8Array(await new Response(cs.readable).arrayBuffer());
    const truncated = full.slice(0, Math.floor(full.length / 2));
    let bin = '';
    for (const b of truncated) bin += String.fromCharCode(b);
    const html = `<script type="application/json" id="bugzar-data" data-encoding="gzip">${btoa(bin)}</script>`;

    const unhandled: unknown[] = [];
    const onUnhandledRejection = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      await expect(extractReportData(html)).resolves.toBeNull();
      // Let any orphaned rejection surface before asserting on it.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  it('returns null for a valid-base64 block whose payload is not valid JSON', async () => {
    const notJson = Buffer.from('not json at all').toString('base64');
    const html = `<script type="application/json" id="bugzar-data" data-encoding="identity">${notJson}</script>`;
    await expect(extractReportData(html)).resolves.toBeNull();
  });

  it('ignores a decoy script tag and anchors on id="bugzar-data" exactly once', async () => {
    const decoy = '<script type="application/json" id="something-else">{"trap":true}</script>';
    const data = (await extractReportData(decoy + fixture('report-gzip.html'))) as Record<
      string,
      unknown
    >;
    expect(data).not.toEqual({ trap: true });
    expect(data.meta).toMatchObject({ url: 'https://app.example.com/checkout' });
  });

  it('redacted values in the original bundle survive extraction verbatim ([REDACTED])', async () => {
    const data = (await extractReportData(fixture('report-gzip.html'))) as Record<string, unknown>;
    const req = (data.network as Array<{ requestHeaders: Record<string, string> }>)[0];
    expect(req?.requestHeaders.authorization).toBe('Bearer [REDACTED]');
  });
});
