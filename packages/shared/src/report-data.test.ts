/**
 * P1 — extractReportData contract (docs/roadmap/p1-bugzar-mcp.md Phase 1).
 *
 * The module is a SHELL today (always null), so behavioral assertions are
 * `it.todo` — flip each to `it` during the implement pass. The item's DoD is
 * "todo 0, all green". Round-trip cases MUST build their fixture through the
 * real sdk `buildHtml` (via a captured fixture or direct import), never a
 * hand-written lookalike, so a format change breaks these tests too.
 */

import { describe, expect, it } from 'vitest';
import { extractReportData } from './report-data';

describe('extractReportData — non-report inputs return null (never throw)', () => {
  it('returns null for HTML without a bugzar-data block', async () => {
    await expect(extractReportData('<!doctype html><p>hello</p>')).resolves.toBeNull();
  });

  it('returns null for an empty string', async () => {
    await expect(extractReportData('')).resolves.toBeNull();
  });
});

describe('extractReportData — behavioral contract (P1 implement pass)', () => {
  it.todo('round-trips a gzip-encoded report built by sdk buildHtml (default path)');
  it.todo('round-trips an identity-encoded report (no CompressionStream fallback)');
  it.todo('extracted data carries meta/console/network/events fields of the original bundle');
  it.todo('returns null for a bugzar-data block with corrupt base64');
  it.todo('returns null for a valid-base64 block whose payload is not valid JSON');
  it.todo('ignores a decoy script tag and anchors on id="bugzar-data" exactly once');
  it.todo('redacted values in the original bundle survive extraction verbatim ([REDACTED])');
});
