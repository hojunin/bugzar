/**
 * P2 — stepsToPlaywright contract (docs/roadmap/p2-copy-as-test.md Phase 1).
 *
 * The module is a SHELL today (frame only), so per-action codegen assertions
 * are `it.todo` — flip each to `it` during the implement pass. The item's DoD
 * is "todo 0, all green" plus the TypeScript-parse validity check.
 */

import { describe, expect, it } from 'vitest';
import type { ReproAction } from './repro-actions';
import { stepsToPlaywright } from './steps-to-playwright';

const CLICK: ReproAction = {
  kind: 'click',
  t: 1200,
  target: {
    tag: 'button',
    text: 'Submit',
    testId: 'submit-btn',
    interactive: true,
    specific: true,
  },
};

describe('stepsToPlaywright — template frame (green on the shell)', () => {
  it('emits a Playwright test skeleton with import and test block', () => {
    const out = stepsToPlaywright([]);
    expect(out).toContain(`import { test, expect } from '@playwright/test';`);
    expect(out).toContain(`test('Reproduce captured session', async ({ page }) => {`);
    expect(out).toContain('});');
  });

  it('uses the captured URL as the goto starting point', () => {
    const out = stepsToPlaywright([], { url: 'https://app.example.com/checkout' });
    expect(out).toContain(`await page.goto('https://app.example.com/checkout');`);
  });

  it('leaves a TODO when no starting URL is available', () => {
    expect(stepsToPlaywright([])).toContain('// TODO: set the starting URL');
  });

  it('escapes quotes in the title', () => {
    const out = stepsToPlaywright([], { title: "clicking 'Pay' fails" });
    expect(out).toContain(`test('clicking \\'Pay\\' fails'`);
  });

  it('is deterministic — same input twice yields the identical string', () => {
    const a = stepsToPlaywright([CLICK], { url: 'https://x.dev' });
    const b = stepsToPlaywright([CLICK], { url: 'https://x.dev' });
    expect(a).toBe(b);
  });
});

describe('stepsToPlaywright — per-action codegen (P2 implement pass)', () => {
  it.todo('click with testId → page.getByTestId(…).click()');
  it.todo('click with role + accessible name → page.getByRole(…, { name }).click()');
  it.todo('click with ariaLabel only → page.getByLabel(…).click()');
  it.todo('click with short text only → page.getByText(…, { exact: true }).click()');
  it.todo('click with no identity → page.locator(tag) + a TODO comment to refine');
  it.todo('type action → locator.fill(value) with quotes/newlines escaped');
  it.todo('masked type action → env-var placeholder; the raw value NEVER appears in output');
  it.todo('navigate action mid-session → page.goto with the captured href');
  it.todo('failedRequest option → waitForResponse skeleton + method/url/status hint comment');
  it.todo(
    'generated output for click/type/failed-request fixtures parses as TypeScript (ts.createSourceFile, 0 diagnostics)',
  );
});
