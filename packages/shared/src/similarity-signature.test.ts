/**
 * P4 — buildSimilaritySignature contract (docs/roadmap/p4-similar-ticket-dedup.md).
 * Convergence is the whole point: two captures of the SAME bug with different
 * volatile values (order ids, request ids, UUIDs, query strings, timestamps)
 * must produce the IDENTICAL signature, or a Jira search on it can't find the
 * existing ticket.
 */

import { describe, expect, it } from 'vitest';
import { buildSimilaritySignature } from './similarity-signature';

describe('buildSimilaritySignature — convergence (same bug, different volatile values)', () => {
  it('converges different numeric order ids in the console message', () => {
    const a = buildSimilaritySignature({ consoleMessage: 'Order 12345 failed to load' });
    const b = buildSimilaritySignature({ consoleMessage: 'Order 98765432 failed to load' });
    expect(a).toBe(b);
    expect(a).toBe('order # failed to load');
  });

  it('converges different numeric ids in the failing request path, ignoring the query string', () => {
    const a = buildSimilaritySignature({
      failedRequest: { method: 'get', url: '/api/orders/12345?ts=1720000000' },
    });
    const b = buildSimilaritySignature({
      failedRequest: { method: 'GET', url: '/api/orders/98765?ts=1720099999&retry=1' },
    });
    expect(a).toBe(b);
    expect(a).toBe('GET /api/orders/#');
  });

  it('converges different UUIDs to the same signature', () => {
    const a = buildSimilaritySignature({
      consoleMessage: 'session 4b1f6c1a-9e2d-4c3a-8f1e-2a6b7c8d9e0f expired',
    });
    const b = buildSimilaritySignature({
      consoleMessage: 'session a0b1c2d3-e4f5-6789-abcd-ef0123456789 expired',
    });
    expect(a).toBe(b);
    expect(a).toBe('session # expired');
  });

  it('converges a long hex hash id even without UUID dashes', () => {
    const a = buildSimilaritySignature({
      consoleMessage: 'failed to save doc 507f191e810c19729de860ea',
    });
    const b = buildSimilaritySignature({
      consoleMessage: 'failed to save doc 5f8d0d55b54764421b7156c3',
    });
    expect(a).toBe(b);
  });
});

describe('buildSimilaritySignature — composition and edge cases', () => {
  it('joins failedRequest, consoleMessage, topFrame, and title in that order', () => {
    const out = buildSimilaritySignature({
      failedRequest: { method: 'POST', url: '/api/checkout' },
      consoleMessage: 'TypeError: Cannot read total',
      topFrame: 'at CheckoutSummary (app.js:42:10)',
      title: 'Checkout crashes',
    });
    expect(out).toBe(
      'POST /api/checkout | typeerror: cannot read total | at checkoutsummary (app.js:#:#) | checkout crashes',
    );
  });

  it('omits parts that are absent rather than inserting empty separators', () => {
    const out = buildSimilaritySignature({ consoleMessage: 'boom' });
    expect(out).toBe('boom');
  });

  it('returns an empty string for empty input', () => {
    expect(buildSimilaritySignature({})).toBe('');
  });

  it('caps the signature at 128 characters', () => {
    const out = buildSimilaritySignature({ consoleMessage: 'x'.repeat(200) });
    expect(out.length).toBe(128);
  });

  it('is case-insensitive (method uppercased, everything else lowercased)', () => {
    const out = buildSimilaritySignature({ title: 'Checkout CRASHES on Submit' });
    expect(out).toBe('checkout crashes on submit');
  });

  it('a long failedRequest + consoleMessage cannot swallow topFrame and title entirely', () => {
    // Two DIFFERENT bugs must not converge to the same truncated signature just
    // because they share a long endpoint + generic message — topFrame/title are
    // exactly what disambiguates them, so each part gets its own budget rather
    // than the whole 128-char cap being spent by whichever part comes first.
    const out = buildSimilaritySignature({
      failedRequest: {
        method: 'POST',
        url: '/api/v2/orders/12345/items/summary/detail/extra/long/path',
      },
      consoleMessage:
        'Cannot read properties of undefined (reading items) at renderOrderSummaryDetail',
      topFrame: 'at OrderSummaryUniqueMarkerA (foo.js:1:1)',
      title: 'UniqueTitleMarkerA',
    });
    expect(out).toContain('ordersummaryuniquemarkera');
    expect(out).toContain('uniquetitlemarkera');
  });
});
