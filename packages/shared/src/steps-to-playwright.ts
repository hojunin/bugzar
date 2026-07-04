/**
 * P2 — Copy as Test: ReproAction[] → Playwright test template
 * (docs/roadmap/p2-copy-as-test.md).
 *
 * Emits a TEMPLATE, not a finished test: locators and action order are filled
 * in, everything a human must confirm is a `// TODO:` line. Deterministic —
 * same input, same output; no Date/random. Masked input values must NEVER
 * appear in the output.
 *
 * SHELL today (emits the frame only) — per-action codegen lands in the P2
 * implement pass; the contract is pinned in steps-to-playwright.test.ts.
 */

import type { ReproAction } from './repro-actions';

export interface StepsToPlaywrightOptions {
  /** Captured page URL — becomes the `page.goto` starting point. */
  url?: string;
  /** Test title; defaults to a generic reproduction title. */
  title?: string;
  /** First failed request — rendered as an assertion hint comment block. */
  failedRequest?: { method: string; url: string; status: number | null };
}

const escapeSingle = (s: string): string =>
  s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');

/** Render captured repro actions as a Playwright test template string. */
export function stepsToPlaywright(
  actions: ReproAction[],
  opts: StepsToPlaywrightOptions = {},
): string {
  const title = escapeSingle(opts.title ?? 'Reproduce captured session');
  const goto = opts.url
    ? `  await page.goto('${escapeSingle(opts.url)}');`
    : `  // TODO: set the starting URL — await page.goto('…');`;

  return [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('${title}', async ({ page }) => {`,
    goto,
    `  // TODO(P2): ${actions.length} captured step(s) — codegen lands with docs/roadmap/p2-copy-as-test.md`,
    `});`,
    ``,
  ].join('\n');
}
