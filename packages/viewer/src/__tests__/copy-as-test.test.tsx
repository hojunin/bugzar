// P2 — "Copy as Test" button in the Steps panel (docs/roadmap/p2-copy-as-test.md
// Phase 2). Wires shared's stepsToPlaywright to the SAME repro-actions the
// Steps panel already derives, plus the report's URL and first failed request.

import type { NetworkEntryPayload } from '@bugzar/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReportData } from '../report/types';
import { SessionView } from '../SessionView';

const now = 0;

const report: ReportData = {
  meta: {
    url: 'https://app.example.com/checkout',
    userAgent: 'UA',
    viewport: { width: 1280, height: 720 },
    startedAt: now,
    endedAt: now + 3000,
    durationMs: 3000,
  },
  events: [
    {
      type: 4,
      data: { href: 'https://app.example.com/checkout', width: 1280, height: 720 },
      timestamp: now,
    },
    {
      type: 2,
      data: {
        node: {
          type: 0,
          childNodes: [
            {
              type: 2,
              tagName: 'html',
              attributes: {},
              childNodes: [
                {
                  type: 2,
                  tagName: 'body',
                  attributes: {},
                  childNodes: [
                    {
                      type: 2,
                      tagName: 'button',
                      attributes: { 'data-testid': 'pay-button' },
                      childNodes: [{ type: 3, textContent: 'Pay', id: 7 }],
                      id: 6,
                    },
                  ],
                  id: 4,
                },
              ],
              id: 2,
            },
          ],
          id: 1,
        },
        initialOffset: { left: 0, top: 0 },
      },
      timestamp: now + 10,
    },
    { type: 3, data: { source: 2, type: 2, id: 6, x: 100, y: 200 }, timestamp: now + 800 },
    // biome-ignore lint/suspicious/noExplicitAny: minimal rrweb event fixture, not a full RrwebEvent
  ] as any,
  console: [],
  network: [
    {
      tFromStart: 1400,
      method: 'POST',
      url: '/api/checkout',
      status: 500,
      durationMs: 320,
      requestHeaders: {},
      requestBody: null,
      responseHeaders: {},
      responseBody: '{"error":"internal_error"}',
      error: null,
      initiator: 'fetch',
    } as NetworkEntryPayload,
  ],
  storage: [],
  resources: [],
  state: [],
  vitals: {},
  system: null,
  design: [],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Copy as Test', () => {
  it('appears only on the Steps tab, and copies a Playwright test using the captured click + failure', () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<SessionView data={report} />);

    // Not visible on the default (console) tab.
    expect(screen.queryByRole('button', { name: /copy as test/i })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /steps/i }));
    fireEvent.click(screen.getByRole('button', { name: /copy as test/i }));

    const out = writeText.mock.calls[0]?.[0] as string;
    expect(out).toContain(`import { test, expect } from '@playwright/test';`);
    expect(out).toContain(`await page.goto('https://app.example.com/checkout');`);
    expect(out).toContain(`await page.getByTestId('pay-button').click();`);
    expect(out).toContain('POST /api/checkout → 500');
  });

  it('hides the Steps tab (and the button) entirely when no interactions were captured', () => {
    // Keep the meta + full-snapshot events, drop the click — zero repro actions.
    const noInteractions: ReportData = { ...report, events: report.events.slice(0, 2) };
    render(<SessionView data={noInteractions} />);
    expect(screen.queryByRole('tab', { name: /steps/i })).toBeNull();
  });
});
