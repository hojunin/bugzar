// @vitest-environment happy-dom
/**
 * Core Web Vitals capture contract.
 *
 * happy-dom ships no PerformanceObserver, so we stub one that records each
 * observed entry type and lets the test emit entries through the captured
 * callbacks — same approach as resource-timing.test.ts. Pins the accumulation
 * rules: LCP latest-wins, CLS sums (minus recent-input shifts), INP keeps the
 * worst interaction, TTFB reads the navigation entry, and everything degrades
 * to `{}` without an observer.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetForTests, flushVitals, installVitalsPatch } from '../vitals-patch';

type POCallback = (list: { getEntries: () => unknown[] }) => void;

let callbacks: Record<string, POCallback> = {};
let observeOpts: Array<{ type?: string; buffered?: boolean }> = [];
let disconnected: string[] = [];

class MockPerformanceObserver {
  private cb: POCallback;
  private type = '';
  constructor(cb: POCallback) {
    this.cb = cb;
  }
  observe(opts: { type?: string; buffered?: boolean }): void {
    this.type = opts.type ?? '';
    callbacks[this.type] = this.cb;
    observeOpts.push(opts);
  }
  disconnect(): void {
    disconnected.push(this.type);
  }
}

const emit = (type: string, entries: unknown[]): void => {
  callbacks[type]?.({ getEntries: () => entries });
};

beforeEach(() => {
  _resetForTests();
  callbacks = {};
  observeOpts = [];
  disconnected = [];
  vi.stubGlobal('PerformanceObserver', MockPerformanceObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('installVitalsPatch', () => {
  it('observes all four entry types, buffered', () => {
    installVitalsPatch();
    expect(observeOpts.map((o) => o.type).sort()).toEqual([
      'event',
      'largest-contentful-paint',
      'layout-shift',
      'navigation',
    ]);
    expect(observeOpts.every((o) => o.buffered === true)).toBe(true);
  });

  it('is idempotent while installed', () => {
    installVitalsPatch();
    installVitalsPatch();
    expect(observeOpts).toHaveLength(4);
  });

  it('keeps the latest LCP entry, rounded', () => {
    installVitalsPatch();
    emit('largest-contentful-paint', [{ startTime: 100.4 }]);
    emit('largest-contentful-paint', [{ startTime: 800.2 }, { startTime: 2000.6 }]);
    expect(flushVitals().lcp).toBe(2001);
  });

  it('sums CLS across callbacks, skipping shifts with recent input', () => {
    installVitalsPatch();
    emit('layout-shift', [
      { value: 0.1, hadRecentInput: false },
      { value: 5, hadRecentInput: true },
    ]);
    emit('layout-shift', [{ value: 0.05, hadRecentInput: false }]);
    expect(flushVitals().cls).toBeCloseTo(0.15);
  });

  it('keeps the worst INP among real interactions only', () => {
    installVitalsPatch();
    emit('event', [
      { interactionId: 7, duration: 120.6 },
      { interactionId: 0, duration: 900 }, // not an interaction per spec
      { duration: 800 }, // no interactionId at all
      { interactionId: 3, duration: 80 },
    ]);
    expect(flushVitals().inp).toBe(121);
  });

  it('derives TTFB from the first navigation entry', () => {
    installVitalsPatch();
    emit('navigation', [{ responseStart: 340.7 }]);
    expect(flushVitals().ttfb).toBe(341);
  });

  it('installs without crashing when PerformanceObserver is missing', () => {
    vi.stubGlobal('PerformanceObserver', undefined);
    installVitalsPatch();
    expect(flushVitals()).toEqual({});
  });
});

describe('flushVitals', () => {
  it('disconnects every observer and allows a clean re-install', () => {
    installVitalsPatch();
    emit('largest-contentful-paint', [{ startTime: 500 }]);
    expect(flushVitals()).toEqual({ lcp: 500 });
    expect(disconnected).toHaveLength(4);

    // Re-install resets the accumulator for the next session.
    installVitalsPatch();
    expect(observeOpts).toHaveLength(8);
    expect(flushVitals()).toEqual({});
  });

  it('is safe to call without a prior install', () => {
    expect(flushVitals()).toEqual({});
    expect(disconnected).toHaveLength(0);
  });
});
